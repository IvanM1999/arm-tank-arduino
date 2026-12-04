"use strict";

const assert = require("node:assert/strict");
const { spawn } = require("node:child_process");
const fs = require("node:fs/promises");
const net = require("node:net");
const os = require("node:os");
const path = require("node:path");
const { once } = require("node:events");
const { test } = require("node:test");

const serverFile = path.join(__dirname, "..", "server.js");
const testEmail = "rover-admin@example.test";
const testPassword = "integration-test-password-2026";
const testSecret = "integration-test-session-secret-with-entropy";

async function unusedPort() {
  const listener = net.createServer();
  await new Promise((resolve, reject) => {
    listener.once("error", reject);
    listener.listen(0, "127.0.0.1", resolve);
  });
  const port = listener.address().port;
  await new Promise((resolve, reject) => listener.close((error) => error ? reject(error) : resolve()));
  return port;
}

function startServer(port, dataDirectory) {
  return spawn(process.execPath, [serverFile], {
    env: {
      ...process.env,
      ADMIN_EMAIL: testEmail,
      ADMIN_PASSWORD: testPassword,
      SESSION_SECRET: testSecret,
      DATA_DIR: dataDirectory,
      PORT: String(port)
    },
    stdio: "ignore"
  });
}

async function waitForServer(child, url) {
  for (let attempt = 0; attempt < 50; attempt += 1) {
    if (child.exitCode !== null) throw new Error("Server exited before becoming ready.");
    try {
      const response = await fetch(url + "/healthz");
      if (response.ok) return;
    } catch (_error) {
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
  }
  throw new Error("Server did not become ready.");
}

async function stopServer(child) {
  if (child.exitCode !== null) return;
  child.kill();
  await Promise.race([
    once(child, "exit"),
    new Promise((resolve) => setTimeout(resolve, 3000))
  ]);
}

test("Render server protects the site and persists authenticated article edits", async (t) => {
  const port = await unusedPort();
  const dataDirectory = await fs.mkdtemp(path.join(os.tmpdir(), "rover-blog-test-"));
  const baseUrl = "http://127.0.0.1:" + port;
  let child = startServer(port, dataDirectory);
  t.after(async () => {
    await stopServer(child);
    await fs.rm(dataDirectory, { recursive: true, force: true });
  });
  await waitForServer(child, baseUrl);

  const lockedPage = await fetch(baseUrl + "/", { redirect: "manual" });
  assert.equal(lockedPage.status, 303);
  assert.equal(lockedPage.headers.get("location"), "/login.html");
  const loginPage = await fetch(baseUrl + "/login.html");
  assert.equal(loginPage.status, 200);
  assert.match(await loginPage.text(), /name="password"|type="password"/);

  const unauthenticatedAdminApi = await fetch(baseUrl + "/api/admin/posts");
  assert.equal(unauthenticatedAdminApi.status, 401);
  const unauthenticatedEditor = await fetch(baseUrl + "/studio.html", { redirect: "manual" });
  assert.equal(unauthenticatedEditor.status, 303);

  const crossOriginLogin = await fetch(baseUrl + "/api/login", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Origin: "https://attacker.example"
    },
    body: JSON.stringify({ email: testEmail, password: testPassword })
  });
  assert.equal(crossOriginLogin.status, 403);

  const wrongLogin = await fetch(baseUrl + "/api/login", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email: testEmail, password: "incorrect-password" })
  });
  assert.equal(wrongLogin.status, 401);

  const login = await fetch(baseUrl + "/api/login", {
    method: "POST",
    headers: { "Content-Type": "application/json", "X-Forwarded-Proto": "https" },
    body: JSON.stringify({ email: testEmail, password: testPassword })
  });
  assert.equal(login.status, 200);
  let cookie = login.headers.get("set-cookie").split(";")[0];
  assert.match(login.headers.get("set-cookie"), /HttpOnly/);
  assert.match(login.headers.get("set-cookie"), /SameSite=Lax/);
  assert.match(login.headers.get("set-cookie"), /Secure/);

  const privateHome = await fetch(baseUrl + "/", { headers: { Cookie: cookie } });
  assert.equal(privateHome.status, 200);
  assert.match(await privateHome.text(), /name="blog-api" content="server"/);
  const privateSource = await fetch(baseUrl + "/server.js", { headers: { Cookie: cookie } });
  assert.equal(privateSource.status, 404);
  const publicPosts = await fetch(baseUrl + "/api/posts", { headers: { Cookie: cookie } });
  const publicData = await publicPosts.json();
  assert.equal(publicPosts.status, 200);
  assert.ok(publicData.posts.length > 0);
  assert.ok(publicData.posts.every((post) => post.status === "published"));

  const adminPostsResponse = await fetch(baseUrl + "/api/admin/posts", { headers: { Cookie: cookie } });
  const adminData = await adminPostsResponse.json();
  assert.equal(adminPostsResponse.status, 200);
  assert.ok(adminData.posts.some((post) => post.status === "draft"));

  const firstPost = adminData.posts[0];
  firstPost.title = "Alteração persistida";
  const crossOriginSave = await fetch(baseUrl + "/api/admin/posts", {
    method: "PUT",
    headers: {
      Cookie: cookie,
      "Content-Type": "application/json",
      Origin: "https://attacker.example"
    },
    body: JSON.stringify(adminData.posts)
  });
  assert.equal(crossOriginSave.status, 403);

  const save = await fetch(baseUrl + "/api/admin/posts", {
    method: "PUT",
    headers: { Cookie: cookie, "Content-Type": "application/json" },
    body: JSON.stringify(adminData.posts)
  });
  assert.equal(save.status, 200);
  assert.match(await fs.readFile(path.join(dataDirectory, "posts.json"), "utf8"), /Alteração persistida/);

  const invalidSave = await fetch(baseUrl + "/api/admin/posts", {
    method: "PUT",
    headers: { Cookie: cookie, "Content-Type": "application/json" },
    body: JSON.stringify([{ ...firstPost, id: "../outside" }])
  });
  assert.equal(invalidSave.status, 400);

  await stopServer(child);
  child = startServer(port, dataDirectory);
  await waitForServer(child, baseUrl);
  const renewedLogin = await fetch(baseUrl + "/api/login", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email: testEmail, password: testPassword })
  });
  assert.equal(renewedLogin.status, 200);
  cookie = renewedLogin.headers.get("set-cookie").split(";")[0];
  const restored = await fetch(baseUrl + "/api/admin/posts", { headers: { Cookie: cookie } });
  assert.ok((await restored.json()).posts.some((post) => post.title === "Alteração persistida"));

  const logout = await fetch(baseUrl + "/api/logout", {
    method: "POST",
    headers: { Cookie: cookie }
  });
  assert.equal(logout.status, 200);
  const afterLogout = await fetch(baseUrl + "/api/admin/posts", { headers: { Cookie: cookie } });
  assert.equal(afterLogout.status, 401);
});

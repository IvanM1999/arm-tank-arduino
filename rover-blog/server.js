"use strict";

const crypto = require("node:crypto");
const fs = require("node:fs");
const http = require("node:http");
const path = require("node:path");

const adminEmail = String(process.env.ADMIN_EMAIL || "").trim().toLowerCase();
const adminPassword = String(process.env.ADMIN_PASSWORD || "");
const sessionSecret = String(process.env.SESSION_SECRET || "");
const port = Number(process.env.PORT || 10000);
const dataDirectory = path.resolve(process.env.DATA_DIR || path.join(__dirname, "data"));
const postsFile = path.join(dataDirectory, "posts.json");
const sessionLifetimeSeconds = 12 * 60 * 60;
const maximumRequestBytes = 1024 * 1024;
const loginWindowMilliseconds = 15 * 60 * 1000;
const maximumLoginAttempts = 8;

if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(adminEmail)) {
  throw new Error("Configure ADMIN_EMAIL com um endereço de e-mail válido.");
}
if (adminPassword.length < 12 || adminPassword.length > 256) {
  throw new Error("Configure ADMIN_PASSWORD com pelo menos 12 caracteres.");
}
if (Buffer.byteLength(sessionSecret, "utf8") < 32) {
  throw new Error("Configure SESSION_SECRET com pelo menos 32 caracteres aleatórios.");
}
if (!Number.isInteger(port) || port < 1 || port > 65535) {
  throw new Error("A variável PORT precisa ser uma porta válida.");
}

const expectedPasswordDigest = crypto.scryptSync(adminPassword, sessionSecret, 64);
const signingKey = crypto.createHmac("sha256", sessionSecret).update(adminPassword).digest();
const loginAttempts = new Map();
const activeSessions = new Map();
let writeQueue = Promise.resolve();

function isRecord(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function validatePosts(value) {
  if (!Array.isArray(value) || value.length > 300) {
    throw new Error("A lista precisa conter no máximo 300 artigos.");
  }

  const ids = new Set();
  return value.map((post) => {
    if (!isRecord(post)) throw new Error("Um artigo tem formato inválido.");
    const fields = ["id", "title", "category", "excerpt", "body", "status", "createdAt", "updatedAt"];
    if (fields.some((field) => typeof post[field] !== "string")) {
      throw new Error("Um artigo não contém todos os campos obrigatórios.");
    }

    const normalized = {
      id: post.id,
      title: post.title.trim(),
      category: post.category.trim(),
      excerpt: post.excerpt.trim(),
      body: post.body,
      status: post.status,
      createdAt: post.createdAt,
      updatedAt: post.updatedAt
    };
    if (!/^[a-z0-9][a-z0-9-]{0,100}$/.test(normalized.id)) throw new Error("Um artigo tem identificador inválido.");
    if (ids.has(normalized.id)) throw new Error("Há identificadores de artigo duplicados.");
    ids.add(normalized.id);
    if (!normalized.title || normalized.title.length > 120) throw new Error("O título deve ter entre 1 e 120 caracteres.");
    if (!normalized.category || normalized.category.length > 40) throw new Error("A categoria deve ter entre 1 e 40 caracteres.");
    if (!normalized.excerpt || normalized.excerpt.length > 240) throw new Error("O resumo deve ter entre 1 e 240 caracteres.");
    if (!normalized.body.trim() || normalized.body.length > 100000) throw new Error("O conteúdo deve ter entre 1 e 100.000 caracteres.");
    if (normalized.status !== "draft" && normalized.status !== "published") throw new Error("A visibilidade do artigo é inválida.");
    if (!/^\d{4}-\d{2}-\d{2}$/.test(normalized.createdAt) || !/^\d{4}-\d{2}-\d{2}$/.test(normalized.updatedAt)) {
      throw new Error("A data do artigo é inválida.");
    }
    return normalized;
  });
}

function loadDefaultPosts() {
  const source = fs.readFileSync(path.join(__dirname, "assets", "default-posts.js"), "utf8");
  const match = source.match(/^\s*window\.DEFAULT_POSTS\s*=\s*(\[[\s\S]*\])\s*;?\s*$/);
  if (!match) throw new Error("Não foi possível ler os artigos iniciais.");
  return validatePosts(JSON.parse(match[1]));
}

function initializeStore() {
  fs.mkdirSync(dataDirectory, { recursive: true });
  if (fs.existsSync(postsFile)) {
    return validatePosts(JSON.parse(fs.readFileSync(postsFile, "utf8")));
  }
  const seed = loadDefaultPosts();
  fs.writeFileSync(postsFile, JSON.stringify(seed, null, 2), { encoding: "utf8", mode: 0o600 });
  return seed;
}

let posts = initializeStore();

function safeEqual(left, right) {
  const leftBuffer = Buffer.isBuffer(left) ? left : Buffer.from(String(left));
  const rightBuffer = Buffer.isBuffer(right) ? right : Buffer.from(String(right));
  return leftBuffer.length === rightBuffer.length && crypto.timingSafeEqual(leftBuffer, rightBuffer);
}

function isEmailValid(candidate) {
  const digest = crypto.createHash("sha256").update(String(candidate).trim().toLowerCase()).digest();
  const expected = crypto.createHash("sha256").update(adminEmail).digest();
  return safeEqual(digest, expected);
}

function isPasswordValid(candidate) {
  const digest = crypto.scryptSync(String(candidate), sessionSecret, 64);
  return safeEqual(digest, expectedPasswordDigest);
}

function createSessionToken() {
  const expiresAt = Date.now() + sessionLifetimeSeconds * 1000;
  const payload = Buffer.from(JSON.stringify({
    expiresAt,
    nonce: crypto.randomBytes(16).toString("base64url")
  })).toString("base64url");
  const signature = crypto.createHmac("sha256", signingKey).update(payload).digest("base64url");
  return { token: payload + "." + signature, expiresAt };
}

function getSessionToken(request) {
  const cookieHeader = request.headers.cookie || "";
  const sessionCookie = cookieHeader.split(";").map((part) => part.trim())
    .find((part) => part.startsWith("rover_session="));
  if (!sessionCookie) return "";
  return sessionCookie.slice("rover_session=".length);
}

function hasValidSession(request) {
  const token = getSessionToken(request);
  if (!token) return false;
  const separator = token.lastIndexOf(".");
  if (separator <= 0) return false;
  const payload = token.slice(0, separator);
  const signature = token.slice(separator + 1);
  const expectedSignature = crypto.createHmac("sha256", signingKey).update(payload).digest("base64url");
  if (!safeEqual(signature, expectedSignature)) return false;

  try {
    const session = JSON.parse(Buffer.from(payload, "base64url").toString("utf8"));
    const activeExpiry = activeSessions.get(crypto.createHash("sha256").update(token).digest("hex"));
    return Number.isSafeInteger(session.expiresAt) && session.expiresAt > Date.now() &&
      activeExpiry === session.expiresAt;
  } catch (_error) {
    return false;
  }
}

function sendJson(response, statusCode, value) {
  const body = JSON.stringify(value);
  response.writeHead(statusCode, {
    "Cache-Control": "no-store",
    "Content-Type": "application/json; charset=utf-8",
    "Content-Length": Buffer.byteLength(body)
  });
  response.end(body);
}

function sendText(response, statusCode, value) {
  const body = value || "";
  response.writeHead(statusCode, {
    "Cache-Control": "no-store",
    "Content-Type": "text/plain; charset=utf-8",
    "Content-Length": Buffer.byteLength(body)
  });
  response.end(body);
}

function redirect(response, location) {
  response.writeHead(303, {
    "Cache-Control": "no-store",
    Location: location
  });
  response.end();
}

function requestHasSameOrigin(request) {
  const origin = request.headers.origin;
  if (!origin) return true;
  try {
    return new URL(origin).host.toLowerCase() === String(request.headers.host || "").toLowerCase();
  } catch (_error) {
    return false;
  }
}

function loginKey(request) {
  const forwardedFor = String(request.headers["x-forwarded-for"] || "");
  const forwardedAddresses = forwardedFor.split(",").map((address) => address.trim()).filter(Boolean);
  return forwardedAddresses[forwardedAddresses.length - 1] || request.socket.remoteAddress || "unknown";
}

function checkLoginLimit(request) {
  const now = Date.now();
  const key = loginKey(request);
  const attempts = (loginAttempts.get(key) || []).filter((timestamp) => now - timestamp < loginWindowMilliseconds);
  if (attempts.length >= maximumLoginAttempts) {
    loginAttempts.set(key, attempts);
    return Math.ceil((loginWindowMilliseconds - (now - attempts[0])) / 1000);
  }
  attempts.push(now);
  loginAttempts.set(key, attempts);
  if (loginAttempts.size > 1000) {
    for (const [entryKey, timestamps] of loginAttempts) {
      if (!timestamps.some((timestamp) => now - timestamp < loginWindowMilliseconds)) loginAttempts.delete(entryKey);
    }
    if (loginAttempts.size > 1000) loginAttempts.delete(loginAttempts.keys().next().value);
  }
  return 0;
}

async function readJsonBody(request) {
  const contentType = String(request.headers["content-type"] || "").split(";")[0].trim().toLowerCase();
  if (contentType !== "application/json") {
    const error = new Error("Envie os dados no formato JSON.");
    error.statusCode = 415;
    throw error;
  }

  const chunks = [];
  let totalBytes = 0;
  for await (const chunk of request) {
    totalBytes += chunk.length;
    if (totalBytes > maximumRequestBytes) {
      const error = new Error("A solicitação excede o limite permitido.");
      error.statusCode = 413;
      throw error;
    }
    chunks.push(chunk);
  }
  try {
    return JSON.parse(Buffer.concat(chunks).toString("utf8"));
  } catch (_error) {
    const error = new Error("O JSON enviado é inválido.");
    error.statusCode = 400;
    throw error;
  }
}

async function savePosts(nextPosts) {
  const operation = writeQueue.then(async () => {
    const temporaryFile = postsFile + "." + process.pid + ".tmp";
    try {
      await fs.promises.writeFile(temporaryFile, JSON.stringify(nextPosts, null, 2), {
        encoding: "utf8",
        mode: 0o600
      });
      await fs.promises.rename(temporaryFile, postsFile);
      posts = nextPosts;
      return posts;
    } catch (error) {
      await fs.promises.rm(temporaryFile, { force: true }).catch(() => {});
      throw error;
    }
  });
  writeQueue = operation.catch(() => {});
  return operation;
}

const publicFiles = new Map([
  ["/", ["index.html", "text/html; charset=utf-8"]],
  ["/index.html", ["index.html", "text/html; charset=utf-8"]],
  ["/studio.html", ["studio.html", "text/html; charset=utf-8"]],
  ["/assets/site.css", ["assets/site.css", "text/css; charset=utf-8"]],
  ["/assets/default-posts.js", ["assets/default-posts.js", "text/javascript; charset=utf-8"]],
  ["/assets/site.js", ["assets/site.js", "text/javascript; charset=utf-8"]],
  ["/assets/studio.js", ["assets/studio.js", "text/javascript; charset=utf-8"]],
  ["/assets/login.js", ["assets/login.js", "text/javascript; charset=utf-8"]]
]);

const publicLoginFiles = new Map([
  ["/login.html", ["login.html", "text/html; charset=utf-8"]],
  ["/assets/site.css", ["assets/site.css", "text/css; charset=utf-8"]],
  ["/assets/login.js", ["assets/login.js", "text/javascript; charset=utf-8"]]
]);

async function serveFile(request, response, entry) {
  let content = await fs.promises.readFile(path.join(__dirname, entry[0]));
  if (entry[0] === "index.html" || entry[0] === "studio.html") {
    content = Buffer.from(
      content.toString("utf8").replace('name="blog-api" content="static"', 'name="blog-api" content="server"'),
      "utf8"
    );
  }
  response.writeHead(200, {
    "Cache-Control": "no-store",
    "Content-Length": content.length,
    "Content-Type": entry[1]
  });
  response.end(request.method === "HEAD" ? undefined : content);
}

async function handleRequest(request, response) {
  response.setHeader("X-Content-Type-Options", "nosniff");
  response.setHeader("X-Frame-Options", "DENY");
  response.setHeader("X-Robots-Tag", "noindex, nofollow");
  response.setHeader("Referrer-Policy", "no-referrer");
  response.setHeader("Content-Security-Policy", "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self'; form-action 'self'; base-uri 'self'; frame-ancestors 'none'");

  let pathname;
  try {
    pathname = new URL(request.url, "http://localhost").pathname;
  } catch (_error) {
    sendText(response, 400, "Bad request");
    return;
  }

  if (pathname === "/healthz" && request.method === "GET") {
    sendJson(response, 200, { status: "ok" });
    return;
  }
  if (pathname === "/api/session" && request.method === "GET") {
    sendJson(response, 200, { authenticated: hasValidSession(request) });
    return;
  }

  if (pathname === "/api/login") {
    if (request.method !== "POST") {
      response.setHeader("Allow", "POST");
      sendJson(response, 405, { error: "Método não permitido." });
      return;
    }
    if (!requestHasSameOrigin(request)) {
      sendJson(response, 403, { error: "Origem da solicitação não permitida." });
      return;
    }
    const retryAfter = checkLoginLimit(request);
    if (retryAfter) {
      response.setHeader("Retry-After", String(retryAfter));
      sendJson(response, 429, { error: "Muitas tentativas. Aguarde antes de tentar novamente." });
      return;
    }
    try {
      const body = await readJsonBody(request);
      const email = isRecord(body) && typeof body.email === "string" ? body.email : "";
      const password = isRecord(body) && typeof body.password === "string" ? body.password : "";
      const passwordMatches = password.length <= 256 && isPasswordValid(password);
      if (!isEmailValid(email) || !passwordMatches) {
        sendJson(response, 401, { error: "E-mail ou senha incorretos." });
        return;
      }

      loginAttempts.delete(loginKey(request));
      const session = createSessionToken();
      const now = Date.now();
      for (const [hash, expiry] of activeSessions) {
        if (expiry <= now) activeSessions.delete(hash);
      }
      while (activeSessions.size >= 500) {
        activeSessions.delete(activeSessions.keys().next().value);
      }
      activeSessions.set(crypto.createHash("sha256").update(session.token).digest("hex"), session.expiresAt);
      const secureCookie = String(request.headers["x-forwarded-proto"] || "").split(",")[0].trim() === "https";
      const cookie = [
        "rover_session=" + session.token,
        "Path=/",
        "HttpOnly",
        "SameSite=Lax",
        "Max-Age=" + sessionLifetimeSeconds
      ];
      if (secureCookie) cookie.push("Secure");
      response.setHeader("Set-Cookie", cookie.join("; "));
      sendJson(response, 200, { authenticated: true });
    } catch (error) {
      sendJson(response, error.statusCode || 400, { error: error.statusCode ? error.message : "Não foi possível processar a solicitação." });
    }
    return;
  }

  if (pathname === "/api/logout") {
    if (request.method !== "POST") {
      response.setHeader("Allow", "POST");
      sendJson(response, 405, { error: "Método não permitido." });
      return;
    }
    if (!requestHasSameOrigin(request)) {
      sendJson(response, 403, { error: "Origem da solicitação não permitida." });
      return;
    }
    const sessionToken = getSessionToken(request);
    if (sessionToken) activeSessions.delete(crypto.createHash("sha256").update(sessionToken).digest("hex"));
    const secureCookie = String(request.headers["x-forwarded-proto"] || "").split(",")[0].trim() === "https";
    response.setHeader("Set-Cookie", "rover_session=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0" + (secureCookie ? "; Secure" : ""));
    sendJson(response, 200, { authenticated: false });
    return;
  }

  const authenticated = hasValidSession(request);
  if (!authenticated) {
    if (pathname.startsWith("/api/")) {
      sendJson(response, 401, { error: "Autenticação necessária." });
      return;
    }
    const loginFile = publicLoginFiles.get(pathname);
    if (loginFile && (request.method === "GET" || request.method === "HEAD")) {
      await serveFile(request, response, loginFile);
      return;
    }
    redirect(response, "/login.html");
    return;
  }

  if (pathname === "/login.html") {
    redirect(response, "/");
    return;
  }
  if (pathname === "/api/posts" && request.method === "GET") {
    sendJson(response, 200, { posts: posts.filter((post) => post.status === "published") });
    return;
  }
  if (pathname === "/api/admin/posts" && request.method === "GET") {
    sendJson(response, 200, { posts });
    return;
  }
  if (pathname === "/api/admin/posts" && request.method === "PUT") {
    if (!requestHasSameOrigin(request)) {
      sendJson(response, 403, { error: "Origem da solicitação não permitida." });
      return;
    }
    let nextPosts;
    try {
      nextPosts = validatePosts(await readJsonBody(request));
    } catch (error) {
      sendJson(response, error.statusCode || 400, { error: error.message || "Os artigos enviados são inválidos." });
      return;
    }
    try {
      sendJson(response, 200, { posts: await savePosts(nextPosts) });
    } catch (error) {
      console.error("Falha ao gravar os artigos:", error.message);
      sendJson(response, 500, { error: "Não foi possível gravar os artigos no armazenamento persistente." });
    }
    return;
  }
  if (pathname.startsWith("/api/")) {
    sendJson(response, 404, { error: "Endpoint não encontrado." });
    return;
  }

  if (request.method !== "GET" && request.method !== "HEAD") {
    response.setHeader("Allow", "GET, HEAD");
    sendText(response, 405, "Method not allowed");
    return;
  }
  const entry = publicFiles.get(pathname);
  if (!entry) {
    sendText(response, 404, "Not found");
    return;
  }
  await serveFile(request, response, entry);
}

const server = http.createServer((request, response) => {
  handleRequest(request, response).catch((error) => {
    if (!response.headersSent) sendJson(response, 500, { error: "Erro interno do servidor." });
    else response.destroy();
    console.error("Erro ao processar solicitação:", error.message);
  });
});

server.listen(port, () => {
  console.log("Servidor privado iniciado na porta " + port + ".");
});

function shutdown() {
  server.close(() => process.exit(0));
}

process.on("SIGTERM", shutdown);
process.on("SIGINT", shutdown);

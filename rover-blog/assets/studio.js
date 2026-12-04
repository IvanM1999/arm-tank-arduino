(function () {
  "use strict";

  var STORAGE_KEY = "rover-mk1-blog-posts-v1";
  var posts = [];
  var selectedId = null;
  var serverMode = false;
  var form = document.getElementById("post-form");
  var titleInput = document.getElementById("post-title");
  var categoryInput = document.getElementById("post-category-input");
  var statusInput = document.getElementById("post-status");
  var excerptInput = document.getElementById("post-excerpt");
  var bodyInput = document.getElementById("post-body-input");
  var notice = document.getElementById("studio-notice");

  function announce(message, isError) {
    notice.textContent = message;
    notice.classList.toggle("error", Boolean(isError));
  }

  function today() {
    return new Date().toISOString().slice(0, 10);
  }

  function slugify(text) {
    return text.toLocaleLowerCase("pt-BR")
      .normalize("NFD").replace(/[\u0300-\u036f]/g, "")
      .replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "artigo";
  }

  function makeUniqueId(title, ignoreId) {
    var base = slugify(title);
    var candidate = base;
    var suffix = 2;
    while (posts.some(function (post) { return post.id === candidate && post.id !== ignoreId; })) {
      candidate = base + "-" + suffix;
      suffix += 1;
    }
    return candidate;
  }

  async function persist() {
    if (serverMode) {
      try {
        var response = await fetch("/api/admin/posts", {
          method: "PUT",
          credentials: "same-origin",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(posts)
        });
        var result = await response.json();
        if (response.status === 401) {
          window.location.replace("/login.html");
          throw new Error("Sua sessão expirou. Entre novamente.");
        }
        if (!response.ok) throw new Error(result.error || "o servidor recusou as alterações");
        if (!window.BlogRender.validPosts(result.posts)) throw new Error("o servidor retornou dados inválidos");
        posts = result.posts;
        announce("Artigos salvos no servidor.", false);
        return true;
      } catch (error) {
        announce("Não foi possível salvar no servidor: " + error.message, true);
        return false;
      }
    }

    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(posts));
      announce("Alterações salvas neste navegador.", false);
      return true;
    } catch (error) {
      announce("Não foi possível salvar no navegador: " + error.message + ". Exporte um backup JSON para não perder as alterações.", true);
      return false;
    }
  }

  function loadPosts() {
    try {
      var saved = localStorage.getItem(STORAGE_KEY);
      if (saved === null) return window.DEFAULT_POSTS.map(function (post) { return Object.assign({}, post); });
      var parsed = JSON.parse(saved);
      if (!window.BlogRender.validPosts(parsed)) throw new Error("o formato salvo não é válido");
      return parsed;
    } catch (error) {
      announce("Falha ao carregar os artigos salvos: " + error.message + ". Os exemplos foram carregados; importe um backup válido para recuperar seus dados.", true);
      return window.DEFAULT_POSTS.map(function (post) { return Object.assign({}, post); });
    }
  }

  function clearForm() {
    selectedId = null;
    form.reset();
    document.getElementById("delete-post").disabled = true;
    renderList();
    updatePreview();
    titleInput.focus();
  }

  function loadPost(post) {
    selectedId = post.id;
    titleInput.value = post.title;
    categoryInput.value = post.category;
    statusInput.value = post.status;
    excerptInput.value = post.excerpt;
    bodyInput.value = post.body;
    document.getElementById("delete-post").disabled = false;
    renderList();
    updatePreview();
    announce("Artigo carregado para edição.", false);
  }

  function renderList() {
    var container = document.getElementById("manage-list");
    container.replaceChildren();
    posts.forEach(function (post) {
      var button = document.createElement("button");
      button.type = "button";
      button.className = "manage-item" + (post.id === selectedId ? " selected" : "");
      button.setAttribute("aria-pressed", post.id === selectedId ? "true" : "false");
      var name = document.createElement("strong");
      name.textContent = post.title;
      var details = document.createElement("small");
      details.textContent = post.category + " · ";
      var status = document.createElement("span");
      status.className = post.status === "published" ? "status-published" : "status-draft";
      status.textContent = post.status === "published" ? "Publicado" : "Rascunho";
      details.appendChild(status);
      button.append(name, details);
      button.addEventListener("click", function () { loadPost(post); });
      container.appendChild(button);
    });
  }

  function updatePreview() {
    document.getElementById("preview-title").textContent = titleInput.value || "Título do artigo";
    document.getElementById("preview-category").textContent = categoryInput.value || "Categoria";
    document.getElementById("preview-excerpt").textContent = excerptInput.value;
    document.getElementById("preview-body").innerHTML = window.BlogRender.renderBody(bodyInput.value);
    document.getElementById("preview-date").textContent = today();
  }

  function escapeHtml(value) {
    return window.BlogRender.escapeHtml(value);
  }

  function download(filename, contents, type) {
    var url = URL.createObjectURL(new Blob([contents], { type: type }));
    var link = document.createElement("a");
    link.href = url;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    link.remove();
    window.setTimeout(function () { URL.revokeObjectURL(url); }, 1000);
  }

  function publishedHtml(published) {
    var embeddedPosts = JSON.stringify(published).replace(/</g, "\\u003c");
    return '<!doctype html>\n<html lang="pt-BR">\n<head>\n' +
      '  <meta charset="utf-8">\n  <meta name="viewport" content="width=device-width, initial-scale=1">\n' +
      '  <meta name="description" content="' + escapeHtml(published[0].excerpt.slice(0, 155)) + '">\n' +
      '  <title>Diário de Bordo | Rover Mk-I</title>\n  <link rel="stylesheet" href="assets/site.css">\n' +
      '  <script defer src="assets/site.js"></script>\n</head>\n<body>\n' +
      '  <header class="site-header"><div class="header-inner"><a class="brand" href="./"><strong>Rover Mk-I</strong><span>DIÁRIO DE BORDO // ENGENHARIA MAKER</span></a><nav class="header-links" aria-label="Navegação principal"><a href="#artigos">Artigos</a></nav></div></header>\n' +
      '  <main id="blog-app" class="site-main"><section class="hero"><div class="eyebrow">Projeto aberto // documentação viva</div><h1>Engenharia de sucata. Ideias em movimento.</h1><p>Diário técnico do Rover Mk-I: componentes reaproveitados, testes de bancada e decisões de projeto compartilhadas com a comunidade maker.</p></section><div class="signal-bar" aria-hidden="true"></div><section id="artigos" aria-label="Artigos publicados"><div class="eyebrow">Registro de missão // artigos</div><div class="toolbar"><input id="post-search" class="field" type="search" placeholder="Buscar nos artigos..." aria-label="Buscar artigos"><select id="post-category" class="field" aria-label="Filtrar por categoria"><option value="">Todas as categorias</option></select></div><div id="post-list" class="post-list" aria-live="polite"></div></section></main>\n' +
      '  <footer class="site-footer">ROVER MK-I // DOCUMENTAÇÃO ABERTA // PROJETO MAKER INDEPENDENTE</footer>\n' +
      '  <script id="posts-data" type="application/json">' + embeddedPosts + '</script>\n</body>\n</html>\n';
  }

  form.addEventListener("submit", async function (event) {
    event.preventDefault();
    if (!form.reportValidity()) return;
    var date = today();
    var existing = posts.find(function (post) { return post.id === selectedId; });
    var post = {
      id: existing ? makeUniqueId(titleInput.value.trim(), existing.id) : makeUniqueId(titleInput.value.trim()),
      title: titleInput.value.trim(),
      category: categoryInput.value.trim(),
      excerpt: excerptInput.value.trim(),
      body: bodyInput.value.trim(),
      status: statusInput.value,
      createdAt: existing ? existing.createdAt : date,
      updatedAt: date
    };
    if (existing) {
      posts[posts.indexOf(existing)] = post;
    } else {
      posts.unshift(post);
    }
    selectedId = post.id;
    await persist();
    renderList();
    updatePreview();
    document.getElementById("delete-post").disabled = false;
  });

  document.getElementById("new-post").addEventListener("click", clearForm);
  document.getElementById("delete-post").addEventListener("click", async function () {
    if (!selectedId) return;
    var post = posts.find(function (item) { return item.id === selectedId; });
    if (!post || !window.confirm('Excluir o artigo "' + post.title + '"?')) return;
    posts = posts.filter(function (item) { return item.id !== selectedId; });
    clearForm();
    var saved = await persist();
    if (saved && serverMode) announce("Artigo excluído do servidor.", false);
    else if (saved) announce("Artigo excluído.", false);
  });

  [titleInput, categoryInput, excerptInput, bodyInput].forEach(function (field) {
    field.addEventListener("input", updatePreview);
  });
  statusInput.addEventListener("change", updatePreview);

  document.getElementById("export-site").addEventListener("click", function () {
    var published = posts.filter(function (post) { return post.status === "published"; });
    if (!published.length) {
      announce("Marque pelo menos um artigo como publicado antes de gerar o site.", true);
      return;
    }
    download("index.html", publishedHtml(published), "text/html;charset=utf-8");
    announce("Site gerado. Substitua o index.html do repositório pelo arquivo baixado.", false);
  });

  document.getElementById("export-backup").addEventListener("click", function () {
    download("rover-blog-backup.json", JSON.stringify(posts, null, 2), "application/json;charset=utf-8");
    announce("Backup JSON exportado.", false);
  });

  var backupFile = document.getElementById("backup-file");
  document.getElementById("import-backup").addEventListener("click", function () { backupFile.click(); });
  backupFile.addEventListener("change", function () {
    var file = backupFile.files && backupFile.files[0];
    if (!file) return;
    var reader = new FileReader();
    reader.onload = async function () {
      try {
        var imported = JSON.parse(String(reader.result));
        if (!window.BlogRender.validPosts(imported)) throw new Error("o arquivo não contém uma lista de artigos válida");
        posts = imported;
        selectedId = null;
        var saved = await persist();
        clearForm();
        renderList();
        if (saved) announce("Backup importado com sucesso.", false);
      } catch (error) {
        announce("Não foi possível importar o backup: " + error.message + ".", true);
      } finally {
        backupFile.value = "";
      }
    };
    reader.onerror = function () {
      announce("Falha ao ler o arquivo de backup.", true);
      backupFile.value = "";
    };
    reader.readAsText(file);
  });

  function initializeLocalMode() {
    posts = loadPosts();
    document.getElementById("delete-post").disabled = true;
    document.getElementById("logout").hidden = true;
    document.getElementById("studio-mode").textContent = "MODO LOCAL // DADOS NESTE NAVEGADOR";
    document.getElementById("studio-eyebrow").textContent = "Painel local // sem sincronização";
    document.getElementById("studio-description").textContent = "Crie e revise artigos; as alterações ficam salvas neste navegador.";
    document.getElementById("studio-footer").textContent = "EDIÇÃO LOCAL // NÃO SINCRONIZADA";
    renderList();
    updatePreview();
    if (!notice.textContent) announce("Modo local: artigos salvos somente neste navegador.", false);
  }

  async function initialize() {
    var apiMode = document.querySelector('meta[name="blog-api"]');
    if (window.location.protocol === "file:" || !apiMode || apiMode.content !== "server") {
      initializeLocalMode();
      return;
    }
    try {
      var sessionResponse = await fetch("/api/session", { credentials: "same-origin" });
      if (!sessionResponse.ok) throw new Error("não foi possível verificar a sessão");
      var session = await sessionResponse.json();
      if (!session.authenticated) {
        window.location.replace("/login.html");
        return;
      }

      var postsResponse = await fetch("/api/admin/posts", { credentials: "same-origin" });
      if (postsResponse.status === 401) {
        window.location.replace("/login.html");
        return;
      }
      if (!postsResponse.ok) throw new Error("não foi possível carregar os artigos do servidor");
      var result = await postsResponse.json();
      if (!window.BlogRender.validPosts(result.posts)) throw new Error("o servidor retornou dados inválidos");
      posts = result.posts;
      serverMode = true;
      document.getElementById("delete-post").disabled = true;
      document.getElementById("logout").hidden = false;
      document.getElementById("export-site").hidden = true;
      document.getElementById("studio-mode").textContent = "SESSÃO AUTENTICADA // DADOS NO SERVIDOR";
      document.getElementById("studio-eyebrow").textContent = "Painel protegido // sessão autenticada";
      document.getElementById("studio-description").textContent = "Edite e publique artigos; as alterações são salvas no armazenamento persistente.";
      document.getElementById("studio-note").textContent = "No Render, salvar um artigo marcado como publicado atualiza o blog. Use backups JSON para guardar uma cópia dos artigos.";
      renderList();
      updatePreview();
      announce("Artigos carregados do servidor.", false);
    } catch (error) {
      announce("Não foi possível iniciar o estúdio: " + error.message, true);
    }
  }

  document.getElementById("logout").addEventListener("click", async function () {
    try {
      await fetch("/api/logout", { method: "POST", credentials: "same-origin" });
    } finally {
      window.location.replace("/login.html");
    }
  });

  initialize();
}());

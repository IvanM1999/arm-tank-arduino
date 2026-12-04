(function () {
  "use strict";

  function escapeHtml(value) {
    return String(value).replace(/[&<>"']/g, function (character) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[character];
    });
  }

  function inlineMarkdown(value) {
    var codeSegments = [];
    var result = escapeHtml(value).replace(/`([^`]+)`/g, function (_match, code) {
      var index = codeSegments.push("<code>" + code + "</code>") - 1;
      return "\u0000" + index + "\u0000";
    });

    result = result.replace(/\[([^\]]+)\]\(([^)]+)\)/g, function (match, label, address) {
      try {
        var url = new URL(address, window.location.href);
        if (url.protocol !== "http:" && url.protocol !== "https:" && url.protocol !== "mailto:") return match;
        return '<a href="' + escapeHtml(url.href) + '" target="_blank" rel="noopener noreferrer">' + label + "</a>";
      } catch (_error) {
        return match;
      }
    });
    result = result.replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>");
    result = result.replace(/\*([^*]+)\*/g, "<em>$1</em>");
    return result.replace(/\u0000(\d+)\u0000/g, function (_match, index) {
      return codeSegments[Number(index)];
    });
  }

  function renderBody(markdown) {
    var lines = String(markdown || "").replace(/\r\n?/g, "\n").split("\n");
    var html = [];
    var paragraph = [];
    var list = [];

    function flushParagraph() {
      if (paragraph.length) {
        html.push("<p>" + paragraph.map(inlineMarkdown).join("<br>") + "</p>");
        paragraph = [];
      }
    }
    function flushList() {
      if (list.length) {
        html.push("<ul>" + list.map(function (item) { return "<li>" + inlineMarkdown(item) + "</li>"; }).join("") + "</ul>");
        list = [];
      }
    }

    lines.forEach(function (line) {
      var heading = line.match(/^(#{1,2})\s+(.+)$/);
      if (heading) {
        flushParagraph();
        flushList();
        html.push((heading[1].length === 1 ? "<h3>" : "<h4>") + inlineMarkdown(heading[2]) + (heading[1].length === 1 ? "</h3>" : "</h4>"));
      } else if (/^\s*[-*]\s+/.test(line)) {
        flushParagraph();
        list.push(line.replace(/^\s*[-*]\s+/, ""));
      } else if (/^>\s?/.test(line)) {
        flushParagraph();
        flushList();
        html.push("<blockquote>" + inlineMarkdown(line.replace(/^>\s?/, "")) + "</blockquote>");
      } else if (line.trim()) {
        flushList();
        paragraph.push(line);
      } else {
        flushParagraph();
        flushList();
      }
    });
    flushParagraph();
    flushList();
    return html.join("\n");
  }

  function validPosts(posts) {
    return Array.isArray(posts) && posts.every(function (post) {
      return post && typeof post.id === "string" && typeof post.title === "string" &&
        typeof post.category === "string" && typeof post.excerpt === "string" &&
        typeof post.body === "string" && (post.status === "draft" || post.status === "published") &&
        typeof post.createdAt === "string" && typeof post.updatedAt === "string";
    });
  }

  function initPublicBlogStatic() {
    var app = document.getElementById("blog-app");
    if (!app) return;

    var source = document.getElementById("posts-data");
    var posts;
    try {
      posts = source ? JSON.parse(source.textContent) : window.DEFAULT_POSTS;
    } catch (_error) {
      app.innerHTML = '<p class="empty-state">Não foi possível carregar os artigos. Verifique os dados publicados.</p>';
      return;
    }
    if (!validPosts(posts)) {
      app.innerHTML = '<p class="empty-state">Os dados dos artigos estão em um formato inválido.</p>';
      return;
    }
    posts = posts.filter(function (post) { return post.status === "published"; });

    var search = document.getElementById("post-search");
    var category = document.getElementById("post-category");
    var list = document.getElementById("post-list");
    var categories = Array.from(new Set(posts.map(function (post) { return post.category; }))).sort();
    categories.forEach(function (name) {
      var option = document.createElement("option");
      option.value = name;
      option.textContent = name;
      category.appendChild(option);
    });

    function render() {
      var query = search.value.trim().toLocaleLowerCase("pt-BR");
      var selectedCategory = category.value;
      var filtered = posts.filter(function (post) {
        var text = [post.title, post.category, post.excerpt, post.body].join(" ").toLocaleLowerCase("pt-BR");
        return (!query || text.indexOf(query) !== -1) &&
          (!selectedCategory || post.category === selectedCategory);
      });
      if (!filtered.length) {
        list.innerHTML = '<p class="empty-state">Nenhum artigo publicado corresponde à busca.</p>';
        return;
      }
      list.innerHTML = filtered.map(function (post) {
        return '<article class="post-card">' +
          '<div class="post-meta"><span class="post-category">' + escapeHtml(post.category) + '</span><time datetime="' + escapeHtml(post.updatedAt) + '">' + escapeHtml(post.updatedAt) + "</time></div>" +
          "<h2>" + escapeHtml(post.title) + "</h2>" +
          '<p class="post-excerpt">' + escapeHtml(post.excerpt) + "</p>" +
          '<div class="post-body">' + renderBody(post.body) + "</div>" +
          "</article>";
      }).join("");
    }
    search.addEventListener("input", render);
    category.addEventListener("change", render);
    render();
  }

  function initPublicBlog() {
    var app = document.getElementById("blog-app");
    if (!app) return;
    var apiMode = document.querySelector('meta[name="blog-api"]');
    if (document.getElementById("posts-data") || window.location.protocol === "file:" ||
        !apiMode || apiMode.content !== "server") {
      initPublicBlogStatic();
      return;
    }

    fetch("/api/posts", { credentials: "same-origin" }).then(function (response) {
      if (response.status === 401) {
        window.location.replace("/login.html");
        return null;
      }
      if (!response.ok) throw new Error("posts endpoint returned " + response.status);
      return response.json();
    }).then(function (data) {
      if (!data) return;
      var source = document.createElement("script");
      source.type = "application/json";
      source.id = "posts-data";
      source.textContent = JSON.stringify(data.posts);
      document.body.appendChild(source);
      initPublicBlogStatic();
    }).catch(function () {
      app.innerHTML = '<p class="empty-state">Não foi possível carregar os artigos. Recarregue a página ou verifique o servidor.</p>';
    });
  }

  window.BlogRender = { escapeHtml: escapeHtml, renderBody: renderBody, validPosts: validPosts };
  document.addEventListener("DOMContentLoaded", initPublicBlog);
}());

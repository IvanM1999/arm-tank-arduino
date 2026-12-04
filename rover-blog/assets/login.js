(function () {
  "use strict";

  var form = document.getElementById("login-form");
  var notice = document.getElementById("login-notice");
  var submit = document.getElementById("login-submit");

  form.addEventListener("submit", async function (event) {
    event.preventDefault();
    if (!form.reportValidity()) return;

    submit.disabled = true;
    notice.textContent = "Verificando acesso...";
    notice.classList.remove("error");

    try {
      var response = await fetch("/api/login", {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          email: document.getElementById("email").value,
          password: document.getElementById("password").value
        })
      });
      var result = await response.json();
      if (!response.ok) throw new Error(result.error || "Não foi possível autenticar.");
      window.location.replace("/");
    } catch (error) {
      notice.textContent = error.message || "Falha de conexão. Tente novamente.";
      notice.classList.add("error");
      submit.disabled = false;
    }
  });
}());

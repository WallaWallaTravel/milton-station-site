(function () {
  var API = "https://app.miltonstation.com/api/join";
  var form = document.querySelector("form[data-join]");
  if (!form) return;

  var token = "";
  var tokenAt = 0;
  var tokenRequest = null;
  var FIELDS = ["full_name", "email", "mobile"];

  function loadToken() {
    tokenRequest = fetch(API + "/challenge", { method: "GET" })
      .then(function (response) { return response.ok ? response.json() : Promise.reject(new Error("no token")); })
      .then(function (data) { token = data.token || ""; tokenAt = Date.now(); })
      .catch(function () { token = ""; });
    return tokenRequest;
  }
  loadToken();

  function setError(name, message) {
    var note = form.querySelector('[data-error-for="' + name + '"]');
    var field = form.elements[name];
    if (note) { note.textContent = message || ""; note.hidden = !message; }
    if (field) {
      if (message) field.setAttribute("aria-invalid", "true");
      else field.removeAttribute("aria-invalid");
    }
  }

  function showStatus(kind, message) {
    var status = form.querySelector(".form-status");
    status.className = "form-status " + kind;
    status.textContent = message;
    status.hidden = false;
    status.focus();
  }

  function wait(ms) { return new Promise(function (resolve) { setTimeout(resolve, ms); }); }

  function consentWording() {
    var node = form.querySelector(".consent-copy");
    return node ? node.textContent.replace(/\s+/g, " ").trim() : "";
  }

  function validMobile(value) {
    var digits = value.replace(/\D/g, "");
    return /^1?[2-9][0-9]{2}[2-9][0-9]{6}$/.test(digits);
  }

  form.addEventListener("input", function (event) {
    if (event.target && event.target.name) setError(event.target.name, "");
  });

  form.addEventListener("submit", async function (event) {
    event.preventDefault();
    form.querySelector(".form-status").hidden = true;
    var name = form.elements["full_name"].value.trim();
    var email = form.elements["email"].value.trim();
    var mobile = form.elements["mobile"].value.trim();
    var ok = true;
    FIELDS.forEach(function (f) { setError(f, ""); });
    if (name.length < 2 || name.length > 160) { setError("full_name", "Enter your full name."); ok = false; }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email) || email.length > 254) { setError("email", "Enter a valid email address."); ok = false; }
    if (!validMobile(mobile)) { setError("mobile", "Enter a US mobile number, including the area code."); ok = false; }
    if (!ok) {
      var firstInvalid = form.querySelector("[aria-invalid='true']");
      if (firstInvalid) firstInvalid.focus();
      return;
    }

    var button = form.querySelector('button[type="submit"]');
    var label = button.textContent;
    button.disabled = true;
    button.textContent = "Sending\u2026";
    try {
      if (tokenRequest) await tokenRequest;
      if (!token || Date.now() - tokenAt > 90 * 60 * 1000) { await loadToken(); }
      if (!token) throw new Error("no token");
      // The app ignores a form sent in the first few seconds after the page loads, so a person is never rushed past it.
      var age = Date.now() - tokenAt;
      if (age < 4500) await wait(4500 - age);

      var payload = {
        full_name: name,
        email: email,
        mobile: mobile,
        website: form.elements["website"].value,
        token: token,
        sms_consent: form.elements["sms_consent"].checked,
        page_url: window.location.href
      };
      if (payload.sms_consent) {
        payload.consent_version = "sms-v1";
        payload.consent_text = consentWording();
      }
      var response = await fetch(API, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload)
      });
      var data = {};
      try { data = await response.json(); } catch (e) { data = {}; }
      if (response.ok && data.ok) {
        form.reset();
        form.hidden = true;
        var done = document.getElementById("join-done");
        done.hidden = false;
        done.focus();
        return;
      }
      if (response.status === 400 && data.error === "invalid" && data.fields) {
        Object.keys(data.fields).forEach(function (f) { setError(f, data.fields[f]); });
        var bad = form.querySelector("[aria-invalid='true']");
        if (bad) bad.focus();
        return;
      }
      if (data.error === "reload") loadToken();
      showStatus("error", data.message || "We couldn\u2019t send your request. Please try again in a moment, or call (541) 809-1630.");
    } catch (err) {
      showStatus("error", "We couldn\u2019t send your request. Please try again in a moment, or call (541) 809-1630.");
    } finally {
      button.disabled = false;
      button.textContent = label;
    }
  });

  // The button stays disabled in the page until this script is running, so a form is never submitted the plain browser way.
  var submitButton = form.querySelector('button[type="submit"]');
  if (submitButton) submitButton.disabled = false;
  form.setAttribute("data-ready", "");
})();

(function () {
  var ENDPOINT = "https://eabqmcvmpkbpyhhpbcij.supabase.co/rest/v1/milton_station_sms_signups";
  var API_KEY = "sb_publishable_eMFlz3qpUf_iNsjZHQqNvQ_ZeV82Bea";

  function setError(form, name, message) {
    var note = form.querySelector('[data-error-for="' + name + '"]');
    var field = form.elements[name];
    if (note) {
      note.textContent = message || "";
      note.hidden = !message;
    }
    if (field) {
      if (message) field.setAttribute("aria-invalid", "true");
      else field.removeAttribute("aria-invalid");
    }
  }

  function clearErrors(form) {
    ["full_name", "phone", "email", "sms_consent"].forEach(function (name) {
      setError(form, name, "");
    });
  }

  function showStatus(form, kind, message) {
    var status = form.querySelector(".form-status");
    status.className = "form-status " + kind;
    status.textContent = message;
    status.hidden = false;
    status.focus();
  }

  function digitsOnly(value) {
    return value.replace(/\D/g, "");
  }

  function validPhone(value) {
    var trimmed = value.trim();
    if (trimmed.length < 7 || trimmed.length > 25) return false;
    if (!/^[0-9+\-().\s]+$/.test(trimmed)) return false;
    var count = digitsOnly(trimmed).length;
    return count >= 10 && count <= 15;
  }

  function validEmail(value) {
    var trimmed = value.trim();
    if (!trimmed) return true;
    if (trimmed.length > 254) return false;
    return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmed);
  }

  function consentWording(form) {
    var node = form.querySelector(".consent-copy");
    return node ? node.textContent.replace(/\s+/g, " ").trim() : "";
  }

  document.querySelectorAll("form[data-sms-signup]").forEach(function (form) {
    form.addEventListener("input", function (event) {
      if (event.target && event.target.name) setError(form, event.target.name, "");
    });

    form.addEventListener("submit", async function (event) {
      event.preventDefault();
      var status = form.querySelector(".form-status");
      status.hidden = true;
      var name = form.full_name.value.trim();
      var phone = form.phone.value.trim();
      var email = form.email.value.trim();
      var consent = form.sms_consent.checked;
      var ok = true;

      if (!name || name.length > 120) {
        setError(form, "full_name", "Enter your full name (up to 120 characters).");
        ok = false;
      } else {
        setError(form, "full_name", "");
      }

      if (!validPhone(phone)) {
        setError(form, "phone", "Enter a valid mobile number, including the area code.");
        ok = false;
      } else {
        setError(form, "phone", "");
      }

      if (!validEmail(email)) {
        setError(form, "email", "Enter a valid email address, or leave this blank.");
        ok = false;
      } else {
        setError(form, "email", "");
      }

      if (!consent) {
        setError(form, "sms_consent", "Check the box to consent to text messages before signing up.");
        ok = false;
      } else {
        setError(form, "sms_consent", "");
      }

      if (!ok) {
        var firstInvalid = form.querySelector("[aria-invalid='true']");
        if (firstInvalid) firstInvalid.focus();
        return;
      }

      var payload = {
        full_name: name,
        phone: phone,
        sms_consent: true,
        consent_text: consentWording(form),
        page_url: window.location.href,
        user_agent: (navigator.userAgent || "").slice(0, 500)
      };
      if (email) payload.email = email;

      var button = form.querySelector('button[type="submit"]');
      var previousLabel = button.textContent;
      button.disabled = true;
      button.textContent = "Sending…";

      try {
        var response = await fetch(ENDPOINT, {
          method: "POST",
          headers: {
            apikey: API_KEY,
            Authorization: "Bearer " + API_KEY,
            "Content-Type": "application/json",
            Prefer: "return=minimal"
          },
          body: JSON.stringify(payload)
        });
        if (!response.ok) throw new Error("Request failed");
        form.reset();
        clearErrors(form);
        showStatus(
          form,
          "success",
          "You’re signed up. Milton Station will text this number with package arrival notices, pickup reminders, and storage-fee notices. Reply STOP to opt out at any time."
        );
      } catch (err) {
        showStatus(
          form,
          "error",
          "We couldn’t save your sign-up. Please try again in a moment, or call (541) 809-1630."
        );
      } finally {
        button.disabled = false;
        button.textContent = previousLabel;
      }
    });
  });
})();

(() => {
  const CONFIG = window.LSPD_CONFIG;
  const form = document.querySelector("#status-form");
  const codeInput = document.querySelector("#tracking-code-input");
  const codeError = document.querySelector("#tracking-code-error");
  const errorMessage = document.querySelector("#status-error");
  const backendNotice = document.querySelector("#status-backend-notice");
  const submitButton = document.querySelector("#check-status-button");
  const resultPanel = document.querySelector("#status-result");
  const resultCode = document.querySelector("#result-code");
  const resultDate = document.querySelector("#result-date");
  const resultStatus = document.querySelector("#result-status");
  const resultMessage = document.querySelector("#result-message");
  let applicationResult = null;
  let isChecking = false;

  function text(key) {
    const language = document.documentElement.lang;
    return window.LSPD_TRANSLATIONS[language]?.[key]
      ?? window.LSPD_TRANSLATIONS.en[key]
      ?? key;
  }

  function serviceConfigured() {
    if (!CONFIG.supabaseUrl || !CONFIG.supabaseAnonKey) return false;
    try {
      const endpoint = new URL(CONFIG.supabaseUrl);
      return endpoint.protocol === "https:" && endpoint.hostname.endsWith(".supabase.co");
    } catch {
      return false;
    }
  }

  function renderResult() {
    if (!applicationResult) return;
    const { trackingCode, submittedAt, status, generalMessage } = applicationResult;
    resultCode.textContent = trackingCode;
    const date = new Date(submittedAt);
    resultDate.textContent = Number.isNaN(date.getTime())
      ? submittedAt
      : new Intl.DateTimeFormat(document.documentElement.lang === "tr" ? "tr-TR" : "en-US", {
        dateStyle: "long",
        timeStyle: "short",
        timeZone: "UTC"
      }).format(date);

    const statusKeys = {
      PENDING: "statusPending",
      UNDER_REVIEW: "statusUnderReview",
      ACCEPTED: "statusAccepted",
      REJECTED: "statusRejected"
    };
    resultStatus.textContent = text(statusKeys[status] ?? "statusPending");
    resultStatus.className = `status-badge status-${status.toLowerCase()}`;
    resultMessage.textContent = generalMessage || text("statusNoMessage");
    resultPanel.hidden = false;
  }

  function showError(key) {
    errorMessage.textContent = text(key);
    errorMessage.dataset.errorKey = key;
    errorMessage.hidden = false;
    resultPanel.hidden = true;
  }

  function validateCode() {
    const value = codeInput.value.trim().toUpperCase();
    codeInput.value = value;
    if (!value) {
      codeError.textContent = text("statusErrorEmpty");
      codeInput.setAttribute("aria-invalid", "true");
      return false;
    }
    if (!/^LSPD-\d{4}-[A-HJ-NP-Z2-9]{6}$/.test(value)) {
      codeError.textContent = text("statusErrorFormat");
      codeInput.setAttribute("aria-invalid", "true");
      return false;
    }
    codeError.textContent = "";
    codeInput.removeAttribute("aria-invalid");
    return true;
  }

  async function checkStatus(event) {
    event.preventDefault();
    if (isChecking) return;
    if (!validateCode()) {
      codeInput.focus();
      return;
    }
    if (!serviceConfigured()) {
      showError("statusBackendSetup");
      return;
    }

    isChecking = true;
    submitButton.disabled = true;
    errorMessage.hidden = true;
    resultPanel.hidden = true;
    let response;
    try {
      response = await fetch(
        `${CONFIG.supabaseUrl.replace(/\/+$/, "")}/functions/v1/${CONFIG.checkApplicationStatusFunction}`,
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            apikey: CONFIG.supabaseAnonKey
          },
          body: JSON.stringify({ trackingCode: codeInput.value })
        }
      );
    } catch {
      showError("statusLookupFailed");
      isChecking = false;
      submitButton.disabled = false;
      return;
    }

    let result;
    try {
      result = await response.json();
    } catch {
      result = null;
    }

    if (response.status === 404 && result?.error === "not_found") {
      showError("statusNotFound");
    } else if (response.status === 429) {
      showError("statusRateLimited");
    } else if ([401, 403, 404].includes(response.status)) {
      showError("statusBackendSetup");
    } else if (!response.ok || !result?.application
      || !["PENDING", "UNDER_REVIEW", "ACCEPTED", "REJECTED"].includes(result.application.status)) {
      showError("statusLookupFailed");
    } else {
      applicationResult = result.application;
      renderResult();
    }

    isChecking = false;
    submitButton.disabled = false;
  }

  form.addEventListener("submit", checkStatus);
  codeInput.addEventListener("input", () => {
    codeInput.removeAttribute("aria-invalid");
    codeError.textContent = "";
    errorMessage.hidden = true;
    resultPanel.hidden = true;
  });
  window.addEventListener("lspd:languagechange", (event) => {
    if (errorMessage.dataset.errorKey) {
      errorMessage.textContent = text(errorMessage.dataset.errorKey);
    }
    if (codeInput.getAttribute("aria-invalid") === "true") validateCode();
    if (applicationResult) renderResult();
    document.documentElement.lang = event.detail.language;
  });

  backendNotice.hidden = serviceConfigured();
  submitButton.disabled = !serviceConfigured();
})();

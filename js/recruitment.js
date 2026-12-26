(() => {
  const CONFIG = window.LSPD_CONFIG;
  const form = document.querySelector("#application-form");
  const steps = [...form.querySelectorAll(".form-step")];
  const progressItems = [...form.querySelectorAll("[data-progress-step]")];
  const stepCount = document.querySelector("#step-count");
  const stepError = document.querySelector("#step-error");
  const submitError = document.querySelector("#submit-error");
  const nextButton = document.querySelector("#next-step");
  const previousButton = document.querySelector("#previous-step");
  const submitButton = document.querySelector("#submit-application");
  const backendNotice = document.querySelector("#backend-notice");
  const draftWarning = document.querySelector("#draft-warning");
  const successPanel = document.querySelector("#submission-success");
  const DRAFT_KEY = "lspd.application.draft.v1";
  const TOKEN_KEY = "lspd.application.submission-token.v1";
  const fieldGroups = [
    {
      title: "reviewGroupPersonal",
      fields: [
        ["characterName", "fieldCharacterName"],
        ["discordUsername", "fieldDiscordUsername"],
        ["discordUserId", "fieldDiscordId"],
        ["characterAge", "fieldCharacterAge"],
        ["timezone", "fieldTimezone"],
        ["previousCharacterNames", "fieldPreviousNames"]
      ]
    },
    {
      title: "reviewGroupExperience",
      fields: [
        ["roleplayExperience", "fieldRoleplayExperience"],
        ["lawEnforcementExperience", "fieldLawExperience"],
        ["previousDepartments", "fieldPreviousDepartments"],
        ["reasonForLeaving", "fieldLeavingReason"],
        ["availability", "fieldAvailability"],
        ["preferredActivityHours", "fieldActivityHours"]
      ]
    },
    {
      title: "reviewGroupStatements",
      fields: [
        ["motivation", "fieldMotivation"],
        ["personalStatement", "fieldPersonalStatement"],
        ["professionalism", "fieldProfessionalism"],
        ["departmentContribution", "fieldContribution"],
        ["longTermGoals", "fieldGoals"]
      ]
    },
    {
      title: "reviewGroupSituations",
      fields: [
        ["situation1", "reviewSituationOne"],
        ["situation2", "reviewSituationTwo"],
        ["situation3", "reviewSituationThree"],
        ["situation4", "reviewSituationFour"],
        ["situation5", "reviewSituationFive"]
      ]
    }
  ];
  let currentStep = 0;
  let isSubmitting = false;
  let draftStorageAvailable = true;
  let submissionToken = "";

  function text(key) {
    const language = document.documentElement.lang;
    return window.LSPD_TRANSLATIONS[language]?.[key]
      ?? window.LSPD_TRANSLATIONS.en[key]
      ?? key;
  }

  function createSubmissionToken() {
    const bytes = new Uint8Array(16);
    crypto.getRandomValues(bytes);
    bytes[6] = (bytes[6] & 0x0f) | 0x40;
    bytes[8] = (bytes[8] & 0x3f) | 0x80;
    const hex = [...bytes].map((byte) => byte.toString(16).padStart(2, "0")).join("");
    return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
  }

  function getSubmissionToken() {
    if (submissionToken) return submissionToken;
    try {
      submissionToken = sessionStorage.getItem(TOKEN_KEY) || createSubmissionToken();
      sessionStorage.setItem(TOKEN_KEY, submissionToken);
    } catch {
      draftStorageAvailable = false;
      draftWarning.hidden = false;
      submissionToken = createSubmissionToken();
    }
    return submissionToken;
  }

  function showError(element, key) {
    element.textContent = text(key);
    element.dataset.errorKey = key;
    element.hidden = false;
  }

  function translateDynamicText() {
    if (stepError.dataset.errorKey) {
      stepError.textContent = text(stepError.dataset.errorKey);
    }
    if (submitError.dataset.errorKey) {
      submitError.textContent = text(submitError.dataset.errorKey);
    }
    form.querySelectorAll(".field-error[data-error-key]").forEach((error) => {
      error.textContent = text(error.dataset.errorKey);
    });
    stepCount.textContent = text("stepCount")
      .replace("{current}", String(currentStep + 1))
      .replace("{total}", String(steps.length));
    updateReview();
  }

  function updateStep(index) {
    currentStep = Math.max(0, Math.min(index, steps.length - 1));
    steps.forEach((step, stepIndex) => {
      const active = stepIndex === currentStep;
      step.hidden = !active;
      step.disabled = !active;
    });
    progressItems.forEach((item, stepIndex) => {
      if (stepIndex === currentStep) item.setAttribute("aria-current", "step");
      else item.removeAttribute("aria-current");
      item.classList.toggle("is-complete", stepIndex < currentStep);
    });
    previousButton.hidden = currentStep === 0;
    nextButton.hidden = currentStep === steps.length - 1;
    submitButton.hidden = currentStep !== steps.length - 1;
    submitButton.disabled = isSubmitting;
    document.querySelector("#clear-draft").disabled = isSubmitting;
    stepError.hidden = true;
    delete stepError.dataset.errorKey;
    stepCount.textContent = text("stepCount")
      .replace("{current}", String(currentStep + 1))
      .replace("{total}", String(steps.length));
    if (currentStep === steps.length - 1) updateReview();
  }

  function getField(name) {
    return form.elements.namedItem(name);
  }

  function fieldValue(name) {
    const field = getField(name);
    return field?.type === "checkbox" ? field.checked : field?.value.trim() ?? "";
  }

  function saveDraft() {
    if (!draftStorageAvailable) return;
    const values = {};
    [...form.elements].forEach((field) => {
      if (!field.name || field.name === "website") return;
      values[field.name] = field.type === "checkbox" ? field.checked : field.value;
    });
    try {
      sessionStorage.setItem(DRAFT_KEY, JSON.stringify({ values, currentStep }));
    } catch {
      draftStorageAvailable = false;
      draftWarning.hidden = false;
    }
  }

  function restoreDraft() {
    try {
      const savedDraft = sessionStorage.getItem(DRAFT_KEY);
      if (!savedDraft) return;
      const draft = JSON.parse(savedDraft);
      Object.entries(draft.values ?? {}).forEach(([name, value]) => {
        const field = getField(name);
        if (!field) return;
        if (field.type === "checkbox") field.checked = value === true;
        else if (typeof value === "string") field.value = value;
      });
      currentStep = Number.isInteger(draft.currentStep)
        ? Math.max(0, Math.min(draft.currentStep, steps.length - 1))
        : 0;
    } catch {
      try {
        sessionStorage.removeItem(DRAFT_KEY);
      } catch {
        draftStorageAvailable = false;
      }
      draftWarning.hidden = false;
    }
  }

  function validateStep(step) {
    let firstInvalid = null;
    let hasErrors = false;
    step.querySelectorAll(".field-error").forEach((error) => {
      error.textContent = "";
      delete error.dataset.errorKey;
    });

    step.querySelectorAll("input[required], textarea[required], select[required]").forEach((field) => {
      let errorKey = "";
      if (field.type === "checkbox" && !field.checked) {
        errorKey = "validationConsent";
      } else if (field.type !== "checkbox" && !field.value.trim()) {
        errorKey = "validationRequired";
      } else if (field.type !== "checkbox" && field.type !== "number" && field.value.trim().length < 2) {
        errorKey = "validationMinLength";
      } else if (field.name === "discordUserId" && !/^\d{17,20}$/.test(field.value.trim())) {
        errorKey = "validationDiscordId";
      } else if (field.name === "characterAge"
        && (!Number.isInteger(Number(field.value)) || Number(field.value) < 1 || Number(field.value) > 99)) {
        errorKey = "validationAge";
      } else if (field.pattern && !new RegExp(`^(?:${field.pattern})$`).test(field.value.trim())) {
        errorKey = field.name === "discordUserId" ? "validationDiscordId" : "validationRequired";
      }

      field.setAttribute("aria-invalid", String(Boolean(errorKey)));
      if (!errorKey) return;
      hasErrors = true;
      firstInvalid ??= field;
      const error = step.querySelector(`[data-error-for="${field.name}"]`);
      if (error) {
        error.dataset.errorKey = errorKey;
        error.textContent = text(errorKey);
      }
    });

    if (hasErrors) {
      showError(stepError, currentStep === steps.length - 1
        ? "validationConsent"
        : "validationRequired");
      firstInvalid?.focus();
      return false;
    }
    stepError.hidden = true;
    delete stepError.dataset.errorKey;
    return true;
  }

  function updateReview() {
    const review = document.querySelector("#application-review");
    if (!review) return;
    review.replaceChildren();
    fieldGroups.forEach((group) => {
      const section = document.createElement("section");
      section.className = "review-group";
      const heading = document.createElement("h4");
      heading.textContent = text(group.title);
      const list = document.createElement("dl");
      group.fields.forEach(([name, labelKey]) => {
        const label = document.createElement("dt");
        label.textContent = text(labelKey).replace(/\s*\*$/, "");
        const value = document.createElement("dd");
        value.textContent = fieldValue(name) || text("reviewEmpty");
        list.append(label, value);
      });
      section.append(heading, list);
      review.append(section);
    });
  }

  function applicationPayload() {
    return {
      submissionToken: getSubmissionToken(),
      honeypot: fieldValue("website"),
      application: {
        characterName: fieldValue("characterName"),
        discordUsername: fieldValue("discordUsername"),
        discordUserId: fieldValue("discordUserId"),
        characterAge: Number(fieldValue("characterAge")),
        timezone: fieldValue("timezone"),
        previousCharacterNames: fieldValue("previousCharacterNames"),
        roleplayExperience: fieldValue("roleplayExperience"),
        lawEnforcementExperience: fieldValue("lawEnforcementExperience"),
        previousDepartments: fieldValue("previousDepartments"),
        reasonForLeaving: fieldValue("reasonForLeaving"),
        availability: fieldValue("availability"),
        preferredActivityHours: fieldValue("preferredActivityHours"),
        motivation: fieldValue("motivation"),
        personalStatement: fieldValue("personalStatement"),
        professionalism: fieldValue("professionalism"),
        departmentContribution: fieldValue("departmentContribution"),
        longTermGoals: fieldValue("longTermGoals"),
        situationalAnswers: {
          civilianInteraction: fieldValue("situation1"),
          policyViolation: fieldValue("situation2"),
          supervisorCommunication: fieldValue("situation3"),
          radioCommunication: fieldValue("situation4"),
          professionalismUnderPressure: fieldValue("situation5")
        },
        accuracyConfirmed: fieldValue("confirmAccuracy"),
        termsAccepted: fieldValue("acceptTerms")
      }
    };
  }

  function serviceConfigured() {
    const { supabaseUrl, supabaseAnonKey } = CONFIG;
    if (!supabaseUrl || !supabaseAnonKey) return false;
    try {
      const endpoint = new URL(supabaseUrl);
      return endpoint.protocol === "https:" && endpoint.hostname.endsWith(".supabase.co");
    } catch {
      return false;
    }
  }

  function showSubmissionError(key) {
    submitError.dataset.errorKey = key;
    submitError.textContent = text(key);
    submitError.hidden = false;
  }

  function clearSavedDraft() {
    try {
      sessionStorage.removeItem(DRAFT_KEY);
      sessionStorage.removeItem(TOKEN_KEY);
    } catch {
      draftStorageAvailable = false;
      draftWarning.hidden = false;
    }
  }

  async function submitApplication(event) {
    event.preventDefault();
    if (isSubmitting) return;
    if (!validateStep(steps[currentStep])) return;
    if (currentStep !== steps.length - 1) {
      saveDraft();
      updateStep(currentStep + 1);
      return;
    }
    if (!serviceConfigured()) {
      showSubmissionError("backendNotConfigured");
      return;
    }

    isSubmitting = true;
    submitButton.disabled = true;
    previousButton.disabled = true;
    steps[currentStep].disabled = true;
    document.querySelector("#clear-draft").disabled = true;
    submitError.textContent = text("submissionPending");
    submitError.dataset.errorKey = "submissionPending";
    submitError.hidden = false;

    let response;
    try {
      response = await fetch(
        `${CONFIG.supabaseUrl.replace(/\/+$/, "")}/functions/v1/${CONFIG.submitApplicationFunction}`,
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            apikey: CONFIG.supabaseAnonKey
          },
          body: JSON.stringify(applicationPayload())
        }
      );
    } catch {
      showSubmissionError("submissionFailed");
      isSubmitting = false;
      submitButton.disabled = false;
      previousButton.disabled = false;
      steps[currentStep].disabled = false;
      document.querySelector("#clear-draft").disabled = false;
      return;
    }

    let result;
    try {
      result = await response.json();
    } catch {
      result = null;
    }

    if (!response.ok) {
      const errorKey = response.status === 429
        ? "submissionRateLimited"
        : [401, 403, 404].includes(response.status)
          ? "backendNotConfigured"
          : "submissionFailed";
      showSubmissionError(errorKey);
      isSubmitting = false;
      submitButton.disabled = false;
      previousButton.disabled = false;
      steps[currentStep].disabled = false;
      document.querySelector("#clear-draft").disabled = false;
      return;
    }
    if (!result || !/^LSPD-\d{4}-[A-HJ-NP-Z2-9]{6}$/.test(result.trackingCode ?? "")) {
      showSubmissionError("invalidServerResponse");
      isSubmitting = false;
      submitButton.disabled = false;
      previousButton.disabled = false;
      steps[currentStep].disabled = false;
      document.querySelector("#clear-draft").disabled = false;
      return;
    }

    clearSavedDraft();
    form.hidden = true;
    document.querySelector(".draft-notice").hidden = true;
    draftWarning.hidden = true;
    document.querySelector("#tracking-code").textContent = result.trackingCode;
    successPanel.hidden = false;
    successPanel.scrollIntoView({ behavior: "smooth", block: "center" });
    isSubmitting = false;
  }

  nextButton.addEventListener("click", () => {
    if (!validateStep(steps[currentStep])) return;
    saveDraft();
    updateStep(currentStep + 1);
  });
  previousButton.addEventListener("click", () => {
    saveDraft();
    updateStep(currentStep - 1);
  });
  form.addEventListener("input", (event) => {
    const field = event.target;
    if (field.matches("input, textarea, select")) {
      field.removeAttribute("aria-invalid");
      const error = form.querySelector(`[data-error-for="${field.name}"]`);
      if (error) {
        error.textContent = "";
        delete error.dataset.errorKey;
      }
      stepError.hidden = true;
      submitError.hidden = true;
      saveDraft();
    }
  });
  form.addEventListener("change", saveDraft);
  form.addEventListener("submit", submitApplication);
  document.querySelector("#clear-draft").addEventListener("click", () => {
    clearSavedDraft();
    form.reset();
    submissionToken = "";
    getSubmissionToken();
    submitError.hidden = true;
    form.querySelectorAll("[aria-invalid='true']").forEach((field) => field.removeAttribute("aria-invalid"));
    form.querySelectorAll(".field-error").forEach((error) => {
      error.textContent = "";
      delete error.dataset.errorKey;
    });
    updateStep(0);
    saveDraft();
  });
  document.querySelector("#copy-code").addEventListener("click", async () => {
    const code = document.querySelector("#tracking-code").textContent;
    try {
      await navigator.clipboard.writeText(code);
      window.LSPD_SHOW_TOAST(text("copySuccess"));
    } catch {
      window.LSPD_SHOW_TOAST(text("copyFailure"));
    }
  });
  window.addEventListener("lspd:languagechange", translateDynamicText);

  restoreDraft();
  getSubmissionToken();
  backendNotice.hidden = serviceConfigured();
  updateStep(currentStep);
  if (!draftStorageAvailable) draftWarning.hidden = false;
  if (window.LSPD_APPLY_LANGUAGE) window.LSPD_APPLY_LANGUAGE(document.documentElement.lang || "en");
})();

(() => {
  "use strict";

  const CONFIG = window.LSPD_CONFIG;
  const TRANSLATIONS = window.LSPD_TRANSLATIONS;
  const root = document.querySelector("#portal-root");
  const page = root?.dataset.page;
  const siteBase = new URL("../../", window.location.href).href;
  const loginUrl = `${siteBase}personnel/login/`;
  const dashboardUrl = `${siteBase}personnel/dashboard/`;
  const sessionKey = "lspd.personnel.session";
  const rememberedSessionKey = "lspd.personnel.remembered-session";
  const roleKeys = {
    officer: "portalOfficer",
    senior_officer: "portalSeniorOfficer",
    sergeant: "portalSergeant",
    lieutenant: "portalLieutenant",
    captain: "portalCaptain",
    command_staff: "portalCommandStaff",
    administrator: "portalAdministrator"
  };
  const roleValues = Object.keys(roleKeys);
  const pageLinks = [
    ["dashboard", "portalDashboard", "dashboard"],
    ["profile", "portalProfile", "profile"],
    ["announcements", "portalAnnouncements", "announcements"],
    ["training", "portalTraining", "training"],
    ["attendance", "portalAttendance", "attendance"],
    ["reports", "portalReports", "reports"],
    ["career", "portalCareer", "career"],
    ["awards", "portalAwards", "awards"],
    ["documents", "portalDocuments", "documents"],
    ["notifications", "portalNotifications", "notifications"]
  ];
  const moduleInfo = {
    dashboard: ["portalDashboard", "portalWelcome"],
    profile: ["portalProfile", "portalProfileOverview"],
    announcements: ["portalAnnouncements", "portalAnnouncement"],
    training: ["portalTraining", "portalTrainingWidget"],
    attendance: ["portalAttendance", "portalAttendanceWidget"],
    reports: ["portalReports", "portalReportsWidget"],
    career: ["portalCareer", "portalCareerWidget"],
    awards: ["portalAwards", "portalAwardsWidget"],
    documents: ["portalDocuments", "portalDocumentsWidget"],
    notifications: ["portalNotifications", "portalNotificationsWidget"],
    admin: ["portalManagement", "portalManagement"]
  };
  const recordTables = {
    announcements: ["personnel_announcements", "published=eq.true&order=published_at.desc"],
    training: ["personnel_training_records", "order=created_at.desc"],
    attendance: ["personnel_attendance", "order=started_at.desc"],
    reports: ["personnel_reports", "order=created_at.desc"],
    career: ["personnel_promotions", "order=effective_at.desc"],
    awards: ["personnel_awards", "order=awarded_at.desc"],
    documents: ["personnel_documents", "order=created_at.desc"],
    notifications: ["personnel_notifications", "order=created_at.desc"]
  };
  const state = {
    session: null,
    profile: null,
    viewProfile: null,
    adminRole: null,
    divisions: [],
    records: {},
    auditLogs: [],
    loginMode: "login",
    adminProfiles: [],
    reviewProfiles: [],
    adminFilters: { search: "", role: "", division: "" }
  };

  function t(key) {
    const language = document.documentElement.lang;
    return TRANSLATIONS[language]?.[key] ?? TRANSLATIONS.en[key] ?? key;
  }

  function escapeHtml(value) {
    return String(value ?? "").replace(/[&<>"']/g, (character) => ({
      "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
    })[character]);
  }

  function configured() {
    if (!CONFIG.supabaseUrl || !CONFIG.supabaseAnonKey) return false;
    try {
      const endpoint = new URL(CONFIG.supabaseUrl);
      return endpoint.protocol === "https:" && endpoint.hostname.endsWith(".supabase.co");
    } catch {
      return false;
    }
  }

  function authEndpoint(path) {
    return `${CONFIG.supabaseUrl.replace(/\/+$/, "")}/auth/v1/${path}`;
  }

  function restEndpoint(path) {
    return `${CONFIG.supabaseUrl.replace(/\/+$/, "")}/rest/v1/${path}`;
  }

  function storageEndpoint(path) {
    return `${CONFIG.supabaseUrl.replace(/\/+$/, "")}/storage/v1/${path}`;
  }

  function selectedStorage(remember) {
    return remember ? window.localStorage : window.sessionStorage;
  }

  function saveSession(session, remember = true) {
    const expiresIn = Number(session.expires_in ?? 3600);
    const saved = {
      access_token: session.access_token,
      refresh_token: session.refresh_token,
      token_type: session.token_type ?? "bearer",
      expires_at: session.expires_at ?? Math.floor(Date.now() / 1000) + expiresIn,
      user: session.user
    };
    clearSession();
    const storage = selectedStorage(remember);
    storage.setItem(remember ? rememberedSessionKey : sessionKey, JSON.stringify(saved));
    state.session = saved;
  }

  function readSession() {
    if (state.session) return state.session;
    for (const storage of [window.localStorage, window.sessionStorage]) {
      try {
        const raw = storage.getItem(rememberedSessionKey) ?? storage.getItem(sessionKey);
        if (!raw) continue;
        const parsed = JSON.parse(raw);
        if (typeof parsed.access_token === "string" && typeof parsed.refresh_token === "string") {
          state.session = parsed;
          return parsed;
        }
      } catch (error) {
        console.warn("The personnel session could not be restored.", error);
        clearSession();
      }
    }
    return null;
  }

  function clearSession() {
    try {
      window.localStorage.removeItem(rememberedSessionKey);
      window.sessionStorage.removeItem(sessionKey);
    } catch (error) {
      console.warn("The personnel session could not be cleared.", error);
    }
    state.session = null;
  }

  async function responseJson(response) {
    try {
      return await response.json();
    } catch {
      return null;
    }
  }

  async function authRequest(path, body, accessToken) {
    const response = await fetch(authEndpoint(path), {
      method: "POST",
      headers: {
        apikey: CONFIG.supabaseAnonKey,
        "Content-Type": "application/json",
        ...(accessToken ? { Authorization: `Bearer ${accessToken}` } : {})
      },
      body: JSON.stringify(body)
    });
    const result = await responseJson(response);
    if (!response.ok) {
      const error = new Error(result?.error_code ?? result?.msg ?? result?.message ?? "auth_error");
      error.status = response.status;
      error.code = result?.error_code ?? result?.code ?? result?.error;
      throw error;
    }
    return result;
  }

  async function refreshSession() {
    const session = readSession();
    if (!session?.refresh_token) return null;
    try {
      const updated = await authRequest("token?grant_type=refresh_token", {
        refresh_token: session.refresh_token
      });
      saveSession(updated, window.localStorage.getItem(rememberedSessionKey) !== null);
      return state.session;
    } catch (error) {
      clearSession();
      throw error;
    }
  }

  async function validSession() {
    let session = readSession();
    if (!session) return null;
    if (Number(session.expires_at) <= Math.floor(Date.now() / 1000) + 60) {
      session = await refreshSession();
    }
    return session;
  }

  async function api(path, options = {}) {
    if (!configured()) throw new Error("not_configured");
    let session = await validSession();
    if (!session) throw new Error("unauthorized");

    const makeRequest = (current) => fetch(restEndpoint(path), {
      method: options.method ?? "GET",
      headers: {
        apikey: CONFIG.supabaseAnonKey,
        Authorization: `Bearer ${current.access_token}`,
        ...(options.body === undefined ? {} : { "Content-Type": "application/json" }),
        ...(options.prefer ? { Prefer: options.prefer } : {})
      },
      ...(options.body === undefined ? {} : { body: JSON.stringify(options.body) })
    });

    let response = await makeRequest(session);
    if (response.status === 401) {
      session = await refreshSession();
      if (!session) throw new Error("session_expired");
      response = await makeRequest(session);
    }
    const result = response.status === 204 ? null : await responseJson(response);
    if (!response.ok) {
      const error = new Error(result?.message ?? "api_error");
      error.status = response.status;
      error.code = result?.code;
      throw error;
    }
    return result;
  }

  async function queryRows(table, query) {
    const rows = await api(`${table}?${query}`);
    if (!Array.isArray(rows)) throw new Error("invalid_response");
    return rows;
  }

  async function managementRequest(body) {
    const session = await validSession();
    if (!session) throw new Error("session_expired");
    const response = await fetch(
      `${CONFIG.supabaseUrl.replace(/\/+$/, "")}/functions/v1/${CONFIG.managePersonnelFunction}`,
      {
        method: "POST",
        headers: {
          apikey: CONFIG.supabaseAnonKey,
          Authorization: `Bearer ${session.access_token}`,
          "Content-Type": "application/json"
        },
        body: JSON.stringify(body)
      }
    );
    const result = await responseJson(response);
    if (!response.ok) {
      const error = new Error(result?.error ?? "management_error");
      error.status = response.status;
      error.code = result?.error;
      throw error;
    }
    return result;
  }

  async function getOwnProfile() {
    const session = await validSession();
    if (!session?.user?.id) throw new Error("unauthorized");
    const rows = await queryRows(
      "personnel_profiles",
      `select=user_id,character_name,discord_username,discord_user_id,badge_number,rank,role,division_id,email,active,photo_url,appointed_at,created_at,personnel_divisions(name)&user_id=eq.${encodeURIComponent(session.user.id)}&limit=1`
    );
    if (!rows[0]) throw new Error("unauthorized");
    if (!rows[0].active) throw new Error("account_inactive");
    return rows[0];
  }

  async function getAdminRole(userId) {
    const rows = await queryRows(
      "admin_authorizations",
      `select=role&user_id=eq.${encodeURIComponent(userId)}&limit=1`
    );
    if (["admin", "super_admin"].includes(rows[0]?.role)) return rows[0].role;
    return ["sergeant", "lieutenant", "captain", "command_staff"].includes(state.profile?.role)
      ? "supervisor"
      : null;
  }

  function formatDate(value, withTime = false) {
    if (!value) return "—";
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return escapeHtml(value);
    const locale = document.documentElement.lang === "tr" ? "tr-TR" : "en-US";
    return new Intl.DateTimeFormat(locale, withTime
      ? { dateStyle: "medium", timeStyle: "short" }
      : { dateStyle: "long" }).format(date);
  }

  function statusKey(value) {
    const normalized = String(value ?? "").toLowerCase();
    if (normalized === "completed" || normalized === "active") return "portalActive";
    if (normalized === "inactive") return "portalInactive";
    return null;
  }

  function roleLabel(role) {
    return t(roleKeys[role] ?? "portalOfficer");
  }

  function errorKey(error) {
    if (error?.code === "invalid_login_credentials" || error?.code === "invalid_credentials") {
      return "portalInvalidCredentials";
    }
    if (error?.code === "user_banned" || error?.code === "account_inactive") return "portalAccountInactive";
    if (error?.message === "not_configured") return "portalAuthNotConfigured";
    if (error?.message === "unauthorized") return "portalUnauthorized";
    if (error?.message === "session_expired" || error?.status === 401) return "portalSessionExpired";
    if (error?.status === 403) return "portalAccessDenied";
    if (error?.status === 409 || error?.code === "account_conflict") return "portalConflict";
    if (error?.status === 429 || error?.code === "rate_limited") return "portalRateLimited";
    if (error?.code === "invitation_failed") return "portalInvitationFailed";
    if (error?.code === "audit_failed") return "portalAuditFailed";
    if (error?.code === "invalid_request" || error?.code === "invalid_application") return "portalFormRequired";
    return "portalServiceError";
  }

  function messageElement(id = "personnel-alert") {
    return document.getElementById(id);
  }

  function showMessage(key, success = false, id = "personnel-alert") {
    const target = messageElement(id);
    if (!target) return;
    target.textContent = t(key);
    target.classList.toggle("success", success);
    target.hidden = false;
  }

  function clearMessage(id = "personnel-alert") {
    const target = messageElement(id);
    if (target) {
      target.hidden = true;
      target.textContent = "";
    }
  }

  function showToast(key) {
    window.LSPD_SHOW_TOAST?.(t(key));
  }

  function renderLanguageControl() {
    return `<label><span class="sr-only" data-i18n="languageLabel">Website language</span>
      <select class="language-select" data-i18n-aria="languageLabel" aria-label="${escapeHtml(t("languageLabel"))}">
        <option value="en">English</option><option value="tr">Türkçe</option>
      </select></label>`;
  }

  function logoMarkup() {
    return `<a class="personnel-brand" href="${escapeHtml(siteBase)}">
      <img src="${escapeHtml(`${siteBase}logo.png`)}" alt="" aria-hidden="true">
      <span class="personnel-brand-copy"><strong>LOS SANTOS POLICE DEPARTMENT</strong>
      <small data-i18n="portalWelcome">${escapeHtml(t("portalWelcome"))}</small></span>
    </a>`;
  }

  function renderLogin() {
    root.className = "personnel-login";
    const isSetup = state.loginMode === "setup";
    const isReset = state.loginMode === "reset";
    const inner = isSetup
      ? `<p class="personnel-eyebrow">LSPD · PERSONNEL</p>
        <h1 data-i18n="portalSetPassword">${escapeHtml(t("portalSetPassword"))}</h1>
        <p data-i18n="portalLoginIntro">${escapeHtml(t("portalLoginIntro"))}</p>
        <form class="personnel-form" id="setup-form" novalidate>
          <label class="personnel-field"><span data-i18n="portalNewPassword">${escapeHtml(t("portalNewPassword"))}</span>
            <input type="password" name="password" autocomplete="new-password" minlength="12" required></label>
          <label class="personnel-field"><span data-i18n="portalConfirmPassword">${escapeHtml(t("portalConfirmPassword"))}</span>
            <input type="password" name="confirmPassword" autocomplete="new-password" minlength="12" required></label>
          <p class="personnel-error" id="login-error" role="alert" hidden></p>
          <button class="personnel-button field-full" type="submit" data-i18n="portalSavePassword">${escapeHtml(t("portalSavePassword"))}</button>
        </form>`
      : isReset
        ? `<p class="personnel-eyebrow">LSPD · PERSONNEL</p>
          <h1 data-i18n="portalForgotPassword">${escapeHtml(t("portalForgotPassword"))}</h1>
          <p data-i18n="portalResetSent">${escapeHtml(t("portalResetSent"))}</p>
          <form class="personnel-form" id="forgot-form" novalidate>
            <label class="personnel-field"><span data-i18n="portalEmail">${escapeHtml(t("portalEmail"))}</span>
              <input type="email" name="email" autocomplete="email" required></label>
            <p class="personnel-error" id="login-error" role="alert" hidden></p>
            <button class="personnel-button field-full" type="submit" data-i18n="portalSendReset">${escapeHtml(t("portalSendReset"))}</button>
          </form>`
        : `<p class="personnel-eyebrow">LSPD · PERSONNEL</p>
          <h1 data-i18n="portalLoginHeading">${escapeHtml(t("portalLoginHeading"))}</h1>
          <p data-i18n="portalLoginIntro">${escapeHtml(t("portalLoginIntro"))}</p>
          <div class="personnel-alert" id="config-alert" role="status" ${configured() ? "hidden" : ""} data-i18n="portalAuthNotConfigured">${escapeHtml(t("portalAuthNotConfigured"))}</div>
          <div class="personnel-alert" id="invitation-alert" role="note" data-i18n="portalInvitationRequired">${escapeHtml(t("portalInvitationRequired"))}</div>
          <form class="personnel-form" id="login-form" novalidate>
            <label class="personnel-field"><span data-i18n="portalEmail">${escapeHtml(t("portalEmail"))}</span>
              <input type="email" name="email" autocomplete="username" required></label>
            <label class="personnel-field"><span data-i18n="portalPassword">${escapeHtml(t("portalPassword"))}</span>
              <span class="personnel-password-wrap">
                <input id="login-password" type="password" name="password" autocomplete="current-password" required>
                <button type="button" class="password-toggle" aria-controls="login-password" data-i18n="portalShowPassword">${escapeHtml(t("portalShowPassword"))}</button>
              </span></label>
            <label class="personnel-remember"><input type="checkbox" name="remember">
              <span data-i18n="portalRemember">${escapeHtml(t("portalRemember"))}</span></label>
            <p class="personnel-error field-full" id="login-error" role="alert" hidden></p>
            <button class="personnel-button field-full" type="submit" ${configured() ? "" : "disabled"}>
              <span data-i18n="portalSignIn">${escapeHtml(t("portalSignIn"))}</span>
            </button>
          </form>`;

    root.innerHTML = `<header class="personnel-login-header">
      ${logoMarkup()}${renderLanguageControl()}</header>
      <section class="personnel-login-body"><div class="personnel-login-card">
        ${inner}
        <div class="personnel-login-links">
          ${isSetup ? "" : isReset
            ? `<a href="#" id="back-to-login" data-i18n="portalBackToLogin">${escapeHtml(t("portalBackToLogin"))}</a>`
            : `<a href="#" id="forgot-password" data-i18n="portalForgotPassword">${escapeHtml(t("portalForgotPassword"))}</a>`}
          <a href="${escapeHtml(siteBase)}" data-i18n="navHome">${escapeHtml(t("navHome"))}</a>
        </div>
      </div></section>`;

    window.LSPD_APPLY_LANGUAGE?.(document.documentElement.lang);
    bindLanguageSelects();
    document.querySelector("#login-form")?.addEventListener("submit", signIn);
    document.querySelector("#forgot-form")?.addEventListener("submit", sendRecovery);
    document.querySelector("#setup-form")?.addEventListener("submit", setPassword);
    document.querySelector("#forgot-password")?.addEventListener("click", (event) => {
      event.preventDefault();
      state.loginMode = "reset";
      renderLogin();
    });
    document.querySelector("#back-to-login")?.addEventListener("click", (event) => {
      event.preventDefault();
      state.loginMode = "login";
      renderLogin();
    });
    document.querySelector(".password-toggle")?.addEventListener("click", (event) => {
      const input = document.querySelector("#login-password");
      const button = event.currentTarget;
      input.type = input.type === "password" ? "text" : "password";
      const key = input.type === "password" ? "portalShowPassword" : "portalHidePassword";
      button.dataset.i18n = key;
      button.textContent = t(key);
    });
  }

  function bindLanguageSelects() {
    document.querySelectorAll(".language-select").forEach((select) => {
      select.addEventListener("change", () => {
        window.LSPD_APPLY_LANGUAGE?.(select.value);
        if (page === "login") {
          const form = document.querySelector("#login-form, #forgot-form, #setup-form");
          const values = form ? Object.fromEntries(new FormData(form).entries()) : {};
          renderLogin();
          const restored = document.querySelector("#login-form, #forgot-form, #setup-form");
          if (restored) Object.entries(values).forEach(([key, value]) => {
            const field = restored.elements.namedItem(key);
            if (field && field.type !== "checkbox") field.value = value;
          });
        }
      });
    });
  }

  function showLoginError(key) {
    const error = document.querySelector("#login-error");
    if (!error) return;
    error.textContent = t(key);
    error.hidden = false;
  }

  async function signIn(event) {
    event.preventDefault();
    const form = event.currentTarget;
    const data = new FormData(form);
    const submit = form.querySelector('button[type="submit"]');
    const key = submit.querySelector("[data-i18n]");
    if (!configured()) {
      showLoginError("portalAuthNotConfigured");
      return;
    }
    if (!form.reportValidity()) return;
    submit.disabled = true;
    key.textContent = t("portalSigningIn");
    try {
      const result = await authRequest("token?grant_type=password", {
        email: String(data.get("email")).trim().toLowerCase(),
        password: String(data.get("password"))
      });
      saveSession(result, data.get("remember") === "on");
      if (result.user?.user_metadata?.password_setup_required === true) {
        state.loginMode = "setup";
        renderLogin();
        return;
      }
      state.profile = await getOwnProfile();
      window.location.assign(dashboardUrl);
    } catch (error) {
      if (error?.code === "user_banned") {
        showLoginError("portalAccountInactive");
      } else if (error?.message === "unauthorized") {
        clearSession();
        showLoginError("portalUnauthorized");
      } else {
        console.error("Personnel sign-in failed.", error?.status ?? error?.code ?? "unknown");
        showLoginError(errorKey(error));
      }
      submit.disabled = false;
      key.textContent = t("portalSignIn");
    }
  }

  async function sendRecovery(event) {
    event.preventDefault();
    const form = event.currentTarget;
    if (!form.reportValidity()) return;
    const email = String(new FormData(form).get("email")).trim().toLowerCase();
    const button = form.querySelector('button[type="submit"]');
    button.disabled = true;
    clearMessage("login-error");
    if (!configured()) {
      showLoginError("portalAuthNotConfigured");
      button.disabled = false;
      return;
    }
    try {
      const redirect = `${loginUrl}`;
      await authRequest(`recover?redirect_to=${encodeURIComponent(redirect)}`, { email });
      showMessage("portalResetSent", true, "login-error");
    } catch (error) {
      console.error("Personnel password recovery request failed.", error?.status ?? "unknown");
      showLoginError(errorKey(error));
    } finally {
      button.disabled = false;
    }
  }

  async function setPassword(event) {
    event.preventDefault();
    const form = event.currentTarget;
    const data = new FormData(form);
    const password = String(data.get("password"));
    const confirmation = String(data.get("confirmPassword"));
    if (password.length < 12) {
      showLoginError("portalPasswordShort");
      return;
    }
    if (password !== confirmation) {
      showLoginError("portalPasswordMismatch");
      return;
    }
    const submit = form.querySelector('button[type="submit"]');
    submit.disabled = true;
    try {
      const session = await validSession();
      if (!session) throw new Error("session_expired");
      const response = await fetch(authEndpoint("user"), {
        method: "PUT",
        headers: {
          apikey: CONFIG.supabaseAnonKey,
          Authorization: `Bearer ${session.access_token}`,
          "Content-Type": "application/json"
        },
        body: JSON.stringify({ password, data: { password_setup_required: false } })
      });
      if (!response.ok) throw new Error("password_update_failed");
      const user = await responseJson(response);
      saveSession({ ...session, user }, window.localStorage.getItem(rememberedSessionKey) !== null);
      state.profile = await getOwnProfile();
      showMessage("portalPasswordSaved", true, "login-error");
      window.setTimeout(() => window.location.assign(dashboardUrl), 900);
    } catch (error) {
      console.error("Personnel password setup failed.", error?.status ?? error?.message);
      showLoginError(errorKey(error));
      submit.disabled = false;
    }
  }

  async function restoreInvitationSession() {
    const fragment = new URLSearchParams(window.location.hash.replace(/^#/, ""));
    const accessToken = fragment.get("access_token");
    const refreshToken = fragment.get("refresh_token");
    const type = fragment.get("type");
    if (!accessToken || !refreshToken || !["invite", "recovery"].includes(type)) return false;
    const userResponse = await fetch(authEndpoint("user"), {
      headers: { apikey: CONFIG.supabaseAnonKey, Authorization: `Bearer ${accessToken}` }
    });
    if (!userResponse.ok) throw new Error("invalid_invitation");
    const user = await responseJson(userResponse);
    saveSession({
      access_token: accessToken,
      refresh_token: refreshToken,
      expires_in: Number(fragment.get("expires_in") ?? 3600),
      user
    }, true);
    state.loginMode = "setup";
    window.history.replaceState(null, "", window.location.pathname);
    return true;
  }

  async function signOut() {
    const session = readSession();
    if (session?.access_token && configured()) {
      try {
        await fetch(authEndpoint("logout?scope=local"), {
          method: "POST",
          headers: {
            apikey: CONFIG.supabaseAnonKey,
            Authorization: `Bearer ${session.access_token}`
          }
        });
      } catch (error) {
        console.warn("Remote personnel sign-out could not be confirmed.", error);
      }
    }
    clearSession();
    window.location.assign(loginUrl);
  }

  function shellMarkup() {
    const links = pageLinks.map(([name, key, route]) => `
      <a class="personnel-nav-link" href="${escapeHtml(`${siteBase}personnel/${route}/`)}"
        ${page === name ? 'aria-current="page"' : ""} data-i18n="${key}">${escapeHtml(t(key))}</a>`).join("");
    const adminLink = state.adminRole
      ? `<a class="personnel-nav-link" href="${escapeHtml(`${siteBase}personnel/admin/`)}"
        ${page === "admin" ? 'aria-current="page"' : ""} data-i18n="portalManagement">${escapeHtml(t("portalManagement"))}</a>`
      : "";
    const displayName = state.profile?.character_name ?? state.session?.user?.email ?? "";
    return `<div class="personnel-app">
      <header class="personnel-topbar">
        ${logoMarkup()}
        <div class="personnel-top-actions">
          ${renderLanguageControl()}
          <button class="personnel-button personnel-button-secondary" id="sign-out" type="button" data-i18n="portalSignOut">${escapeHtml(t("portalSignOut"))}</button>
        </div>
      </header>
      <div class="personnel-frame">
        <aside class="personnel-sidebar">
          <p class="personnel-sidebar-kicker" data-i18n="portalNavigation">${escapeHtml(t("portalNavigation"))}</p>
          <nav aria-label="${escapeHtml(t("portalNavigation"))}">${links}${adminLink}</nav>
          <div class="personnel-sidebar-user"><strong>${escapeHtml(displayName)}</strong>
            <span>${escapeHtml(state.session?.user?.email ?? "")}</span></div>
        </aside>
        <div class="personnel-content" id="personnel-content" aria-live="polite"></div>
      </div>
    </div>`;
  }

  function pageHeading(titleKey, descriptionKey) {
    return `<header class="personnel-page-heading">
      <div><p class="personnel-eyebrow">LSPD · PERSONNEL</p>
      <h1 data-i18n="${titleKey}">${escapeHtml(t(titleKey))}</h1>
      ${descriptionKey ? `<p data-i18n="${descriptionKey}">${escapeHtml(t(descriptionKey))}</p>` : ""}</div>
    </header>`;
  }

  function noRecords(messageKey = "portalNoRecords") {
    return `<p class="personnel-empty" data-i18n="${messageKey}">${escapeHtml(t(messageKey))}</p>`;
  }

  function initials(name) {
    return String(name ?? "").split(/\s+/).filter(Boolean).slice(0, 2)
      .map((part) => part[0]?.toUpperCase() ?? "").join("") || "L";
  }

  function profileSummary(profile = state.profile, showPhoto = true) {
    const photo = profile.photo_url && /^https:\/\//i.test(profile.photo_url)
      ? `<img class="personnel-photo" src="${escapeHtml(profile.photo_url)}" alt="${escapeHtml(profile.character_name)}" loading="lazy" referrerpolicy="no-referrer">`
      : `<div class="personnel-avatar" role="img" aria-label="${escapeHtml(t("portalPhotoFallback"))}">${escapeHtml(initials(profile.character_name))}</div>`;
    return `<section class="personnel-card">
      ${showPhoto ? `<div class="personnel-profile-summary">${photo}<div>` : ""}
      <p class="personnel-eyebrow" data-i18n="portalProfileOverview">${escapeHtml(t("portalProfileOverview"))}</p>
      <h2>${escapeHtml(profile.character_name)}</h2>
      <p>${escapeHtml(profile.rank)} · ${escapeHtml(profile.badge_number)}</p>
      <span class="personnel-status ${profile.active ? "" : "is-inactive"}" data-i18n="${profile.active ? "portalActive" : "portalInactive"}">${escapeHtml(t(profile.active ? "portalActive" : "portalInactive"))}</span>
      ${showPhoto ? "</div></div>" : ""}
      <dl class="personnel-details">
        <div><dt data-i18n="portalBadge">${escapeHtml(t("portalBadge"))}</dt><dd>${escapeHtml(profile.badge_number)}</dd></div>
        <div><dt data-i18n="portalRank">${escapeHtml(t("portalRank"))}</dt><dd>${escapeHtml(profile.rank)}</dd></div>
        <div><dt data-i18n="portalDivision">${escapeHtml(t("portalDivision"))}</dt><dd>${escapeHtml(profile.personnel_divisions?.name ?? "—")}</dd></div>
        <div><dt data-i18n="portalDiscord">${escapeHtml(t("portalDiscord"))}</dt><dd>${escapeHtml(profile.discord_username)}</dd></div>
        <div><dt data-i18n="portalAppointed">${escapeHtml(t("portalAppointed"))}</dt><dd>${formatDate(profile.appointed_at)}</dd></div>
        <div><dt data-i18n="portalAccountStatus">${escapeHtml(t("portalAccountStatus"))}</dt><dd>${escapeHtml(t(profile.active ? "portalActive" : "portalInactive"))}</dd></div>
      </dl>
    </section>`;
  }

  function renderDashboard() {
    const profile = profileSummary();
    const widgets = [
      ["announcements", "portalAnnouncement"],
      ["training", "portalTrainingWidget"],
      ["attendance", "portalAttendanceWidget"],
      ["reports", "portalReportsWidget"],
      ["career", "portalCareerWidget"],
      ["awards", "portalAwardsWidget"],
      ["documents", "portalDocumentsWidget"],
      ["notifications", "portalNotificationsWidget"]
    ].map(([module, labelKey]) => {
      const count = (state.records[module] ?? []).length;
      return `<a class="personnel-widget" href="${escapeHtml(`${siteBase}personnel/${module}/`)}">
        <h2 data-i18n="${labelKey}">${escapeHtml(t(labelKey))}</h2>
        <span class="widget-count">${count}</span>
        <small data-i18n="portalRecords">${escapeHtml(t("portalRecords"))}</small></a>`;
    }).join("");
    const announcements = state.records.announcements ?? [];
    return `${pageHeading("portalDashboard")}
      <div class="personnel-stack">${profile}
      <section><h2 class="personnel-eyebrow" data-i18n="portalQuickLinks">${escapeHtml(t("portalQuickLinks"))}</h2>
      <div class="personnel-dashboard-grid">${widgets}</div></section>
      <section class="personnel-card"><h2 data-i18n="portalAnnouncement">${escapeHtml(t("portalAnnouncement"))}</h2>
      ${announcements.length ? announcements.slice(0, 4).map((row) => recordMarkup(row, "announcement")).join("") : noRecords("portalNoAnnouncements")}
      </section></div>`;
  }

  function renderProfile() {
    const viewedProfile = state.viewProfile ?? state.profile;
    const training = state.records.training ?? [];
    const promotions = state.records.career ?? [];
    const awards = state.records.awards ?? [];
    return `${pageHeading("portalProfile")}
      <div class="personnel-stack">${profileSummary(viewedProfile)}
      ${viewedProfile.user_id === state.session.user.id ? `<section class="personnel-card">
        <h2 data-i18n="portalEditPhoto">${escapeHtml(t("portalEditPhoto"))}</h2>
        <form class="personnel-form" id="photo-form" novalidate>
          <label class="personnel-field field-full"><span data-i18n="portalEditPhoto">${escapeHtml(t("portalEditPhoto"))}</span>
            <input type="url" name="photoUrl" maxlength="2048" pattern="https://.*" value="${escapeHtml(state.profile.photo_url ?? "")}" placeholder="https://"></label>
          <p class="personnel-error field-full" id="personnel-alert" role="alert" hidden></p>
          <div class="form-actions"><button class="personnel-button" type="submit" data-i18n="portalSaveProfile">${escapeHtml(t("portalSaveProfile"))}</button></div>
        </form>
      </section>` : ""}
      <div class="personnel-grid">${recordSection("portalTrainingWidget", training, "training")}
        ${recordSection("portalCareerWidget", promotions, "promotion")}
        ${recordSection("portalAwardsWidget", awards, "award")}</div></div>`;
  }

  function recordSection(titleKey, rows, type) {
    return `<section class="personnel-card"><h2 data-i18n="${titleKey}">${escapeHtml(t(titleKey))}</h2>
      ${rows.length ? rows.slice(0, 6).map((row) => recordMarkup(row, type)).join("") : noRecords()}</section>`;
  }

  function recordMarkup(row, type) {
    if (type === "announcement") {
      return `<article class="personnel-record"><h3>${escapeHtml(row.title)}</h3>
        <p>${escapeHtml(row.body)}</p><time>${formatDate(row.published_at ?? row.created_at, true)}</time></article>`;
    }
    if (type === "training") {
      return `<article class="personnel-record"><h3>${escapeHtml(row.title)}</h3>
        <p><span data-i18n="portalTrainingStatus">${escapeHtml(t("portalTrainingStatus"))}</span>: ${escapeHtml(row.status)}</p>
        ${row.completed_at ? `<time>${formatDate(row.completed_at, true)}</time>` : ""}</article>`;
    }
    if (type === "attendance") {
      return `<article class="personnel-record"><h3>${formatDate(row.started_at, true)}</h3>
        <p>${row.ended_at ? formatDate(row.ended_at, true) : escapeHtml(t("portalActive"))}</p>
        ${row.notes ? `<p>${escapeHtml(row.notes)}</p>` : ""}</article>`;
    }
    if (type === "report") {
      const reportOwner = (state.reviewProfiles ?? []).find((profile) => profile.user_id === row.personnel_id);
      return `<article class="personnel-record"><h3>${escapeHtml(row.title)}</h3>
        ${reportOwner ? `<small>${escapeHtml(reportOwner.character_name)} · ${escapeHtml(reportOwner.badge_number)}</small>` : ""}
        <p>${escapeHtml(row.body)}</p><small><span data-i18n="portalReportStatus">${escapeHtml(t("portalReportStatus"))}</span>: ${escapeHtml(row.status)}</small>
        <p><time>${formatDate(row.created_at, true)}</time></p></article>`;
    }
    if (type === "promotion") {
      return `<article class="personnel-record"><h3>${escapeHtml(row.new_rank)}</h3>
        <p>${escapeHtml(row.previous_rank ?? "")}</p><small><span data-i18n="portalPromotionDate">${escapeHtml(t("portalPromotionDate"))}</span>: ${formatDate(row.effective_at)}</small>
        ${row.notes ? `<p>${escapeHtml(row.notes)}</p>` : ""}</article>`;
    }
    if (type === "award") {
      return `<article class="personnel-record"><h3>${escapeHtml(row.title)}</h3>
        ${row.description ? `<p>${escapeHtml(row.description)}</p>` : ""}
        <small><span data-i18n="portalAwardDate">${escapeHtml(t("portalAwardDate"))}</span>: ${formatDate(row.awarded_at)}</small></article>`;
    }
    if (type === "document") {
      return `<article class="personnel-record"><h3>${escapeHtml(row.title)}</h3>
        <p><button class="personnel-link-button document-link" type="button" data-path="${escapeHtml(row.storage_path)}"
        data-i18n="portalDocumentOpen">${escapeHtml(t("portalDocumentOpen"))}</button></p></article>`;
    }
    if (type === "notification") {
      return `<article class="personnel-record"><h3>${escapeHtml(row.title)}</h3><p>${escapeHtml(row.body)}</p>
        <time>${formatDate(row.created_at, true)}</time>
        ${row.read_at ? "" : `<p><button class="personnel-link-button mark-notification-read" type="button" data-id="${escapeHtml(row.id)}" data-i18n="portalMarkRead">${escapeHtml(t("portalMarkRead"))}</button></p>`}</article>`;
    }
    return "";
  }

  function renderModule() {
    const [titleKey, widgetKey] = moduleInfo[page] ?? moduleInfo.dashboard;
    const rows = state.records[page] ?? [];
    const type = {
      announcements: "announcement",
      training: "training",
      attendance: "attendance",
      reports: "report",
      career: "promotion",
      awards: "award",
      documents: "document",
      notifications: "notification"
    }[page];
    let actions = "";
    if (page === "attendance") {
      const activeShift = rows.find((row) => !row.ended_at);
      actions = `<section class="personnel-card"><h2 data-i18n="portalAttendanceWidget">${escapeHtml(t("portalAttendanceWidget"))}</h2>
        <form class="personnel-form" id="attendance-form" novalidate>
          <label class="personnel-field field-full"><span data-i18n="portalShiftNotes">${escapeHtml(t("portalShiftNotes"))}</span>
            <textarea name="notes" maxlength="2000"></textarea></label>
          <p class="personnel-error field-full" id="personnel-alert" role="alert" hidden></p>
          <div class="form-actions"><button class="personnel-button" type="submit">${escapeHtml(t(activeShift ? "portalEndShift" : "portalStartShift"))}</button></div>
        </form></section>`;
    } else if (page === "reports") {
      actions = `<section class="personnel-card"><h2 data-i18n="portalSubmitReport">${escapeHtml(t("portalSubmitReport"))}</h2>
        <form class="personnel-form" id="report-form" novalidate>
          <label class="personnel-field field-full"><span data-i18n="portalReportTitle">${escapeHtml(t("portalReportTitle"))}</span><input name="title" required maxlength="180"></label>
          <label class="personnel-field field-full"><span data-i18n="portalReportBody">${escapeHtml(t("portalReportBody"))}</span><textarea name="body" required minlength="2" maxlength="12000"></textarea></label>
          <p class="personnel-error field-full" id="personnel-alert" role="alert" hidden></p>
          <div class="form-actions"><button class="personnel-button" type="submit" data-i18n="portalSubmitReport">${escapeHtml(t("portalSubmitReport"))}</button></div>
        </form></section>`;
    }
    return `${pageHeading(titleKey)}
      <div class="personnel-stack">${actions}
        <section class="personnel-card"><h2 data-i18n="${widgetKey}">${escapeHtml(t(widgetKey))}</h2>
        ${rows.length ? rows.map((row) => recordMarkup(row, type)).join("") : noRecords(page === "announcements" ? "portalNoAnnouncements" : "portalNoRecords")}
        </section></div>`;
  }

  function divisionOptions(selected = "") {
    return `<option value="">${escapeHtml(t("portalSelectDivision"))}</option>${state.divisions.map((division) =>
      `<option value="${escapeHtml(division.id)}" ${division.id === selected ? "selected" : ""}>${escapeHtml(division.name)}</option>`
    ).join("")}`;
  }

  function roleOptions(selected = "officer", allowAdmin = false) {
    return roleValues.filter((role) => allowAdmin || role !== "administrator").map((role) =>
      `<option value="${role}" ${selected === role ? "selected" : ""}>${escapeHtml(roleLabel(role))}</option>`
    ).join("");
  }

  function rankOptions(selected = "") {
    const ranks = [
      "Probationary Officer", "Police Officer I", "Police Officer II", "Police Officer III",
      "Sergeant I", "Sergeant II", "Lieutenant", "Lieutenant II", "Captain", "Chief of Police"
    ];
    if (selected && !ranks.includes(selected)) ranks.unshift(selected);
    return `<option value="">${escapeHtml(t("portalRank"))}</option>${ranks.map((rank) =>
      `<option value="${escapeHtml(rank)}" ${rank === selected ? "selected" : ""}>${escapeHtml(rank)}</option>`
    ).join("")}`;
  }

  function createAccountForm() {
    return `<section class="personnel-card">
      <h2 data-i18n="portalCreateAccount">${escapeHtml(t("portalCreateAccount"))}</h2>
      <form class="personnel-form" id="create-personnel-form" novalidate>
        <label class="personnel-field"><span data-i18n="fieldCharacterName">${escapeHtml(t("fieldCharacterName"))}</span><input name="characterName" required minlength="2" maxlength="100"></label>
        <label class="personnel-field"><span data-i18n="portalEmail">${escapeHtml(t("portalEmail"))}</span><input name="email" type="email" required maxlength="254" autocomplete="email"></label>
        <label class="personnel-field"><span data-i18n="fieldDiscordUsername">${escapeHtml(t("fieldDiscordUsername"))}</span><input name="discordUsername" required minlength="2" maxlength="100"></label>
        <label class="personnel-field"><span data-i18n="portalDiscordId">${escapeHtml(t("portalDiscordId"))}</span><input name="discordUserId" required pattern="[0-9]{17,20}" minlength="17" maxlength="20" inputmode="numeric"></label>
        <label class="personnel-field"><span data-i18n="portalBadge">${escapeHtml(t("portalBadge"))}</span><input name="badgeNumber" required pattern="[A-Za-z0-9-]{1,20}" maxlength="20"></label>
        <label class="personnel-field"><span data-i18n="portalRank">${escapeHtml(t("portalRank"))}</span><select name="rank" required>${rankOptions()}</select></label>
        <label class="personnel-field"><span data-i18n="portalDivision">${escapeHtml(t("portalDivision"))}</span><select name="divisionId">${divisionOptions()}</select></label>
        <label class="personnel-field"><span data-i18n="portalRole">${escapeHtml(t("portalRole"))}</span><select name="role" required>${roleOptions("officer", state.adminRole === "super_admin")}</select></label>
        <p class="personnel-notice field-full" data-i18n="portalPermissionsAuto">${escapeHtml(t("portalPermissionsAuto"))}</p>
        <p class="personnel-error field-full" id="personnel-alert" role="alert" hidden></p>
        <div class="form-actions"><button class="personnel-button" type="submit" data-i18n="portalCreateInvite">${escapeHtml(t("portalCreateInvite"))}</button></div>
      </form>
    </section>`;
  }

  function personnelEntry(profile) {
    const roleTitle = roleLabel(profile.role);
    const divisionName = profile.personnel_divisions?.name ?? "—";
    const canManageAccounts = ["admin", "super_admin"].includes(state.adminRole);
    const canEdit = !(profile.role === "administrator" && state.adminRole !== "super_admin");
    return `<article class="personnel-record personnel-person">
      <h3>${escapeHtml(profile.character_name)} <small>· ${escapeHtml(profile.badge_number)}</small></h3>
      <p>${escapeHtml(profile.rank)} · ${escapeHtml(roleTitle)} · ${escapeHtml(divisionName)}</p>
      <p>${escapeHtml(profile.email)} · ${escapeHtml(profile.discord_username)}</p>
      <span class="personnel-status ${profile.active ? "" : "is-inactive"}">${escapeHtml(t(profile.active ? "portalActive" : "portalInactive"))}</span>
      <p><a class="personnel-link-button" href="${escapeHtml(`${siteBase}personnel/profile/?id=${encodeURIComponent(profile.user_id)}`)}" data-i18n="portalProfile">${escapeHtml(t("portalProfile"))}</a></p>
      ${canEdit ? `<details><summary data-i18n="portalUpdateRecord">${escapeHtml(t("portalUpdateRecord"))}</summary>
        <form class="personnel-form personnel-edit-form" data-user-id="${escapeHtml(profile.user_id)}" novalidate>
          <label class="personnel-field"><span data-i18n="portalRank">${escapeHtml(t("portalRank"))}</span><select name="rank" required>${rankOptions(profile.rank)}</select></label>
          <label class="personnel-field"><span data-i18n="portalDivision">${escapeHtml(t("portalDivision"))}</span><select name="divisionId">${divisionOptions(profile.division_id ?? "")}</select></label>
          ${canManageAccounts ? `
            <label class="personnel-field"><span data-i18n="portalRole">${escapeHtml(t("portalRole"))}</span><select name="role">${roleOptions(profile.role, state.adminRole === "super_admin")}</select></label>
            <label class="personnel-field"><span data-i18n="portalEmail">${escapeHtml(t("portalEmail"))}</span><input type="email" name="email" value="${escapeHtml(profile.email)}" maxlength="254"></label>
            <label class="personnel-field"><span data-i18n="fieldCharacterName">${escapeHtml(t("fieldCharacterName"))}</span><input name="characterName" value="${escapeHtml(profile.character_name)}" maxlength="100"></label>
            <label class="personnel-field"><span data-i18n="fieldDiscordUsername">${escapeHtml(t("fieldDiscordUsername"))}</span><input name="discordUsername" value="${escapeHtml(profile.discord_username)}" maxlength="100"></label>
            <label class="personnel-field"><span data-i18n="portalDiscordId">${escapeHtml(t("portalDiscordId"))}</span><input name="discordUserId" value="${escapeHtml(profile.discord_user_id)}" pattern="[0-9]{17,20}" maxlength="20" inputmode="numeric"></label>
            <label class="personnel-field"><span data-i18n="portalBadge">${escapeHtml(t("portalBadge"))}</span><input name="badgeNumber" value="${escapeHtml(profile.badge_number)}" maxlength="20"></label>` : ""}
          <div class="personnel-error field-full" role="alert" hidden></div>
          <div class="personnel-management-actions field-full">
            <button class="personnel-button" type="submit" data-i18n="portalUpdateRecord">${escapeHtml(t("portalUpdateRecord"))}</button>
            ${canManageAccounts ? `
              <button class="personnel-button personnel-button-secondary reset-account" type="button" data-user-id="${escapeHtml(profile.user_id)}" data-i18n="portalResetAccess">${escapeHtml(t("portalResetAccess"))}</button>
              <button class="personnel-button ${profile.active ? "personnel-button-danger" : ""} toggle-account" type="button"
                data-user-id="${escapeHtml(profile.user_id)}" data-active="${profile.active ? "false" : "true"}"
                data-i18n="${profile.active ? "portalDeactivate" : "portalActivate"}">${escapeHtml(t(profile.active ? "portalDeactivate" : "portalActivate"))}</button>` : ""}
          </div>
        </form>
      </details>` : ""}
    </article>`;
  }

  function renderAdmin() {
    const filters = state.adminFilters;
    const ranks = [...new Set(state.adminProfiles.map((profile) => profile.rank))].sort();
    const divisions = [...new Set(state.adminProfiles.map((profile) =>
      profile.personnel_divisions?.name).filter(Boolean))].sort();
    const auditKeys = {
      account_created: "portalAuditAccountCreated",
      profile_updated: "portalAuditProfileUpdated",
      account_activated: "portalAuditActivated",
      account_deactivated: "portalAuditDeactivated",
      password_recovery_requested: "portalAuditRecovery"
    };
    const history = ["admin", "super_admin"].includes(state.adminRole)
      ? `<section class="personnel-card">
          <h2 data-i18n="portalAuditHistory">${escapeHtml(t("portalAuditHistory"))}</h2>
          ${state.auditLogs.length ? state.auditLogs.map((entry) => {
            const subject = state.adminProfiles.find((profile) => profile.user_id === entry.subject_id);
            const actor = state.adminProfiles.find((profile) => profile.user_id === entry.actor_id);
            const actionKey = auditKeys[entry.action];
            return `<article class="personnel-record">
              <h3>${escapeHtml(actionKey ? t(actionKey) : entry.action)}</h3>
              <p>${escapeHtml(subject?.character_name ?? entry.subject_id ?? "—")}</p>
              <small>${escapeHtml(actor?.character_name ?? entry.actor_id ?? "—")} · ${formatDate(entry.created_at, true)}</small>
            </article>`;
          }).join("") : noRecords()}</section>`
      : "";
    return `${pageHeading("portalManagement", "portalSupervisorNotice")}
      <div class="personnel-stack">${["admin", "super_admin"].includes(state.adminRole) ? createAccountForm() : ""}
      <section class="personnel-card">
        <div class="personnel-admin-toolbar"><h2 data-i18n="portalPersonnelList">${escapeHtml(t("portalPersonnelList"))}</h2>
        <div class="personnel-filter">
          <input id="personnel-search" type="search" value="${escapeHtml(filters.search)}" placeholder="${escapeHtml(t("portalSearchPersonnel"))}" aria-label="${escapeHtml(t("portalSearchPersonnel"))}">
          <select id="rank-filter" aria-label="${escapeHtml(t("portalFilterRank"))}">
            <option value="">${escapeHtml(t("portalFilterRank"))}</option>
            ${ranks.map((rank) => `<option value="${escapeHtml(rank)}" ${filters.role === rank ? "selected" : ""}>${escapeHtml(rank)}</option>`).join("")}
          </select>
          <select id="division-filter" aria-label="${escapeHtml(t("portalFilterDivision"))}">
            <option value="">${escapeHtml(t("portalFilterDivision"))}</option>
            ${divisions.map((division) => `<option value="${escapeHtml(division)}" ${filters.division === division ? "selected" : ""}>${escapeHtml(division)}</option>`).join("")}
          </select>
        </div></div>
        <div class="personnel-management-list" id="personnel-list">
          ${renderPersonnelListMarkup()}
        </div>
      </section>${history}</div>`;
  }

  function renderPersonnelListMarkup() {
    const filters = state.adminFilters;
    const query = filters.search.toLocaleLowerCase();
    const matches = state.adminProfiles.filter((profile) => {
      const searchText = `${profile.character_name} ${profile.badge_number} ${profile.email} ${profile.discord_username}`.toLocaleLowerCase();
      return (!query || searchText.includes(query))
        && (!filters.role || profile.rank === filters.role)
        && (!filters.division || profile.personnel_divisions?.name === filters.division);
    });
    return matches.length ? matches.map(personnelEntry).join("") : noRecords("portalNoPersonnel");
  }

  function renderPersonnelList() {
    const list = document.querySelector("#personnel-list");
    if (!list) return;
    list.innerHTML = renderPersonnelListMarkup();
    bindManagementList();
  }

  async function loadAppData() {
    if (page === "dashboard") {
      const modules = Object.keys(recordTables);
      const results = await Promise.all(modules.map((module) => loadRecords(module)));
      modules.forEach((module, index) => { state.records[module] = results[index]; });
      return;
    }
    if (page === "profile") {
      const targetId = new URLSearchParams(window.location.search).get("id");
      state.viewProfile = state.profile;
      if (targetId && targetId !== state.session.user.id) {
        if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(targetId)) {
          throw new Error("forbidden");
        }
        const target = await queryRows(
          "personnel_profiles",
          `select=user_id,character_name,discord_username,discord_user_id,badge_number,rank,role,division_id,email,active,photo_url,appointed_at,created_at,personnel_divisions(name)&user_id=eq.${encodeURIComponent(targetId)}&limit=1`
        );
        if (!target[0]) throw new Error("forbidden");
        state.viewProfile = target[0];
      }
      const [training, career, awards] = await Promise.all([
        loadRecords("training", state.viewProfile.user_id),
        loadRecords("career", state.viewProfile.user_id),
        loadRecords("awards", state.viewProfile.user_id)
      ]);
      state.records.training = training;
      state.records.career = career;
      state.records.awards = awards;
      return;
    }
    if (page === "admin") {
      if (!state.adminRole) throw new Error("forbidden");
      const [divisions, profiles] = await Promise.all([
        queryRows("personnel_divisions", "select=id,name&active=eq.true&order=name.asc"),
        queryRows("personnel_profiles", "select=user_id,character_name,discord_username,discord_user_id,badge_number,rank,role,division_id,email,active,personnel_divisions(name)&order=character_name.asc")
      ]);
      state.divisions = divisions;
      state.adminProfiles = profiles;
      state.auditLogs = ["admin", "super_admin"].includes(state.adminRole)
        ? await queryRows("personnel_audit_logs", "select=id,actor_id,subject_id,action,created_at&order=created_at.desc&limit=50")
        : [];
      return;
    }
    if (recordTables[page]) {
      state.records[page] = await loadRecords(page);
      if (page === "reports" && state.adminRole) {
        state.reviewProfiles = await queryRows(
          "personnel_profiles",
          "select=user_id,character_name,badge_number&order=character_name.asc"
        );
      }
    }
  }

  async function loadRecords(module, personnelId = state.session.user.id) {
    const [table, filters] = recordTables[module];
    let query = `select=*&${filters}`;
    if (module === "reports" && page === "reports" && state.adminRole) {
      query = `select=*&${filters}`;
    } else if (module !== "announcements") {
      query = `select=*&personnel_id=eq.${encodeURIComponent(personnelId)}&${filters}`;
    }
    return await queryRows(table, query);
  }

  function renderAppContent() {
    const content = document.querySelector("#personnel-content");
    if (!content) return;
    if (page === "dashboard") content.innerHTML = renderDashboard();
    else if (page === "profile") content.innerHTML = renderProfile();
    else if (page === "admin") content.innerHTML = renderAdmin();
    else content.innerHTML = renderModule();
    content.querySelectorAll(".personnel-photo").forEach((photo) => {
      photo.addEventListener("error", () => {
        const avatar = document.createElement("div");
        avatar.className = "personnel-avatar";
        avatar.setAttribute("role", "img");
        avatar.setAttribute("aria-label", t("portalPhotoFallback"));
        avatar.textContent = initials(state.viewProfile?.character_name ?? state.profile?.character_name);
        photo.replaceWith(avatar);
      }, { once: true });
    });
    bindAppForms();
  }

  function captureFormValues() {
    const form = document.querySelector("#personnel-content form");
    if (!form) return null;
    return [...form.elements].filter((element) => element.name)
      .map((element) => [element.name, element.type === "checkbox" ? element.checked : element.value]);
  }

  function restoreFormValues(values) {
    if (!values) return;
    const form = document.querySelector("#personnel-content form");
    if (!form) return;
    values.forEach(([name, value]) => {
      const element = form.elements.namedItem(name);
      if (element) {
        if (element.type === "checkbox") element.checked = value;
        else element.value = value;
      }
    });
  }

  async function bindAppForms() {
    document.querySelector("#photo-form")?.addEventListener("submit", savePhoto);
    document.querySelector("#attendance-form")?.addEventListener("submit", changeAttendance);
    document.querySelector("#report-form")?.addEventListener("submit", submitReport);
    document.querySelector("#create-personnel-form")?.addEventListener("submit", createPersonnel);
    bindManagementList();
    document.querySelectorAll(".document-link").forEach((button) => {
      button.addEventListener("click", openDocument);
    });
    document.querySelectorAll(".mark-notification-read").forEach((button) => {
      button.addEventListener("click", markNotificationRead);
    });
    document.querySelector("#personnel-search")?.addEventListener("input", (event) => {
      state.adminFilters.search = event.currentTarget.value;
      renderPersonnelList();
    });
    document.querySelector("#rank-filter")?.addEventListener("change", (event) => {
      state.adminFilters.role = event.currentTarget.value;
      renderPersonnelList();
    });
    document.querySelector("#division-filter")?.addEventListener("change", (event) => {
      state.adminFilters.division = event.currentTarget.value;
      renderPersonnelList();
    });
  }

  function bindManagementList() {
    document.querySelectorAll(".personnel-edit-form").forEach((form) => {
      form.addEventListener("submit", updatePersonnel);
    });
    document.querySelectorAll(".toggle-account").forEach((button) => {
      button.addEventListener("click", changeAccountStatus);
    });
    document.querySelectorAll(".reset-account").forEach((button) => {
      button.addEventListener("click", resetPersonnelAccess);
    });
  }

  async function savePhoto(event) {
    event.preventDefault();
    const form = event.currentTarget;
    if (!form.reportValidity()) return;
    const photoUrl = String(new FormData(form).get("photoUrl")).trim();
    if (photoUrl && !/^https:\/\//i.test(photoUrl)) {
      showMessage("portalFormRequired");
      return;
    }
    const button = form.querySelector('button[type="submit"]');
    button.disabled = true;
    try {
      const result = await api(`personnel_profiles?user_id=eq.${encodeURIComponent(state.session.user.id)}`, {
        method: "PATCH",
        body: { photo_url: photoUrl || null },
        prefer: "return=representation"
      });
      if (!Array.isArray(result) || !result[0]) throw new Error("profile_update_failed");
      state.profile = { ...state.profile, ...result[0] };
      showToast("portalProfileSaved");
      renderAppContent();
    } catch (error) {
      console.error("Personnel photo update failed.", error?.status ?? error?.message);
      showMessage(errorKey(error));
      button.disabled = false;
    }
  }

  async function changeAttendance(event) {
    event.preventDefault();
    const form = event.currentTarget;
    const notes = String(new FormData(form).get("notes") ?? "").trim();
    const currentShift = (state.records.attendance ?? []).find((record) => !record.ended_at);
    const button = form.querySelector('button[type="submit"]');
    button.disabled = true;
    try {
      if (currentShift) {
        const result = await api(`personnel_attendance?id=eq.${encodeURIComponent(currentShift.id)}&ended_at=is.null`, {
          method: "PATCH",
          body: { ended_at: new Date().toISOString(), notes },
          prefer: "return=representation"
        });
        if (!Array.isArray(result) || !result[0]) throw new Error("attendance_update_failed");
        showToast("portalShiftEnded");
      } else {
        const result = await api("personnel_attendance", {
          method: "POST",
          body: { personnel_id: state.session.user.id, notes },
          prefer: "return=representation"
        });
        if (!Array.isArray(result) || !result[0]) throw new Error("attendance_insert_failed");
        showToast("portalShiftStarted");
      }
      state.records.attendance = await loadRecords("attendance");
      renderAppContent();
    } catch (error) {
      console.error("Personnel attendance update failed.", error?.status ?? error?.message);
      showMessage(errorKey(error));
      button.disabled = false;
    }
  }

  async function submitReport(event) {
    event.preventDefault();
    const form = event.currentTarget;
    if (!form.reportValidity()) return;
    const data = new FormData(form);
    const button = form.querySelector('button[type="submit"]');
    button.disabled = true;
    try {
      const result = await api("personnel_reports", {
        method: "POST",
        body: {
          personnel_id: state.session.user.id,
          title: String(data.get("title")).trim(),
          body: String(data.get("body")).trim()
        },
        prefer: "return=representation"
      });
      if (!Array.isArray(result) || !result[0]) throw new Error("report_insert_failed");
      showToast("portalReportSubmitted");
      state.records.reports = await loadRecords("reports");
      renderAppContent();
    } catch (error) {
      console.error("Personnel report submission failed.", error?.status ?? error?.message);
      showMessage(errorKey(error));
      button.disabled = false;
    }
  }

  async function createPersonnel(event) {
    event.preventDefault();
    const form = event.currentTarget;
    if (!form.reportValidity()) return;
    const data = new FormData(form);
    const payload = {
      action: "create",
      characterName: String(data.get("characterName")).trim(),
      discordUsername: String(data.get("discordUsername")).trim(),
      discordUserId: String(data.get("discordUserId")).trim(),
      badgeNumber: String(data.get("badgeNumber")).trim(),
      rank: String(data.get("rank")).trim(),
      divisionId: String(data.get("divisionId") ?? ""),
      email: String(data.get("email")).trim().toLowerCase(),
      role: String(data.get("role"))
    };
    const button = form.querySelector('button[type="submit"]');
    button.disabled = true;
    button.textContent = t("portalCreatingAccount");
    try {
      await managementRequest(payload);
      showToast("portalAccountCreated");
      form.reset();
      state.adminProfiles = await queryRows(
        "personnel_profiles",
        "select=user_id,character_name,discord_username,discord_user_id,badge_number,rank,role,division_id,email,active,personnel_divisions(name)&order=character_name.asc"
      );
      renderAppContent();
    } catch (error) {
      console.error("Personnel account creation failed.", error?.status ?? error?.code);
      showMessage(errorKey(error));
      button.disabled = false;
      button.textContent = t("portalCreateInvite");
    }
  }

  async function updatePersonnel(event) {
    event.preventDefault();
    const form = event.currentTarget;
    if (!form.reportValidity()) return;
    const data = new FormData(form);
    const targetId = form.dataset.userId;
    const profile = state.adminProfiles.find((entry) => entry.user_id === targetId);
    if (!profile) return;
    const changes = {
      action: "update",
      personnelId: targetId,
      rank: String(data.get("rank")),
      divisionId: String(data.get("divisionId") ?? "")
    };
    if (["admin", "super_admin"].includes(state.adminRole)) {
      changes.role = String(data.get("role"));
      changes.characterName = String(data.get("characterName")).trim();
      changes.discordUsername = String(data.get("discordUsername")).trim();
      changes.discordUserId = String(data.get("discordUserId")).trim();
      changes.badgeNumber = String(data.get("badgeNumber")).trim();
      changes.email = String(data.get("email")).trim().toLowerCase();
    }
    const button = form.querySelector('button[type="submit"]');
    button.disabled = true;
    try {
      await managementRequest(changes);
      showToast("portalRecordUpdated");
      await loadAppData();
      renderAppContent();
    } catch (error) {
      console.error("Personnel profile update failed.", error?.status ?? error?.code);
      const alert = form.querySelector(".personnel-error");
      alert.textContent = t(errorKey(error));
      alert.hidden = false;
      button.disabled = false;
    }
  }

  async function changeAccountStatus(event) {
    const button = event.currentTarget;
    const active = button.dataset.active === "true";
    if (!active && !window.confirm(t("portalConfirmDeactivate"))) return;
    button.disabled = true;
    try {
      await managementRequest({
        action: "set_active",
        personnelId: button.dataset.userId,
        active
      });
      showToast("portalAccountUpdated");
      await loadAppData();
      renderAppContent();
    } catch (error) {
      console.error("Personnel account status update failed.", error?.status ?? error?.code);
      showToast(errorKey(error));
      button.disabled = false;
    }
  }

  async function resetPersonnelAccess(event) {
    const button = event.currentTarget;
    button.disabled = true;
    try {
      await managementRequest({ action: "reset", personnelId: button.dataset.userId });
      showToast("portalResetRequested");
    } catch (error) {
      console.error("Personnel recovery request failed.", error?.status ?? error?.code);
      showToast(errorKey(error));
    } finally {
      button.disabled = false;
    }
  }

  async function openDocument(event) {
    const button = event.currentTarget;
    button.disabled = true;
    try {
      const path = button.dataset.path.split("/").map(encodeURIComponent).join("/");
      const session = await validSession();
      const response = await fetch(storageEndpoint(`object/sign/personnel-documents/${path}`), {
        method: "POST",
        headers: {
          apikey: CONFIG.supabaseAnonKey,
          Authorization: `Bearer ${session.access_token}`,
          "Content-Type": "application/json"
        },
        body: JSON.stringify({ expiresIn: 300 })
      });
      const result = await responseJson(response);
      if (!response.ok || typeof result?.signedURL !== "string") throw new Error("document_unavailable");
      const fileUrl = new URL(result.signedURL, CONFIG.supabaseUrl);
      if (fileUrl.origin !== new URL(CONFIG.supabaseUrl).origin) throw new Error("invalid_document_url");
      window.open(fileUrl.href, "_blank", "noopener,noreferrer");
    } catch (error) {
      console.error("Secure personnel document request failed.", error?.status ?? error?.message);
      showToast(errorKey(error));
    } finally {
      button.disabled = false;
    }
  }

  async function markNotificationRead(event) {
    const button = event.currentTarget;
    button.disabled = true;
    try {
      const result = await api(`personnel_notifications?id=eq.${encodeURIComponent(button.dataset.id)}`, {
        method: "PATCH",
        body: { read_at: new Date().toISOString() },
        prefer: "return=representation"
      });
      if (!Array.isArray(result) || !result[0]) throw new Error("notification_update_failed");
      state.records.notifications = await loadRecords("notifications");
      renderAppContent();
    } catch (error) {
      console.error("Personnel notification update failed.", error?.status ?? error?.message);
      showToast(errorKey(error));
      button.disabled = false;
    }
  }

  async function startApp() {
    if (!configured()) {
      renderLogin();
      showLoginError("portalAuthNotConfigured");
      return;
    }

    if (page === "login") {
      try {
        if (await restoreInvitationSession()) {
          renderLogin();
          return;
        }
      } catch (error) {
        console.error("Personnel invitation could not be verified.", error?.message);
        renderLogin();
        showLoginError("portalUnauthorized");
        return;
      }
      const fragmentError = new URLSearchParams(window.location.hash.replace(/^#/, "")).get("error_code");
      if (fragmentError) {
        window.history.replaceState(null, "", window.location.pathname);
        renderLogin();
        showLoginError(fragmentError === "user_banned" ? "portalAccountInactive" : "portalServiceError");
        return;
      }
      const session = await validSession().catch((error) => {
        console.warn("Saved personnel session could not be renewed.", error?.message);
        return null;
      });
      if (session) {
        try {
          await getOwnProfile();
          window.location.replace(dashboardUrl);
          return;
        } catch {
          clearSession();
        }
      }
      renderLogin();
      return;
    }

    try {
      state.session = await validSession();
      if (!state.session) throw new Error("unauthorized");
      state.profile = await getOwnProfile();
      state.adminRole = await getAdminRole(state.session.user.id);
      if (page === "admin") {
        if (!state.adminRole) throw new Error("forbidden");
      }
      await loadAppData();
      root.innerHTML = shellMarkup();
      renderAppContent();
      document.querySelector("#sign-out").addEventListener("click", signOut);
      bindLanguageSelects();
      window.LSPD_APPLY_LANGUAGE?.(document.documentElement.lang);
    } catch (error) {
      console.error("Personnel portal data could not be loaded.", error?.status ?? error?.code ?? error?.message);
      clearSession();
      root.innerHTML = `<section class="personnel-login-body"><div class="personnel-login-card">
        <h1 data-i18n="${error.message === "forbidden" ? "portalAccessDenied" : "portalUnauthorized"}">${escapeHtml(t(error.message === "forbidden" ? "portalAccessDenied" : "portalUnauthorized"))}</h1>
        <p><a href="${escapeHtml(loginUrl)}" data-i18n="portalBackToLogin">${escapeHtml(t("portalBackToLogin"))}</a></p></div></section>`;
      window.LSPD_APPLY_LANGUAGE?.(document.documentElement.lang);
    }
  }

  window.addEventListener("lspd:languagechange", () => {
    if (!state.profile || page === "login") return;
    const values = captureFormValues();
    renderAppContent();
    restoreFormValues(values);
  });

  startApp();
})();

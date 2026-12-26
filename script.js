const CONFIG = window.LSPD_CONFIG;
const TRANSLATIONS = window.LSPD_TRANSLATIONS;
const menuToggle = document.querySelector(".menu-toggle");
const primaryNav = document.querySelector(".primary-nav");
const toast = document.querySelector(".toast");
const languageSelects = document.querySelectorAll(".language-select");
const LANGUAGE_STORAGE_KEY = "lspd.language";
let currentLanguage = "en";
let toastTimeout;

document.querySelector("#current-year").textContent = new Date().getFullYear();

function translate(key) {
  return TRANSLATIONS[currentLanguage][key] ?? TRANSLATIONS.en[key] ?? key;
}

function applyLanguage(language) {
  currentLanguage = TRANSLATIONS[language] ? language : "en";
  document.documentElement.lang = currentLanguage;
  try {
    localStorage.setItem(LANGUAGE_STORAGE_KEY, currentLanguage);
  } catch (error) {
    console.warn("The language preference could not be saved.", error);
  }

  document.querySelectorAll("[data-i18n]").forEach((element) => {
    const requiredMarker = element.querySelector(":scope > b");
    element.textContent = translate(element.dataset.i18n);
    if (requiredMarker) element.append(" ", requiredMarker);
  });
  document.querySelectorAll("[data-i18n-aria]").forEach((element) => {
    element.setAttribute("aria-label", translate(element.dataset.i18nAria));
  });
  document.querySelectorAll("[data-i18n-alt]").forEach((element) => {
    element.alt = translate(element.dataset.i18nAlt);
  });
  document.querySelectorAll("[data-i18n-placeholder]").forEach((element) => {
    element.placeholder = translate(element.dataset.i18nPlaceholder);
  });
  languageSelects.forEach((select) => {
    select.value = currentLanguage;
  });

  const pageTitleKey = document.body.dataset.titleKey;
  const descriptionKey = document.body.dataset.descriptionKey;
  document.title = pageTitleKey
    ? `${translate(pageTitleKey)} | Los Santos Police Department`
    : currentLanguage === "en"
      ? "Los Santos Police Department | Official Department Website"
      : "Los Santos Police Department | Resmî Teşkilat Sitesi";
  document.querySelector('meta[name="description"]').content = descriptionKey
    ? translate(descriptionKey)
    : currentLanguage === "en"
      ? "The Los Santos Police Department is a fictional FiveM roleplay project committed to public safety, professional service and community engagement."
      : "Los Santos Police Department; kamu güvenliği, profesyonel hizmet ve toplumla güçlü ilişkiler için çalışan kurgusal bir FiveM rol yapma projesidir.";
  window.dispatchEvent(new CustomEvent("lspd:languagechange", {
    detail: { language: currentLanguage }
  }));
}

function showToast(message) {
  if (!toast) return;
  toast.textContent = message;
  toast.classList.add("visible");
  window.clearTimeout(toastTimeout);
  toastTimeout = window.setTimeout(() => toast.classList.remove("visible"), 4200);
}

window.LSPD_APPLY_LANGUAGE = applyLanguage;
window.LSPD_SHOW_TOAST = showToast;

function closeMenu() {
  if (!menuToggle || !primaryNav) return;
  menuToggle.setAttribute("aria-expanded", "false");
  primaryNav.classList.remove("open");
  document.body.classList.remove("menu-open");
}

if (menuToggle && primaryNav) {
  menuToggle.addEventListener("click", () => {
    const isOpen = menuToggle.getAttribute("aria-expanded") === "true";
    menuToggle.setAttribute("aria-expanded", String(!isOpen));
    primaryNav.classList.toggle("open", !isOpen);
    document.body.classList.toggle("menu-open", !isOpen);
  });

  primaryNav.querySelectorAll("a").forEach((link) => {
    link.addEventListener("click", closeMenu);
  });
}

languageSelects.forEach((select) => {
  select.addEventListener("change", () => applyLanguage(select.value));
});

function configuredValue(key) {
  if (key === "contact") {
    return CONFIG.discordUrl && CONFIG.generalEmail && CONFIG.recruitmentEmail;
  }
  return CONFIG[key];
}

document.querySelectorAll("[data-config-notice]").forEach((notice) => {
  const key = notice.dataset.configNotice;
  notice.hidden = key === "contact"
    ? Boolean(configuredValue(key))
    : Boolean(configuredValue(key));
});

document.querySelectorAll("[data-stat]").forEach((element) => {
  const key = element.dataset.stat;
  element.textContent = CONFIG.statistics[key] ?? "—";
});

document.querySelectorAll("[data-config-url]").forEach((link) => {
  const key = link.dataset.configUrl;
  const value = configuredValue(key);
  const isEmail = key.endsWith("Email");
  const messages = {
    discordUrl: "configDiscord",
    generalEmail: "configGeneralEmail",
    recruitmentEmail: "configRecruitmentEmail",
    newsroomUrl: "configNewsroom"
  };

  if (value) {
    link.href = isEmail ? `mailto:${value}` : value;
    link.removeAttribute("aria-disabled");
  } else {
    link.setAttribute("aria-disabled", "true");
    link.addEventListener("click", (event) => {
      event.preventDefault();
      showToast(translate(messages[key] ?? "configContact"));
    });
  }
});

document.querySelectorAll(".social-link").forEach((link) => {
  const platform = link.dataset.social;
  const url = CONFIG[`${platform}Url`];
  if (url) {
    link.href = url;
    link.target = "_blank";
    link.rel = "noopener noreferrer";
    return;
  }

  link.setAttribute("aria-disabled", "true");
  link.addEventListener("click", (event) => {
    event.preventDefault();
    showToast(translate("configSocial"));
  });
});

let preferredLanguage = "en";
try {
  const savedLanguage = localStorage.getItem(LANGUAGE_STORAGE_KEY);
  if (TRANSLATIONS[savedLanguage]) preferredLanguage = savedLanguage;
} catch (error) {
  console.warn("The language preference could not be restored.", error);
}
applyLanguage(preferredLanguage);

if (primaryNav && "IntersectionObserver" in window) {
  const navLinks = [...primaryNav.querySelectorAll('a[href^="#"]')];
  const sections = navLinks
    .map((link) => document.querySelector(link.getAttribute("href")))
    .filter(Boolean);

  const sectionObserver = new IntersectionObserver((entries) => {
    entries.forEach((entry) => {
      if (!entry.isIntersecting) return;
      navLinks.forEach((link) => {
        const isCurrent = link.getAttribute("href") === `#${entry.target.id}`;
        if (isCurrent) link.setAttribute("aria-current", "location");
        else link.removeAttribute("aria-current");
        link.classList.toggle("active", isCurrent);
      });
    });
  }, { rootMargin: "-25% 0px -65% 0px" });

  sections.forEach((section) => sectionObserver.observe(section));
}

window.addEventListener("resize", () => {
  if (window.innerWidth > 760) closeMenu();
});

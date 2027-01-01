const APP_VERSION = "v1.4";
const OFFLINE_LYRICS_CACHE = "misericordia-offline-lyrics-v1.2.0.1";

const LANGUAGE_CATEGORIES = [
  "English",
  "Tagalog",
  "Cebuano",
  "Latin",
  "Multilingual",
  "Others"
];

const MASS_CATEGORIES = [
  "Entrance",
  "Kyrie",
  "Gloria",
  "Gospel Acclamation",
  "Offertory",
  "Sanctus",
  "Mysterium Fidei",
  "Pater Noster",
  "Agnus Dei",
  "Communion",
  "Recessional"
];

const SEASON_CATEGORIES = [
  "Advent",
  "Christmas",
  "Lent",
  "Easter",
  "Specials",
  "Others"
];

const LESSON_LEVEL_FILTERS = [
  { label: "All", value: "all" },
  { label: "Basic", value: "basic" },
  { label: "Intermediate", value: "intermediate" }
];

const STORAGE_KEYS = {
  darkMode: "misericordia_dark_mode",
  fontSize: "misericordia_font_size",
  favorites: "misericordia_favorites"
};

const lessonCatalog = Array.isArray(window.SHEET_MUSIC_LESSONS)
  ? window.SHEET_MUSIC_LESSONS
  : typeof SHEET_MUSIC_LESSONS !== "undefined"
    ? SHEET_MUSIC_LESSONS
    : [];

const songCatalog = Array.isArray(window.songs)
  ? window.songs
  : typeof songs !== "undefined"
    ? songs
    : [];

let activeGroup = "all"; // "all" | "mass" | "season" | "favorites"
let appliedFilterGroup = null; // null | "all" | "mass" | "season" | "favorites"
let appliedSubCategory = null;
let searchQuery = "";
let favoriteTitles = loadFavorites();
let confirmClearFavorites = false;
let confirmClearTimeoutId = null;
let activeLesson = null;
let activeLessonLevel = "all"; // "all" | "basic" | "intermediate"
let libraryInitialized = false;
let activeLoadToken = 0;

function loadFavorites() {
  try {
    const raw = localStorage.getItem(STORAGE_KEYS.favorites);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed.filter((title) => typeof title === "string") : [];
  } catch (_) {
    return [];
  }
}

function saveFavorites() {
  try {
    localStorage.setItem(STORAGE_KEYS.favorites, JSON.stringify(favoriteTitles));
  } catch (_) {
    // Ignore storage errors in restricted browsing modes
  }
}

function resetClearFavoritesConfirmation() {
  confirmClearFavorites = false;
  if (confirmClearTimeoutId) {
    clearTimeout(confirmClearTimeoutId);
    confirmClearTimeoutId = null;
  }
}

function isFavoriteSong(songTitle) {
  return favoriteTitles.includes(songTitle);
}

function toggleFavoriteSong(songTitle) {
  if (isFavoriteSong(songTitle)) {
    favoriteTitles = favoriteTitles.filter((title) => title !== songTitle);
  } else {
    favoriteTitles.push(songTitle);
  }
  resetClearFavoritesConfirmation();
  saveFavorites();
}

function clearAllFavorites() {
  favoriteTitles = [];
  resetClearFavoritesConfirmation();
  saveFavorites();
}

const searchInput = document.getElementById("search-input");
const songListEl = document.getElementById("song-list");

// Search wrapper & clear button setup
let searchWrapperEl = searchInput?.closest(".search-wrapper") || null;
let clearSearchBtnEl = document.getElementById("clear-search-btn");

if (searchInput && !searchWrapperEl) {
  searchWrapperEl = document.createElement("div");
  searchWrapperEl.className = "search-wrapper";
  searchInput.insertAdjacentElement("beforebegin", searchWrapperEl);
  searchWrapperEl.appendChild(searchInput);
}

if (searchInput && searchWrapperEl && !clearSearchBtnEl) {
  clearSearchBtnEl = document.createElement("button");
  clearSearchBtnEl.type = "button";
  clearSearchBtnEl.id = "clear-search-btn";
  clearSearchBtnEl.className = "clear-search-btn";
  clearSearchBtnEl.setAttribute("aria-label", "Clear search");
  clearSearchBtnEl.hidden = true;
  clearSearchBtnEl.innerHTML = "&times;";
  searchWrapperEl.appendChild(clearSearchBtnEl);
}

function updateClearSearchButton() {
  if (!clearSearchBtnEl || !searchInput) return;
  clearSearchBtnEl.hidden = searchInput.value.length === 0;
}

// Drawer & settings elements
const menuBtn = document.getElementById("menu-btn");
const closeDrawerBtn = document.getElementById("close-drawer-btn");
const sideDrawerEl = document.getElementById("side-drawer");
const drawerBackdropEl = document.getElementById("drawer-backdrop");
const darkModeToggleEl = document.getElementById("dark-mode-toggle");
const fontSizeSelectEl = document.getElementById("font-size-select");
const refreshCacheBtnEl = document.getElementById("refresh-cache-btn");

refreshCacheBtnEl?.classList.add("drawer-action-btn", "danger-action-btn");

// Quick "Menu Page" button inside the side drawer
let openMenuPageDrawerBtnEl = document.getElementById("open-menu-page-btn");
if (!openMenuPageDrawerBtnEl && refreshCacheBtnEl?.parentNode) {
  openMenuPageDrawerBtnEl = document.createElement("button");
  openMenuPageDrawerBtnEl.id = "open-menu-page-btn";
  openMenuPageDrawerBtnEl.type = "button";
  openMenuPageDrawerBtnEl.className = "drawer-action-btn";
  openMenuPageDrawerBtnEl.textContent = "Menu Page";
  openMenuPageDrawerBtnEl.style.marginBottom = "10px";
  refreshCacheBtnEl.parentNode.insertBefore(openMenuPageDrawerBtnEl, refreshCacheBtnEl);
}

// "Make all songs available offline" button inside the side drawer
let downloadAllOfflineBtnEl = document.getElementById("download-all-offline-btn");
if (!downloadAllOfflineBtnEl && refreshCacheBtnEl?.parentNode) {
  downloadAllOfflineBtnEl = document.createElement("button");
  downloadAllOfflineBtnEl.id = "download-all-offline-btn";
  downloadAllOfflineBtnEl.type = "button";
  downloadAllOfflineBtnEl.className = "drawer-action-btn";
  downloadAllOfflineBtnEl.textContent = "Make all songs available offline";
  downloadAllOfflineBtnEl.style.marginBottom = "10px";
  refreshCacheBtnEl.parentNode.insertBefore(downloadAllOfflineBtnEl, refreshCacheBtnEl);
}

function normalizeAssetPath(filePath) {
  if (typeof filePath !== "string") return "";
  const trimmed = filePath.trim();
  if (!trimmed) return "";
  if (/^(https?:\/\/|\/|\.\/|\.\.\/)/.test(trimmed)) return trimmed;
  return `./${trimmed}`;
}

function extractSheetImageUrls(htmlText, baseFilePath) {
  const urls = [];
  if (!htmlText || !htmlText.trim()) return urls;

  const parser = new DOMParser();
  const doc = parser.parseFromString(htmlText, "text/html");
  const baseDir = baseFilePath.includes("/")
    ? baseFilePath.slice(0, baseFilePath.lastIndexOf("/") + 1).replace(/^\.\//, "")
    : "";

  doc.querySelectorAll("img[src]").forEach((img) => {
    const rawSrc = (img.getAttribute("src") || "").trim();
    if (!rawSrc || rawSrc.startsWith("data:")) return;

    let resolved = rawSrc;
    if (!/^(https?:\/\/|\/|\.\/|\.\.\/)/.test(rawSrc)) {
      resolved =
        baseDir && !rawSrc.startsWith(baseDir)
          ? `${baseDir}${rawSrc}`
          : rawSrc;
    }

    const normalized = normalizeAssetPath(resolved);
    if (normalized) urls.push(normalized);
  });

  return urls;
}

function getLessonAssetUrls() {
  const urls = new Set();

  for (const lesson of lessonCatalog) {
    const normalizedContent = normalizeAssetPath(lesson.contentFile);
    if (normalizedContent) urls.add(normalizedContent);

    if (Array.isArray(lesson.images)) {
      for (const rawImg of lesson.images) {
        const normalizedImg = normalizeAssetPath(rawImg);
        if (normalizedImg) urls.add(normalizedImg);
      }
    }
  }

  return [...urls];
}

function getAllSongAssetUrls() {
  const urls = new Set();

  for (const song of songCatalog) {
    for (const raw of [song.lyricsFile, song.sheetMusicFile]) {
      const normalized = normalizeAssetPath(raw);
      if (normalized) urls.add(normalized);
    }
  }

  for (const lessonUrl of getLessonAssetUrls()) {
    urls.add(lessonUrl);
  }

  return [...urls];
}

let isDownloadingOffline = false;
let isDownloadingLessonsOffline = false;

async function cacheAssetUrls(urls, btnEl, labels) {
  const cache = await caches.open(OFFLINE_LYRICS_CACHE);
  const queue = [...urls];
  const seen = new Set(queue);
  let completed = 0;
  let saved = 0;
  let skipped = 0;
  let failed = 0;
  const concurrency = 6;
  let cursor = 0;

  const updateLabel = () => {
    btnEl.textContent = `${labels.progress} ${completed} / ${queue.length}`;
  };

  updateLabel();

  async function worker() {
    while (cursor < queue.length) {
      const idx = cursor++;
      const url = queue[idx];
      try {
        const existing = await cache.match(url);
        if (existing && existing.ok) {
          skipped += 1;
          if (url.endsWith(".html")) {
            const htmlText = await existing.clone().text();
            for (const imgUrl of extractSheetImageUrls(htmlText, url)) {
              if (!seen.has(imgUrl)) {
                seen.add(imgUrl);
                queue.push(imgUrl);
              }
            }
          }
        } else {
          const res = await fetch(url, { cache: "no-store" });
          if (res.ok) {
            const cloneForParse = res.clone();
            await cache.put(url, res);
            saved += 1;

            if (url.endsWith(".html")) {
              const htmlText = await cloneForParse.text();
              for (const imgUrl of extractSheetImageUrls(htmlText, url)) {
                if (!seen.has(imgUrl)) {
                  seen.add(imgUrl);
                  queue.push(imgUrl);
                }
              }
            }
          } else {
            failed += 1;
          }
        }
      } catch (_) {
        failed += 1;
      } finally {
        completed += 1;
        updateLabel();
      }
    }
  }

  await Promise.all(
    Array.from({ length: Math.min(concurrency, queue.length) }, worker)
  );

  const totalReady = saved + skipped;
  if (failed > 0) {
    btnEl.textContent = `Ready ${totalReady}/${queue.length} (${failed} missing)`;
  } else if (saved === 0 && skipped > 0) {
    btnEl.textContent = `${labels.already} (${skipped})`;
  } else {
    btnEl.textContent = `${labels.done} (${totalReady})`;
  }
}

async function downloadAllSongsOffline(btnEl) {
  if (!btnEl || isDownloadingOffline) return;

  if (!("caches" in window)) {
    btnEl.textContent = "Offline storage unsupported";
    return;
  }

  if (navigator.onLine === false) {
    btnEl.textContent = "Connect to internet to download";
    setTimeout(() => {
      btnEl.textContent = "Make all songs available offline";
    }, 3000);
    return;
  }

  const urls = getAllSongAssetUrls();
  if (urls.length === 0) {
    btnEl.textContent = "No song files found";
    return;
  }

  isDownloadingOffline = true;
  btnEl.disabled = true;

  try {
    await cacheAssetUrls(urls, btnEl, {
      progress: "Downloading offline...",
      already: "All songs already offline",
      done: "All songs available offline"
    });
  } finally {
    isDownloadingOffline = false;
    setTimeout(() => {
      if (!isDownloadingOffline) {
        btnEl.textContent = "Make all songs available offline";
        btnEl.disabled = false;
      }
    }, 4000);
  }
}

async function downloadAllLessonsOffline(btnEl) {
  if (!btnEl || isDownloadingLessonsOffline) return;

  if (!("caches" in window)) {
    btnEl.textContent = "Offline storage unsupported";
    return;
  }

  if (navigator.onLine === false) {
    btnEl.textContent = "Connect to internet to save";
    setTimeout(() => {
      btnEl.textContent = "Save all lessons offline";
    }, 3000);
    return;
  }

  const urls = getLessonAssetUrls();
  if (urls.length === 0) {
    btnEl.textContent = "No lesson files to save";
    return;
  }

  isDownloadingLessonsOffline = true;
  btnEl.disabled = true;

  try {
    await cacheAssetUrls(urls, btnEl, {
      progress: "Saving lessons...",
      already: "All lessons already offline",
      done: "All lessons saved offline"
    });
  } finally {
    isDownloadingLessonsOffline = false;
    setTimeout(() => {
      if (!isDownloadingLessonsOffline) {
        btnEl.textContent = "Save all lessons offline";
        btnEl.disabled = false;
      }
    }, 4000);
  }
}

downloadAllOfflineBtnEl?.addEventListener("click", () => {
  downloadAllSongsOffline(downloadAllOfflineBtnEl);
});

// Create containers dynamically if they aren't in index.html yet
let mainFiltersEl = document.getElementById("main-filters");
let subFiltersEl = document.getElementById("sub-filters");
let favoritesActionsEl = document.getElementById("favorites-actions");
let songViewerEl = document.getElementById("song-viewer");
let menuPageViewEl = document.getElementById("menu-page-view");
let lessonsViewEl = document.getElementById("lessons-view");

if (!mainFiltersEl) {
  mainFiltersEl = document.createElement("div");
  mainFiltersEl.id = "main-filters";
  (searchWrapperEl || searchInput).insertAdjacentElement("afterend", mainFiltersEl);
}

if (!subFiltersEl) {
  subFiltersEl = document.createElement("div");
  subFiltersEl.id = "sub-filters";
  mainFiltersEl.insertAdjacentElement("afterend", subFiltersEl);
}

if (!favoritesActionsEl) {
  favoritesActionsEl = document.createElement("div");
  favoritesActionsEl.id = "favorites-actions";
  favoritesActionsEl.className = "favorites-actions";
  favoritesActionsEl.style.display = "none";
  subFiltersEl.insertAdjacentElement("afterend", favoritesActionsEl);
}

if (!songViewerEl) {
  songViewerEl = document.createElement("section");
  songViewerEl.id = "song-viewer";
  songViewerEl.style.display = "none";
  document.body.appendChild(songViewerEl);
}

// Group library elements into #library-view so we can switch between views
let libraryViewEl = document.getElementById("library-view");
if (!libraryViewEl) {
  libraryViewEl = document.createElement("div");
  libraryViewEl.id = "library-view";

  const titleRowEl = document.querySelector(".title-row");
  if (titleRowEl) {
    titleRowEl.parentNode.insertBefore(libraryViewEl, titleRowEl);
    libraryViewEl.appendChild(titleRowEl);
  }
  if (searchWrapperEl) {
    libraryViewEl.appendChild(searchWrapperEl);
  } else if (searchInput) {
    libraryViewEl.appendChild(searchInput);
  }
  libraryViewEl.appendChild(mainFiltersEl);
  libraryViewEl.appendChild(subFiltersEl);
  libraryViewEl.appendChild(favoritesActionsEl);
  if (songListEl) libraryViewEl.appendChild(songListEl);
}
libraryViewEl.style.display = "none";

if (!menuPageViewEl) {
  menuPageViewEl = document.createElement("section");
  menuPageViewEl.id = "menu-page-view";
  menuPageViewEl.className = "menu-page-view";
  menuPageViewEl.style.display = "none";
  libraryViewEl.insertAdjacentElement("beforebegin", menuPageViewEl);
}

if (!lessonsViewEl) {
  lessonsViewEl = document.createElement("section");
  lessonsViewEl.id = "lessons-view";
  lessonsViewEl.className = "lessons-view";
  lessonsViewEl.style.display = "none";
  libraryViewEl.insertAdjacentElement("afterend", lessonsViewEl);
}

// Keep #menu-page-view, #lessons-view, and #song-viewer outside #library-view
const viewRoot = libraryViewEl?.parentNode || document.body;
if (menuPageViewEl && menuPageViewEl.parentNode !== viewRoot) {
  viewRoot.insertBefore(menuPageViewEl, libraryViewEl);
}
if (lessonsViewEl && lessonsViewEl.parentNode !== viewRoot) {
  libraryViewEl.insertAdjacentElement("afterend", lessonsViewEl);
}
if (songViewerEl && songViewerEl.parentNode !== viewRoot) {
  const anchor = lessonsViewEl?.parentNode === viewRoot ? lessonsViewEl : libraryViewEl;
  anchor.insertAdjacentElement("afterend", songViewerEl);
}

// Wrap header, search, and filters in #sticky-header so they stay pinned while scrolling
let stickyHeaderEl = document.getElementById("sticky-header");
if (!stickyHeaderEl && songListEl) {
  stickyHeaderEl = document.createElement("div");
  stickyHeaderEl.id = "sticky-header";

  const titleRowEl = libraryViewEl.querySelector(".title-row");
  if (titleRowEl) {
    stickyHeaderEl.appendChild(titleRowEl);
  }
  if (searchWrapperEl) {
    stickyHeaderEl.appendChild(searchWrapperEl);
  } else if (searchInput) {
    stickyHeaderEl.appendChild(searchInput);
  }
  stickyHeaderEl.appendChild(mainFiltersEl);
  stickyHeaderEl.appendChild(subFiltersEl);
  stickyHeaderEl.appendChild(favoritesActionsEl);

  libraryViewEl.insertBefore(stickyHeaderEl, songListEl);
}

function setActiveView(viewName) {
  const isMenu = viewName === "menu";
  const isLibrary = viewName === "library";
  const isLessons = viewName === "lessons";
  const isSong = viewName === "song";

  menuPageViewEl.style.display = isMenu ? "flex" : "none";
  libraryViewEl.style.display = isLibrary ? "block" : "none";
  lessonsViewEl.style.display = isLessons ? "block" : "none";

  if (isSong) {
    songViewerEl.style.display = "block";
    songViewerEl.style.width = "100%";
    songViewerEl.style.minHeight = "60dvh";
    songViewerEl.style.visibility = "visible";
    songViewerEl.style.opacity = "1";
  } else {
    songViewerEl.style.display = "none";
  }

  if (!isSong) songViewerEl.innerHTML = "";
  if (!isLessons) lessonsViewEl.innerHTML = "";

  document.body.style.overflow = isLibrary ? "hidden" : "auto";
  window.scrollTo({ top: 0, behavior: "instant" });
}

/* --- Horizontal Drag-to-Scroll for Main & Sub-Filter Strips --- */
function enableHorizontalDragScroll(rowEl) {
  if (!rowEl || rowEl.dataset.dragScrollBound === "true") return;
  rowEl.dataset.dragScrollBound = "true";

  let isDown = false;
  let startX = 0;
  let startScrollLeft = 0;
  let hasDragged = false;

  rowEl.addEventListener("mousedown", (e) => {
    if (e.button !== 0) return;
    isDown = true;
    hasDragged = false;
    startX = e.pageX - rowEl.offsetLeft;
    startScrollLeft = rowEl.scrollLeft;
    rowEl.classList.add("is-dragging");
  });

  window.addEventListener("mousemove", (e) => {
    if (!isDown) return;
    const x = e.pageX - rowEl.offsetLeft;
    const walk = x - startX;
    if (Math.abs(walk) > 5) {
      hasDragged = true;
    }
    if (hasDragged) {
      e.preventDefault();
      rowEl.scrollLeft = startScrollLeft - walk * 1.2;
    }
  });

  window.addEventListener("mouseup", () => {
    if (!isDown) return;
    isDown = false;
    rowEl.classList.remove("is-dragging");
    setTimeout(() => {
      hasDragged = false;
    }, 0);
  });

  rowEl.addEventListener(
    "click",
    (e) => {
      if (hasDragged) {
        e.preventDefault();
        e.stopPropagation();
      }
    },
    true
  );
}

enableHorizontalDragScroll(mainFiltersEl);
enableHorizontalDragScroll(subFiltersEl);

function renderVersionBadge() {
  const titleRowEl = document.querySelector(".title-row");
  if (!titleRowEl) return;

  const menuBtnEl = document.getElementById("menu-btn");
  const logoEl = titleRowEl.querySelector(".app-logo");
  const h1El = titleRowEl.querySelector("h1");

  let brandGroupEl = titleRowEl.querySelector(".brand-group");
  if (!brandGroupEl) {
    brandGroupEl = document.createElement("div");
    brandGroupEl.className = "brand-group";
    if (menuBtnEl && menuBtnEl.nextSibling) {
      titleRowEl.insertBefore(brandGroupEl, menuBtnEl.nextSibling);
    } else {
      titleRowEl.appendChild(brandGroupEl);
    }
  }

  if (logoEl && logoEl.parentNode !== brandGroupEl) {
    brandGroupEl.appendChild(logoEl);
  }

  let titleGroupEl = brandGroupEl.querySelector(".title-group");
  if (!titleGroupEl) {
    titleGroupEl = document.createElement("div");
    titleGroupEl.className = "title-group";
    brandGroupEl.appendChild(titleGroupEl);
  }

  if (h1El && h1El.parentNode !== titleGroupEl) {
    titleGroupEl.appendChild(h1El);
  }

  let badgeEl = document.getElementById("app-version");
  if (!badgeEl) {
    badgeEl = document.createElement("span");
    badgeEl.id = "app-version";
    badgeEl.className = "version-badge";
    titleGroupEl.appendChild(badgeEl);
  }
  badgeEl.textContent = APP_VERSION;

  const drawerMetaEl = sideDrawerEl?.querySelector(".drawer-meta");
  if (drawerMetaEl) {
    drawerMetaEl.textContent = `Offline Choir Library • ${APP_VERSION}`;
  }
}

function syncHeaderHeight() {
  if (stickyHeaderEl && libraryViewEl.style.display !== "none") {
    const h = Math.ceil(stickyHeaderEl.getBoundingClientRect().height);
    document.documentElement.style.setProperty("--header-h", `${h}px`);
  }
}

if (typeof ResizeObserver !== "undefined" && stickyHeaderEl) {
  const headerObserver = new ResizeObserver(syncHeaderHeight);
  headerObserver.observe(stickyHeaderEl);
}
window.addEventListener("resize", syncHeaderHeight);

/* --- Side Drawer & Settings --- */
let backdropHideTimer = null;

function setDrawerOpen(isOpen) {
  if (!sideDrawerEl || !drawerBackdropEl) return;

  if (backdropHideTimer) {
    clearTimeout(backdropHideTimer);
    backdropHideTimer = null;
  }

  if (isOpen) {
    drawerBackdropEl.hidden = false;
    requestAnimationFrame(() => {
      drawerBackdropEl.classList.add("is-open");
      sideDrawerEl.classList.add("is-open");
    });
    sideDrawerEl.setAttribute("aria-hidden", "false");
    menuBtn?.setAttribute("aria-expanded", "true");
    closeDrawerBtn?.focus();
  } else {
    sideDrawerEl.classList.remove("is-open");
    drawerBackdropEl.classList.remove("is-open");
    sideDrawerEl.setAttribute("aria-hidden", "true");
    menuBtn?.setAttribute("aria-expanded", "false");
    backdropHideTimer = setTimeout(() => {
      drawerBackdropEl.hidden = true;
    }, 250);
    menuBtn?.focus();
  }
}

function applyDarkMode(enabled) {
  document.body.classList.toggle("dark-mode", Boolean(enabled));
  if (darkModeToggleEl) {
    darkModeToggleEl.checked = Boolean(enabled);
  }
  try {
    localStorage.setItem(STORAGE_KEYS.darkMode, enabled ? "1" : "0");
  } catch (_) {
    // Ignore storage errors in restricted browsing modes
  }
}

function applyFontSize(size) {
  const validSizes = ["normal", "large", "xlarge"];
  const normalized = validSizes.includes(size) ? size : "normal";

  document.body.classList.remove("font-large", "font-xlarge");
  if (normalized === "large") {
    document.body.classList.add("font-large");
  } else if (normalized === "xlarge") {
    document.body.classList.add("font-xlarge");
  }

  if (fontSizeSelectEl) {
    fontSizeSelectEl.value = normalized;
  }

  try {
    localStorage.setItem(STORAGE_KEYS.fontSize, normalized);
  } catch (_) {
    // Ignore storage errors in restricted browsing modes
  }
}

function initPreferences() {
  let savedDark = false;
  let savedFont = "normal";

  try {
    savedDark = localStorage.getItem(STORAGE_KEYS.darkMode) === "1";
    savedFont = localStorage.getItem(STORAGE_KEYS.fontSize) || "normal";
  } catch (_) {
    // Fallback to defaults if storage is unavailable
  }

  applyDarkMode(savedDark);
  applyFontSize(savedFont);
}

async function forceRefreshCache() {
  if (refreshCacheBtnEl) {
    refreshCacheBtnEl.disabled = true;
    refreshCacheBtnEl.textContent = "Refreshing...";
  }

  try {
    if ("caches" in window) {
      const cacheKeys = await caches.keys();
      await Promise.all(cacheKeys.map((key) => caches.delete(key)));
    }

    if ("serviceWorker" in navigator) {
      const registrations = await navigator.serviceWorker.getRegistrations();
      await Promise.all(registrations.map((reg) => reg.unregister()));
    }
  } catch (_) {
    // Still attempt a clean reload even if cache/SW cleanup encounters an error
  }

  window.location.reload();
}

openMenuPageDrawerBtnEl?.addEventListener("click", () => {
  setDrawerOpen(false);
  showMenuPage();
});

menuBtn?.addEventListener("click", () => setDrawerOpen(true));
closeDrawerBtn?.addEventListener("click", () => setDrawerOpen(false));
drawerBackdropEl?.addEventListener("click", () => setDrawerOpen(false));

document.addEventListener("keydown", (e) => {
  if (e.key === "Escape" && sideDrawerEl?.classList.contains("is-open")) {
    setDrawerOpen(false);
  }
});

darkModeToggleEl?.addEventListener("change", (e) => {
  applyDarkMode(e.target.checked);
});

fontSizeSelectEl?.addEventListener("change", (e) => {
  applyFontSize(e.target.value);
});

refreshCacheBtnEl?.addEventListener("click", forceRefreshCache);

/* --- Menu Page & Choral Workshop --- */
function showMenuPage() {
  resetClearFavoritesConfirmation();
  activeLesson = null;
  setActiveView("menu");

  menuPageViewEl.innerHTML = `
    <div class="menu-page-card">
      <div class="menu-page-header">
        <img src="assets/choir-logo-2024.png" alt="Misericordia Choir Logo" class="app-logo" />
        <div>
          <h1 class="menu-page-title">Misericordia <span class="version-badge">${escapeHtml(APP_VERSION)}</span></h1>
          <p class="menu-page-subtitle">Choose where you want to start</p>
        </div>
      </div>

      <div class="menu-options-grid">
        <button type="button" id="menu-open-songbook-btn" class="menu-option-btn">
          <strong>Songbook</strong>
          <span>Browse Mass parts, liturgical seasons, lyrics, and favorites.</span>
        </button>

        <button type="button" id="menu-open-lessons-btn" class="menu-option-btn">
          <strong>Choral Workshop</strong>
          <span>Learn more about music theory and reading sheet music for the choir.</span>
        </button>
      </div>
    </div>
  `;

  document.getElementById("menu-open-songbook-btn")?.addEventListener("click", showLibraryView);
  document.getElementById("menu-open-lessons-btn")?.addEventListener("click", showLessonsView);
}

function getLessonLevelLabel(level) {
  if (level === "intermediate") return "Intermediate";
  return "Basic";
}

function renderLessonCards(containerEl) {
  if (!containerEl) return;

  const filteredLessons = lessonCatalog.filter((lesson) => {
    if (activeLessonLevel === "all") return true;
    return (lesson.level || "basic") === activeLessonLevel;
  });

  if (filteredLessons.length === 0) {
    containerEl.innerHTML = `<div class="lesson-card"><strong>No lessons in this level yet.</strong></div>`;
    return;
  }

  containerEl.innerHTML = filteredLessons
    .map((lesson) => {
      const originalIndex = lessonCatalog.indexOf(lesson);
      const levelPrefix = `${getLessonLevelLabel(lesson.level)} – `;
      const displayTitle = lesson.title.startsWith(levelPrefix)
        ? lesson.title
        : `${levelPrefix}${lesson.title}`;

      return `
        <button type="button" class="lesson-card" data-lesson-index="${originalIndex}">
          <strong>${escapeHtml(displayTitle)}</strong>
          <span>${escapeHtml(lesson.summary || "")}</span>
        </button>
      `;
    })
    .join("");

  containerEl.querySelectorAll(".lesson-card").forEach((btn) => {
    btn.addEventListener("click", () => {
      const idx = Number(btn.getAttribute("data-lesson-index"));
      const lesson = lessonCatalog[idx];
      if (lesson) openLesson(lesson);
    });
  });
}

function showLessonsView() {
  resetClearFavoritesConfirmation();
  activeLesson = null;
  setActiveView("lessons");

  if (!Array.isArray(lessonCatalog) || lessonCatalog.length === 0) {
    lessonsViewEl.innerHTML = `
      <div class="lessons-page">
        <div class="song-page-top-bar">
          <button type="button" id="lessons-back-menu-btn" class="return-btn">← Menu Page</button>
        </div>
        <h2 class="song-page-title">Choral Workshop</h2>
        <p class="menu-page-subtitle">Lessons could not be loaded yet.</p>
      </div>
    `;
    document.getElementById("lessons-back-menu-btn")?.addEventListener("click", showMenuPage);
    return;
  }

  const filterButtonsHtml = LESSON_LEVEL_FILTERS.map(
    (item) => `
      <button
        type="button"
        class="${activeLessonLevel === item.value ? "active" : ""}"
        data-lesson-level="${item.value}"
      >${escapeHtml(item.label)}</button>
    `
  ).join("");

  lessonsViewEl.innerHTML = `
    <div class="lessons-page">
      <div class="song-page-top-bar">
        <button type="button" id="lessons-back-menu-btn" class="return-btn">← Menu Page</button>
        <button type="button" id="save-all-lessons-offline-btn" class="return-btn">Save all lessons offline</button>
      </div>
      <h2 class="song-page-title">Choral Workshop</h2>
      <p class="menu-page-subtitle">Learn more about music theory and reading sheet music for the choir.</p>
      <div id="lesson-filters" class="lesson-filters">${filterButtonsHtml}</div>
      <div id="lessons-list" class="lessons-list"></div>
    </div>
  `;

  document.getElementById("lessons-back-menu-btn")?.addEventListener("click", showMenuPage);
  const saveLessonsBtn = document.getElementById("save-all-lessons-offline-btn");
  saveLessonsBtn?.addEventListener("click", () => downloadAllLessonsOffline(saveLessonsBtn));

  const lessonFiltersEl = document.getElementById("lesson-filters");
  const lessonsListEl = document.getElementById("lessons-list");
  enableHorizontalDragScroll(lessonFiltersEl);

  lessonFiltersEl?.querySelectorAll("button[data-lesson-level]").forEach((btn) => {
    btn.addEventListener("click", () => {
      activeLessonLevel = btn.getAttribute("data-lesson-level") || "all";
      lessonFiltersEl.querySelectorAll("button").forEach((b) => {
        b.classList.toggle("active", b === btn);
      });
      renderLessonCards(lessonsListEl);
    });
  });

  renderLessonCards(lessonsListEl);
}

async function openLesson(lesson) {
  activeLesson = lesson;
  window.scrollTo({ top: 0, behavior: "instant" });

  const levelPrefix = `${getLessonLevelLabel(lesson.level)} – `;
  const displayTitle = lesson.title.startsWith(levelPrefix)
    ? lesson.title
    : `${levelPrefix}${lesson.title}`;

  lessonsViewEl.innerHTML = `
    <div class="lessons-page">
      <div class="song-page-top-bar">
        <button type="button" id="lesson-back-list-btn" class="return-btn">← All Workshops</button>
        <button type="button" id="lesson-back-menu-btn" class="return-btn">Menu Page</button>
      </div>
      <h2 class="song-page-title">${escapeHtml(displayTitle)}</h2>
      <div id="lesson-content-panel" class="song-content-panel">Loading...</div>
    </div>
  `;

  document.getElementById("lesson-back-list-btn")?.addEventListener("click", showLessonsView);
  document.getElementById("lesson-back-menu-btn")?.addEventListener("click", showMenuPage);

  const panel = document.getElementById("lesson-content-panel");
  if (!panel) return;

  const validImages = Array.isArray(lesson.images)
    ? lesson.images.filter((src) => typeof src === "string" && src.trim() !== "")
    : [];

  if (validImages.length > 0) {
    panel.innerHTML = `<div class="lesson-images">${validImages
      .map((src, index) => {
        const normalized = escapeHtml(normalizeAssetPath(src));
        const alt = escapeHtml(`${displayTitle} — Page ${index + 1}`);
        return `<img src="${normalized}" alt="${alt}" loading="lazy" />`;
      })
      .join("")}</div>`;
  } else if (lesson.contentFile) {
    await loadAssetContent(lesson.contentFile, panel, true);
  } else if (lesson.contentHtml) {
    panel.innerHTML = lesson.contentHtml;
  } else {
    panel.innerHTML = `<p class="menu-page-subtitle">Lesson available soon.</p>`;
  }
}

/* --- Library & Reader Logic --- */
function renderMainFilters() {
  const prevScrollLeft = mainFiltersEl.scrollLeft;
  mainFiltersEl.innerHTML = "";

  const topButtons = [
    { label: "All", group: "all" },
    { label: "Order of the Mass", group: "mass" },
    { label: "Liturgical Seasons", group: "season" },
    { label: "Favorites", group: "favorites" }
  ];

  topButtons.forEach((btnInfo) => {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.textContent = btnInfo.label;
    if (activeGroup === btnInfo.group || appliedFilterGroup === btnInfo.group) {
      btn.classList.add("active");
    }

    btn.addEventListener("click", () => {
      const groupChanged = activeGroup !== btnInfo.group;
      activeGroup = btnInfo.group;
      resetClearFavoritesConfirmation();

      if (btnInfo.group === "all") {
        appliedFilterGroup = null;
        appliedSubCategory = null;
        renderMainFilters();
        renderSubFilters({ resetScroll: groupChanged });
        renderFavoritesActions();
        renderSongs();
        syncHeaderHeight();
        return;
      }

      if (btnInfo.group === "favorites") {
        appliedFilterGroup = "favorites";
        appliedSubCategory = null;
        renderMainFilters();
        renderSubFilters({ resetScroll: groupChanged });
        renderFavoritesActions();
        renderSongs();
        syncHeaderHeight();
        return;
      }

      if (appliedFilterGroup === "favorites") {
        appliedFilterGroup = null;
      }

      renderMainFilters();
      renderSubFilters({ resetScroll: groupChanged });
      renderFavoritesActions();
      renderSongs();
      syncHeaderHeight();
    });

    mainFiltersEl.appendChild(btn);
  });

  mainFiltersEl.scrollLeft = prevScrollLeft;
}

function renderSubFilters(options = {}) {
  const { resetScroll = false } = options;
  const prevScrollLeft = resetScroll ? 0 : subFiltersEl.scrollLeft;

  if (activeGroup === "favorites") {
    subFiltersEl.innerHTML = "";
    subFiltersEl.style.display = "none";
    subFiltersEl.scrollLeft = 0;
    return;
  }

  subFiltersEl.style.display = "flex";
  subFiltersEl.innerHTML = "";

  let items = LANGUAGE_CATEGORIES;
  if (activeGroup === "mass") {
    items = MASS_CATEGORIES;
  } else if (activeGroup === "season") {
    items = SEASON_CATEGORIES;
  }

  items.forEach((categoryName) => {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.textContent = categoryName;

    if (appliedFilterGroup === activeGroup && appliedSubCategory === categoryName) {
      btn.classList.add("active");
    }

    btn.addEventListener("click", () => {
      resetClearFavoritesConfirmation();
      if (appliedFilterGroup === activeGroup && appliedSubCategory === categoryName) {
        appliedSubCategory = null;
        if (activeGroup === "all") {
          appliedFilterGroup = null;
        }
      } else {
        appliedFilterGroup = activeGroup;
        appliedSubCategory = categoryName;
      }

      renderSubFilters({ resetScroll: false });
      renderFavoritesActions();
      renderSongs();
      syncHeaderHeight();
    });

    subFiltersEl.appendChild(btn);
  });

  if (!resetScroll) {
    subFiltersEl.scrollLeft = prevScrollLeft;
    requestAnimationFrame(() => {
      subFiltersEl.scrollLeft = prevScrollLeft;
    });
  } else {
    subFiltersEl.scrollLeft = 0;
  }
}

function renderFavoritesActions() {
  if (!favoritesActionsEl) return;
  favoritesActionsEl.innerHTML = "";

  if (appliedFilterGroup !== "favorites" || favoriteTitles.length === 0) {
    resetClearFavoritesConfirmation();
    favoritesActionsEl.style.display = "none";
    return;
  }

  favoritesActionsEl.style.display = "flex";

  const clearBtn = document.createElement("button");
  clearBtn.type = "button";
  clearBtn.className = confirmClearFavorites
    ? "clear-favorites-btn is-confirming"
    : "clear-favorites-btn";
  clearBtn.textContent = confirmClearFavorites
    ? "Tap again to clear all favorites"
    : "Clear All Favorites";

  clearBtn.addEventListener("click", () => {
    if (!confirmClearFavorites) {
      confirmClearFavorites = true;
      if (confirmClearTimeoutId) {
        clearTimeout(confirmClearTimeoutId);
      }
      confirmClearTimeoutId = setTimeout(() => {
        confirmClearFavorites = false;
        confirmClearTimeoutId = null;
        renderFavoritesActions();
        syncHeaderHeight();
      }, 4000);
      renderFavoritesActions();
      syncHeaderHeight();
      return;
    }

    clearAllFavorites();
    renderFavoritesActions();
    renderSongs();
    syncHeaderHeight();
  });

  favoritesActionsEl.appendChild(clearBtn);
}

function matchesFilter(song) {
  if (appliedFilterGroup === "favorites") {
    if (!isFavoriteSong(song.title)) {
      return false;
    }
  } else if (appliedFilterGroup === "all" && appliedSubCategory) {
    const langs = Array.isArray(song.language)
      ? song.language
      : song.language
        ? [song.language]
        : [];
    if (!langs.includes(appliedSubCategory)) {
      return false;
    }
  } else if (appliedFilterGroup === "mass" && appliedSubCategory) {
    if (!song.massPart || !song.massPart.includes(appliedSubCategory)) {
      return false;
    }
  } else if (appliedFilterGroup === "season" && appliedSubCategory) {
    if (!song.seasons || !song.seasons.includes(appliedSubCategory)) {
      return false;
    }
  }

  if (searchQuery.trim() !== "") {
    const q = searchQuery.trim().toLowerCase();
    const inTitle = song.title.trim().toLowerCase().startsWith(q);
    if (!inTitle) return false;
  }

  return true;
}

function compareSongTitlesNaturally(a, b) {
  return a.title.trim().localeCompare(b.title.trim(), undefined, {
    sensitivity: "base",
    numeric: true
  });
}

function renderSongs() {
  if (!songListEl) return;
  songListEl.innerHTML = "";
  const filtered = songCatalog.filter(matchesFilter);

  filtered.sort(compareSongTitlesNaturally);

  if (filtered.length === 0) {
    const emptyMessage =
      appliedFilterGroup === "favorites" && searchQuery.trim() === ""
        ? "No favorite songs yet. Open a song and tap ★ to save it to your lineup."
        : "No matching songs found.";
    songListEl.innerHTML = `<li class="song-card">${emptyMessage}</li>`;
    return;
  }

  filtered.forEach((song) => {
    const li = document.createElement("li");
    li.className = "song-card";

    const titleEl = document.createElement("strong");
    titleEl.textContent = song.title;

    li.appendChild(titleEl);

    li.addEventListener("click", () => openSong(song));
    songListEl.appendChild(li);
  });
}

function extractFragmentHtml(rawHtml) {
  const trimmed = rawHtml.trim();
  if (!trimmed) return "";

  if (/<body[\s>]/i.test(trimmed)) {
    const parser = new DOMParser();
    const doc = parser.parseFromString(trimmed, "text/html");
    doc.querySelectorAll("script").forEach((el) => el.remove());
    return doc.body ? doc.body.innerHTML : trimmed;
  }

  return trimmed;
}

async function readOfflineCache(normalizedPath) {
  if (!("caches" in window)) return null;
  const offlineCache = await caches.open(OFFLINE_LYRICS_CACHE);
  return (await offlineCache.match(normalizedPath)) || (await caches.match(normalizedPath));
}

async function loadAssetContent(filePath, targetEl, isHtml = false, token = null) {
  const normalizedPath = normalizeAssetPath(filePath);
  if (!normalizedPath) {
    targetEl.textContent = "Not available for this item yet.";
    return;
  }

  targetEl.hidden = false;
  targetEl.style.display = "block";
  targetEl.style.visibility = "visible";
  targetEl.style.opacity = "1";
  targetEl.textContent = "Loading...";

  try {
    const isLocal =
      location.hostname === "127.0.0.1" || location.hostname === "localhost";
    const fetchUrl = isLocal
      ? `${normalizedPath}${normalizedPath.includes("?") ? "&" : "?"}v=${Date.now()}`
      : normalizedPath;

    let response = null;
    try {
      response = await fetch(fetchUrl, {
        cache: isLocal ? "no-store" : "default"
      });
      if (!response.ok) {
        response = await readOfflineCache(normalizedPath);
      }
    } catch (_) {
      response = await readOfflineCache(normalizedPath);
    }

    if (token !== null && token !== activeLoadToken) return;
    if (!response || !response.ok) {
      throw new Error(response ? `HTTP ${response.status}` : "Offline cache miss");
    }

    const content = await response.text();
    if (token !== null && token !== activeLoadToken) return;

    if (!content || !content.trim()) {
      targetEl.textContent = `File is empty (${normalizedPath}).`;
      return;
    }

    targetEl.hidden = false;
    if (isHtml || normalizedPath.endsWith(".html")) {
      targetEl.innerHTML = extractFragmentHtml(content);
    } else {
      targetEl.innerHTML = `<pre style="white-space: pre-wrap; font-family: inherit;">${escapeHtml(content)}</pre>`;
    }
  } catch (err) {
    if (token !== null && token !== activeLoadToken) return;
    console.warn("Failed to load asset:", normalizedPath, err);
    targetEl.textContent = `Not available offline yet: ${normalizedPath}. Open Menu → "Make all songs available offline" while connected.`;
  }
}

function escapeHtml(str) {
  return String(str)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;");
}

function ensureLibraryRendered() {
  if (libraryInitialized) return;
  updateClearSearchButton();
  renderMainFilters();
  renderSubFilters({ resetScroll: true });
  renderFavoritesActions();
  renderSongs();
  libraryInitialized = true;
}

function showLibraryView() {
  setActiveView("library");
  ensureLibraryRendered();
  renderFavoritesActions();
  renderSongs();
  if (songListEl) songListEl.scrollTop = 0;
  syncHeaderHeight();
}

function openSong(song) {
  resetClearFavoritesConfirmation();
  setActiveView("song");

  const initialFav = isFavoriteSong(song.title);

  songViewerEl.innerHTML = `
    <div class="song-page">
      <div class="song-page-top-bar">
        <button type="button" id="close-song-btn" class="return-btn">← Back to List</button>
        <button
          type="button"
          id="favorite-song-btn"
          class="favorite-toggle-btn ${initialFav ? "is-favorite" : ""}"
          aria-pressed="${initialFav ? "true" : "false"}"
          aria-label="${initialFav ? "Remove from Favorites" : "Add to Favorites"}"
        >${initialFav ? "★" : "☆"}</button>
      </div>
      <h2 class="song-page-title">${escapeHtml(song.title)}</h2>

      <div class="song-tabs">
        <button type="button" id="tab-lyrics-btn" class="active">Lyrics</button>
        <button type="button" id="tab-sheet-btn">Sheet Music</button>
      </div>

      <div id="song-content-panel" class="song-content-panel"></div>
    </div>
  `;

  const contentPanel = document.getElementById("song-content-panel");
  const lyricsBtn = document.getElementById("tab-lyrics-btn");
  const sheetBtn = document.getElementById("tab-sheet-btn");
  const closeBtn = document.getElementById("close-song-btn");
  const favBtn = document.getElementById("favorite-song-btn");

  const syncFavoriteButton = () => {
    const favored = isFavoriteSong(song.title);
    favBtn.textContent = favored ? "★" : "☆";
    favBtn.classList.toggle("is-favorite", favored);
    favBtn.setAttribute("aria-pressed", favored ? "true" : "false");
    favBtn.setAttribute("aria-label", favored ? "Remove from Favorites" : "Add to Favorites");
  };

  favBtn.addEventListener("click", () => {
    toggleFavoriteSong(song.title);
    syncFavoriteButton();
  });

  const showLyrics = () => {
    const token = ++activeLoadToken;
    lyricsBtn.classList.add("active");
    sheetBtn.classList.remove("active");
    loadAssetContent(song.lyricsFile, contentPanel, true, token);
  };

  const showSheetMusic = () => {
    const token = ++activeLoadToken;
    sheetBtn.classList.add("active");
    lyricsBtn.classList.remove("active");
    loadAssetContent(song.sheetMusicFile, contentPanel, true, token);
  };

  lyricsBtn.addEventListener("click", showLyrics);
  sheetBtn.addEventListener("click", showSheetMusic);
  closeBtn.addEventListener("click", () => {
    activeLoadToken += 1;
    showLibraryView();
  });

  showLyrics();
}

searchInput?.addEventListener("input", (e) => {
  searchQuery = e.target.value;
  updateClearSearchButton();
  renderSongs();
});

clearSearchBtnEl?.addEventListener("click", () => {
  if (!searchInput) return;
  searchInput.value = "";
  searchQuery = "";
  updateClearSearchButton();
  renderSongs();
  searchInput.focus();
});

// Initial render: open Menu Page first
initPreferences();
renderVersionBadge();
showMenuPage();
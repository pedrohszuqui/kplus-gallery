import { invoke } from "@tauri-apps/api/core";
import {
  createFirebaseSync,
  utf8ByteLength,
  FIRESTORE_MAX_DOC_BYTES,
  FIRESTORE_SAFE_DOC_BYTES,
} from "./firebaseSync.js";

const STORAGE_PREFIX = "galeria_livros_sync_v3_";
const PAGE_SIZE = 36;
const STATUS_OPTIONS = ["Devolvido", "Lendo", "Quero ler", "Lido", "Emprestado", "Comprado"];
const PALETTE = [
  "#5a2e2e", "#2d4a5a", "#3d5239", "#5c4529",
  "#433457", "#6b3a2e", "#2a4e4e", "#4e3a32"
];
const MONTHS_PT = [
  "jan.", "fev.", "mar.", "abr.", "mai.", "jun.",
  "jul.", "ago.", "set.", "out.", "nov.", "dez."
];

const isTauri = () => typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;

let activeScope = "guest";
let baseBooks = [];
let baseById = new Map();
let store = createEmptyStore();
let books = [];
let pendingDeleteId = null;
let activeModalBookId = null;
let lookupSource = "goodreads";
let lastLookupResults = [];
let discoverState = {
  mode: "series", // "series" | "author" | "custom"
  series: "",
  targetVolume: "",
  author: "",
  source: "goodreads",
  results: [],
};
let toastTimer = null;

const state = {
  view: "gallery",
  search: "",
  author: "",
  series: "",
  status: "",
  sort: "date_desc",
  coverFilter: "all",
  favoritesOnly: false,
  fanficsOnly: false,
  showAll: false,
  page: 1,
};

const els = {
  kicker: document.getElementById("statsKicker"),
  btnThemeToggle: document.getElementById("btnThemeToggle"),
  btnCloudSync: document.getElementById("btnCloudSync"),
  syncPillLabel: document.getElementById("syncPillLabel"),
  btnAddBook: document.getElementById("btnAddBook"),
  btnAddFanfic: document.getElementById("btnAddFanfic"),
  btnBackup: document.getElementById("btnBackup"),
  btnCheckUpdate: document.getElementById("btnCheckUpdate"),
  btnCheckUpdateLabel: document.getElementById("btnCheckUpdateLabel"),
  updateDot: document.getElementById("updateDot"),
  updateModal: document.getElementById("updateModal"),
  updateCurrentVer: document.getElementById("updateCurrentVer"),
  updateLatestVer: document.getElementById("updateLatestVer"),
  updatePlatform: document.getElementById("updatePlatform"),
  updateStatusBox: document.getElementById("updateStatusBox"),
  updateNotesWrap: document.getElementById("updateNotesWrap"),
  updateNotesBox: document.getElementById("updateNotesBox"),
  updateAssetInfo: document.getElementById("updateAssetInfo"),
  linkUpdateRelease: document.getElementById("linkUpdateRelease"),
  linkDownloadUpdate: document.getElementById("linkDownloadUpdate"),
  btnRecheckUpdate: document.getElementById("btnRecheckUpdate"),
  btnApplyUpdate: document.getElementById("btnApplyUpdate"),
  btnGallery: document.getElementById("btnViewGallery"),
  btnSeries: document.getElementById("btnViewSeries"),
  search: document.getElementById("searchInput"),
  author: document.getElementById("authorFilter"),
  series: document.getElementById("seriesFilter"),
  statusFilter: document.getElementById("statusFilter"),
  sort: document.getElementById("sortSelect"),
  reset: document.getElementById("btnReset"),
  chipAll: document.getElementById("chipAll"),
  chipFanfics: document.getElementById("chipFanfics"),
  chipFavorites: document.getElementById("chipFavorites"),
  chipWithCover: document.getElementById("chipWithCover"),
  chipNoCover: document.getElementById("chipNoCover"),
  chipShowAll: document.getElementById("chipShowAll"),
  summary: document.getElementById("resultSummary"),
  content: document.getElementById("contentArea"),
  pagination: document.getElementById("paginationBar"),
  toast: document.getElementById("toast"),
  bookModal: document.getElementById("bookModal"),
  modalBody: document.getElementById("modalBody"),
  discoverModal: document.getElementById("discoverModal"),
  discoverKicker: document.getElementById("discoverKicker"),
  discoverTitle: document.getElementById("discoverTitle"),
  discoverDefaultStatus: document.getElementById("discoverDefaultStatus"),
  discoverSearchForm: document.getElementById("discoverSearchForm"),
  discoverQuery: document.getElementById("discoverQuery"),
  btnRunDiscover: document.getElementById("btnRunDiscover"),
  discoverStatus: document.getElementById("discoverStatus"),
  discoverResults: document.getElementById("discoverResults"),
  editorModal: document.getElementById("editorModal"),
  editorTitle: document.getElementById("editorTitle"),
  editorKicker: document.getElementById("editorKicker"),
  btnCloseEditor: document.getElementById("btnCloseEditor"),
  btnCancelEditor: document.getElementById("btnCancelEditor"),
  lookupForm: document.getElementById("lookupForm"),
  lookupQuery: document.getElementById("lookupQuery"),
  btnRunLookup: document.getElementById("btnRunLookup"),
  lookupStatus: document.getElementById("lookupStatus"),
  lookupResults: document.getElementById("lookupResults"),
  bookForm: document.getElementById("bookForm"),
  fieldId: document.getElementById("fieldId"),
  fieldSource: document.getElementById("fieldSource"),
  fieldContentType: document.getElementById("fieldContentType"),
  fieldOrigin: document.getElementById("fieldOrigin"),
  fieldSourceUrl: document.getElementById("fieldSourceUrl"),
  fieldAsinIsbn: document.getElementById("fieldAsinIsbn"),
  fieldTitle: document.getElementById("fieldTitle"),
  fieldAuthor: document.getElementById("fieldAuthor"),
  fieldSeries: document.getElementById("fieldSeries"),
  seriesDatalist: document.getElementById("seriesDatalist"),
  fieldVolume: document.getElementById("fieldVolume"),
  fieldDateIso: document.getElementById("fieldDateIso"),
  fieldStatus: document.getElementById("fieldStatus"),
  fieldReadChapter: document.getElementById("fieldReadChapter"),
  fieldTotalChapters: document.getElementById("fieldTotalChapters"),
  fieldCover: document.getElementById("fieldCover"),
  fieldCustomLinks: document.getElementById("fieldCustomLinks"),
  fieldNotes: document.getElementById("fieldNotes"),
  coverPreviewBox: document.getElementById("coverPreviewBox"),
  confirmDeleteModal: document.getElementById("confirmDeleteModal"),
  confirmDeleteText: document.getElementById("confirmDeleteText"),
  backupModal: document.getElementById("backupModal"),
  btnExportJson: document.getElementById("btnExportJson"),
  inputImportMerge: document.getElementById("inputImportMerge"),
  btnRestoreDeleted: document.getElementById("btnRestoreDeleted"),
  btnRestoreSeed: document.getElementById("btnRestoreSeed"),
  backupStats: document.getElementById("backupStats"),
  cloudModal: document.getElementById("cloudModal"),
  cloudFeedback: document.getElementById("cloudFeedback"),
  cloudSignedOutView: document.getElementById("cloudSignedOutView"),
  cloudSignedInView: document.getElementById("cloudSignedInView"),
  cloudAuthForm: document.getElementById("cloudAuthForm"),
  cloudEmail: document.getElementById("cloudEmail"),
  cloudPassword: document.getElementById("cloudPassword"),
  btnCloudSignUp: document.getElementById("btnCloudSignUp"),
  btnCloudResetPwd: document.getElementById("btnCloudResetPwd"),
  cloudAvatar: document.getElementById("cloudAvatar"),
  cloudUserEmail: document.getElementById("cloudUserEmail"),
  btnForceSync: document.getElementById("btnForceSync"),
  btnCloudSignOut: document.getElementById("btnCloudSignOut"),
  quotaChanges: document.getElementById("quotaChanges"),
  quotaOps: document.getElementById("quotaOps"),
  quotaBytes: document.getElementById("quotaBytes"),
  quotaBar: document.getElementById("quotaBar"),
  quotaMeta: document.getElementById("quotaMeta"),
};

function createEmptyStore() {
  return {
    schemaVersion: 1,
    baseCatalog: [],
    overrides: {},
    customBooks: {},
    preferences: { view: "gallery", sort: "date_desc", showAll: false, updatedAt: 0 },
  };
}

function setBaseBooks(list) {
  baseBooks = Array.isArray(list) ? list : [];
  baseById = new Map(baseBooks.map((b) => [String(b.id), b]));
  store.baseCatalog = baseBooks;
}

function escapeHtml(str) {
  return String(str ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function sanitizeCoverUrl(url) {
  const clean = String(url ?? "").trim();
  if (!clean) return "";
  try {
    const parsed = new URL(clean);
    if (parsed.protocol === "https:" || parsed.protocol === "http:") return parsed.href;
  } catch {
    return "";
  }
  return "";
}

function normalizePastedLink(raw) {
  const trimmed = String(raw ?? "").trim().replace(/^[<("']+|[>)"'.,;]+$/g, "");
  if (!trimmed) return "";
  let candidate = trimmed;
  if (!/^[a-zA-Z][a-zA-Z\d+\-.]*:/.test(candidate)) {
    if (/^[a-zA-Z0-9-]+(\.[a-zA-Z0-9-]+)+(\/.*)?$/.test(candidate)) {
      candidate = `https://${candidate}`;
    } else {
      return "";
    }
  }
  try {
    const parsed = new URL(candidate);
    if (parsed.protocol === "https:" || parsed.protocol === "http:") {
      return parsed.href;
    }
  } catch {
    return "";
  }
  return "";
}

function parseCustomLinks(text) {
  const raw = String(text ?? "").trim();
  if (!raw) return [];
  const tokens = raw.split(/[\s\n\r]+/);
  const urls = [];
  const seen = new Set();
  for (const tok of tokens) {
    const u = normalizePastedLink(tok);
    if (u && !seen.has(u)) {
      seen.add(u);
      urls.push(u);
    }
  }
  return urls;
}

function formatCustomLinksText(urls) {
  return urls.join("\n");
}

function parseChapterNumber(val) {
  if (val === null || val === undefined || val === "") return 0;
  const n = Number(String(val).replace(",", "."));
  if (!Number.isFinite(n) || n <= 0) return 0;
  return Math.round(n * 10) / 10;
}

function parseTotalChapters(val) {
  if (val === null || val === undefined || val === "") return 0;
  const n = Math.floor(Number(String(val).replace(",", ".")));
  if (!Number.isFinite(n) || n <= 0) return 0;
  return n;
}

function isFanficBook(book) {
  return Boolean(
    book &&
    (book.contentType === "fanfic" || book.source === "scribblehub" || book.source === "ao3")
  );
}

function hasChapterTracking(book) {
  return Boolean(
    isFanficBook(book) ||
    Number(book?.readChapter || 0) > 0 ||
    Number(book?.totalChapters || 0) > 0
  );
}

function slugToTitle(slug) {
  return String(slug || "")
    .replace(/^\/+|\/+$/g, "")
    .split("-")
    .filter(Boolean)
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
    .join(" ");
}

function parseFanficUrlFallback(rawUrl) {
  const clean = normalizePastedLink(rawUrl);
  if (!clean) return null;
  try {
    const u = new URL(clean);
    const host = u.hostname.toLowerCase();
    if (host.includes("scribblehub.com")) {
      const mSeries = u.pathname.match(/\/series\/(\d+)(?:\/([^/?#]+))?/i);
      const mRead = u.pathname.match(/\/read\/(\d+)-([^/?#]+)/i);
      const id = mSeries?.[1] || mRead?.[1] || "";
      const slug = mSeries?.[2] || mRead?.[2] || "";
      const canonical = id && slug
        ? `https://www.scribblehub.com/series/${id}/${slug}/`
        : id
          ? `https://www.scribblehub.com/series/${id}/`
          : clean;
      return {
        source: "scribblehub",
        sourceUrl: canonical,
        asinIsbn: id ? `SH-${id}` : "",
        title: slug ? slugToTitle(slug) : "",
        contentType: "fanfic",
      };
    }
    if (host.includes("archiveofourown.org") || host.includes("ao3.org") || host.includes("archiveofourown.gay")) {
      const mWork = u.pathname.match(/\/works\/(\d+)/i);
      const id = mWork?.[1] || "";
      const canonical = id ? `https://archiveofourown.org/works/${id}` : clean;
      return {
        source: "ao3",
        sourceUrl: canonical,
        asinIsbn: id ? `AO3-${id}` : "",
        title: "",
        contentType: "fanfic",
      };
    }
  } catch {
    return null;
  }
  return null;
}

function formatChapterSummary(read, total) {
  const r = parseChapterNumber(read);
  const t = parseTotalChapters(total);
  if (t > 0) {
    if (r >= t) return `✓ Cap. ${r}/${t}`;
    return `Cap. ${r} / ${t}`;
  }
  if (r > 0) return `Lido até Cap. ${r}`;
  return "Cap. 0";
}

function platformBadgeHtml(book) {
  if (book.source === "scribblehub") {
    return `<span class="badge-platform platform-sh">Scribble Hub</span>`;
  }
  if (book.source === "ao3") {
    return `<span class="badge-platform platform-ao3">AO3</span>`;
  }
  if (book.contentType === "fanfic") {
    return `<span class="badge-platform platform-fic">Fanfic</span>`;
  }
  return "";
}

function showToast(msg) {
  els.toast.textContent = msg;
  els.toast.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    els.toast.hidden = true;
  }, 3200);
}

function todayIso() {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, "0");
  const d = String(now.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

function formatDatePt(iso) {
  if (!iso || !/^\d{4}-\d{2}-\d{2}$/.test(iso)) return "";
  const [y, m, d] = iso.split("-").map(Number);
  const mon = MONTHS_PT[m - 1];
  if (!mon) return iso;
  return `${d} de ${mon} de ${y}`;
}

function fallbackColor(str) {
  let h = 0;
  const s = String(str || "book");
  for (let i = 0; i < s.length; i++) h = ((h << 5) - h + s.charCodeAt(i)) | 0;
  return PALETTE[Math.abs(h) % PALETTE.length];
}

function rebuildMergedBooks() {
  const merged = [];
  const authorCounts = new Map();

  for (const base of baseBooks) {
    const key = String(base.id);
    const ov = store.overrides[key];
    if (ov && ov.deleted) continue;
    const activeOv = ov && !ov.restored ? ov : null;
    const book = activeOv
      ? {
          ...base,
          ...activeOv,
          id: key,
          isCustom: false,
          isEdited: true,
          cover: sanitizeCoverUrl(activeOv.cover !== undefined ? activeOv.cover : base.cover),
          source: String(activeOv.source || "seed"),
          sourceUrl: String(activeOv.sourceUrl || ""),
          asinIsbn: String(activeOv.asinIsbn || ""),
          contentType: String(activeOv.contentType || ""),
          readChapter: parseChapterNumber(activeOv.readChapter),
          totalChapters: parseTotalChapters(activeOv.totalChapters),
          favorite: Boolean(activeOv.favorite),
          rating: Number(activeOv.rating || 0),
          customLink: String(activeOv.customLink || ""),
          notes: String(activeOv.notes || ""),
        }
      : {
          ...base,
          id: key,
          isCustom: false,
          isEdited: false,
          cover: sanitizeCoverUrl(base.cover),
          source: "seed",
          sourceUrl: "",
          asinIsbn: "",
          contentType: "",
          readChapter: 0,
          totalChapters: 0,
          favorite: false,
          rating: 0,
          customLink: "",
          notes: "",
        };
    merged.push(book);
    authorCounts.set(book.author, (authorCounts.get(book.author) || 0) + 1);
  }

  for (const [id, cb] of Object.entries(store.customBooks)) {
    if (!cb || cb.deleted) continue;
    const dateIso = String(cb.dateIso || "").trim();
    const book = {
      id,
      title: String(cb.title || "Sem título").trim(),
      author: String(cb.author || "Autor desconhecido").trim(),
      series: String(cb.series || "Avulso").trim() || "Avulso",
      volume: String(cb.volume ?? "").trim(),
      dateIso,
      date: String(cb.date || "").trim() || formatDatePt(dateIso),
      status: String(cb.status || "Lendo").trim() || "Lendo",
      cover: sanitizeCoverUrl(cb.cover),
      source: String(cb.source || "manual"),
      sourceUrl: String(cb.sourceUrl || ""),
      asinIsbn: String(cb.asinIsbn || ""),
      contentType: String(cb.contentType || (cb.source === "scribblehub" || cb.source === "ao3" ? "fanfic" : "")),
      readChapter: parseChapterNumber(cb.readChapter),
      totalChapters: parseTotalChapters(cb.totalChapters),
      favorite: Boolean(cb.favorite),
      rating: Number(cb.rating || 0),
      customLink: String(cb.customLink || ""),
      notes: String(cb.notes || ""),
      isCustom: true,
      isEdited: false,
    };
    merged.push(book);
    authorCounts.set(book.author, (authorCounts.get(book.author) || 0) + 1);
  }

  for (const b of merged) {
    const c = authorCounts.get(b.author) || 1;
    b.qtdAutor = c === 1 ? "1 livro" : `${c} livros`;
  }

  books = merged;
}

async function loadLocalStoreForScope(scope) {
  activeScope = scope || "guest";
  let raw = null;
  if (isTauri()) {
    try {
      raw = await invoke("load_library", { scope: activeScope });
    } catch (err) {
      console.warn("Falha ao ler arquivo Tauri, usando localStorage:", err);
    }
  }
  if (!raw) {
    try {
      raw = localStorage.getItem(`${STORAGE_PREFIX}${activeScope}`);
    } catch {
      raw = null;
    }
  }

  if (raw) {
    try {
      const parsed = JSON.parse(raw);
      if (parsed && parsed.schemaVersion === 1 && typeof parsed.overrides === "object") {
        store = {
          schemaVersion: 1,
          baseCatalog: Array.isArray(parsed.baseCatalog) ? parsed.baseCatalog : [],
          overrides: parsed.overrides || {},
          customBooks: parsed.customBooks || {},
          preferences: {
            view: parsed.preferences?.view === "series" ? "series" : "gallery",
            sort: parsed.preferences?.sort || "date_desc",
            showAll: Boolean(parsed.preferences?.showAll),
            updatedAt: Number(parsed.preferences?.updatedAt || 0),
          },
        };
        setBaseBooks(store.baseCatalog);
        rebuildMergedBooks();
        return;
      }
    } catch (err) {
      console.warn("Erro ao carregar dados locais:", err);
    }
  }

  store = createEmptyStore();
  setBaseBooks([]);
  rebuildMergedBooks();
}

async function persistLocalStore() {
  store.baseCatalog = baseBooks;
  const payload = JSON.stringify(store);
  try {
    localStorage.setItem(`${STORAGE_PREFIX}${activeScope}`, payload);
  } catch (err) {
    console.warn("localStorage indisponível:", err);
  }
  if (isTauri()) {
    try {
      await invoke("save_library", { scope: activeScope, data: payload });
    } catch (err) {
      console.error("Erro ao gravar arquivo local:", err);
    }
  }
}

/* ===================== FIREBASE SPARK SYNC INSTANCE ===================== */

const fbSync = createFirebaseSync({
  getStore: () => store,
  getBaseCatalog: () => baseBooks,
  onRemoteMerge: async (docId, data) => {
    if (docId === "base_catalog") {
      setBaseBooks(Array.isArray(data) ? data : []);
    } else if (docId === "overrides") {
      store.overrides = data;
    } else if (docId === "custom_books") {
      store.customBooks = data;
    } else if (docId === "preferences") {
      store.preferences = data;
      applyPreferencesToUI();
    }
    await persistLocalStore();
    refreshAllUI();
  },
  onStatusChange: (s) => {
    els.btnCloudSync.dataset.state = s.status;
    els.syncPillLabel.textContent = s.label;
    updateQuotaUI();
  },
  onAuthChange: async (user) => {
    setCloudFeedback("");
    if (user) {
      els.cloudSignedOutView.hidden = true;
      els.cloudSignedInView.hidden = false;
      const email = user.email || user.uid;
      els.cloudUserEmail.textContent = email;
      els.cloudAvatar.textContent = email.slice(0, 1).toUpperCase();
      await loadLocalStoreForScope(`uid_${user.uid}`);
      applyPreferencesToUI();
      refreshAllUI();
    } else {
      els.cloudSignedOutView.hidden = false;
      els.cloudSignedInView.hidden = true;
      await loadLocalStoreForScope("guest");
      applyPreferencesToUI();
      refreshAllUI();
    }
  },
  onError: (msg) => {
    setCloudFeedback(msg, "error");
    showToast(msg);
  },
});

function setCloudFeedback(msg, kind = "") {
  if (!msg) {
    els.cloudFeedback.hidden = true;
    return;
  }
  els.cloudFeedback.hidden = false;
  els.cloudFeedback.className = `cloud-alert ${kind}`.trim();
  els.cloudFeedback.textContent = msg;
}

function updateQuotaUI() {
  const s = fbSync.getStats();
  const ovCount = Object.values(store.overrides).filter((ov) => ov && !ov.restored).length;
  const cbCount = Object.values(store.customBooks).filter((b) => b && !b.deleted).length;
  const ovBytes = utf8ByteLength({ schemaVersion: 1, items: store.overrides });
  const cbBytes = utf8ByteLength({ schemaVersion: 1, items: store.customBooks });
  const maxBytes = Math.max(ovBytes, cbBytes);
  const pct = Math.min(100, Math.round((maxBytes / FIRESTORE_MAX_DOC_BYTES) * 100));

  els.quotaChanges.textContent = `${ovCount} / ${cbCount}`;
  els.quotaOps.textContent = `${s.sessionReads} / ${s.sessionWrites}`;
  els.quotaBytes.textContent = `${(maxBytes / 1024).toFixed(1)} KB`;
  els.quotaBar.style.width = `${Math.max(pct, maxBytes > 0 ? 2 : 0)}%`;
  els.quotaBar.style.background = maxBytes > FIRESTORE_SAFE_DOC_BYTES ? "var(--danger)" : "var(--accent)";

  if (s.lastSyncAt) {
    const t = new Date(s.lastSyncAt).toLocaleTimeString("pt-BR");
    els.quotaMeta.textContent = `Última sincronização: ${t} · Cache offline IndexedDB ativo · Delta sync (Plano Spark).`;
  }
}

/* ===================== BOOK MUTATIONS ===================== */

async function updateBookRecord(bookId, patch) {
  const key = String(bookId);
  const now = Date.now();
  if (store.customBooks[key]) {
    store.customBooks[key] = { ...store.customBooks[key], ...patch, updatedAt: now };
    await persistLocalStore();
    fbSync.scheduleWrite("custom_books");
  } else {
    const prev = store.overrides[key] && !store.overrides[key].restored ? store.overrides[key] : {};
    store.overrides[key] = { ...prev, ...patch, restored: false, updatedAt: now };
    await persistLocalStore();
    fbSync.scheduleWrite("overrides");
  }
  refreshAllUI();
}

async function createCustomBook(entry) {
  const id = `c_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
  const now = Date.now();
  const dateIso = entry.dateIso || todayIso();
  store.customBooks[id] = {
    id,
    title: entry.title,
    author: entry.author,
    series: entry.series || "Avulso",
    volume: entry.volume || "",
    dateIso,
    date: formatDatePt(dateIso),
    status: entry.status || "Lendo",
    cover: sanitizeCoverUrl(entry.cover),
    source: entry.source || "manual",
    sourceUrl: entry.sourceUrl || "",
    asinIsbn: entry.asinIsbn || "",
    contentType: entry.contentType || (entry.source === "scribblehub" || entry.source === "ao3" ? "fanfic" : ""),
    readChapter: parseChapterNumber(entry.readChapter),
    totalChapters: parseTotalChapters(entry.totalChapters),
    customLink: formatCustomLinksText(parseCustomLinks(entry.customLink || "")),
    notes: entry.notes || "",
    favorite: false,
    rating: 0,
    isCustom: true,
    deleted: false,
    updatedAt: now,
  };
  await persistLocalStore();
  fbSync.scheduleWrite("custom_books", true);
  refreshAllUI();
  return id;
}

async function deleteBookRecord(bookId) {
  const key = String(bookId);
  const now = Date.now();
  if (store.customBooks[key]) {
    store.customBooks[key] = { ...store.customBooks[key], deleted: true, updatedAt: now };
    await persistLocalStore();
    fbSync.scheduleWrite("custom_books", true);
  } else {
    store.overrides[key] = { ...(store.overrides[key] || {}), deleted: true, updatedAt: now };
    await persistLocalStore();
    fbSync.scheduleWrite("overrides", true);
  }
  refreshAllUI();
}

async function savePreferences() {
  store.preferences = {
    view: state.view,
    sort: state.sort,
    showAll: state.showAll,
    updatedAt: Date.now(),
  };
  await persistLocalStore();
  fbSync.scheduleWrite("preferences");
}

function applyPreferencesToUI() {
  state.view = store.preferences.view === "series" ? "series" : "gallery";
  state.sort = store.preferences.sort || "date_desc";
  state.showAll = Boolean(store.preferences.showAll);
  els.btnGallery.setAttribute("aria-pressed", String(state.view === "gallery"));
  els.btnSeries.setAttribute("aria-pressed", String(state.view === "series"));
  els.sort.value = state.sort;
  els.chipShowAll.setAttribute("aria-pressed", String(state.showAll));
}

function getDeletedBaselineCount() {
  return Object.values(store.overrides).filter((ov) => ov && ov.deleted).length;
}

/* ===================== RENDERING & FILTERS ===================== */

function statusClass(status) {
  const s = String(status || "").toLowerCase();
  if (s.includes("lendo")) return "status-pill status-reading";
  if (s.includes("quero")) return "status-pill status-wishlist";
  if (s === "lido") return "status-pill status-read";
  if (s.includes("emprest")) return "status-pill status-lent";
  return "status-pill";
}

function initFilters() {
  const prevAuthor = state.author;
  const prevSeries = state.series;

  const authorCounts = new Map();
  const seriesCounts = new Map();
  let withCover = 0;
  let favCount = 0;
  let fanficCount = 0;

  for (const b of books) {
    authorCounts.set(b.author, (authorCounts.get(b.author) || 0) + 1);
    if (b.series && b.series !== "Avulso") {
      seriesCounts.set(b.series, (seriesCounts.get(b.series) || 0) + 1);
    }
    if (b.cover) withCover++;
    if (b.favorite) favCount++;
    if (isFanficBook(b)) fanficCount++;
  }

  els.kicker.textContent = `${books.length} LIVROS · ${authorCounts.size} AUTORES · ${withCover} CAPAS`;
  els.chipFanfics.textContent = `Fanfics (${fanficCount})`;
  els.chipFavorites.textContent = `★ Favoritos (${favCount})`;
  els.chipWithCover.textContent = `Com capa (${withCover})`;
  els.chipNoCover.textContent = `Sem capa (${books.length - withCover})`;

  const authors = [...authorCounts.entries()].sort((a, b) => a[0].localeCompare(b[0]));
  els.author.innerHTML =
    `<option value="">Todos os Autores (${authors.length})</option>` +
    authors.map(([a, c]) => `<option value="${escapeHtml(a)}">${escapeHtml(a)} (${c})</option>`).join("");
  if (prevAuthor && authorCounts.has(prevAuthor)) {
    els.author.value = prevAuthor;
  } else {
    state.author = "";
  }

  const seriesList = [...seriesCounts.entries()].sort((a, b) => a[0].localeCompare(b[0]));
  els.series.innerHTML =
    `<option value="">Todas as Séries (${seriesList.length})</option>` +
    `<option value="Avulso">Avulsos</option>` +
    seriesList.map(([s, c]) => `<option value="${escapeHtml(s)}">${escapeHtml(s)} (${c})</option>`).join("");
  if (prevSeries && (prevSeries === "Avulso" || seriesCounts.has(prevSeries))) {
    els.series.value = prevSeries;
  } else {
    state.series = "";
  }

  els.seriesDatalist.innerHTML =
    `<option value="Avulso"></option>` +
    seriesList.map(([s]) => `<option value="${escapeHtml(s)}"></option>`).join("");

  const delCount = getDeletedBaselineCount();
  els.btnRestoreDeleted.hidden = delCount === 0;
  els.btnRestoreDeleted.textContent = `Restaurar livros excluídos (${delCount})`;
}

function getFiltered() {
  const q = state.search.trim().toLowerCase();
  const filtered = books.filter((b) => {
    if (state.author && b.author !== state.author) return false;
    if (state.series && b.series !== state.series) return false;
    if (state.status && b.status !== state.status) return false;
    if (state.favoritesOnly && !b.favorite) return false;
    if (state.fanficsOnly && !isFanficBook(b)) return false;
    if (state.coverFilter === "with" && !b.cover) return false;
    if (state.coverFilter === "without" && b.cover) return false;
    if (q) {
      const hay = `${b.title} ${b.author} ${b.series} ${b.asinIsbn || ""} ${b.source || ""} ${sourceLabel(b.source)} ${b.contentType || ""} ${b.sourceUrl || ""} ${b.notes || ""} ${b.customLink || ""}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });

  filtered.sort((a, b) => {
    if (state.sort === "title") return a.title.localeCompare(b.title);
    if (state.sort === "date_desc") return (b.dateIso || "").localeCompare(a.dateIso || "") || a.title.localeCompare(b.title);
    if (state.sort === "date_asc") return (a.dateIso || "").localeCompare(b.dateIso || "") || a.title.localeCompare(b.title);
    if (state.sort === "rating_desc") return (b.rating || 0) - (a.rating || 0) || a.title.localeCompare(b.title);
    return a.author.localeCompare(b.author) || a.title.localeCompare(b.title);
  });
  return filtered;
}

function buildCoverMarkup(book, isPriority) {
  const fbBg = fallbackColor(book.series && book.series !== "Avulso" ? book.series : book.author);
  const fallbackHtml = `<div class="cover-fallback" style="--fallback-bg:${fbBg}">
    <div class="cover-fallback-title">${escapeHtml(book.title || "Sem título")}</div>
    <div class="cover-fallback-author">${escapeHtml(book.author || "")}</div>
  </div>`;

  if (!book.cover) return fallbackHtml;

  const loadAttrs = isPriority
    ? 'fetchpriority="high" decoding="async"'
    : 'loading="lazy" decoding="async"';

  return `<img src="${escapeHtml(book.cover)}" alt="Capa de ${escapeHtml(book.title)}" width="316" height="475" referrerpolicy="no-referrer" ${loadAttrs} data-fb-title="${escapeHtml(book.title)}" data-fb-author="${escapeHtml(book.author)}" data-fb-bg="${fbBg}">`;
}

function renderCard(book, idxOnPage) {
  const isPriority = state.page === 1 && idxOnPage < 4;
  const platBadge = platformBadgeHtml(book);
  const volBadge = book.volume ? `<span class="badge badge-vol">Vol. ${escapeHtml(book.volume)}</span>` : "";
  const seriesLabel = book.series || "Avulso";
  const ratingBadge = book.rating > 0 ? `<span class="badge-rating" aria-label="Avaliação ${book.rating} de 5">★ ${book.rating}</span>` : "";
  const linkCount = parseCustomLinks(book.customLink).length;
  const linkBadge = linkCount > 0 ? `<span class="badge-link" title="${linkCount} link(s) anexado(s)" aria-label="${linkCount} links anexados">🔗${linkCount > 1 ? ` ${linkCount}` : ""}</span>` : "";

  const trackCh = hasChapterTracking(book);
  const caughtUp = book.totalChapters > 0 && book.readChapter >= book.totalChapters;
  const chapBarHtml = trackCh
    ? `<div class="card-chapter-row">
        <div class="card-chapter-top">
          <span class="card-chapter-label ${caughtUp ? "caught-up" : ""}">${escapeHtml(formatChapterSummary(book.readChapter, book.totalChapters))}</span>
          <button type="button" class="card-chap-inc-btn" data-inc-chapter="${escapeHtml(book.id)}" title="Marcar próximo capítulo como lido" aria-label="Avançar para o próximo capítulo">+1 Cap</button>
        </div>
        ${book.totalChapters > 0 ? `<progress class="card-chap-progress ${caughtUp ? "caught-up" : ""}" max="${book.totalChapters}" value="${Math.min(book.readChapter, book.totalChapters)}"></progress>` : ""}
      </div>`
    : "";

  return `<article class="book-card">
    <button type="button" class="card-open-btn" data-book-id="${escapeHtml(book.id)}">
      <div class="cover-stage">
        ${buildCoverMarkup(book, isPriority)}
        <div class="badge-overlay">
          <span class="badge">${escapeHtml(seriesLabel)}</span>
          ${platBadge || volBadge}
        </div>
        ${ratingBadge}
        ${linkBadge}
      </div>
      <div class="card-body">
        <h3 class="card-title" title="${escapeHtml(book.title)}">${escapeHtml(book.title)}</h3>
        <div class="card-author" title="${escapeHtml(book.author)}">${escapeHtml(book.author)}</div>
      </div>
    </button>
    ${chapBarHtml}
    <div class="card-footer">
      <span>${escapeHtml(book.date || "—")}</span>
      <div class="card-footer-right">
        <span class="${statusClass(book.status)}">${escapeHtml(book.status || "Devolvido")}</span>
        <button type="button" class="card-fav-btn" data-toggle-fav="${escapeHtml(book.id)}" aria-pressed="${book.favorite ? "true" : "false"}" aria-label="${book.favorite ? "Remover dos favoritos" : "Favoritar"}">${book.favorite ? "★" : "☆"}</button>
      </div>
    </div>
  </article>`;
}

function attachImageFallbacks(container) {
  container.querySelectorAll("img[data-fb-title]").forEach((img) => {
    img.addEventListener("error", () => {
      const fb = document.createElement("div");
      fb.className = "cover-fallback";
      fb.style.setProperty("--fallback-bg", img.dataset.fbBg || "#4a2c2a");
      fb.innerHTML = `<div class="cover-fallback-title">${escapeHtml(img.dataset.fbTitle)}</div>
        <div class="cover-fallback-author">${escapeHtml(img.dataset.fbAuthor)}</div>`;
      img.replaceWith(fb);
    }, { once: true });
  });
}

function renderPagination(totalItems) {
  if (state.view === "series" || state.showAll || totalItems <= PAGE_SIZE) {
    els.pagination.innerHTML = "";
    return;
  }
  const totalPages = Math.ceil(totalItems / PAGE_SIZE);
  const p = state.page;
  const btns = [];
  btns.push(`<button type="button" data-page="${p - 1}" ${p <= 1 ? "disabled" : ""}>← Anterior</button>`);
  const start = Math.max(1, p - 2);
  const end = Math.min(totalPages, p + 2);
  if (start > 1) {
    btns.push(`<button type="button" data-page="1">1</button>`);
    if (start > 2) btns.push(`<span style="padding:0 4px;color:var(--ink-muted)">…</span>`);
  }
  for (let i = start; i <= end; i++) {
    btns.push(`<button type="button" data-page="${i}" class="${i === p ? "active" : ""}">${i}</button>`);
  }
  if (end < totalPages) {
    if (end < totalPages - 1) btns.push(`<span style="padding:0 4px;color:var(--ink-muted)">…</span>`);
    btns.push(`<button type="button" data-page="${totalPages}">${totalPages}</button>`);
  }
  btns.push(`<button type="button" data-page="${p + 1}" ${p >= totalPages ? "disabled" : ""}>Próxima →</button>`);
  els.pagination.innerHTML = btns.join("");
}

function render() {
  const list = getFiltered();
  const total = list.length;

  if (total === 0) {
    const user = fbSync.getUser();
    if (books.length === 0) {
      els.summary.textContent = "Sua biblioteca está vazia (0 livros).";
      if (!user) {
        els.content.innerHTML = `<div class="empty-state">
          <strong>Sua galeria começa do zero.</strong><br>
          Entre na sua conta para carregar seus livros sincronizados na nuvem ou clique em <strong>＋ Adicionar Livro</strong>.
          <div style="margin-top:14px;display:flex;justify-content:center;gap:8px;flex-wrap:wrap;">
            <button type="button" class="btn-primary" id="emptyBtnSignIn">Entrar na conta</button>
            <button type="button" class="btn-secondary" id="emptyBtnAdd">＋ Adicionar Livro</button>
            <button type="button" class="btn-fanfic" id="emptyBtnAddFanfic">＋ Fanfic (SH / AO3)</button>
          </div>
        </div>`;
        document.getElementById("emptyBtnSignIn")?.addEventListener("click", () => els.cloudModal.showModal());
        document.getElementById("emptyBtnAdd")?.addEventListener("click", () => openEditorModal(null));
        document.getElementById("emptyBtnAddFanfic")?.addEventListener("click", () => openEditorModal(null, { fanficMode: true }));
      } else {
        els.content.innerHTML = `<div class="empty-state">
          <strong>Sua biblioteca está vazia.</strong><br>
          Clique em <strong>＋ Adicionar Livro</strong> ou <strong>＋ Fanfic</strong> para começar sua coleção do zero (sincronizada apenas na sua conta).
          <div style="margin-top:14px;display:flex;justify-content:center;gap:8px;flex-wrap:wrap;">
            <button type="button" class="btn-primary" id="emptyBtnAdd">＋ Adicionar Livro</button>
            <button type="button" class="btn-fanfic" id="emptyBtnAddFanfic">＋ Fanfic (SH / AO3)</button>
          </div>
        </div>`;
        document.getElementById("emptyBtnAdd")?.addEventListener("click", () => openEditorModal(null));
        document.getElementById("emptyBtnAddFanfic")?.addEventListener("click", () => openEditorModal(null, { fanficMode: true }));
      }
    } else {
      els.summary.textContent = "Nenhum livro encontrado com os filtros atuais.";
      els.content.innerHTML = `<div class="empty-state"><strong>Nenhum livro encontrado.</strong><br>Tente ajustar a busca, limpar os filtros ou clicar em <strong>+ Adicionar Livro</strong>.</div>`;
    }
    els.pagination.innerHTML = "";
    return;
  }

  if (state.view === "gallery") {
    const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE));
    if (state.page > totalPages) state.page = totalPages;
    const slice = state.showAll
      ? list
      : list.slice((state.page - 1) * PAGE_SIZE, state.page * PAGE_SIZE);

    els.summary.textContent = state.showAll
      ? `Mostrando todos os ${total} livros`
      : `Página ${state.page} de ${totalPages} · ${total} livros encontrados`;

    els.content.innerHTML = `<div class="gallery-grid">${slice.map((b, i) => renderCard(b, i)).join("")}</div>`;
    attachImageFallbacks(els.content);
    renderPagination(total);
  } else {
    const groups = new Map();
    const avulsos = [];
    for (const b of list) {
      if (!b.series || b.series === "Avulso") {
        avulsos.push(b);
      } else {
        if (!groups.has(b.series)) groups.set(b.series, []);
        groups.get(b.series).push(b);
      }
    }
    const sortedGroups = [...groups.entries()].sort((a, b) => a[0].localeCompare(b[0]));
    els.summary.textContent = `${sortedGroups.length} séries · ${avulsos.length} avulsos · ${total} livros no total`;

    let globalIdx = 0;
    let html = sortedGroups.map(([seriesName, items]) => {
      items.sort((a, b) => (parseFloat(a.volume) || 9999) - (parseFloat(b.volume) || 9999));
      const nextVol = getNextSeriesVolume(seriesName);
      const primaryAuth = items[0]?.author || "";
      const nextLabel = nextVol ? `＋ Buscar Vol. ${escapeHtml(nextVol)}` : "🔎 Buscar mais da série";
      const cards = items.map((b) => renderCard(b, globalIdx++)).join("");
      return `<section class="series-group">
        <div class="series-header">
          <h2>${escapeHtml(seriesName)}</h2>
          <div class="series-header-right">
            <span class="series-count">${items.length} ${items.length === 1 ? "livro" : "livros"}</span>
            <button type="button" class="series-next-btn" data-discover-series="${escapeHtml(seriesName)}" data-discover-vol="${escapeHtml(nextVol)}" data-discover-author="${escapeHtml(primaryAuth)}">${nextLabel}</button>
          </div>
        </div>
        <div class="gallery-grid">${cards}</div>
      </section>`;
    }).join("");

    if (avulsos.length > 0) {
      const cards = avulsos.map((b) => renderCard(b, globalIdx++)).join("");
      html += `<section class="series-group">
        <div class="series-header">
          <h2>Livros Avulsos</h2>
          <span class="series-count">${avulsos.length} livros</span>
        </div>
        <div class="gallery-grid">${cards}</div>
      </section>`;
    }

    els.content.innerHTML = html;
    attachImageFallbacks(els.content);
    els.pagination.innerHTML = "";
  }
}

function refreshAllUI() {
  rebuildMergedBooks();
  initFilters();
  render();
  updateQuotaUI();
  if (els.bookModal.open && activeModalBookId) {
    const b = books.find((x) => x.id === activeModalBookId);
    if (b) renderBookModalContent(b);
    else els.bookModal.close();
  }
}

function sourceLabel(src) {
  if (src === "goodreads") return "Goodreads";
  if (src === "amazon_br") return "Amazon BR";
  if (src === "amazon") return "Amazon";
  if (src === "scribblehub") return "Scribble Hub";
  if (src === "ao3") return "AO3";
  if (src === "fanfic") return "Fanfic";
  if (src === "seed") return "Catálogo Kindle+";
  return "Manual";
}

function renderBookModalContent(book) {
  const primaryAuthor = String(book.author || "").split(",")[0].trim();
  const hasSeries = Boolean(book.series && book.series !== "Avulso");
  const nextVol = hasSeries ? getNextSeriesVolume(book.series) : "";
  const nextSeriesBtn = hasSeries
    ? `<button type="button" class="modal-action-btn discover-cta" data-discover-series="${escapeHtml(book.series)}" data-discover-vol="${escapeHtml(nextVol)}" data-discover-author="${escapeHtml(book.author)}">🔎 ${nextVol ? `Próximo da série (Vol. ${escapeHtml(nextVol)})` : "Buscar mais da série"}</button>`
    : "";
  const moreByAuthorOnlineBtn = primaryAuthor
    ? `<button type="button" class="modal-action-btn discover-cta" data-discover-author-online="${escapeHtml(book.author)}">🔎 Mais de ${escapeHtml(primaryAuthor)} (online)</button>`
    : "";
  const seriesAction = hasSeries
    ? `<button type="button" class="modal-action-btn" data-filter-series="${escapeHtml(book.series)}">Ver série na galeria</button>`
    : "";
  const sourceLink = book.sourceUrl
    ? `<a class="modal-action-btn" href="${escapeHtml(book.sourceUrl)}" target="_blank" rel="noopener noreferrer">Abrir no ${escapeHtml(sourceLabel(book.source))} ↗</a>`
    : "";
  const notesBlock = book.notes
    ? `<div class="modal-notes"><strong>Notas:</strong> ${escapeHtml(book.notes)}</div>`
    : "";
  const statusOpts = STATUS_OPTIONS.map((st) =>
    `<option value="${escapeHtml(st)}" ${book.status === st ? "selected" : ""}>${escapeHtml(st)}</option>`
  ).join("");
  const starsHtml = [1, 2, 3, 4, 5].map((n) =>
    `<button type="button" class="star-btn ${book.rating >= n ? "filled" : ""}" data-set-rating="${n}" aria-label="${n} estrelas">★</button>`
  ).join("");
  const customLinks = parseCustomLinks(book.customLink);
  const linksListHtml = customLinks.length
    ? `<div class="links-list">${customLinks.map((u, idx) => `
        <div class="link-chip-row">
          <a class="book-hyperlink" href="${escapeHtml(u)}" target="_blank" rel="noopener noreferrer">${escapeHtml(u)} ↗</a>
          <button type="button" class="link-remove-btn" data-remove-link="${idx}" aria-label="Remover link" title="Remover link">✕</button>
        </div>`).join("")}</div>`
    : "";

  const trackCh = hasChapterTracking(book);
  const rChap = parseChapterNumber(book.readChapter);
  const tChap = parseTotalChapters(book.totalChapters);
  const caughtUp = tChap > 0 && rChap >= tChap;
  const pct = tChap > 0 ? Math.min(100, Math.round((rChap / tChap) * 100)) : 0;
  const chapPillText = tChap > 0
    ? (caughtUp ? `✓ Em dia (${rChap}/${tChap})` : `Cap. ${rChap} de ${tChap} (${pct}%)`)
    : (rChap > 0 ? `Lido até Cap. ${rChap}` : "Não iniciado");
  const canRefreshCaps = (book.source === "scribblehub" || book.source === "ao3") && Boolean(book.sourceUrl) && isTauri();

  const chapterPanelHtml = trackCh
    ? `<div class="chapter-tracker">
        <div class="chapter-tracker-head">
          <span class="chapter-tracker-title">Progresso de capítulos</span>
          <span class="chapter-tracker-pill ${caughtUp ? "caught-up" : ""}">${escapeHtml(chapPillText)}</span>
        </div>
        ${tChap > 0 ? `<progress class="chapter-tracker-progress ${caughtUp ? "caught-up" : ""}" max="${tChap}" value="${Math.min(rChap, tChap)}"></progress>` : ""}
        <form id="modalChapterForm" class="chapter-controls-row">
          <button type="button" class="chap-step-btn" id="modalChapMinus" aria-label="Voltar 1 capítulo">−</button>
          <input type="number" class="chap-num-input" id="modalChapRead" min="0" step="any" inputmode="decimal" value="${rChap}" aria-label="Lido até o capítulo">
          <button type="button" class="chap-step-btn" id="modalChapPlus" aria-label="Avançar 1 capítulo">+1</button>
          <span class="chap-sep">de</span>
          <input type="number" class="chap-num-input" id="modalChapTotal" min="0" step="1" inputmode="numeric" value="${tChap || ""}" placeholder="total" aria-label="Total de capítulos">
          <button type="submit" class="btn-secondary" style="min-height:34px;padding:0 10px;font-size:0.8rem;">Marcar</button>
        </form>
        <div class="chapter-quick-actions">
          ${tChap > 0 && rChap < tChap ? `<button type="button" class="btn-secondary" id="modalChapCatchUp">✓ Marcar até o Cap. ${tChap}</button>` : ""}
          ${canRefreshCaps ? `<button type="button" class="btn-secondary" id="modalChapRefresh">↻ Checar novos capítulos</button>` : ""}
        </div>
      </div>`
    : `<div class="chapter-tracker">
        <div class="chapter-tracker-head">
          <span class="chapter-tracker-title">Progresso de capítulos</span>
          <button type="button" class="btn-secondary" id="modalEnableChapters" style="min-height:30px;padding:0 10px;font-size:0.78rem;">＋ Rastrear capítulos</button>
        </div>
      </div>`;

  els.modalBody.innerHTML = `
    <div class="modal-cover">${buildCoverMarkup(book, true)}</div>
    <div class="modal-info">
      <div class="modal-header-row">
        <h1 class="modal-title" id="modalTitle">${escapeHtml(book.title)}</h1>
        <form method="dialog">
          <button type="submit" class="modal-close-btn" aria-label="Fechar detalhes">✕</button>
        </form>
      </div>
      <dl class="modal-dl">
        <dt>Autor:</dt><dd>${escapeHtml(book.author)} (${escapeHtml(book.qtdAutor || "1 livro")})</dd>
        <dt>${isFanficBook(book) ? "Série / Fandom:" : "Série:"}</dt><dd>${escapeHtml(book.series)}${book.volume ? ` · Volume ${escapeHtml(book.volume)}` : ""}</dd>
        <dt>Data:</dt><dd>${escapeHtml(book.date || "—")}</dd>
        ${book.asinIsbn ? `<dt>ID / ISBN:</dt><dd>${escapeHtml(book.asinIsbn)}</dd>` : ""}
        <dt>Fonte:</dt><dd>${escapeHtml(sourceLabel(book.source))}${isFanficBook(book) ? " · Fanfic" : ""}</dd>
      </dl>
      <div class="personal-panel">
        <div class="personal-row">
          <label style="display:inline-flex;align-items:center;gap:6px;font-size:0.83rem;font-weight:700;color:var(--ink-secondary);">
            Status:
            <select id="modalQuickStatus" style="height:34px;border-radius:8px;border:1px solid var(--border);background:var(--bg-surface);padding:0 8px;font-size:0.83rem;">
              ${statusOpts}
            </select>
          </label>
          <button type="button" class="btn-secondary" id="modalQuickFav" style="min-height:34px;padding:0 12px;font-size:0.82rem;">
            ${book.favorite ? "★ Favoritado" : "☆ Favoritar"}
          </button>
        </div>
        <div class="personal-row">
          <span style="font-size:0.83rem;font-weight:700;color:var(--ink-secondary);">Avaliação:</span>
          <div class="stars-group">
            ${starsHtml}
            ${book.rating > 0 ? `<button type="button" class="btn-secondary" data-set-rating="0" style="min-height:26px;padding:0 8px;font-size:0.74rem;margin-left:4px;">Limpar</button>` : ""}
          </div>
        </div>
        ${chapterPanelHtml}
        <div class="links-panel">
          <span style="font-size:0.82rem;font-weight:700;color:var(--ink-secondary);">Links anexados:</span>
          ${linksListHtml}
          <form id="modalAddLinkForm" class="link-add-row">
            <input type="text" id="modalAddLinkInput" placeholder="Cole um ou mais links (https://…) e salve" autocomplete="off">
            <button type="submit" class="btn-secondary">＋ Link</button>
          </form>
        </div>
      </div>
      ${notesBlock}
      <div class="modal-actions">
        ${sourceLink}
        ${nextSeriesBtn}
        ${moreByAuthorOnlineBtn}
        <button type="button" class="modal-action-btn" data-edit-book="${escapeHtml(book.id)}">Editar / Notas</button>
        <button type="button" class="modal-action-btn" data-filter-author="${escapeHtml(book.author)}">Filtrar autor</button>
        ${seriesAction}
        <button type="button" class="modal-action-btn danger" data-delete-book="${escapeHtml(book.id)}">Excluir</button>
      </div>
    </div>`;

  attachImageFallbacks(els.modalBody);

  document.getElementById("modalQuickStatus")?.addEventListener("change", (ev) => {
    updateBookRecord(book.id, { status: ev.target.value });
    showToast(`Status alterado para "${ev.target.value}"`);
  });

  document.getElementById("modalQuickFav")?.addEventListener("click", () => {
    const next = !book.favorite;
    updateBookRecord(book.id, { favorite: next });
    showToast(next ? "Adicionado aos favoritos" : "Removido dos favoritos");
  });

  els.modalBody.querySelectorAll("[data-set-rating]").forEach((btn) => {
    btn.addEventListener("click", () => {
      updateBookRecord(book.id, { rating: Number(btn.dataset.setRating) });
    });
  });

  const saveChapterProgress = (nextRead, nextTotal, toastLabel = null) => {
    const r = parseChapterNumber(nextRead);
    const t = parseTotalChapters(nextTotal);
    const patch = { readChapter: r, totalChapters: t };
    if (r > 0 && book.status === "Quero ler") {
      patch.status = "Lendo";
    }
    updateBookRecord(book.id, patch);
    showToast(toastLabel || (t > 0 ? `Progresso salvo: Cap. ${r} de ${t}` : `Marcado como lido até o Cap. ${r}`));
  };

  document.getElementById("modalEnableChapters")?.addEventListener("click", () => {
    updateBookRecord(book.id, { readChapter: 1, totalChapters: 0 });
    showToast("Rastreamento de capítulos ativado (Cap. 1).");
  });

  document.getElementById("modalChapterForm")?.addEventListener("submit", (ev) => {
    ev.preventDefault();
    const readVal = document.getElementById("modalChapRead")?.value;
    const totalVal = document.getElementById("modalChapTotal")?.value;
    saveChapterProgress(readVal, totalVal);
  });

  document.getElementById("modalChapMinus")?.addEventListener("click", () => {
    const curr = parseChapterNumber(document.getElementById("modalChapRead")?.value);
    const tot = parseTotalChapters(document.getElementById("modalChapTotal")?.value);
    const next = Math.max(0, Math.floor(curr) - 1);
    saveChapterProgress(next, tot);
  });

  document.getElementById("modalChapPlus")?.addEventListener("click", () => {
    const curr = parseChapterNumber(document.getElementById("modalChapRead")?.value);
    const tot = parseTotalChapters(document.getElementById("modalChapTotal")?.value);
    const next = Math.floor(curr) + 1;
    saveChapterProgress(next, tot);
  });

  document.getElementById("modalChapCatchUp")?.addEventListener("click", () => {
    saveChapterProgress(tChap, tChap, `✓ Marcado como lido até o último capítulo (Cap. ${tChap})!`);
  });

  document.getElementById("modalChapRefresh")?.addEventListener("click", async (ev) => {
    const btn = ev.currentTarget;
    btn.disabled = true;
    btn.textContent = "Verificando…";
    try {
      const meta = await invoke("fetch_book_metadata", { url: book.sourceUrl });
      const fetchedTotal = parseTotalChapters(meta.totalChapters);
      const patch = {};
      if (fetchedTotal > 0) patch.totalChapters = fetchedTotal;
      if (!book.cover && meta.cover) patch.cover = sanitizeCoverUrl(meta.cover);
      if (Object.keys(patch).length > 0) {
        await updateBookRecord(book.id, patch);
        if (fetchedTotal > tChap) {
          showToast(`Novos capítulos disponíveis! Total: ${fetchedTotal} (antes: ${tChap || "?"}).`);
        } else {
          showToast(`Atualizado: ${fetchedTotal} capítulos publicados.`);
        }
      } else {
        showToast("Não foi possível detectar contagem de capítulos nesta página.");
      }
    } catch (err) {
      showToast(String(err));
    } finally {
      if (btn.isConnected) {
        btn.disabled = false;
        btn.textContent = "↻ Checar novos capítulos";
      }
    }
  });

  const addLinkForm = document.getElementById("modalAddLinkForm");
  const addLinkInput = document.getElementById("modalAddLinkInput");
  const appendLinksFromInput = () => {
    const incoming = parseCustomLinks(addLinkInput?.value || "");
    if (!incoming.length) {
      showToast("Cole um link válido (ex.: https://exemplo.com).");
      return;
    }
    const existing = parseCustomLinks(book.customLink);
    const merged = [...existing];
    for (const u of incoming) {
      if (!merged.includes(u)) merged.push(u);
    }
    updateBookRecord(book.id, { customLink: formatCustomLinksText(merged) });
    showToast(incoming.length > 1 ? `${incoming.length} links adicionados!` : "Link adicionado!");
  };
  addLinkForm?.addEventListener("submit", (ev) => {
    ev.preventDefault();
    appendLinksFromInput();
  });
  addLinkInput?.addEventListener("paste", () => {
    setTimeout(() => {
      if (parseCustomLinks(addLinkInput.value).length > 0) {
        appendLinksFromInput();
      }
    }, 0);
  });

  els.modalBody.querySelectorAll("[data-remove-link]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const idx = Number(btn.dataset.removeLink);
      const next = parseCustomLinks(book.customLink).filter((_, i) => i !== idx);
      updateBookRecord(book.id, { customLink: formatCustomLinksText(next) });
      showToast("Link removido.");
    });
  });
}

function openBookModal(bookId) {
  const book = books.find((b) => b.id === String(bookId));
  if (!book) return;
  activeModalBookId = book.id;
  renderBookModalContent(book);
  els.bookModal.showModal();
}

/* ===================== DISCOVER NEXT IN SERIES / MORE BY AUTHOR ===================== */

function normalizeTitleForCompare(title) {
  return String(title || "")
    .toLowerCase()
    .replace(/\([^)]*\)/g, " ")
    .replace(/[^a-z0-9\u00c0-\u024f]+/g, " ")
    .trim();
}

function getNextSeriesVolume(seriesName) {
  if (!seriesName || seriesName === "Avulso") return "";
  let maxVol = 0;
  for (const b of books) {
    if (b.series && b.series.toLowerCase() === seriesName.toLowerCase()) {
      const v = parseFloat(String(b.volume || "").replace(",", "."));
      if (!Number.isNaN(v) && v > maxVol) maxVol = v;
    }
  }
  return maxVol > 0 ? String(Math.floor(maxVol) + 1) : "";
}

function isCandidateInGallery(item) {
  const itemAsin = String(item.asinIsbn || "").trim().toLowerCase();
  const itemTitleNorm = normalizeTitleForCompare(item.title);
  const itemSeries = String(item.series || "").trim().toLowerCase();
  const itemVol = String(item.volume || "").trim();

  return books.some((b) => {
    if (itemAsin && b.asinIsbn && b.asinIsbn.toLowerCase() === itemAsin) return true;
    const bTitleNorm = normalizeTitleForCompare(b.title);
    if (itemTitleNorm && bTitleNorm && (itemTitleNorm === bTitleNorm || bTitleNorm.includes(itemTitleNorm) || itemTitleNorm.includes(bTitleNorm))) {
      if (itemTitleNorm.length >= 6 && bTitleNorm.length >= 6) return true;
    }
    if (itemSeries && itemSeries !== "avulso" && itemVol && b.series && b.series.toLowerCase() === itemSeries && String(b.volume || "").trim() === itemVol) {
      return true;
    }
    return false;
  });
}

function setDiscoverStatus(msg, kind = "") {
  els.discoverStatus.textContent = msg;
  els.discoverStatus.className = kind ? `lookup-status ${kind}` : "lookup-status";
}

function renderDiscoverResults() {
  const list = discoverState.results || [];
  if (!list.length) {
    els.discoverResults.innerHTML = "";
    return;
  }

  const targetVol = String(discoverState.targetVolume || "").trim();
  els.discoverResults.innerHTML = list.map((item, idx) => {
    const owned = isCandidateInGallery(item);
    const isTargetNext = discoverState.mode === "series" && targetVol && String(item.volume || "").trim() === targetVol;
    const thumb = item.cover
      ? `<img class="discover-thumb" src="${escapeHtml(item.cover)}" alt="" referrerpolicy="no-referrer">`
      : `<div class="discover-thumb-empty">Sem capa</div>`;
    const seriesPill = item.series && item.series !== "Avulso"
      ? `<span class="discover-tag">${escapeHtml(item.series)}${item.volume ? ` · Vol. ${escapeHtml(item.volume)}` : ""}</span>`
      : "";
    const nextPill = isTargetNext ? `<span class="discover-tag next-vol">Próximo Vol.</span>` : "";
    const statusAction = owned
      ? `<span class="discover-tag in-gallery">✓ Já na galeria</span>`
      : `<button type="button" class="btn-primary" data-discover-add="${idx}">＋ Adicionar</button>
         <button type="button" class="btn-secondary" data-discover-edit="${idx}">Editar</button>`;

    return `<div class="discover-card">
      ${thumb}
      <div class="discover-meta">
        <div class="discover-title">${escapeHtml(item.title)}</div>
        <div class="discover-author">${escapeHtml(item.author || discoverState.author || "Autor não informado")}</div>
        <div class="discover-tags">
          ${nextPill}
          ${seriesPill}
          <span class="discover-tag">${escapeHtml(sourceLabel(item.source))}</span>
        </div>
      </div>
      <div class="discover-card-actions">
        ${statusAction}
      </div>
    </div>`;
  }).join("");
}

async function runDiscoverSearch(customQuery = null) {
  if (!isTauri()) {
    setDiscoverStatus("A busca direta no Goodreads/Amazon funciona no aplicativo Windows ou Android.", "error");
    return;
  }

  els.btnRunDiscover.disabled = true;
  els.btnRunDiscover.textContent = "Buscando…";
  els.discoverResults.innerHTML = "";
  setDiscoverStatus(`Consultando ${sourceLabel(discoverState.source)}…`);

  try {
    let results;
    if (customQuery !== null) {
      results = await invoke("search_books", { query: customQuery, source: discoverState.source });
    } else if (discoverState.mode === "series") {
      results = await invoke("search_next_in_series", {
        series: discoverState.series,
        targetVolume: discoverState.targetVolume || "",
        author: discoverState.author || "",
        source: discoverState.source,
      });
    } else {
      results = await invoke("search_more_by_author", {
        author: discoverState.author,
        source: discoverState.source,
      });
    }

    discoverState.results = Array.isArray(results) ? results : [];
    renderDiscoverResults();

    if (discoverState.results.length === 0) {
      setDiscoverStatus("Nenhum livro encontrado nessa fonte. Experimente trocar entre Goodreads, Amazon e Amazon BR ou ajustar o termo acima.", "error");
    } else {
      const newCount = discoverState.results.filter((r) => !isCandidateInGallery(r)).length;
      setDiscoverStatus(`${discoverState.results.length} livro(s) encontrado(s) · ${newCount} ainda não estão na sua galeria.`, "ok");
    }
  } catch (err) {
    discoverState.results = [];
    renderDiscoverResults();
    setDiscoverStatus(String(err), "error");
  } finally {
    els.btnRunDiscover.disabled = false;
    els.btnRunDiscover.textContent = "Buscar";
  }
}

function openDiscoverSeries(series, targetVolume, author) {
  discoverState = {
    mode: "series",
    series,
    targetVolume: targetVolume || getNextSeriesVolume(series),
    author: author || "",
    source: discoverState.source || "goodreads",
    results: [],
  };
  els.discoverKicker.textContent = `SÉRIE · ${series.toUpperCase()}`;
  els.discoverTitle.textContent = discoverState.targetVolume
    ? `Próximo da série: ${series} (Vol. ${discoverState.targetVolume})`
    : `Mais livros de ${series}`;
  els.discoverQuery.value = discoverState.targetVolume
    ? `${series} #${discoverState.targetVolume}`
    : `${series} ${String(author || "").split(",")[0].trim()}`.trim();
  if (!els.discoverModal.open) els.discoverModal.showModal();
  runDiscoverSearch(null);
}

function openDiscoverAuthor(author) {
  const primary = String(author || "").split(",")[0].trim();
  discoverState = {
    mode: "author",
    series: "",
    targetVolume: "",
    author: primary,
    source: discoverState.source || "goodreads",
    results: [],
  };
  els.discoverKicker.textContent = "DESCOBRIR POR AUTOR";
  els.discoverTitle.textContent = `Mais livros de ${primary}`;
  els.discoverQuery.value = primary;
  if (!els.discoverModal.open) els.discoverModal.showModal();
  runDiscoverSearch(null);
}

async function quickAddDiscoveredBook(idx, btnEl) {
  const item = discoverState.results[idx];
  if (!item) return;

  if (btnEl) {
    btnEl.disabled = true;
    btnEl.textContent = "Adicionando…";
  }

  let finalMeta = { ...item };
  if (item.sourceUrl && isTauri()) {
    try {
      const full = await invoke("fetch_book_metadata", { url: item.sourceUrl });
      finalMeta = {
        ...item,
        ...full,
        title: full.title || item.title,
        author: full.author || item.author || discoverState.author || "Autor desconhecido",
        cover: full.cover || item.cover,
        series: full.series && full.series !== "Avulso"
          ? full.series
          : (item.series && item.series !== "Avulso" ? item.series : (discoverState.mode === "series" ? discoverState.series : "Avulso")),
        volume: full.volume || item.volume || "",
      };
    } catch {
      // Keep search result metadata if detail page fails
    }
  }

  if ((!finalMeta.series || finalMeta.series === "Avulso") && discoverState.mode === "series" && discoverState.series) {
    finalMeta.series = discoverState.series;
  }

  await createCustomBook({
    title: finalMeta.title,
    author: finalMeta.author || discoverState.author || "Autor desconhecido",
    series: finalMeta.series || "Avulso",
    volume: finalMeta.volume || "",
    dateIso: todayIso(),
    status: els.discoverDefaultStatus.value || "Quero ler",
    cover: finalMeta.cover || "",
    source: finalMeta.source || discoverState.source,
    sourceUrl: finalMeta.sourceUrl || "",
    asinIsbn: finalMeta.asinIsbn || "",
    notes: "",
  });

  renderDiscoverResults();
  showToast(fbSync.getUser() ? `"${finalMeta.title}" adicionado e sincronizado!` : `"${finalMeta.title}" adicionado à galeria!`);
}

/* ===================== EDITOR & AMAZON/GOODREADS LOOKUP ===================== */

function updateCoverPreview() {
  const url = els.fieldCover.value.trim();
  const title = els.fieldTitle.value.trim() || "Prévia da Capa";
  const author = els.fieldAuthor.value.trim() || "Busque ou cole URL";
  const series = els.fieldSeries.value.trim() || "Avulso";
  els.coverPreviewBox.innerHTML = buildCoverMarkup(
    { title, author, series, cover: sanitizeCoverUrl(url) },
    true
  );
  attachImageFallbacks(els.coverPreviewBox);
}

function setLookupStatus(msg, kind = "") {
  els.lookupStatus.textContent = msg;
  els.lookupStatus.className = kind ? `lookup-status ${kind}` : "lookup-status";
}

function setActiveLookupSource(src) {
  lookupSource = src;
  document.querySelectorAll(".source-pill:not(.discover-source-pill)").forEach((b) => {
    b.setAttribute("aria-pressed", String(b.dataset.source === src));
  });
}

function originFromBook(source, contentType) {
  if (source === "scribblehub") return "scribblehub";
  if (source === "ao3") return "ao3";
  if (contentType === "fanfic" || source === "fanfic") return "fanfic";
  return "book";
}

function openEditorModal(bookToEdit = null, options = {}) {
  const fanficMode = Boolean(options.fanficMode);
  lastLookupResults = [];
  els.lookupResults.innerHTML = "";
  els.lookupResults.hidden = true;

  if (bookToEdit) {
    const isFic = isFanficBook(bookToEdit);
    els.editorTitle.textContent = isFic ? "Editar Fanfic" : "Editar Livro";
    els.editorKicker.textContent = isFic
      ? "SCRIBBLE HUB & AO3 · ATUALIZAR METADADOS E CAPÍTULOS"
      : "ATUALIZAR METADADOS OU REBUSCAR CAPA";
    els.fieldId.value = String(bookToEdit.id);
    els.fieldSource.value = bookToEdit.source || "manual";
    els.fieldContentType.value = bookToEdit.contentType || (isFic ? "fanfic" : "");
    els.fieldOrigin.value = originFromBook(bookToEdit.source, bookToEdit.contentType);
    els.fieldSourceUrl.value = bookToEdit.sourceUrl || "";
    els.fieldAsinIsbn.value = bookToEdit.asinIsbn || "";
    els.fieldTitle.value = bookToEdit.title || "";
    els.fieldAuthor.value = bookToEdit.author || "";
    els.fieldSeries.value = bookToEdit.series || "Avulso";
    els.fieldVolume.value = bookToEdit.volume || "";
    els.fieldDateIso.value = bookToEdit.dateIso || todayIso();
    els.fieldStatus.value = STATUS_OPTIONS.includes(bookToEdit.status) ? bookToEdit.status : "Devolvido";
    els.fieldReadChapter.value = bookToEdit.readChapter > 0 ? String(bookToEdit.readChapter) : "";
    els.fieldTotalChapters.value = bookToEdit.totalChapters > 0 ? String(bookToEdit.totalChapters) : "";
    els.fieldCover.value = bookToEdit.cover || "";
    els.fieldCustomLinks.value = bookToEdit.customLink || "";
    els.fieldNotes.value = bookToEdit.notes || "";
    els.lookupQuery.value = bookToEdit.sourceUrl || `${bookToEdit.title} ${bookToEdit.author.split(",")[0]}`.trim();
    if (bookToEdit.source === "scribblehub" || bookToEdit.source === "ao3") {
      setActiveLookupSource(bookToEdit.source);
    }
    setLookupStatus("Busque por título/autor ou cole uma URL direta (Goodreads, Amazon, Scribble Hub ou AO3).");
  } else if (fanficMode) {
    els.editorTitle.textContent = "Adicionar Fanfic";
    els.editorKicker.textContent = "SCRIBBLE HUB & AO3 · RASTREADOR DE CAPÍTULOS";
    els.fieldId.value = "";
    els.fieldSource.value = "scribblehub";
    els.fieldContentType.value = "fanfic";
    els.fieldOrigin.value = "scribblehub";
    els.fieldSourceUrl.value = "";
    els.fieldAsinIsbn.value = "";
    els.fieldTitle.value = "";
    els.fieldAuthor.value = "";
    els.fieldSeries.value = "Avulso";
    els.fieldVolume.value = "";
    els.fieldDateIso.value = todayIso();
    els.fieldStatus.value = "Lendo";
    els.fieldReadChapter.value = "";
    els.fieldTotalChapters.value = "";
    els.fieldCover.value = "";
    els.fieldCustomLinks.value = "";
    els.fieldNotes.value = "";
    els.lookupQuery.value = "";
    setActiveLookupSource(lookupSource === "ao3" ? "ao3" : "scribblehub");
    if (lookupSource === "ao3") {
      els.fieldSource.value = "ao3";
      els.fieldOrigin.value = "ao3";
    }
    setLookupStatus("Cole a URL direta do Scribble Hub ou AO3 (ou pesquise por título) e informe até qual capítulo já leu.");
  } else {
    els.editorTitle.textContent = "Adicionar Livro";
    els.editorKicker.textContent = "BUSCA AUTOMÁTICA · GOODREADS, AMAZON, SCRIBBLE HUB & AO3";
    els.fieldId.value = "";
    els.fieldSource.value = "manual";
    els.fieldContentType.value = "";
    els.fieldOrigin.value = "book";
    els.fieldSourceUrl.value = "";
    els.fieldAsinIsbn.value = "";
    els.fieldTitle.value = "";
    els.fieldAuthor.value = "";
    els.fieldSeries.value = "Avulso";
    els.fieldVolume.value = "";
    els.fieldDateIso.value = todayIso();
    els.fieldStatus.value = "Lendo";
    els.fieldReadChapter.value = "";
    els.fieldTotalChapters.value = "";
    els.fieldCover.value = "";
    els.fieldCustomLinks.value = "";
    els.fieldNotes.value = "";
    els.lookupQuery.value = "";
    setLookupStatus("Busque por título, autor, ASIN/ISBN ou cole uma URL do Goodreads, Amazon, Scribble Hub ou AO3.");
  }

  updateCoverPreview();
  els.editorModal.showModal();
}

function applyMetadataToForm(meta) {
  if (meta.title) els.fieldTitle.value = meta.title;
  if (meta.author) els.fieldAuthor.value = meta.author;
  if (meta.series) els.fieldSeries.value = meta.series;
  if (meta.volume !== undefined) els.fieldVolume.value = meta.volume;
  if (meta.cover) els.fieldCover.value = meta.cover;
  if (meta.source) els.fieldSource.value = meta.source;
  if (meta.sourceUrl) els.fieldSourceUrl.value = meta.sourceUrl;
  if (meta.asinIsbn) els.fieldAsinIsbn.value = meta.asinIsbn;
  if (meta.contentType !== undefined) {
    els.fieldContentType.value = meta.contentType;
  } else if (meta.source === "scribblehub" || meta.source === "ao3") {
    els.fieldContentType.value = "fanfic";
  }
  if (meta.totalChapters !== undefined && meta.totalChapters !== null && Number(meta.totalChapters) > 0) {
    els.fieldTotalChapters.value = String(parseTotalChapters(meta.totalChapters));
  }
  els.fieldOrigin.value = originFromBook(els.fieldSource.value, els.fieldContentType.value);
  updateCoverPreview();
}

function renderLookupResults(results) {
  lastLookupResults = results;
  if (!results.length) {
    els.lookupResults.innerHTML = "";
    els.lookupResults.hidden = true;
    return;
  }

  els.lookupResults.hidden = false;
  els.lookupResults.innerHTML = results.map((item, idx) => {
    const thumb = item.cover
      ? `<img class="lookup-thumb" src="${escapeHtml(item.cover)}" alt="" referrerpolicy="no-referrer">`
      : `<div class="lookup-thumb-empty">${item.source === "ao3" ? "AO3" : item.source === "scribblehub" ? "SH" : "Sem capa"}</div>`;
    const seriesTxt = item.series && item.series !== "Avulso"
      ? ` · ${item.series}${item.volume ? ` #${item.volume}` : ""}`
      : "";
    const chTxt = Number(item.totalChapters || 0) > 0 ? ` · ${item.totalChapters} caps.` : "";
    return `<button type="button" class="lookup-card" data-result-idx="${idx}">
      ${thumb}
      <div class="lookup-meta">
        <div class="lookup-title">${escapeHtml(item.title)}</div>
        <div class="lookup-author">${escapeHtml(item.author || "Autor não informado")}${escapeHtml(seriesTxt)}${escapeHtml(chTxt)}</div>
      </div>
      <span class="lookup-badge">${escapeHtml(sourceLabel(item.source))}</span>
    </button>`;
  }).join("");
}

async function runLookup(e) {
  e.preventDefault();
  const query = els.lookupQuery.value.trim();
  if (!query) {
    setLookupStatus("Digite um título, autor, ASIN/ISBN ou cole uma URL (Goodreads, Amazon, Scribble Hub ou AO3).", "error");
    return;
  }

  const fanficFallback = parseFanficUrlFallback(query);
  if (fanficFallback) {
    setActiveLookupSource(fanficFallback.source);
  }

  if (!isTauri()) {
    if (fanficFallback) {
      applyMetadataToForm(fanficFallback);
      setLookupStatus(`Link do ${sourceLabel(fanficFallback.source)} reconhecido! Complete autor e capítulos abaixo.`, "ok");
    } else {
      setLookupStatus("A busca direta funciona no aplicativo Windows ou Android. No navegador, cole a URL da fanfic ou preencha os campos abaixo.", "error");
    }
    return;
  }

  els.btnRunLookup.disabled = true;
  els.btnRunLookup.textContent = "Buscando…";
  els.lookupResults.hidden = true;
  setLookupStatus(`Consultando ${sourceLabel(lookupSource)}…`);

  try {
    const results = await invoke("search_books", { query, source: lookupSource });
    if (!results || results.length === 0) {
      if (fanficFallback) {
        applyMetadataToForm(fanficFallback);
        setLookupStatus(`Link do ${sourceLabel(fanficFallback.source)} preenchido! Complete os campos abaixo e salve.`, "ok");
      } else {
        setLookupStatus("Nenhum resultado encontrado. Tente outro termo, cole a URL direta ou troque de fonte.", "error");
      }
      return;
    }

    if (results.length === 1 && (query.startsWith("http://") || query.startsWith("https://"))) {
      applyMetadataToForm(results[0]);
      const chInfo = results[0].totalChapters ? ` (${results[0].totalChapters} capítulos detectados)` : "";
      setLookupStatus(`Metadados carregados da URL${chInfo}! Informe até qual capítulo já leu e salve.`, "ok");
      renderLookupResults([]);
    } else {
      renderLookupResults(results);
      setLookupStatus(`${results.length} resultado(s) encontrado(s). Clique em um item para preencher os dados.`, "ok");
    }
  } catch (err) {
    if (fanficFallback) {
      applyMetadataToForm(fanficFallback);
      setLookupStatus(`${String(err)}`, "error");
    } else {
      setLookupStatus(String(err), "error");
    }
  } finally {
    els.btnRunLookup.disabled = false;
    els.btnRunLookup.textContent = "Buscar";
  }
}

async function selectLookupResult(idx) {
  const item = lastLookupResults[idx];
  if (!item) return;

  applyMetadataToForm(item);

  if (item.sourceUrl && isTauri()) {
    setLookupStatus("Buscando capa, detalhes e contagem de capítulos…");
    try {
      const fullMeta = await invoke("fetch_book_metadata", { url: item.sourceUrl });
      applyMetadataToForm({
        ...item,
        ...fullMeta,
        title: fullMeta.title || item.title,
        author: fullMeta.author || item.author,
        cover: fullMeta.cover || item.cover,
        series: fullMeta.series && fullMeta.series !== "Avulso" ? fullMeta.series : item.series,
        volume: fullMeta.volume || item.volume,
        totalChapters: fullMeta.totalChapters || item.totalChapters,
        contentType: fullMeta.contentType || item.contentType,
      });
      setLookupStatus("Metadados completos carregados! Revise (ou marque seu capítulo atual) e salve.", "ok");
    } catch {
      setLookupStatus("Dados preenchidos com o resultado da busca. Revise e clique em Salvar.", "ok");
    }
  } else {
    setLookupStatus("Dados preenchidos! Revise e clique em Salvar.", "ok");
  }
}

/* ===================== EVENT WIRING ===================== */

document.querySelectorAll(".source-pill:not(.discover-source-pill)").forEach((btn) => {
  btn.addEventListener("click", () => {
    setActiveLookupSource(btn.dataset.source);
    if (btn.dataset.source === "scribblehub" || btn.dataset.source === "ao3") {
      els.fieldOrigin.value = btn.dataset.source;
      els.fieldSource.value = btn.dataset.source;
      els.fieldContentType.value = "fanfic";
    }
  });
});

els.fieldOrigin.addEventListener("change", () => {
  const v = els.fieldOrigin.value;
  if (v === "scribblehub" || v === "ao3") {
    els.fieldSource.value = v;
    els.fieldContentType.value = "fanfic";
    setActiveLookupSource(v);
  } else if (v === "fanfic") {
    if (els.fieldSource.value === "scribblehub" || els.fieldSource.value === "ao3" || els.fieldSource.value === "manual" || !els.fieldSource.value) {
      els.fieldSource.value = "fanfic";
    }
    els.fieldContentType.value = "fanfic";
  } else {
    if (els.fieldSource.value === "scribblehub" || els.fieldSource.value === "ao3" || els.fieldSource.value === "fanfic") {
      els.fieldSource.value = "manual";
    }
    els.fieldContentType.value = "";
  }
});

els.fieldSourceUrl.addEventListener("input", () => {
  const parsed = parseFanficUrlFallback(els.fieldSourceUrl.value);
  if (!parsed) return;
  els.fieldSource.value = parsed.source;
  els.fieldContentType.value = "fanfic";
  els.fieldOrigin.value = parsed.source;
  if (parsed.asinIsbn && !els.fieldAsinIsbn.value) els.fieldAsinIsbn.value = parsed.asinIsbn;
  if (parsed.title && !els.fieldTitle.value.trim()) {
    els.fieldTitle.value = parsed.title;
    updateCoverPreview();
  }
});

els.btnAddBook.addEventListener("click", () => openEditorModal(null));
els.btnAddFanfic.addEventListener("click", () => openEditorModal(null, { fanficMode: true }));
els.btnCloseEditor.addEventListener("click", () => els.editorModal.close());
els.btnCancelEditor.addEventListener("click", () => els.editorModal.close());
els.lookupForm.addEventListener("submit", runLookup);

els.lookupResults.addEventListener("click", (e) => {
  const card = e.target.closest("button[data-result-idx]");
  if (!card) return;
  selectLookupResult(Number(card.dataset.resultIdx));
});

[els.fieldCover, els.fieldTitle, els.fieldAuthor, els.fieldSeries].forEach((input) => {
  input.addEventListener("input", updateCoverPreview);
});

els.bookForm.addEventListener("submit", async (e) => {
  e.preventDefault();
  const title = els.fieldTitle.value.trim();
  const author = els.fieldAuthor.value.trim();
  if (!title || !author) {
    showToast("Preencha título e autor.");
    return;
  }

  const editingId = els.fieldId.value.trim();
  const dateIso = els.fieldDateIso.value.trim() || todayIso();
  const origin = els.fieldOrigin.value;
  let source = els.fieldSource.value.trim() || "manual";
  let contentType = els.fieldContentType.value.trim();
  if (origin === "scribblehub" || origin === "ao3") {
    source = origin;
    contentType = "fanfic";
  } else if (origin === "fanfic") {
    if (!source || source === "manual") source = "fanfic";
    contentType = "fanfic";
  } else {
    contentType = "";
  }
  const sourceUrl = normalizePastedLink(els.fieldSourceUrl.value.trim());
  const readChapter = parseChapterNumber(els.fieldReadChapter.value);
  const totalChapters = parseTotalChapters(els.fieldTotalChapters.value);

  const payload = {
    title,
    author,
    series: els.fieldSeries.value.trim() || "Avulso",
    volume: els.fieldVolume.value.trim(),
    dateIso,
    date: formatDatePt(dateIso),
    status: els.fieldStatus.value,
    cover: sanitizeCoverUrl(els.fieldCover.value.trim()),
    source,
    sourceUrl,
    asinIsbn: els.fieldAsinIsbn.value.trim(),
    contentType,
    readChapter,
    totalChapters,
    customLink: formatCustomLinksText(parseCustomLinks(els.fieldCustomLinks.value)),
    notes: els.fieldNotes.value.trim(),
  };

  if (editingId) {
    await updateBookRecord(editingId, payload);
    showToast(fbSync.getUser() ? "Registro atualizado e sincronizado!" : "Registro atualizado!");
  } else {
    await createCustomBook(payload);
    state.page = 1;
    const kindWord = contentType === "fanfic" ? "Fanfic adicionada" : "Livro adicionado";
    showToast(fbSync.getUser() ? `${kindWord} e sincronizado na nuvem!` : `${kindWord} à galeria!`);
  }

  els.editorModal.close();
});

els.search.addEventListener("input", (e) => { state.search = e.target.value; state.page = 1; render(); });
els.author.addEventListener("change", (e) => { state.author = e.target.value; state.page = 1; render(); });
els.series.addEventListener("change", (e) => { state.series = e.target.value; state.page = 1; render(); });
els.statusFilter.addEventListener("change", (e) => { state.status = e.target.value; state.page = 1; render(); });
els.sort.addEventListener("change", (e) => {
  state.sort = e.target.value;
  state.page = 1;
  savePreferences();
  render();
});

els.reset.addEventListener("click", () => {
  state.search = "";
  state.author = "";
  state.series = "";
  state.status = "";
  state.sort = "date_desc";
  state.coverFilter = "all";
  state.favoritesOnly = false;
  state.fanficsOnly = false;
  state.page = 1;
  els.search.value = "";
  els.author.value = "";
  els.series.value = "";
  els.statusFilter.value = "";
  els.sort.value = "date_desc";
  updateQuickChips();
  render();
});

els.btnGallery.addEventListener("click", () => {
  state.view = "gallery";
  els.btnGallery.setAttribute("aria-pressed", "true");
  els.btnSeries.setAttribute("aria-pressed", "false");
  savePreferences();
  render();
});
els.btnSeries.addEventListener("click", () => {
  state.view = "series";
  els.btnGallery.setAttribute("aria-pressed", "false");
  els.btnSeries.setAttribute("aria-pressed", "true");
  savePreferences();
  render();
});

function updateQuickChips() {
  els.chipAll.setAttribute("aria-pressed", String(state.coverFilter === "all" && !state.favoritesOnly && !state.fanficsOnly));
  els.chipFanfics.setAttribute("aria-pressed", String(state.fanficsOnly));
  els.chipFavorites.setAttribute("aria-pressed", String(state.favoritesOnly));
  els.chipWithCover.setAttribute("aria-pressed", String(state.coverFilter === "with"));
  els.chipNoCover.setAttribute("aria-pressed", String(state.coverFilter === "without"));
}
els.chipAll.addEventListener("click", () => { state.coverFilter = "all"; state.favoritesOnly = false; state.fanficsOnly = false; state.page = 1; updateQuickChips(); render(); });
els.chipFanfics.addEventListener("click", () => { state.fanficsOnly = !state.fanficsOnly; state.page = 1; updateQuickChips(); render(); });
els.chipFavorites.addEventListener("click", () => { state.favoritesOnly = !state.favoritesOnly; state.page = 1; updateQuickChips(); render(); });
els.chipWithCover.addEventListener("click", () => { state.coverFilter = state.coverFilter === "with" ? "all" : "with"; state.page = 1; updateQuickChips(); render(); });
els.chipNoCover.addEventListener("click", () => { state.coverFilter = state.coverFilter === "without" ? "all" : "without"; state.page = 1; updateQuickChips(); render(); });
els.chipShowAll.addEventListener("click", () => {
  state.showAll = !state.showAll;
  els.chipShowAll.setAttribute("aria-pressed", String(state.showAll));
  state.page = 1;
  savePreferences();
  render();
});

els.pagination.addEventListener("click", (e) => {
  const btn = e.target.closest("button[data-page]");
  if (!btn || btn.disabled) return;
  state.page = Number(btn.dataset.page);
  render();
  window.scrollTo({ top: 0, behavior: "smooth" });
});

els.content.addEventListener("click", (e) => {
  const discSeriesBtn = e.target.closest("button[data-discover-series]");
  if (discSeriesBtn) {
    openDiscoverSeries(
      discSeriesBtn.dataset.discoverSeries,
      discSeriesBtn.dataset.discoverVol,
      discSeriesBtn.dataset.discoverAuthor
    );
    return;
  }
  const incChapBtn = e.target.closest("button[data-inc-chapter]");
  if (incChapBtn) {
    const book = books.find((b) => b.id === incChapBtn.dataset.incChapter);
    if (book) {
      const nextRead = Math.floor(parseChapterNumber(book.readChapter)) + 1;
      const patch = { readChapter: nextRead };
      if (book.status === "Quero ler") patch.status = "Lendo";
      updateBookRecord(book.id, patch);
      const t = parseTotalChapters(book.totalChapters);
      showToast(t > 0 ? `"${book.title}" · Cap. ${nextRead}/${t}` : `"${book.title}" · Lido até o Cap. ${nextRead}`);
    }
    return;
  }
  const favBtn = e.target.closest("button[data-toggle-fav]");
  if (favBtn) {
    const book = books.find((b) => b.id === favBtn.dataset.toggleFav);
    if (book) {
      const next = !book.favorite;
      updateBookRecord(book.id, { favorite: next });
      showToast(next ? `"${book.title}" favoritado` : "Removido dos favoritos");
    }
    return;
  }
  const card = e.target.closest("button[data-book-id]");
  if (!card) return;
  openBookModal(card.dataset.bookId);
});

els.bookModal.addEventListener("close", () => {
  activeModalBookId = null;
});

els.modalBody.addEventListener("click", (e) => {
  const discSeriesBtn = e.target.closest("[data-discover-series]");
  if (discSeriesBtn) {
    els.bookModal.close();
    openDiscoverSeries(
      discSeriesBtn.dataset.discoverSeries,
      discSeriesBtn.dataset.discoverVol,
      discSeriesBtn.dataset.discoverAuthor
    );
    return;
  }

  const discAuthBtn = e.target.closest("[data-discover-author-online]");
  if (discAuthBtn) {
    els.bookModal.close();
    openDiscoverAuthor(discAuthBtn.dataset.discoverAuthorOnline);
    return;
  }

  const editBtn = e.target.closest("[data-edit-book]");
  if (editBtn) {
    const book = books.find((b) => b.id === editBtn.dataset.editBook);
    els.bookModal.close();
    if (book) openEditorModal(book);
    return;
  }

  const delBtn = e.target.closest("[data-delete-book]");
  if (delBtn) {
    const id = delBtn.dataset.deleteBook;
    const book = books.find((b) => b.id === id);
    if (!book) return;
    pendingDeleteId = id;
    els.confirmDeleteText.textContent = `Tem certeza que deseja excluir "${book.title}" de ${book.author}?`;
    els.bookModal.close();
    els.confirmDeleteModal.showModal();
    return;
  }

  const authBtn = e.target.closest("[data-filter-author]");
  if (authBtn) {
    state.author = authBtn.dataset.filterAuthor;
    state.series = "";
    state.page = 1;
    els.author.value = state.author;
    els.series.value = "";
    els.bookModal.close();
    render();
    return;
  }

  const serBtn = e.target.closest("[data-filter-series]");
  if (serBtn) {
    state.series = serBtn.dataset.filterSeries;
    state.author = "";
    state.page = 1;
    els.series.value = state.series;
    els.author.value = "";
    els.bookModal.close();
    render();
  }
});

els.confirmDeleteModal.addEventListener("close", async () => {
  const action = els.confirmDeleteModal.returnValue;
  els.confirmDeleteModal.returnValue = "";
  if (action === "delete" && pendingDeleteId !== null) {
    await deleteBookRecord(pendingDeleteId);
    pendingDeleteId = null;
    showToast("Livro excluído.");
  } else {
    pendingDeleteId = null;
  }
});

/* ===================== DISCOVER MODAL EVENTS ===================== */

document.querySelectorAll(".discover-source-pill").forEach((btn) => {
  btn.addEventListener("click", () => {
    discoverState.source = btn.dataset.discoverSource;
    document.querySelectorAll(".discover-source-pill").forEach((b) => {
      b.setAttribute("aria-pressed", String(b === btn));
    });
    runDiscoverSearch(null);
  });
});

els.discoverSearchForm.addEventListener("submit", (e) => {
  e.preventDefault();
  const q = els.discoverQuery.value.trim();
  if (!q) return;
  runDiscoverSearch(q);
});

els.discoverResults.addEventListener("click", async (e) => {
  const addBtn = e.target.closest("button[data-discover-add]");
  if (addBtn) {
    await quickAddDiscoveredBook(Number(addBtn.dataset.discoverAdd), addBtn);
    return;
  }
  const editBtn = e.target.closest("button[data-discover-edit]");
  if (editBtn) {
    const item = discoverState.results[Number(editBtn.dataset.discoverEdit)];
    if (!item) return;
    els.discoverModal.close();
    openEditorModal(null);
    applyMetadataToForm({
      ...item,
      author: item.author || discoverState.author || "",
      series: item.series && item.series !== "Avulso"
        ? item.series
        : (discoverState.mode === "series" ? discoverState.series : "Avulso"),
    });
    els.fieldStatus.value = els.discoverDefaultStatus.value || "Quero ler";
    if (item.sourceUrl && isTauri()) {
      setLookupStatus("Buscando capa em alta resolução e detalhes…");
      try {
        const full = await invoke("fetch_book_metadata", { url: item.sourceUrl });
        applyMetadataToForm({ ...item, ...full });
        setLookupStatus("Metadados carregados! Revise e salve.", "ok");
      } catch {
        setLookupStatus("Revise os campos abaixo e salve.", "ok");
      }
    }
  }
});

/* ===================== CLOUD SYNC DIALOG EVENTS ===================== */

els.btnCloudSync.addEventListener("click", () => {
  updateQuotaUI();
  els.cloudModal.showModal();
});

els.cloudAuthForm.addEventListener("submit", async (e) => {
  e.preventDefault();
  try {
    setCloudFeedback("Entrando na conta…");
    await fbSync.signInEmail(els.cloudEmail.value, els.cloudPassword.value);
    showToast("Sincronização na nuvem ativada!");
  } catch (err) {
    setCloudFeedback(`Falha ao entrar: ${err.code || err.message}`, "error");
  }
});

els.btnCloudSignUp.addEventListener("click", async () => {
  if (!els.cloudAuthForm.reportValidity()) return;
  try {
    setCloudFeedback("Criando conta…");
    await fbSync.signUpEmail(els.cloudEmail.value, els.cloudPassword.value);
    showToast("Conta criada e sincronização ativada!");
  } catch (err) {
    setCloudFeedback(`Não foi possível criar conta: ${err.code || err.message}`, "error");
  }
});

els.btnCloudResetPwd.addEventListener("click", async () => {
  const email = els.cloudEmail.value.trim();
  if (!email) {
    setCloudFeedback("Informe seu e-mail acima para receber o link de redefinição de senha.", "warn");
    els.cloudEmail.focus();
    return;
  }
  try {
    await fbSync.resetPassword(email);
    setCloudFeedback("E-mail de redefinição enviado! Verifique sua caixa de entrada.", "ok");
  } catch (err) {
    setCloudFeedback(`Erro ao enviar redefinição: ${err.code || err.message}`, "error");
  }
});

els.btnForceSync.addEventListener("click", async () => {
  await fbSync.forceSyncAll();
  showToast("Sincronização concluída!");
});

els.btnCloudSignOut.addEventListener("click", async () => {
  await fbSync.logout();
  showToast("Sessão encerrada (dados locais preservados).");
});

/* ===================== BACKUP DIALOG EVENTS ===================== */

els.btnBackup.addEventListener("click", () => {
  els.backupStats.textContent = `${books.length} livros no catálogo`;
  els.backupModal.showModal();
});

els.btnExportJson.addEventListener("click", () => {
  const cleanBooks = books.map(({ isCustom, isEdited, ...rest }) => rest);
  const blob = new Blob([JSON.stringify(cleanBooks, null, 2)], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `galeria-livros-backup-${todayIso()}.json`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  showToast("Backup JSON exportado!");
});

els.inputImportMerge.addEventListener("change", async (e) => {
  const file = e.target.files?.[0];
  e.target.value = "";
  if (!file) return;
  try {
    const parsed = JSON.parse(await file.text());
    const now = Date.now();
    let count = 0;

    if (Array.isArray(parsed)) {
      const looksLikeBaseCatalog =
        baseBooks.length === 0 &&
        parsed.length >= 20 &&
        parsed.every((it) => it && typeof it.id === "number" && it.title);

      if (looksLikeBaseCatalog) {
        setBaseBooks(parsed);
        count = parsed.length;
        await persistLocalStore();
        await fbSync.writeBaseCatalog();
        refreshAllUI();
        if (els.backupModal.open) els.backupModal.close();
        showToast(`Catálogo importado (${count} livros)!`);
        return;
      }

      const existingKeys = new Set(
        books.map((b) => `${b.title.toLowerCase()}::${b.author.toLowerCase()}`)
      );
      for (const item of parsed) {
        if (!item || !item.title) continue;
        const idKey = String(item.id || "");
        if (baseById.has(idKey)) {
          store.overrides[idKey] = {
            ...(store.overrides[idKey] || {}),
            title: item.title,
            author: item.author || "Autor desconhecido",
            series: item.series || "Avulso",
            volume: String(item.volume ?? ""),
            date: item.date || formatDatePt(item.dateIso) || "",
            dateIso: item.dateIso || "",
            status: item.status || "Devolvido",
            cover: sanitizeCoverUrl(item.cover),
            source: item.source || "seed",
            sourceUrl: item.sourceUrl || "",
            asinIsbn: item.asinIsbn || "",
            contentType: String(item.contentType || ""),
            readChapter: parseChapterNumber(item.readChapter),
            totalChapters: parseTotalChapters(item.totalChapters),
            customLink: formatCustomLinksText(parseCustomLinks(item.customLink || "")),
            notes: item.notes || "",
            favorite: Boolean(item.favorite),
            rating: Number(item.rating || 0),
            deleted: false,
            restored: false,
            updatedAt: now,
          };
          count++;
        } else {
          const titleAuth = `${String(item.title).toLowerCase()}::${String(item.author || "").toLowerCase()}`;
          if (!existingKeys.has(titleAuth)) {
            const cid = idKey.startsWith("c_") ? idKey : `c_imp_${now}_${Math.random().toString(36).slice(2, 6)}`;
            store.customBooks[cid] = {
              id: cid,
              title: String(item.title).trim(),
              author: String(item.author || "Autor desconhecido").trim(),
              series: String(item.series || "Avulso").trim() || "Avulso",
              volume: String(item.volume ?? "").trim(),
              dateIso: String(item.dateIso || "").trim(),
              date: String(item.date || "").trim() || formatDatePt(item.dateIso),
              status: String(item.status || "Lendo").trim(),
              cover: sanitizeCoverUrl(item.cover),
              source: String(item.source || "manual"),
              sourceUrl: String(item.sourceUrl || ""),
              asinIsbn: String(item.asinIsbn || ""),
              contentType: String(item.contentType || (item.source === "scribblehub" || item.source === "ao3" ? "fanfic" : "")),
              readChapter: parseChapterNumber(item.readChapter),
              totalChapters: parseTotalChapters(item.totalChapters),
              customLink: formatCustomLinksText(parseCustomLinks(item.customLink || "")),
              notes: String(item.notes || ""),
              favorite: Boolean(item.favorite),
              rating: Number(item.rating || 0),
              isCustom: true,
              deleted: false,
              updatedAt: now,
            };
            existingKeys.add(titleAuth);
            count++;
          }
        }
      }
    } else if (parsed && parsed.schemaVersion === 1 && parsed.overrides && parsed.customBooks) {
      store.overrides = { ...store.overrides, ...parsed.overrides };
      store.customBooks = { ...store.customBooks, ...parsed.customBooks };
      count = Object.keys(parsed.overrides).length + Object.keys(parsed.customBooks).length;
    } else {
      throw new Error("Formato inválido");
    }

    await persistLocalStore();
    fbSync.scheduleWrite("overrides", true);
    fbSync.scheduleWrite("custom_books", true);
    refreshAllUI();
    els.backupModal.close();
    showToast(`${count} registro(s) mesclado(s)!`);
  } catch {
    showToast("Arquivo JSON inválido.");
  }
});

els.btnRestoreDeleted.addEventListener("click", async () => {
  const now = Date.now();
  let restored = 0;
  for (const [k, ov] of Object.entries(store.overrides)) {
    if (ov && ov.deleted) {
      store.overrides[k] = { ...ov, deleted: false, updatedAt: now };
      restored++;
    }
  }
  await persistLocalStore();
  fbSync.scheduleWrite("overrides", true);
  refreshAllUI();
  els.backupModal.close();
  showToast(`${restored} livro(s) restaurado(s)!`);
});

els.btnRestoreSeed.addEventListener("click", async () => {
  store = createEmptyStore();
  store.baseCatalog = baseBooks;
  await persistLocalStore();
  refreshAllUI();
  els.backupModal.close();
  showToast("Edições locais limpas.");
});

// Light-dismiss fallback for WebViews without <dialog closedby="any">
if (!("closedBy" in HTMLDialogElement.prototype)) {
  const outside = (e, dialog) => {
    const r = dialog.getBoundingClientRect();
    return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom;
  };
  for (const dialog of document.querySelectorAll('dialog[closedby="any"]')) {
    let pressedOutside = false;
    dialog.addEventListener("pointerdown", (e) => { pressedOutside = outside(e, dialog); });
    dialog.addEventListener("pointerup", (e) => {
      if (pressedOutside && outside(e, dialog)) dialog.close();
    });
  }
}

// Two-state Dark Mode Toggle (Modern Web Guidance: system default + reversible override)
(() => {
  const meta = document.querySelector('meta[name="color-scheme"]');
  const mq = window.matchMedia("(prefers-color-scheme: dark)");

  function getStoredScheme() {
    try {
      const v = localStorage.getItem("color-scheme");
      return v === "light" || v === "dark" ? v : null;
    } catch {
      return null;
    }
  }

  function applyScheme(stored) {
    if (meta) meta.content = stored ?? "light dark";
  }

  els.btnThemeToggle?.addEventListener("click", () => {
    const sysScheme = mq.matches ? "dark" : "light";
    const currentRendered = getStoredScheme() ?? sysScheme;
    const target = currentRendered === "dark" ? "light" : "dark";
    try {
      if (target === sysScheme) {
        localStorage.removeItem("color-scheme");
        applyScheme(null);
      } else {
        localStorage.setItem("color-scheme", target);
        applyScheme(target);
      }
    } catch {
      applyScheme(target);
    }
  });

  window.addEventListener("storage", (e) => {
    if (e.key === "color-scheme") applyScheme(getStoredScheme());
  });
})();

/* ===================== GITHUB RELEASES VERSION CHECK & UPDATER ===================== */

let latestUpdateInfo = null;
let installedVersionInfo = { version: "2.3.1", platform: "web" };

function formatFileSize(bytes) {
  const n = Number(bytes || 0);
  if (!n) return "";
  if (n >= 1024 * 1024) return `${(n / (1024 * 1024)).toFixed(2)} MB`;
  if (n >= 1024) return `${(n / 1024).toFixed(1)} KB`;
  return `${n} B`;
}

function platformDisplayName(p) {
  if (p === "windows") return "Windows";
  if (p === "android") return "Android";
  return "Web";
}

function setUpdateStatus(msg, kind = "") {
  if (!els.updateStatusBox) return;
  els.updateStatusBox.className = `cloud-alert ${kind}`.trim();
  els.updateStatusBox.textContent = msg;
}

function renderUpdateCheckState(info) {
  latestUpdateInfo = info;
  els.updateCurrentVer.textContent = `v${info.currentVersion}`;
  els.updateLatestVer.textContent = `v${info.latestVersion}`;
  els.updatePlatform.textContent = platformDisplayName(info.platform);
  if (info.releaseUrl) els.linkUpdateRelease.href = info.releaseUrl;

  if (info.releaseNotes) {
    els.updateNotesWrap.hidden = false;
    els.updateNotesBox.textContent = info.releaseNotes;
  } else {
    els.updateNotesWrap.hidden = true;
  }

  if (info.hasUpdate) {
    els.updateDot.hidden = false;
    els.btnCheckUpdate.classList.add("has-update");
    els.btnCheckUpdate.title = `Nova versão v${info.latestVersion} disponível! Clique para atualizar.`;
    els.btnCheckUpdateLabel.textContent = `Atualizar (v${info.latestVersion})`;

    if (info.assetUrl) {
      const sizeStr = formatFileSize(info.assetSize);
      els.updateAssetInfo.textContent = `Arquivo: ${info.assetName}${sizeStr ? ` (${sizeStr})` : ""}`;
      if (info.platform === "android") {
        els.btnApplyUpdate.hidden = true;
        els.linkDownloadUpdate.hidden = false;
        els.linkDownloadUpdate.href = info.assetUrl;
        els.linkDownloadUpdate.textContent = `Baixar APK v${info.latestVersion} ↗`;
        setUpdateStatus(
          `Nova versão disponível: ${info.releaseName || `v${info.latestVersion}`}. Toque em "Baixar APK" para baixar pelo navegador e atualizar.`,
          "ok"
        );
      } else {
        els.linkDownloadUpdate.hidden = true;
        els.btnApplyUpdate.hidden = false;
        els.btnApplyUpdate.disabled = false;
        els.btnApplyUpdate.textContent = `Atualizar para v${info.latestVersion}`;
        setUpdateStatus(
          `Nova versão disponível: ${info.releaseName || `v${info.latestVersion}`}. Clique em atualizar para baixar do GitHub Releases.`,
          "ok"
        );
      }
    } else {
      els.updateAssetInfo.textContent = "Nenhum instalador compatível anexado a este release.";
      els.btnApplyUpdate.hidden = true;
      els.linkDownloadUpdate.hidden = true;
      setUpdateStatus(
        `Nova versão v${info.latestVersion} disponível no GitHub, mas sem arquivo para ${platformDisplayName(info.platform)}.`,
        "warn"
      );
    }
  } else {
    els.updateDot.hidden = true;
    els.btnCheckUpdate.classList.remove("has-update");
    els.btnCheckUpdateLabel.textContent = `v${info.currentVersion}`;
    els.btnCheckUpdate.title = "Verificar atualizações no GitHub Releases";
    els.btnApplyUpdate.hidden = true;
    els.linkDownloadUpdate.hidden = true;
    els.updateAssetInfo.textContent = info.assetName
      ? `Release mais recente: ${info.releaseName}`
      : "";
    setUpdateStatus(`✓ Você já está na versão mais recente (v${info.currentVersion}).`, "ok");
  }
}

async function runUpdateCheck(interactive = false) {
  if (!isTauri()) {
    if (interactive) {
      els.updateCurrentVer.textContent = `v${installedVersionInfo.version}`;
      els.updateLatestVer.textContent = "Web";
      els.updatePlatform.textContent = "Navegador";
      els.btnApplyUpdate.hidden = true;
      els.linkDownloadUpdate.hidden = true;
      setUpdateStatus("Na versão Web o aplicativo já carrega sempre a versão mais recente do Firebase Hosting.", "ok");
    }
    return;
  }

  if (interactive) {
    els.btnRecheckUpdate.disabled = true;
    els.btnRecheckUpdate.textContent = "Verificando…";
    els.btnApplyUpdate.hidden = true;
    els.linkDownloadUpdate.hidden = true;
    setUpdateStatus("Consultando última versão no GitHub Releases…");
  }

  try {
    const info = await invoke("check_for_updates");
    renderUpdateCheckState(info);
  } catch (err) {
    if (interactive) {
      setUpdateStatus(String(err), "error");
    }
  } finally {
    if (interactive) {
      els.btnRecheckUpdate.disabled = false;
      els.btnRecheckUpdate.textContent = "Verificar novamente";
    }
  }
}

async function applyAvailableUpdate() {
  if (!latestUpdateInfo || !latestUpdateInfo.assetUrl || !isTauri()) return;
  els.btnApplyUpdate.disabled = true;
  els.btnRecheckUpdate.disabled = true;
  els.btnApplyUpdate.textContent = "Baixando…";
  setUpdateStatus(
    `Baixando ${latestUpdateInfo.assetName || "atualização"} do GitHub Releases… Aguarde alguns segundos.`
  );

  try {
    const res = await invoke("download_and_apply_update", {
      assetUrl: latestUpdateInfo.assetUrl,
      assetName: latestUpdateInfo.assetName || "",
    });

    if (res.action === "open_browser") {
      setUpdateStatus("Abrindo download oficial no navegador…", "ok");
      window.open(latestUpdateInfo.assetUrl, "_blank", "noopener,noreferrer");
      els.btnApplyUpdate.disabled = false;
    } else if (res.action === "restarting") {
      setUpdateStatus(`✓ ${res.message}`, "ok");
      showToast("Atualização concluída! Reiniciando…");
    } else {
      setUpdateStatus(`✓ ${res.message}`, "ok");
      showToast(res.message);
      els.btnApplyUpdate.disabled = false;
      els.btnApplyUpdate.textContent = `Atualizar para v${latestUpdateInfo.latestVersion}`;
    }
  } catch (err) {
    setUpdateStatus(`Erro ao atualizar: ${String(err)}`, "error");
    els.btnApplyUpdate.disabled = false;
    els.btnApplyUpdate.textContent = `Atualizar para v${latestUpdateInfo.latestVersion}`;
  } finally {
    els.btnRecheckUpdate.disabled = false;
  }
}

els.btnCheckUpdate?.addEventListener("click", () => {
  els.updateCurrentVer.textContent = `v${installedVersionInfo.version}`;
  els.updatePlatform.textContent = platformDisplayName(installedVersionInfo.platform);
  els.updateModal.showModal();
  runUpdateCheck(true);
});

els.btnRecheckUpdate?.addEventListener("click", () => runUpdateCheck(true));
els.btnApplyUpdate?.addEventListener("click", applyAvailableUpdate);

(async function boot() {
  await loadLocalStoreForScope("guest");
  applyPreferencesToUI();
  updateQuickChips();
  initFilters();
  render();
  fbSync.init();

  if (isTauri()) {
    try {
      installedVersionInfo = await invoke("get_app_version");
      if (els.btnCheckUpdateLabel) {
        els.btnCheckUpdateLabel.textContent = `v${installedVersionInfo.version}`;
      }
    } catch {}
    setTimeout(() => runUpdateCheck(false), 2500);
  }
})();

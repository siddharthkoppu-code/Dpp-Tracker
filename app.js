import { initializeApp } from "https://www.gstatic.com/firebasejs/10.8.0/firebase-app.js";
import { getAuth, signInWithPopup, GoogleAuthProvider, onAuthStateChanged, signOut, initializeAuth, indexedDBLocalPersistence, browserLocalPersistence, browserSessionPersistence, inMemoryPersistence, browserPopupRedirectResolver, signInWithRedirect, getRedirectResult } from "https://www.gstatic.com/firebasejs/10.8.0/firebase-auth.js";
import { getFirestore, collection, addDoc, query, where, getDocs, getDoc, deleteDoc, doc } from "https://www.gstatic.com/firebasejs/10.8.0/firebase-firestore.js";

const firebaseConfig = {
  apiKey: "AIzaSyDhLfZ7vzJBaWqoEIzJ3M-dYrsA3Pc26YY",
  authDomain: "dpp-track-72653.firebaseapp.com",
  projectId: "dpp-track-72653",
  storageBucket: "dpp-track-72653.firebasestorage.app",
  messagingSenderId: "907995170773",
  appId: "1:907995170773:web:0434a35f0d65826fbe5f5c"
};
const app = initializeApp(firebaseConfig);
let auth;
try {
  auth = initializeAuth(app, { persistence: [indexedDBLocalPersistence, browserLocalPersistence, browserSessionPersistence, inMemoryPersistence], popupRedirectResolver: browserPopupRedirectResolver });
} catch (e) { auth = getAuth(app); }
const db = getFirestore(app), provider = new GoogleAuthProvider();
const $ = id => document.getElementById(id) || document.createElement("div");

const GEMINI_KEY_STORAGE = "dpp_gemini_api_key";
const getGeminiKey = () => localStorage.getItem(GEMINI_KEY_STORAGE) || "";
const setGeminiKey = k => {
  const clean = (k || "").trim();
  if (clean) localStorage.setItem(GEMINI_KEY_STORAGE, clean);
  else localStorage.removeItem(GEMINI_KEY_STORAGE);
};

let currentUser = null, currentView = "subjects";
let selectedSubject = "", selectedChapterId = "", selectedChapterName = "", selectedDppId = "", selectedDppName = "";
let existingNums = new Set(), nextQNumber = 1, pendingFile = null, crops = [], pages = [];
let pendingScanFiles = null;

const contentArea = $("content-render-area"), currentTitle = $("current-title"), crumbs = $("crumbs");
const btnBack = $("btn-back"), fabAdd = $("fab-add"), actionBar = $("action-bar");
const modalContainer = $("modal-container"), cards = ["form-modal-card", "scan-modal-card", "viewer-modal-card", "edit-card", "api-key-modal-card"].map($);
const modalError = $("modal-error-message");

const toast = msg => { const t = $("toast"); t.textContent = msg; t.classList.add("show"); setTimeout(() => t.classList.remove("show"), 2600); };
const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const today = () => new Date().toISOString().slice(0, 10);
const fmt = d => d ? new Date(d + "T00:00").toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" }) : "";

function ensureKeyModal() {
  if (document.getElementById("api-key-modal-card")) return;
  const wrap = document.createElement("div");
  wrap.innerHTML = `
    <div id="api-key-modal-card" class="modal-card hidden">
      <h3><span class="material-icons spark">key</span> Gemini API Key</h3>
      <p class="hint">Paste your Google AI Studio API key for smarter handwriting &amp; rotation detection, or skip to use offline OCR + manual crop.</p>
      <div class="input-group">
        <label for="gemini-key-input">Gemini API Key (saved in browser)</label>
        <input type="password" id="gemini-key-input" placeholder="AIza...">
      </div>
      <div class="modal-actions">
        <button type="button" id="btn-save-gemini-key" class="purple-btn-full">Save &amp; Scan with AI</button>
        <button type="button" id="btn-clear-gemini-key" class="flat-btn">Clear Saved Key</button>
        <button type="button" id="btn-skip-gemini-key" class="ghost-btn">Skip (Use Offline OCR)</button>
        <button type="button" id="btn-cancel-gemini-key" class="flat-btn">Cancel</button>
      </div>
    </div>
  `;
  const cardEl = wrap.firstElementChild;
  modalContainer.appendChild(cardEl);
  cards.push(cardEl);
}

function ensureKeyButtonInScan() {
  const scanCard = $("scan-modal-card");
  if (!scanCard || document.getElementById("btn-open-key-popup")) return;
  const pickRow = scanCard.querySelector(".pick-row");
  if (!pickRow) return;
  const btn = document.createElement("button");
  btn.type = "button";
  btn.id = "btn-open-key-popup";
  btn.className = "ghost-btn";
  btn.style.marginTop = "10px";
  btn.style.width = "100%";
  btn.innerHTML = `<span class="material-icons">key</span> ${getGeminiKey() ? "Update / Clear Gemini Key" : "Add Gemini Key"}`;
  btn.addEventListener("click", () => openKeyPopup(null));
  pickRow.insertAdjacentElement("afterend", btn);
}

function refreshKeyButtonLabel() {
  const btn = document.getElementById("btn-open-key-popup");
  if (!btn) return;
  btn.innerHTML = `<span class="material-icons">key</span> ${getGeminiKey() ? "Update / Clear Gemini Key" : "Add Gemini Key"}`;
}

ensureKeyModal();
ensureKeyButtonInScan();

// ---------- Auth ----------
getRedirectResult(auth).catch(() => {});
$("btn-login").addEventListener("click", async () => {
  try { await signInWithPopup(auth, provider); }
  catch (e) {
    if (["auth/popup-blocked", "auth/popup-closed-by-user", "auth/cancelled-popup-request", "auth/operation-not-supported-in-this-environment"].includes(e.code) || /mobile|android|iphone/i.test(navigator.userAgent)) {
      signInWithRedirect(auth, provider);
    } else {
      toast("Sign-in failed: " + e.message);
    }
  }
});
$("btn-logout").addEventListener("click", () => signOut(auth));
onAuthStateChanged(auth, user => {
  currentUser = user;
  $("auth-screen").classList.toggle("hidden", !!user);
  $("app-screen").classList.toggle("hidden", !user);
  if (user) navigateToSubjects();
});

// ---------- Rendering ----------
function setHeader(title, trail, canBack, canAdd, canScan) {
  currentTitle.textContent = title;
  crumbs.textContent = trail;
  btnBack.classList.toggle("hidden", !canBack);
  fabAdd.classList.toggle("hidden", !canAdd);
  actionBar.classList.toggle("hidden", !canScan);
}
const skeleton = () => contentArea.innerHTML = '<div class="skeleton"></div>'.repeat(3);
function card({ icon, title, sub, badge, onOpen, onDelete }, i = 0) {
  const d = document.createElement("div");
  d.className = "tracker-card";
  d.style.animationDelay = i * 30 + "ms";
  d.innerHTML = `<span class="card-icon material-icons">${icon}</span><div class="card-body"><div class="card-title">${esc(title)}</div>${sub ? `<div class="card-sub">${esc(sub)}</div>` : ""}</div>${badge ? `<span class="badge">${badge}</span>` : ""}${onDelete ? '<span class="material-icons delete-btn">delete</span>' : ""}`;
  d.addEventListener("click", onOpen);
  if (onDelete) d.querySelector(".delete-btn").addEventListener("click", e => { e.stopPropagation(); onDelete(); });
  contentArea.appendChild(d);
}
const empty = (icon, text) => contentArea.innerHTML = `<div class="empty"><span class="material-icons">${icon}</span>${text}</div>`;
async function fetchList(col, ...cons) {
  const snap = await getDocs(query(collection(db, col), ...cons));
  return snap.docs.map(d => ({ id: d.id, ...d.data() }));
}

// ---------- Navigation ----------
function navigateToSubjects() {
  currentView = "subjects";
  setHeader("Subjects", "DPP Tracker", false, false, false);
  contentArea.innerHTML = "";
  [["Physics", "bolt"], ["Chemistry", "science"], ["Math", "calculate"]].forEach(([s, icon], i) =>
    card({ icon, title: s, sub: "Open chapters", onOpen: () => { selectedSubject = s; navigateToChapters(); } }, i));
}

async function navigateToChapters() {
  currentView = "chapters";
  setHeader(`${selectedSubject}`, "Chapters", true, true, false);
  skeleton();
  try {
    const items = await fetchList("chapters", where("userId", "==", currentUser.uid), where("subject", "==", selectedSubject));
    if (!items.length) return empty("menu_book", "No chapters yet. Tap + to add one.");
    contentArea.innerHTML = "";
    items.forEach((it, i) => card({ icon: "menu_book", title: it.name, sub: fmt(it.date), onOpen: () => { selectedChapterId = it.id; selectedChapterName = it.name; navigateToDpps(); }, onDelete: () => deleteRecord("chapters", it.id) }, i));
  } catch (err) {
    empty("error_outline", "Error: " + esc(err.message));
  }
}

async function navigateToDpps() {
  currentView = "dpps";
  setHeader(selectedChapterName, `${selectedSubject} › DPPs`, true, true, false);
  skeleton();
  try {
    const items = await fetchList("dpps", where("chapterId", "==", selectedChapterId));
    if (!items.length) return empty("assignment", "No DPPs yet. Tap + to add one.");
    contentArea.innerHTML = "";
    items.forEach((it, i) => card({ icon: "assignment", title: it.name, sub: fmt(it.date), onOpen: () => { selectedDppId = it.id; selectedDppName = it.name; navigateToQuestions(); }, onDelete: () => deleteRecord("dpps", it.id) }, i));
  } catch (err) {
    empty("error_outline", "Error: " + esc(err.message));
  }
}

async function navigateToQuestions() {
  currentView = "questions";
  setHeader(selectedDppName, `${selectedChapterName} › Solutions`, true, true, true);
  skeleton();
  try {
    const items = (await fetchList("questions", where("dppId", "==", selectedDppId))).sort((a, b) => (a.number || 0) - (b.number || 0));
    existingNums = new Set(items.map(q => +q.number));
    nextQNumber = items.length ? Math.max(...items.map(q => +q.number || 0)) + 1 : 1;
    if (!items.length) return empty("quiz", "No questions yet. Use the AI cropper or tap +.");
    contentArea.innerHTML = "";
    items.forEach((it, i) => {
      const has = !!it.fileDataStream;
      card({
        icon: has ? "image" : "notes",
        title: `Question ${it.number}`,
        sub: it.notes ? it.notes.slice(0,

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
  auth = initializeAuth(app, {
    persistence: [indexedDBLocalPersistence, browserLocalPersistence, browserSessionPersistence, inMemoryPersistence],
    popupRedirectResolver: browserPopupRedirectResolver
  });
} catch (e) {
  auth = getAuth(app);
}
const db = getFirestore(app);
const provider = new GoogleAuthProvider();
const $ = id => document.getElementById(id) || document.createElement("div");

// ---------- Multi-Key & Model Cascade Config ----------
const GEMINI_KEY_STORAGE = "dpp_gemini_api_key";
const GEMINI_MODELS = [
  { id: "gemini-3.8-flash", thinkingLevel: "minimal" },
  { id: "gemini-3.6-flash", thinkingLevel: "minimal" },
  { id: "gemini-3.5-flash-lite", thinkingLevel: "minimal" },
  { id: "gemini-4-hydrogen", thinkingLevel: "low" }
];

const getGeminiKeys = () =>
  (localStorage.getItem(GEMINI_KEY_STORAGE) || "")
    .split(/[\s,;]+/)
    .map(k => k.trim())
    .filter(Boolean);

const getGeminiKeyRaw = () => localStorage.getItem(GEMINI_KEY_STORAGE) || "";

const setGeminiKey = raw => {
  const cleaned = (raw || "")
    .split(/[\s,;]+/)
    .map(k => k.trim())
    .filter(Boolean)
    .join("\n");
  if (cleaned) localStorage.setItem(GEMINI_KEY_STORAGE, cleaned);
  else localStorage.removeItem(GEMINI_KEY_STORAGE);
};

let keyRotationIndex = 0;

let currentUser = null, currentView = "subjects";
let selectedSubject = "", selectedChapterId = "", selectedChapterName = "", selectedDppId = "", selectedDppName = "";
let existingNums = new Set(), nextQNumber = 1, pendingFile = null, crops = [], pages = [];
let pendingScanFiles = null;

const contentArea = $("content-render-area"), currentTitle = $("current-title"), crumbs = $("crumbs");
const btnBack = $("btn-back"), fabAdd = $("fab-add"), actionBar = $("action-bar");
const modalContainer = $("modal-container"), cards = ["form-modal-card", "scan-modal-card", "viewer-modal-card", "edit-card", "api-key-modal-card", "confirm-modal-card"].map($);
const modalError = $("modal-error-message");

const toast = msg => {
  const t = $("toast");
  t.textContent = msg;
  t.classList.add("show");
  clearTimeout(toast._timer);
  toast._timer = setTimeout(() => t.classList.remove("show"), 2600);
};
const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const today = () => new Date().toISOString().slice(0, 10);
const fmt = d => d ? new Date(d + "T00:00").toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" }) : "";

function ensureKeyModal() {
  if (document.getElementById("api-key-modal-card")) return;
  const wrap = document.createElement("div");
  wrap.innerHTML = `
    <div id="api-key-modal-card" class="modal-card hidden">
      <h3><span class="material-icons spark">key</span> AI Engine &amp; Keys</h3>
      <p class="hint">Paste one or more free Google AI Studio API keys (one per line or comma-separated) for automatic rotation + multi-model fallback, or skip to run offline on-device OCR.</p>
      <div class="input-group">
        <label for="gemini-key-input">Gemini API Key(s) — saved locally on this device</label>
        <textarea id="gemini-key-input" rows="3" placeholder="AIzaSy...&#10;(Optional: add 2nd or 3rd free key on new lines for automatic rotation)"></textarea>
      </div>
      <div class="modal-actions">
        <button type="button" id="btn-save-gemini-key" class="purple-btn-full">Save &amp; Scan with AI</button>
        <button type="button" id="btn-skip-gemini-key" class="ghost-btn">Use Offline On-Device OCR (No Key)</button>
        <button type="button" id="btn-clear-gemini-key" class="flat-btn">Clear Saved Keys</button>
        <button type="button" id="btn-cancel-gemini-key" class="flat-btn">Cancel</button>
      </div>
    </div>
  `;
  const cardEl = wrap.firstElementChild;
  modalContainer.appendChild(cardEl);
  cards.push(cardEl);
}

function ensureConfirmModal() {
  if (document.getElementById("confirm-modal-card")) return;
  const wrap = document.createElement("div");
  wrap.innerHTML = `
    <div id="confirm-modal-card" class="modal-card hidden">
      <h3 id="confirm-title">Confirm Delete</h3>
      <p id="confirm-message" class="hint">Are you sure you want to delete this?</p>
      <div class="modal-actions">
        <button type="button" id="btn-confirm-yes" class="purple-btn-full" style="background:#ef4444">Delete</button>
        <button type="button" id="btn-confirm-no" class="flat-btn">Cancel</button>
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
  btn.addEventListener("click", () => openKeyPopup(null));
  pickRow.insertAdjacentElement("afterend", btn);
  refreshKeyButtonLabel();
}

function refreshKeyButtonLabel() {
  const btn = document.getElementById("btn-open-key-popup");
  if (!btn) return;
  const count = getGeminiKeys().length;
  btn.innerHTML = count
    ? `<span class="material-icons">key</span> Gemini AI Active (${count} key${count > 1 ? "s" : ""}) · Edit`
    : `<span class="material-icons">memory</span> Offline On-Device OCR · Add Gemini Key`;
}

ensureKeyModal();
ensureConfirmModal();
ensureKeyButtonInScan();

// ---------- Auth ----------
getRedirectResult(auth).catch(err => {
  if (err && err.code && err.code !== "auth/no-auth-event") {
    toast("Redirect sign-in: " + err.message);
  }
});

$("btn-login").addEventListener("click", async () => {
  const loginBtn = $("btn-login");
  loginBtn.disabled = true;
  try {
    await signInWithPopup(auth, provider);
  } catch (e) {
    const redirectCodes = [
      "auth/popup-blocked",
      "auth/popup-closed-by-user",
      "auth/cancelled-popup-request",
      "auth/operation-not-supported-in-this-environment"
    ];
    if (redirectCodes.includes(e.code) || /mobile|android|iphone/i.test(navigator.userAgent)) {
      try {
        await signInWithRedirect(auth, provider);
      } catch (redirErr) {
        toast("Sign-in failed: " + redirErr.message);
        loginBtn.disabled = false;
      }
      return;
    }
    toast("Sign-in failed: " + e.message);
    loginBtn.disabled = false;
  }
});

$("btn-logout").addEventListener("click", () => signOut(auth));
onAuthStateChanged(auth, user => {
  currentUser = user;
  $("btn-login").disabled = false;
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
        sub: it.notes ? it.notes.slice(0, 60) : fmt(it.date),
        badge: has ? "View" : "",
        onOpen: () => has ? openInlineFile(it.id, `Question ${it.number}`) : toast(it.notes || "No file attached"),
        onDelete: () => deleteRecord("questions", it.id)
      }, i);
    });
  } catch (err) {
    empty("error_outline", "Error: " + esc(err.message));
  }
}

const reload = () => ({ chapters: navigateToChapters, dpps: navigateToDpps, questions: navigateToQuestions }[currentView])();

function confirmDialog(message, title = "Confirm Delete") {
  ensureConfirmModal();
  return new Promise(resolve => {
    $("confirm-title").textContent = title;
    $("confirm-message").textContent = message;
    openCard($("confirm-modal-card"));
    const cleanup = ans => {
      $("btn-confirm-yes").onclick = null;
      $("btn-confirm-no").onclick = null;
      closeModal();
      resolve(ans);
    };
    $("btn-confirm-yes").onclick = () => cleanup(true);
    $("btn-confirm-no").onclick = () => cleanup(false);
  });
}

async function deleteRecord(col, id) {
  if (!(await confirmDialog("Delete this item? This cannot be undone."))) return;
  await deleteDoc(doc(db, col, id));
  toast("Deleted");
  reload();
}
btnBack.addEventListener("click", () => {
  if (currentView === "chapters") navigateToSubjects();
  else if (currentView === "dpps") navigateToChapters();
  else navigateToDpps();
});

// ---------- Modals ----------
function openCard(c) {
  modalContainer.classList.remove("hidden");
  cards.forEach(x => x.classList.toggle("hidden", x !== c));
}
function closeModal() {
  modalContainer.classList.add("hidden");
  cards.forEach(x => x.classList.add("hidden"));
  crops = [];
  pages = [];
  pendingScanFiles = null;
}
$("btn-modal-cancel").addEventListener("click", closeModal);
$("btn-scan-cancel").addEventListener("click", closeModal);
$("btn-close-viewer").addEventListener("click", closeModal);
modalContainer.addEventListener("click", e => { if (e.target === modalContainer) closeModal(); });

function openKeyPopup(filesToScan = null) {
  pendingScanFiles = filesToScan;
  $("gemini-key-input").value = getGeminiKeyRaw();
  openCard($("api-key-modal-card"));
  setTimeout(() => $("gemini-key-input").focus(), 60);
}

$("btn-save-gemini-key").addEventListener("click", () => {
  setGeminiKey($("gemini-key-input").value);
  refreshKeyButtonLabel();
  const count = getGeminiKeys().length;
  toast(count ? `Saved ${count} Gemini key${count > 1 ? "s" : ""}` : "Keys cleared");
  const files = pendingScanFiles;
  pendingScanFiles = null;
  if (files && files.length) {
    executeScan(files);
  } else {
    openCard($("scan-modal-card"));
  }
});

$("btn-clear-gemini-key").addEventListener("click", () => {
  setGeminiKey("");
  $("gemini-key-input").value = "";
  refreshKeyButtonLabel();
  toast("Saved Gemini keys cleared");
});

$("btn-skip-gemini-key").addEventListener("click", () => {
  const files = pendingScanFiles;
  pendingScanFiles = null;
  if (files && files.length) {
    executeScan(files);
  } else {
    openCard($("scan-modal-card"));
  }
});

$("btn-cancel-gemini-key").addEventListener("click", () => {
  const hadFiles = !!pendingScanFiles;
  pendingScanFiles = null;
  if (hadFiles) openCard($("scan-modal-card"));
  else closeModal();
});

fabAdd.addEventListener("click", () => {
  const isQ = currentView === "questions";
  $("form-modal-title").textContent = isQ ? "Add Question" : currentView === "chapters" ? "Add Chapter" : "Add DPP";
  $("input-label-text").textContent = isQ ? "Question Number" : "Name";
  $("primary-input").type = isQ ? "number" : "text";
  $("primary-input").value = isQ ? nextQNumber : "";
  $("record-date").value = today();
  $("question-notes").value = "";
  $("solution-file-picker").value = "";
  pendingFile = null;
  $("selected-file-indicator").textContent = "No file selected (Max 15MB)";
  $("question-file-fields").classList.toggle("hidden", !isQ);
  modalError.textContent = "";
  openCard($("form-modal-card"));
});
$("solution-file-picker").addEventListener("change", e => {
  const f = e.target.files[0];
  pendingFile = f || null;
  $("selected-file-indicator").textContent = f ? f.name : "No file selected (Max 15MB)";
});

const toDataURL = f => new Promise((res, rej) => {
  const r = new FileReader();
  r.onload = () => res(r.result);
  r.onerror = rej;
  r.readAsDataURL(f);
});

$("btn-modal-submit").addEventListener("click", async () => {
  const val = $("primary-input").value.trim(), date = $("record-date").value || today();
  if (!val) { modalError.textContent = "Please fill in the field."; return; }
  const btn = $("btn-modal-submit");
  btn.disabled = true;
  modalError.textContent = "";
  try {
    const base = { userId: currentUser.uid, date };
    if (currentView === "chapters") await addDoc(collection(db, "chapters"), { ...base, subject: selectedSubject, name: val });
    else if (currentView === "dpps") await addDoc(collection(db, "dpps"), { ...base, chapterId: selectedChapterId, name: val });
    else {
      const data = { ...base, dppId: selectedDppId, number: +val, notes: $("question-notes").value.trim() };
      if (pendingFile) {
        if (pendingFile.size > 15 * 1024 * 1024) throw new Error("File is larger than 15MB.");
        const url = pendingFile.type.startsWith("image/") ? await shrink(await loadImg(URL.createObjectURL(pendingFile))) : await toDataURL(pendingFile);
        if (url.length > 1_400_000) throw new Error("Too big to store (Firestore limit ~1MB). Use a smaller file.");
        data.fileDataStream = url;
        data.mimeType = pendingFile.type.startsWith("image/") ? "image/jpeg" : pendingFile.type;
      }
      await addDoc(collection(db, "questions"), data);
    }
    closeModal();
    toast("Saved");
    reload();
  } catch (e) {
    modalError.textContent = e.message;
  }
  btn.disabled = false;
});

async function openInlineFile(docId, title) {
  openCard($("viewer-modal-card"));
  $("pdf-file-name").textContent = title;
  const vp = document.querySelector(".pdf-render-viewport");
  vp.textContent = "Loading...";
  const snap = await getDoc(doc(db, "questions", docId));
  if (!snap.exists()) { vp.textContent = "Not found"; return; }
  const d = snap.data();
  vp.innerHTML = d.mimeType === "application/pdf" ? `<iframe src="${d.fileDataStream}"></iframe>` : `<img src="${d.fileDataStream}">`;
}

// ---------- Image helpers ----------
const loadImg = src => new Promise((res, rej) => {
  const i = new Image();
  i.onload = () => res(i);
  i.onerror = rej;
  i.src = src;
});
function shrink(src, maxW = 1400) {
  const w0 = src.naturalWidth || src.width, h0 = src.naturalHeight || src.height;
  let scale = Math.min(1, maxW / w0), q = 0.85, url;
  for (let i = 0; i < 6; i++) {
    const c = document.createElement("canvas");
    c.width = Math.round(w0 * scale);
    c.height = Math.round(h0 * scale);
    c.getContext("2d").drawImage(src,

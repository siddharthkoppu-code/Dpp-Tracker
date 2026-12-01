import { initializeApp } from "https://www.gstatic.com/firebasejs/10.8.0/firebase-app.js";
import { getAuth, signInWithPopup, GoogleAuthProvider, onAuthStateChanged, signOut } from "https://www.gstatic.com/firebasejs/10.8.0/firebase-auth.js";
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
const auth = getAuth(app), db = getFirestore(app), provider = new GoogleAuthProvider();
const $ = id => document.getElementById(id);

let currentUser = null, currentView = "subjects";
let selectedSubject = "", selectedChapterId = "", selectedChapterName = "", selectedDppId = "", selectedDppName = "";
let nextQNumber = 1, pendingFile = null, crops = [];

const contentArea = $("content-render-area"), currentTitle = $("current-title"), crumbs = $("crumbs");
const btnBack = $("btn-back"), fabAdd = $("fab-add"), actionBar = $("action-bar");
const modalContainer = $("modal-container"), cards = ["form-modal-card", "scan-modal-card", "viewer-modal-card"].map($);
const modalError = $("modal-error-message");

const toast = msg => { const t = $("toast"); t.textContent = msg; t.classList.add("show"); setTimeout(() => t.classList.remove("show"), 2600); };
const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const today = () => new Date().toISOString().slice(0, 10);
const fmt = d => d ? new Date(d + "T00:00").toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" }) : "";

// ---------- Auth ----------
$("btn-login").addEventListener("click", () => signInWithPopup(auth, provider));
$("btn-logout").addEventListener("click", () => signOut(auth));
onAuthStateChanged(auth, user => {
  currentUser = user;
  $("auth-screen").classList.toggle("hidden", !!user);
  $("app-screen").classList.toggle("hidden", !user);
  if (user) navigateToSubjects();
});

// ---------- Rendering ----------
function setHeader(title, trail, canBack, canAdd, canScan) {
  currentTitle.textContent = title; crumbs.textContent = trail;
  btnBack.classList.toggle("hidden", !canBack);
  fabAdd.classList.toggle("hidden", !canAdd);
  actionBar.classList.toggle("hidden", !canScan);
}
const skeleton = () => contentArea.innerHTML = '<div class="skeleton"></div>'.repeat(3);
function card({ icon, title, sub, badge, onOpen, onDelete }, i = 0) {
  const d = document.createElement("div");
  d.className = "tracker-card"; d.style.animationDelay = i * 30 + "ms";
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
  currentView = "subjects"; setHeader("Subjects", "DPP Tracker", false, false, false);
  contentArea.innerHTML = "";
  [["Physics", "bolt"], ["Chemistry", "science"], ["Math", "calculate"]].forEach(([s, icon], i) =>
    card({ icon, title: s, sub: "Open chapters", onOpen: () => { selectedSubject = s; navigateToChapters(); } }, i));
}

async function navigateToChapters() {
  currentView = "chapters"; setHeader(`${selectedSubject}`, "Chapters", true, true, false); skeleton();
  try {
    const items = await fetchList("chapters", where("userId", "==", currentUser.uid), where("subject", "==", selectedSubject));
    if (!items.length) return empty("menu_book", "No chapters yet. Tap + to add one.");
    contentArea.innerHTML = "";
    items.forEach((it, i) => card({ icon: "menu_book", title: it.name, sub: fmt(it.date), onOpen: () => { selectedChapterId = it.id; selectedChapterName = it.name; navigateToDpps(); }, onDelete: () => deleteRecord("chapters", it.id) }, i));
  } catch (err) { empty("error_outline", "Error: " + esc(err.message)); }
}

async function navigateToDpps() {
  currentView = "dpps"; setHeader(selectedChapterName, `${selectedSubject} › DPPs`, true, true, false); skeleton();
  try {
    const items = await fetchList("dpps", where("chapterId", "==", selectedChapterId));
    if (!items.length) return empty("assignment", "No DPPs yet. Tap + to add one.");
    contentArea.innerHTML = "";
    items.forEach((it, i) => card({ icon: "assignment", title: it.name, sub: fmt(it.date), onOpen: () => { selectedDppId = it.id; selectedDppName = it.name; navigateToQuestions(); }, onDelete: () => deleteRecord("dpps", it.id) }, i));
  } catch (err) { empty("error_outline", "Error: " + esc(err.message)); }
}

async function navigateToQuestions() {
  currentView = "questions"; setHeader(selectedDppName, `${selectedChapterName} › Solutions`, true, true, true); skeleton();
  try {
    const items = (await fetchList("questions", where("dppId", "==", selectedDppId))).sort((a, b) => (a.number || 0) - (b.number || 0));
    nextQNumber = items.length ? Math.max(...items.map(q => +q.number || 0)) + 1 : 1;
    if (!items.length) return empty("quiz", "No questions yet. Use the AI cropper or tap +.");
    contentArea.innerHTML = "";
    items.forEach((it, i) => {
      const has = !!it.fileDataStream;
      card({ icon: has ? "image" : "notes", title: `Question ${it.number}`, sub: it.notes ? it.notes.slice(0, 60) : fmt(it.date), badge: has ? "View" : "", onOpen: () => has ? openInlineFile(it.id, `Question ${it.number}`) : toast(it.notes || "No file attached"), onDelete: () => deleteRecord("questions", it.id) }, i);
    });
  } catch (err) { empty("error_outline", "Error: " + esc(err.message)); }
}

const reload = () => ({ chapters: navigateToChapters, dpps: navigateToDpps, questions: navigateToQuestions }[currentView])();
async function deleteRecord(col, id) {
  if (!confirm("Delete this?")) return;
  await deleteDoc(doc(db, col, id)); toast("Deleted"); reload();
}
btnBack.addEventListener("click", () => {
  if (currentView === "chapters") navigateToSubjects();
  else if (currentView === "dpps") navigateToChapters();
  else navigateToDpps();
});

// ---------- Modals ----------
function openCard(c) { modalContainer.classList.remove("hidden"); cards.forEach(x => x.classList.toggle("hidden", x !== c)); }
function closeModal() { modalContainer.classList.add("hidden"); cards.forEach(x => x.classList.add("hidden")); crops = []; }
$("btn-modal-cancel").addEventListener("click", closeModal);
$("btn-scan-cancel").addEventListener("click", closeModal);
$("btn-close-viewer").addEventListener("click", closeModal);
modalContainer.addEventListener("click", e => { if (e.target === modalContainer) closeModal(); });

fabAdd.addEventListener("click", () => {
  const isQ = currentView === "questions";
  $("form-modal-title").textContent = isQ ? "Add Question" : currentView === "chapters" ? "Add Chapter" : "Add DPP";
  $("input-label-text").textContent = isQ ? "Question Number" : "Name";
  $("primary-input").type = isQ ? "number" : "text";
  $("primary-input").value = isQ ? nextQNumber : "";
  $("record-date").value = today(); $("question-notes").value = "";
  $("solution-file-picker").value = ""; pendingFile = null;
  $("selected-file-indicator").textContent = "No file selected (Max 15MB)";
  $("question-file-fields").classList.toggle("hidden", !isQ);
  modalError.textContent = ""; openCard($("form-modal-card"));
});
$("solution-file-picker").addEventListener("change", e => {
  const f = e.target.files[0]; pendingFile = f || null;
  $("selected-file-indicator").textContent = f ? f.name : "No file selected (Max 15MB)";
});

const toDataURL = f => new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(r.result); r.onerror = rej; r.readAsDataURL(f); });

$("btn-modal-submit").addEventListener("click", async () => {
  const val = $("primary-input").value.trim(), date = $("record-date").value || today();
  if (!val) { modalError.textContent = "Please fill in the field."; return; }
  const btn = $("btn-modal-submit"); btn.disabled = true; modalError.textContent = "";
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
        data.fileDataStream = url; data.mimeType = pendingFile.type.startsWith("image/") ? "image/jpeg" : pendingFile.type;
      }
      await addDoc(collection(db, "questions"), data);
    }
    closeModal(); toast("Saved"); reload();
  } catch (e) { modalError.textContent = e.message; }
  btn.disabled = false;
});

async function openInlineFile(docId, title) {
  openCard($("viewer-modal-card")); $("pdf-file-name").textContent = title;
  const vp = document.querySelector(".pdf-render-viewport"); vp.textContent = "Loading...";
  const snap = await getDoc(doc(db, "questions", docId));   // fetch one doc, not the whole collection
  if (!snap.exists()) { vp.textContent = "Not found"; return; }
  const d = snap.data();
  vp.innerHTML = d.mimeType === "application/pdf" ? `<iframe src="${d.fileDataStream}"></iframe>` : `<img src="${d.fileDataStream}">`;
}

// ---------- Image helpers ----------
const loadImg = src => new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = src; });
function shrink(src, maxW = 1400) {   // JPEG, stepped down until it fits Firestore's 1MB doc limit
  const w0 = src.naturalWidth || src.width, h0 = src.naturalHeight || src.height;
  let scale = Math.min(1, maxW / w0), q = 0.85, url;
  for (let i = 0; i < 6; i++) {
    const c = document.createElement("canvas"); c.width = Math.round(w0 * scale); c.height = Math.round(h0 * scale);
    c.getContext("2d").drawImage(src, 0, 0, c.width, c.height);
    url = c.toDataURL("image/jpeg", q);
    if (url.length < 900_000) break; scale *= .8; q -= .05;
  }
  return url;
}

// ---------- AI question detection (OCR in the browser) ----------
const scanBar = $("scan-bar"), scanStatus = $("scan-status");
const progress = (p, msg) => { $("scan-progress").classList.remove("hidden"); scanBar.style.width = Math.round(p * 100) + "%"; scanStatus.textContent = msg; };

$("btn-scan").addEventListener("click", () => {
  crops = []; $("scan-results").innerHTML = ""; $("scan-error").textContent = "";
  $("scan-progress").classList.add("hidden"); $("btn-scan-save").classList.add("hidden");
  $("scan-file").value = ""; openCard($("scan-modal-card"));
});

async function pagesFromFile(file, onPage) {
  if (file.type === "application/pdf") {
    const blob = await fetch("https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js").then(r => r.blob());
    pdfjsLib.GlobalWorkerOptions.workerSrc = URL.createObjectURL(blob);
    const pdf = await pdfjsLib.getDocument({ data: await file.arrayBuffer() }).promise;
    for (let p = 1; p <= pdf.numPages; p++) {
      const page = await pdf.getPage(p), vp = page.getViewport({ scale: 2 });
      const c = document.createElement("canvas"); c.width = vp.width; c.height = vp.height;
      await page.render({ canvasContext: c.getContext("2d"), viewport: vp }).promise;
      await onPage(c, `${file.name} p${p}/${pdf.numPages}`);
    }
  } else {
    const img = await loadImg(URL.createObjectURL(file)), c = document.createElement("canvas");
    c.width = img.naturalWidth; c.height = img.naturalHeight; c.getContext("2d").drawImage(img, 0, 0);
    await onPage(c, file.name);
  }
}

// Find "1.", "Q2)", "Question 3:" markers, keep the longest increasing run, split into columns, crop between markers.
function detectQuestions(lines, W, H) {
  let cand = [];
  for (const l of lines) {
    const m = l.text.trim().match(/^(?:Q(?:ue(?:stion)?)?\.?\s*)?(\d{1,3})\s*[.):\]]/i);
    if (m && l.bbox.x0 < W * .6) cand.push({ n: +m[1], x: l.bbox.x0, y: l.bbox.y0 });
  }
  if (!cand.length) return [];
  const xs = [...cand].sort((a, b) => a.x - b.x), colX = [xs[0].x]; // column starts
  xs.forEach(c => { if (c.x - colX[colX.length - 1] > W * .25) colX.push(c.x); });
  cand.forEach(c => c.col = colX.reduce((b, x, i) => Math.abs(c.x - x) < Math.abs(c.x - colX[b]) ? i : b, 0));
  colX.forEach((_, ci) => {            // drop markers not aligned with the column's typical left edge
    const g = cand.filter(c => c.col === ci).map(c => c.x).sort((a, b) => a - b), med = g[g.length >> 1];
    cand = cand.filter(c => c.col !== ci || Math.abs(c.x - med) < W * .05);
  });
  cand.sort((a, b) => a.col - b.col || a.y - b.y);
  const best = cand.map(() => 1), prev = cand.map(() => -1);   // longest increasing subsequence of numbers
  cand.forEach((c, i) => { for (let j = 0; j < i; j++) if (cand[j].n < c.n && best[j] + 1 > best[i]) { best[i] = best[j] + 1; prev[i] = j; } });
  let k = best.indexOf(Math.max(...best)); const keep = [];
  for (; k >= 0; k = prev[k]) keep.unshift(cand[k]);
  const pad = H * .008, out = [];
  keep.forEach((q, i) => {
    const next = keep[i + 1], sameCol = next && next.col === q.col;
    const left = Math.max(0, q.x - W * .02), nc = colX[q.col + 1];
    const right = nc !== undefined ? nc - W * .01 : W;
    const inCol = lines.filter(l => l.bbox.x0 >= left && l.bbox.x0 < right && l.bbox.y0 >= q.y - 2);
    const bottom = sameCol ? next.y - pad : Math.min(H, Math.max(...inCol.map(l => l.bbox.y1), q.y + H * .05) + pad);
    out.push({ n: q.n, x: left, y: Math.max(0, q.y - pad), w: right - left, h: Math.max(20, bottom - Math.max(0, q.y - pad)) });
  });
  return out;
}

$("scan-file").addEventListener("change", async e => {
  const files = [...e.target.files]; if (!files.length) return;
  crops = []; $("scan-results").innerHTML = ""; $("scan-error").textContent = ""; $("btn-scan-save").classList.add("hidden");
  try {
    progress(0.02, "Loading AI engine…");
    const worker = await Tesseract.createWorker("eng");
    let done = 0; const total = files.length;
    for (const f of files) {
      await pagesFromFile(f, async (canvas, label) => {
        progress(Math.min(.95, .05 + done / (total * 3)), `Reading ${label}…`);
        const { data } = await worker.recognize(canvas);
        const lines = data.lines || (data.blocks || []).flatMap(b => b.paragraphs.flatMap(p => p.lines));
        detectQuestions(lines, canvas.width, canvas.height).forEach(r => {
          const c = document.createElement("canvas"); c.width = r.w; c.height = r.h;
          c.getContext("2d").drawImage(canvas, r.x, r.y, r.w, r.h, 0, 0, r.w, r.h);
          crops.push({ n: r.n, url: shrink(c), });
        });
        done++;
      });
    }
    await worker.terminate(); progress(1, `Found ${crops.length} question(s)`);
    if (!crops.length) $("scan-error").textContent = "No question numbers found. Try a clearer/straighter scan, or add manually with +.";
    renderCrops();
  } catch (err) { $("scan-error").textContent = "Scan failed: " + err.message; }
});

function renderCrops() {
  const g = $("scan-results"); g.innerHTML = "";
  crops.forEach((c, i) => {
    const d = document.createElement("div"); d.className = "scan-item";
    d.innerHTML = `<img src="${c.url}"><div>Q<input type="number" value="${c.n}"><button title="Remove"><span class="material-icons">delete</span></button></div>`;
    d.querySelector("input").addEventListener("input", e => c.n = +e.target.value);
    d.querySelector("button").addEventListener("click", () => { crops.splice(i, 1); renderCrops(); });
    g.appendChild(d);
  });
  $("btn-scan-save").classList.toggle("hidden", !crops.length);
  $("btn-scan-save").textContent = `Save ${crops.length} question${crops.length === 1 ? "" : "s"}`;
}

$("btn-scan-save").addEventListener("click", async () => {
  const btn = $("btn-scan-save"); btn.disabled = true;
  try {
    for (const c of crops) await addDoc(collection(db, "questions"), { userId: currentUser.uid, date: today(), dppId: selectedDppId, number: c.n, notes: "", fileDataStream: c.url, mimeType: "image/jpeg" });
    const n = crops.length; closeModal(); toast(`Saved ${n} questions`); navigateToQuestions();
  } catch (err) { $("scan-error").textContent = err.message; }
  btn.disabled = false;
});

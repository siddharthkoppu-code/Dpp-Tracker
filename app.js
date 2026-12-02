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
try { // survives browsers that block storage (Edge Tracking Prevention, Safari ITP)
  auth = initializeAuth(app, { persistence: [indexedDBLocalPersistence, browserLocalPersistence, browserSessionPersistence, inMemoryPersistence], popupRedirectResolver: browserPopupRedirectResolver });
} catch (e) { auth = getAuth(app); }
const db = getFirestore(app), provider = new GoogleAuthProvider();
const $ = id => document.getElementById(id) || document.createElement("div"); // a missing element can never crash the app

let currentUser = null, currentView = "subjects";
let selectedSubject = "", selectedChapterId = "", selectedChapterName = "", selectedDppId = "", selectedDppName = "";
let existingNums = new Set(), nextQNumber = 1, pendingFile = null, crops = [];

const contentArea = $("content-render-area"), currentTitle = $("current-title"), crumbs = $("crumbs");
const btnBack = $("btn-back"), fabAdd = $("fab-add"), actionBar = $("action-bar");
const modalContainer = $("modal-container"), cards = ["form-modal-card", "scan-modal-card", "viewer-modal-card", "edit-card"].map($);
const modalError = $("modal-error-message");

const toast = msg => { const t = $("toast"); t.textContent = msg; t.classList.add("show"); setTimeout(() => t.classList.remove("show"), 2600); };
const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const today = () => new Date().toISOString().slice(0, 10);
const fmt = d => d ? new Date(d + "T00:00").toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" }) : "";

// ---------- Auth ----------
getRedirectResult(auth).catch(() => {});
$("btn-login").addEventListener("click", async () => {
  try { await signInWithPopup(auth, provider); }
  catch (e) { if (["auth/popup-blocked", "auth/popup-closed-by-user", "auth/cancelled-popup-request", "auth/operation-not-supported-in-this-environment"].includes(e.code) || /mobile|android|iphone/i.test(navigator.userAgent)) signInWithRedirect(auth, provider); else toast("Sign-in failed: " + e.message); }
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
    existingNums = new Set(items.map(q => +q.number)); nextQNumber = items.length ? Math.max(...items.map(q => +q.number || 0)) + 1 : 1;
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
function closeModal() { modalContainer.classList.add("hidden"); cards.forEach(x => x.classList.add("hidden")); crops = []; pages = []; }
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

// ---------- AI question detection (in-browser OCR + smart layout) ----------
let pages = [];   // {canvas, view}
const scanBar = $("scan-bar"), scanStatus = $("scan-status");
const progress = (p, msg) => { $("scan-progress").classList.remove("hidden"); scanBar.style.width = Math.round(p * 100) + "%"; scanStatus.textContent = msg; };

$("btn-scan").addEventListener("click", () => {
  crops = []; pages = []; $("scan-results").innerHTML = ""; $("scan-error").textContent = "";
  ["scan-progress", "scan-summary", "btn-scan-save", "btn-scan-add", "scan-done"].forEach(i => $(i).classList.add("hidden"));
  $("scan-pick").classList.remove("hidden"); $("scan-file").value = ""; $("scan-cam").value = "";
  openCard($("scan-modal-card"));
});

async function pagesFromFile(file, onPage) {
  if (file.type === "application/pdf") {
    const blob = await fetch("https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js").then(r => r.blob());
    pdfjsLib.GlobalWorkerOptions.workerSrc = URL.createObjectURL(blob);
    const pdf = await pdfjsLib.getDocument({ data: await file.arrayBuffer() }).promise;
    for (let p = 1; p <= pdf.numPages; p++) {
      const page = await pdf.getPage(p), base = page.getViewport({ scale: 1 }), vp = page.getViewport({ scale: Math.min(3, 2000 / base.width) });
      const c = document.createElement("canvas"); c.width = vp.width; c.height = vp.height;
      await page.render({ canvasContext: c.getContext("2d"), viewport: vp }).promise;
      await onPage(c, `${file.name} · page ${p}/${pdf.numPages}`);
    }
  } else {
    const img = await loadImg(URL.createObjectURL(file)), k = Math.min(1, 2600 / img.naturalWidth), c = document.createElement("canvas");
    c.width = img.naturalWidth * k; c.height = img.naturalHeight * k; c.getContext("2d").drawImage(img, 0, 0, c.width, c.height);
    await onPage(c, file.name);
  }
}

// Clean up phone photos: greyscale + stretch contrast + upscale small images so OCR reads numbers reliably
function prep(src) {
  const s = src.width < 1600 ? 1600 / src.width : 1, c = document.createElement("canvas");
  c.width = Math.round(src.width * s); c.height = Math.round(src.height * s);
  const x = c.getContext("2d"); x.drawImage(src, 0, 0, c.width, c.height);
  const im = x.getImageData(0, 0, c.width, c.height), d = im.data, hist = new Uint32Array(256);
  for (let i = 0; i < d.length; i += 4) { const g = (d[i] * .299 + d[i + 1] * .587 + d[i + 2] * .114) | 0; d[i] = g; hist[g]++; }
  const n = d.length / 4; let lo = 0, hi = 255, a = 0;
  while (lo < 254 && (a += hist[lo]) < n * .02) lo++; a = 0;
  while (hi > lo + 1 && (a += hist[hi]) < n * .02) hi--;
  const k = 255 / Math.max(1, hi - lo);
  for (let i = 0; i < d.length; i += 4) { const v = Math.max(0, Math.min(255, (d[i] - lo) * k)); d[i] = d[i + 1] = d[i + 2] = v; }
  x.putImageData(im, 0, 0); return { c, s };
}

// Finds question-number words ("1.", "Q2)", "Q.3"), groups them by left margin, and keeps the margin with the longest
// 1,2,3… run (so MCQ options "(1) (2)…" and stray numbers are ignored). Handles 1- or 2-column pages.
function detectQuestions(words, W, H) {
  const cand = [];
  for (const w of words) {
    const t = w.text.trim().replace(/^[|¦]+/, "").replace(/^[lI](?=[.)]$)/, "1");
    const m = t.match(/^(?:Q(?:ue)?\.?)?(\d{1,3})[.):]$/i) || t.match(/^Q\.?(\d{1,3})$/i);
    if (m && w.bbox.x0 < W * .7) cand.push({ n: +m[1], x: w.bbox.x0, y: w.bbox.y0 });
  }
  if (!cand.length) return [];
  cand.sort((a, b) => a.x - b.x);
  const groups = []; cand.forEach(c => { const g = groups[groups.length - 1]; if (g && c.x - g.x1 < W * .025) { g.items.push(c); g.x1 = c.x; } else groups.push({ items: [c], x1: c.x }); });
  groups.forEach(g => {
    g.items.sort((a, b) => a.y - b.y); g.x = g.items.reduce((s, c) => s + c.x, 0) / g.items.length;
    const best = g.items.map(() => 1), prev = g.items.map(() => -1);
    g.items.forEach((c, i) => { for (let j = 0; j < i; j++) if (g.items[j].n < c.n && best[j] + 1 > best[i]) { best[i] = best[j] + 1; prev[i] = j; } });
    let k = best.indexOf(Math.max(...best)); g.keep = []; g.score = best[k];
    for (; k >= 0; k = prev[k]) g.keep.unshift(g.items[k]);
  });
  const top = groups.reduce((a, b) => b.score > a.score || (b.score === a.score && b.x < a.x) ? b : a);
  const cols = [top];
  groups.forEach(g => { if (g !== top && g.score >= Math.max(2, top.score * .5) && cols.every(c => Math.abs(c.x - g.x) > W * .3)) cols.push(g); });
  cols.sort((a, b) => a.x - b.x);
  const pad = H * .006, out = [];
  cols.forEach((col, ci) => {
    const left = Math.max(0, col.x - W * .02), right = cols[ci + 1] ? cols[ci + 1].x - W * .01 : W;
    col.keep.forEach((q, i) => {
      const nx = col.keep[i + 1], t = Math.max(0, q.y - pad);
      const inCol = words.filter(w => w.bbox.x0 >= left && w.bbox.x0 < right && w.bbox.y0 >= q.y - 2);
      const bottom = nx ? nx.y - pad : Math.min(H, Math.max(q.y + H * .04, ...inCol.map(w => w.bbox.y1)) + pad);
      out.push({ n: q.n, x: left, y: t, w: right - left, h: Math.max(20, bottom - t) });
    });
  });
  return out;
}

const thumb = (c, w = 700) => { const t = document.createElement("canvas"), k = Math.min(1, w / c.width); t.width = c.width * k; t.height = c.height * k; t.getContext("2d").drawImage(c, 0, 0, t.width, t.height); return t.toDataURL("image/jpeg", .75); };
function cropCanvas(c) {
  const p = pages[c.page].canvas, o = document.createElement("canvas"); o.width = Math.round(c.w); o.height = Math.round(c.h);
  o.getContext("2d").drawImage(p, c.x, c.y, c.w, c.h, 0, 0, o.width, o.height); return o;
}
const cropUrl = c => shrink(cropCanvas(c));

const picks = () => { $("pick-file").onclick = () => $("scan-file").click(); $("pick-cam").onclick = () => $("scan-cam").click(); };
picks();
const wordsOf = d => d.words || (d.blocks || []).flatMap(b => b.paragraphs.flatMap(p => p.lines.flatMap(l => l.words)));

async function runScan(files) {
  if (!files.length) return;
  crops = []; pages = []; $("scan-results").innerHTML = ""; $("scan-error").textContent = "";
  ["scan-summary", "btn-scan-save", "btn-scan-add", "scan-done"].forEach(i => $(i).classList.add("hidden"));
  $("scan-pick").classList.add("hidden"); $("scan-live").classList.remove("hidden");
  let sch;
  try {
    progress(.04, "Starting AI engine…");
    sch = Tesseract.createScheduler();
    const nW = navigator.hardwareConcurrency > 4 ? 3 : 2;   // parallel workers = faster
    await Promise.all(Array.from({ length: nW }, async () => sch.addWorker(await Tesseract.createWorker("eng"))));
    const jobs = []; let rendered = 0, read = 0;
    for (const f of files) {
      await pagesFromFile(f, async (canvas, label) => {
        const pi = pages.push({ canvas, view: thumb(canvas, 900) }) - 1;
        $("scan-live-img").src = pages[pi].view; rendered++;
        const { c, s } = prep(canvas);
        jobs.push(sch.addJob("recognize", c).then(({ data }) => {
          detectQuestions(wordsOf(data), c.width, c.height).forEach(r => crops.push({ n: r.n, page: pi, x: r.x / s, y: r.y / s, w: r.w / s, h: r.h / s }));
          read++; progress(.1 + .85 * read / Math.max(rendered, read + 1), `Page ${read} read · ${crops.length} question${crops.length === 1 ? "" : "s"} found`);
        }));
        progress(.1, `Preparing ${label}…`);
      });
    }
    await Promise.all(jobs); await sch.terminate();
    const seen = new Set(); crops = crops.filter(c => !seen.has(c.n) && seen.add(c.n));   // one picture per question number
    crops.sort((a, b) => a.n - b.n); crops.forEach(c => c.url = cropUrl(c));
    progress(1, "Done"); navigator.vibrate?.(30);
    if (!crops.length) { $("scan-error").textContent = "No question numbers found. Try a brighter, straighter photo — or choose review mode and tap Add missing."; $("scan-pick").classList.remove("hidden"); $("scan-progress").classList.add("hidden"); return; }
    if ($("opt-review").checked) { $("scan-progress").classList.add("hidden"); renderCrops(); $("btn-scan-add").classList.remove("hidden"); }
    else await saveCrops();
  } catch (err) { try { sch && sch.terminate(); } catch (e) {} $("scan-error").textContent = "Scan failed: " + err.message; $("scan-pick").classList.remove("hidden"); $("scan-progress").classList.add("hidden"); }
}
$("scan-file").addEventListener("change", e => runScan([...e.target.files]));
$("scan-cam").addEventListener("change", e => runScan([...e.target.files]));

async function saveCrops() {
  const todo = crops.filter(c => !existingNums.has(c.n)), skipped = crops.length - todo.length;
  $("scan-progress").classList.remove("hidden"); $("btn-scan-save").classList.add("hidden");
  for (let i = 0; i < todo.length; i += 6) {
    progress(.5 + .5 * i / todo.length, `Saving questions ${i + 1}–${Math.min(todo.length, i + 6)} of ${todo.length}…`);
    await Promise.all(todo.slice(i, i + 6).map(c => addDoc(collection(db, "questions"), { userId: currentUser.uid, date: today(), dppId: selectedDppId, number: c.n, notes: "", fileDataStream: c.url || cropUrl(c), mimeType: "image/jpeg" })));
  }
  $("scan-progress").classList.add("hidden"); $("scan-results").innerHTML = ""; $("scan-summary").classList.add("hidden"); $("btn-scan-add").classList.add("hidden");
  $("done-text").textContent = `${todo.length} question${todo.length === 1 ? "" : "s"} added` + (skipped ? ` · ${skipped} already saved` : "");
  $("scan-done").classList.remove("hidden"); navigator.vibrate?.([20, 40, 20]);
  setTimeout(() => { closeModal(); navigateToQuestions(); }, 1400);
}

function renderCrops() {
  crops.sort((a, b) => a.n - b.n);
  const g = $("scan-results"); g.innerHTML = "";
  crops.forEach((c, i) => {
    const d = document.createElement("div"); d.className = "scan-item"; d.style.animationDelay = i * 40 + "ms";
    d.innerHTML = `<img src="${c.url}"><span class="edit-tag"><span class="material-icons">crop</span>Adjust</span><div>Q<input type="number" inputmode="numeric" value="${c.n}"><button title="Remove"><span class="material-icons">delete</span></button></div>`;
    d.querySelector("img").addEventListener("click", () => openEditor(c));
    d.querySelector(".edit-tag").addEventListener("click", () => openEditor(c));
    d.querySelector("input").addEventListener("change", e => { c.n = +e.target.value; renderCrops(); });
    d.querySelector("button").addEventListener("click", () => { crops.splice(crops.indexOf(c), 1); renderCrops(); });
    g.appendChild(d);
  });
  const nums = crops.map(c => c.n), missing = [];
  if (nums.length) for (let n = Math.min(...nums); n <= Math.max(...nums); n++) if (!nums.includes(n)) missing.push(n);
  const sm = $("scan-summary"); sm.classList.toggle("hidden", !crops.length);
  sm.innerHTML = `<span class="material-icons">${missing.length ? "info" : "check_circle"}</span><div><b>${crops.length} question${crops.length === 1 ? "" : "s"} detected</b>${missing.length ? `<br>Missing: Q${missing.join(", Q")} — tap <b>Add missing</b> to mark ${missing.length > 1 ? "them" : "it"}` : "<br>Numbers run in sequence — looks complete"}</div>`;
  sm.classList.toggle("warn", missing.length > 0);
  $("btn-scan-save").classList.toggle("hidden", !crops.length);
  $("btn-scan-save").textContent = `Save ${crops.length} question${crops.length === 1 ? "" : "s"}`;
}

$("btn-scan-add").addEventListener("click", () => {
  const nums = crops.map(c => c.n), miss = []; 
  if (nums.length) for (let n = Math.min(...nums); n <= Math.max(...nums); n++) if (!nums.includes(n)) { miss.push(n); break; }
  const p = pages[pages.length - 1]; if (!p) return;
  const c = { n: miss[0] || (nums.length ? Math.max(...nums) + 1 : 1), page: pages.length - 1, x: p.canvas.width * .04, y: p.canvas.height * .3, w: p.canvas.width * .92, h: p.canvas.height * .25 };
  c.url = cropUrl(c); crops.push(c); renderCrops(); openEditor(c);
});

// ---------- Crop editor (drag handles, works with touch) ----------
let edCrop = null;
const edImg = $("ed-img"), edBox = $("ed-box");
function openEditor(c) {
  edCrop = c; $("ed-title").textContent = `Adjust Q${c.n}`;
  openCard($("edit-card")); edImg.onload = place; edImg.src = pages[c.page].view; if (edImg.complete) place();
  setTimeout(() => edBox.scrollIntoView({ block: "center" }), 80);
}
function place() {
  const p = pages[edCrop.page].canvas, k = edImg.clientWidth / p.width;
  Object.assign(edBox.style, { left: edCrop.x * k + "px", top: edCrop.y * k + "px", width: edCrop.w * k + "px", height: edCrop.h * k + "px" });
}
edBox.querySelectorAll("b").forEach(hd => {
  hd.addEventListener("pointerdown", e => {
    e.preventDefault(); hd.setPointerCapture(e.pointerId);
    const p = pages[edCrop.page].canvas, k = edImg.clientWidth / p.width, s = { ...edCrop }, x0 = e.clientX, y0 = e.clientY, side = hd.dataset.h, MIN = 40;
    const mv = ev => {
      const dx = (ev.clientX - x0) / k, dy = (ev.clientY - y0) / k, c = edCrop;
      if (side === "t") { c.y = Math.min(s.y + s.h - MIN, Math.max(0, s.y + dy)); c.h = s.y + s.h - c.y; }
      if (side === "b") c.h = Math.min(p.height - s.y, Math.max(MIN, s.h + dy));
      if (side === "l") { c.x = Math.min(s.x + s.w - MIN, Math.max(0, s.x + dx)); c.w = s.x + s.w - c.x; }
      if (side === "r") c.w = Math.min(p.width - s.x, Math.max(MIN, s.w + dx));
      place();
    };
    const up = () => { hd.removeEventListener("pointermove", mv); hd.removeEventListener("pointerup", up); hd.removeEventListener("pointercancel", up); };
    hd.addEventListener("pointermove", mv); hd.addEventListener("pointerup", up); hd.addEventListener("pointercancel", up);
  });
});
window.addEventListener("resize", () => { if (edCrop && !$("edit-card").classList.contains("hidden")) place(); });
$("btn-ed-done").addEventListener("click", () => { edCrop.url = cropUrl(edCrop); openCard($("scan-modal-card")); renderCrops(); });
// closeModal clears crops; keep scan sheet state when returning from editor (handled above via openCard)

$("btn-scan-save").addEventListener("click", async () => {
  const btn = $("btn-scan-save"); btn.disabled = true;
  try { await saveCrops(); } catch (err) { $("scan-error").textContent = err.message; renderCrops(); }
  btn.disabled = false;
});

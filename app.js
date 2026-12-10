import { initializeApp } from "https://www.gstatic.com/firebasejs/10.8.0/firebase-app.js";
import { getAuth, signInWithPopup, GoogleAuthProvider, onAuthStateChanged, signOut, initializeAuth, indexedDBLocalPersistence, browserLocalPersistence, browserSessionPersistence, inMemoryPersistence, browserPopupRedirectResolver, signInWithRedirect, getRedirectResult } from "https://www.gstatic.com/firebasejs/10.8.0/firebase-auth.js";
import { getFirestore, collection, addDoc, query, where, getDocs, getDoc, setDoc, deleteDoc, doc } from "https://www.gstatic.com/firebasejs/10.8.0/firebase-firestore.js";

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

// ---------- Multi-Key, Cloud Account Sync & Model Cascade Config ----------
const GEMINI_KEY_STORAGE = "dpp_gemini_api_key";
const GEMINI_MODELS = [
  { id: "gemini-3.8-flash", thinkingLevel: "minimal" },
  { id: "gemini-3.6-flash", thinkingLevel: "minimal" },
  { id: "gemini-3.5-flash-lite", thinkingLevel: "minimal" },
  { id: "gemini-4-hydrogen", thinkingLevel: "low" }
];

const parseKeys = raw =>
  (raw || "")
    .split(/[\s,;]+/)
    .map(k => k.trim())
    .filter(Boolean);

const getGeminiKeys = () => parseKeys(localStorage.getItem(GEMINI_KEY_STORAGE) || "");
const getGeminiKeyRaw = () => localStorage.getItem(GEMINI_KEY_STORAGE) || "";

function saveLocalKeys(raw) {
  const cleaned = parseKeys(raw).join("\n");
  if (cleaned) localStorage.setItem(GEMINI_KEY_STORAGE, cleaned);
  else localStorage.removeItem(GEMINI_KEY_STORAGE);
  refreshKeyButtonLabel();
}

async function syncKeysToAccount(raw) {
  const cleaned = parseKeys(raw).join("\n");
  saveLocalKeys(cleaned);
  if (!currentUser) return;
  try {
    await setDoc(doc(db, "userSettings", currentUser.uid), {
      geminiKeys: cleaned,
      updatedAt: new Date().toISOString()
    }, { merge: true });
  } catch (e) {
    console.warn("Could not sync keys to account:", e);
  }
}

async function pullKeysFromAccount() {
  if (!currentUser) return;
  try {
    const snap = await getDoc(doc(db, "userSettings", currentUser.uid));
    if (snap.exists() && typeof snap.data()?.geminiKeys === "string") {
      const cloudKeys = parseKeys(snap.data().geminiKeys).join("\n");
      if (cloudKeys && cloudKeys !== getGeminiKeyRaw()) {
        saveLocalKeys(cloudKeys);
      }
    }
  } catch (e) {
    console.warn("Could not load synced keys:", e);
  }
}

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
      <p class="hint">Paste one or more free Google AI Studio API keys (one per line or comma-separated). Saved keys automatically sync to your signed-in account across your PC and phone.</p>
      <div class="input-group">
        <label for="gemini-key-input">Gemini API Key(s) — synced with your account</label>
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

function ensureExportChapterBtn() {
  if (document.getElementById("btn-export-chapter-pdf")) return;
  const btn = document.createElement("button");
  btn.type = "button";
  btn.id = "btn-export-chapter-pdf";
  btn.className = "ai-btn hidden";
  btn.innerHTML = `<span class="material-icons">picture_as_pdf</span> Export entire chapter as 1 PDF`;
  btn.addEventListener("click", () => exportChapterToPdf(selectedChapterId, selectedChapterName, selectedSubject));
  actionBar.appendChild(btn);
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
ensureExportChapterBtn();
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
onAuthStateChanged(auth, async user => {
  currentUser = user;
  $("btn-login").disabled = false;
  $("auth-screen").classList.toggle("hidden", !!user);
  $("app-screen").classList.toggle("hidden", !user);
  if (user) {
    await pullKeysFromAccount();
    navigateToSubjects();
  }
});

// ---------- Rendering ----------
function setHeader(title, trail, canBack, canAdd, mode = "none") {
  currentTitle.textContent = title;
  crumbs.textContent = trail;
  btnBack.classList.toggle("hidden", !canBack);
  fabAdd.classList.toggle("hidden", !canAdd);
  const showScan = mode === "scan";
  const showExport = mode === "export";
  actionBar.classList.toggle("hidden", !(showScan || showExport));
  $("btn-scan").classList.toggle("hidden", !showScan);
  const expBtn = document.getElementById("btn-export-chapter-pdf");
  if (expBtn) expBtn.classList.toggle("hidden", !showExport);
}
const skeleton = () => contentArea.innerHTML = '<div class="skeleton"></div>'.repeat(3);
function card({ icon, title, sub, badge, onOpen, onDelete, onExport }, i = 0) {
  const d = document.createElement("div");
  d.className = "tracker-card";
  d.style.animationDelay = i * 30 + "ms";
  d.innerHTML = `<span class="card-icon material-icons">${icon}</span><div class="card-body"><div class="card-title">${esc(title)}</div>${sub ? `<div class="card-sub">${esc(sub)}</div>` : ""}</div>${badge ? `<span class="badge">${badge}</span>` : ""}${onExport ? '<span class="material-icons export-btn" title="Export Chapter PDF" style="opacity:.78;padding:6px">picture_as_pdf</span>' : ""}${onDelete ? '<span class="material-icons delete-btn">delete</span>' : ""}`;
  d.addEventListener("click", onOpen);
  if (onExport) d.querySelector(".export-btn").addEventListener("click", e => { e.stopPropagation(); onExport(); });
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
  setHeader("Subjects", "DPP Tracker", false, false, "none");
  contentArea.innerHTML = "";
  [["Physics", "bolt"], ["Chemistry", "science"], ["Math", "calculate"]].forEach(([s, icon], i) =>
    card({ icon, title: s, sub: "Open chapters", onOpen: () => { selectedSubject = s; navigateToChapters(); } }, i));
}

async function navigateToChapters() {
  currentView = "chapters";
  setHeader(`${selectedSubject}`, "Chapters", true, true, "none");
  skeleton();
  try {
    const items = await fetchList("chapters", where("userId", "==", currentUser.uid), where("subject", "==", selectedSubject));
    if (!items.length) return empty("menu_book", "No chapters yet. Tap + to add one.");
    contentArea.innerHTML = "";
    items.forEach((it, i) => card({
      icon: "menu_book",
      title: it.name,
      sub: fmt(it.date),
      onOpen: () => { selectedChapterId = it.id; selectedChapterName = it.name; navigateToDpps(); },
      onExport: () => exportChapterToPdf(it.id, it.name, selectedSubject),
      onDelete: () => deleteRecord("chapters", it.id)
    }, i));
  } catch (err) {
    empty("error_outline", "Error: " + esc(err.message));
  }
}

async function navigateToDpps() {
  currentView = "dpps";
  setHeader(selectedChapterName, `${selectedSubject} › DPPs`, true, true, "export");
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
  setHeader(selectedDppName, `${selectedChapterName} › Solutions`, true, true, "scan");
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

// ---------- Full Chapter -> 1 PDF Export ----------
async function dataUrlToJpegInfo(dataUrl) {
  const img = await loadImg(dataUrl);
  const w = img.naturalWidth || img.width;
  const h = img.naturalHeight || img.height;
  if (dataUrl.startsWith("data:image/jpeg")) {
    return { url: dataUrl, w, h };
  }
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  const ctx = c.getContext("2d");
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, w, h);
  ctx.drawImage(img, 0, 0);
  return { url: c.toDataURL("image/jpeg", 0.9), w, h };
}

async function pdfDataUrlToImages(dataUrl) {
  const blob = await fetch("https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js").then(r => r.blob());
  pdfjsLib.GlobalWorkerOptions.workerSrc = URL.createObjectURL(blob);
  const base64 = dataUrl.split(",")[1];
  const bin = atob(base64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  const pdf = await pdfjsLib.getDocument({ data: bytes }).promise;
  const out = [];
  for (let p = 1; p <= pdf.numPages; p++) {
    const page = await pdf.getPage(p);
    const base = page.getViewport({ scale: 1 });
    const vp = page.getViewport({ scale: Math.min(2.2, 1500 / base.width) });
    const c = document.createElement("canvas");
    c.width = vp.width;
    c.height = vp.height;
    await page.render({ canvasContext: c.getContext("2d"), viewport: vp }).promise;
    out.push({ url: c.toDataURL("image/jpeg", 0.86), w: c.width, h: c.height });
  }
  return out;
}

async function exportChapterToPdf(chapterId, chapterName, subjectName) {
  const expBtn = document.getElementById("btn-export-chapter-pdf");
  const prevHtml = expBtn ? expBtn.innerHTML : "";
  if (expBtn) {
    expBtn.disabled = true;
    expBtn.innerHTML = `<span class="material-icons">hourglass_top</span> Building Chapter PDF…`;
  }
  toast(`Preparing PDF for ${chapterName}…`);

  try {
    const jsPDFCtor = window.jspdf?.jsPDF;
    if (!jsPDFCtor) throw new Error("PDF library still loading. Try again in a moment.");

    const dpps = (await fetchList("dpps", where("chapterId", "==", chapterId)))
      .sort((a, b) => String(a.name || "").localeCompare(String(b.name || ""), undefined, { numeric: true }));

    if (!dpps.length) {
      toast("No DPPs in this chapter to export.");
      return;
    }

    const dppBundles = await Promise.all(dpps.map(async dpp => {
      const qs = (await fetchList("questions", where("dppId", "==", dpp.id)))
        .sort((a, b) => (a.number || 0) - (b.number || 0));
      return { dpp, questions: qs };
    }));

    const totalQuestions = dppBundles.reduce((acc, b) => acc + b.questions.length, 0);
    if (!totalQuestions) {
      toast("No saved questions in this chapter yet.");
      return;
    }

    const pdf = new jsPDFCtor({ orientation: "p", unit: "mm", format: "a4", compress: true });
    const pageW = pdf.internal.pageSize.getWidth();
    const pageH = pdf.internal.pageSize.getHeight();
    const margin = 12;
    const contentW = pageW - margin * 2;
    let y = margin;

    // Cover / Chapter Header Banner
    pdf.setFillColor(108, 92, 231);
    pdf.roundedRect(margin, y, contentW, 24, 3, 3, "F");
    pdf.setTextColor(255, 255, 255);
    pdf.setFont("helvetica", "bold");
    pdf.setFontSize(16);
    pdf.text(`${subjectName} — ${chapterName}`, margin + 5, y + 10);
    pdf.setFont("helvetica", "normal");
    pdf.setFontSize(10);
    pdf.text(
      `Complete Chapter Solutions · ${dpps.length} DPP${dpps.length === 1 ? "" : "s"} · ${totalQuestions} Question${totalQuestions === 1 ? "" : "s"} · Exported ${today()}`,
      margin + 5,
      y + 18
    );
    y += 30;

    const ensureSpace = neededH => {
      if (y + neededH > pageH - margin) {
        pdf.addPage();
        y = margin;
      }
    };

    for (let bi = 0; bi < dppBundles.length; bi++) {
      const { dpp, questions } = dppBundles[bi];
      if (expBtn) {
        expBtn.innerHTML = `<span class="material-icons">hourglass_top</span> Exporting DPP ${bi + 1}/${dppBundles.length}…`;
      }

      ensureSpace(16);
      pdf.setFillColor(238, 240, 252);
      pdf.roundedRect(margin, y, contentW, 10, 2, 2, "F");
      pdf.setTextColor(45, 42, 90);
      pdf.setFont("helvetica", "bold");
      pdf.setFontSize(12);
      const dppHeader = `${dpp.name}${dpp.date ? `  (${fmt(dpp.date)})` : ""}  —  ${questions.length} Q${questions.length === 1 ? "" : "s"}`;
      pdf.text(dppHeader, margin + 4, y + 6.8);
      y += 14;

      if (!questions.length) {
        pdf.setTextColor(120, 120, 135);
        pdf.setFont("helvetica", "italic");
        pdf.setFontSize(10);
        pdf.text("No questions recorded for this DPP.", margin + 2, y + 4);
        y += 10;
        continue;
      }

      for (const q of questions) {
        ensureSpace(14);
        pdf.setTextColor(88, 70, 215);
        pdf.setFont("helvetica", "bold");
        pdf.setFontSize(11);
        pdf.text(`Question ${q.number}`, margin, y + 5);
        y += 7;

        if (q.notes) {
          pdf.setTextColor(40, 40, 50);
          pdf.setFont("helvetica", "normal");
          pdf.setFontSize(10);
          const wrapped = pdf.splitTextToSize(String(q.notes), contentW - 4);
          for (const line of wrapped) {
            ensureSpace(6);
            pdf.text(line, margin + 2, y + 4);
            y += 5;
          }
          y += 2;
        }

        if (q.fileDataStream) {
          const imagesToDraw = q.mimeType === "application/pdf"
            ? await pdfDataUrlToImages(q.fileDataStream)
            : [await dataUrlToJpegInfo(q.fileDataStream)];

          for (const imgInfo of imagesToDraw) {
            const maxImgH = pageH - margin * 2 - 12;
            let drawW = contentW;
            let drawH = (imgInfo.h / Math.max(1, imgInfo.w)) * drawW;
            if (drawH > maxImgH) {
              drawH = maxImgH;
              drawW = (imgInfo.w / Math.max(1, imgInfo.h)) * drawH;
            }
            ensureSpace(drawH + 4);
            pdf.addImage(imgInfo.url, "JPEG", margin, y, drawW, drawH);
            y += drawH + 4;
          }
        }

        // Subtle divider between questions
        ensureSpace(5);
        pdf.setDrawColor(225, 228, 238);
        pdf.line(margin, y, pageW - margin, y);
        y += 5;
      }

      y += 3;
    }

    // Add page numbers in footer
    const pageCount = pdf.getNumberOfPages();
    for (let p = 1; p <= pageCount; p++) {
      pdf.setPage(p);
      pdf.setFont("helvetica", "normal");
      pdf.setFontSize(8.5);
      pdf.setTextColor(140, 145, 160);
      pdf.text(`${subjectName} · ${chapterName} · Page ${p} of ${pageCount}`, pageW / 2, pageH - 5, { align: "center" });
    }

    const safeFile = `${subjectName}_${chapterName}_Solutions.pdf`.replace(/[^a-z0-9._-]+/gi, "_");
    pdf.save(safeFile);
    toast(`Exported ${safeFile}`);
  } catch (err) {
    console.error(err);
    toast("Export failed: " + err.message);
  } finally {
    if (expBtn) {
      expBtn.disabled = false;
      expBtn.innerHTML = prevHtml || `<span class="material-icons">picture_as_pdf</span> Export entire chapter as 1 PDF`;
    }
  }
}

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

async function openKeyPopup(filesToScan = null) {
  pendingScanFiles = filesToScan;
  await pullKeysFromAccount();
  $("gemini-key-input").value = getGeminiKeyRaw();
  openCard($("api-key-modal-card"));
  setTimeout(() => $("gemini-key-input").focus(), 60);
}

$("btn-save-gemini-key").addEventListener("click", async () => {
  await syncKeysToAccount($("gemini-key-input").value);
  const count = getGeminiKeys().length;
  toast(count ? `Saved & synced ${count} key${count > 1 ? "s" : ""}` : "Keys cleared");
  const files = pendingScanFiles;
  pendingScanFiles = null;
  if (files && files.length) {
    executeScan(files);
  } else {
    openCard($("scan-modal-card"));
  }
});

$("btn-clear-gemini-key").addEventListener("click", async () => {
  await syncKeysToAccount("");
  $("gemini-key-input").value = "";
  toast("Saved keys cleared");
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
    c.getContext("2d").drawImage(src, 0, 0, c.width, c.height);
    url = c.toDataURL("image/jpeg", q);
    if (url.length < 900_000) break;
    scale *= 0.8;
    q -= 0.05;
  }
  return url;
}

function rotateCanvas(src, deg) {
  const norm = ((deg % 360) + 360) % 360;
  if (norm === 0) return src;
  const rad = (norm * Math.PI) / 180;
  const swap = norm % 180 !== 0;
  const c = document.createElement("canvas");
  c.width = swap ? src.height : src.width;
  c.height = swap ? src.width : src.height;
  const ctx = c.getContext("2d");
  ctx.translate(c.width / 2, c.height / 2);
  ctx.rotate(rad);
  ctx.drawImage(src, -src.width / 2, -src.height / 2);
  return c;
}

// ---------- Gemini Vision (Multi-Key + Model Cascade) + Offline OCR Fallback ----------
const scanBar = $("scan-bar"), scanStatus = $("scan-status");
const progress = (p, msg) => {
  $("scan-progress").classList.remove("hidden");
  scanBar.style.width = Math.round(p * 100) + "%";
  scanStatus.textContent = msg;
};

$("btn-scan").addEventListener("click", async () => {
  crops = [];
  pages = [];
  $("scan-results").innerHTML = "";
  $("scan-error").textContent = "";
  ["scan-progress", "scan-summary", "btn-scan-save", "btn-scan-add", "btn-scan-rescan", "scan-done"].forEach(i => $(i).classList.add("hidden"));
  $("scan-pick").classList.remove("hidden");
  $("scan-file").value = "";
  $("scan-cam").value = "";
  ensureKeyModal();
  ensureConfirmModal();
  ensureKeyButtonInScan();
  await pullKeysFromAccount();
  refreshKeyButtonLabel();
  openCard($("scan-modal-card"));
});

async function pagesFromFile(file, onPage) {
  if (file.type === "application/pdf") {
    const blob = await fetch("https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js").then(r => r.blob());
    pdfjsLib.GlobalWorkerOptions.workerSrc = URL.createObjectURL(blob);
    const pdf = await pdfjsLib.getDocument({ data: await file.arrayBuffer() }).promise;
    for (let p = 1; p <= pdf.numPages; p++) {
      const page = await pdf.getPage(p), base = page.getViewport({ scale: 1 }), vp = page.getViewport({ scale: Math.min(3, 2000 / base.width) });
      const c = document.createElement("canvas");
      c.width = vp.width;
      c.height = vp.height;
      await page.render({ canvasContext: c.getContext("2d"), viewport: vp }).promise;
      await onPage(c, `${file.name} · page ${p}/${pdf.numPages}`, true);
    }
  } else {
    const img = await loadImg(URL.createObjectURL(file));
    const k = Math.min(1, 2000 / Math.max(img.naturalWidth, img.naturalHeight));
    const c = document.createElement("canvas");
    c.width = Math.round(img.naturalWidth * k);
    c.height = Math.round(img.naturalHeight * k);
    c.getContext("2d").drawImage(img, 0, 0, c.width, c.height);
    await onPage(c, file.name, false);
  }
}

async function callGeminiModel(canvas, apiKey, modelSpec) {
  const base64Data = canvas.toDataURL("image/jpeg", 0.88).split(",")[1];
  const prompt =
    "Analyze this student's DPP worksheet or handwritten notebook page. " +
    "1) Determine the clockwise rotation angle ('rotate_cw': 0, 90, 180, or 270) needed to make the handwriting/text upright and readable. " +
    "2) In the CURRENT image orientation (before rotation), locate every distinct numbered question and its complete handwritten/printed solution block (e.g. 1, 2, 8, 9, 10). " +
    "3) For each question, return its integer 'number' and tight bounding box 'box_2d' as [ymin, xmin, ymax, xmax] normalized 0-1000 (0=top/left, 1000=bottom/right of the CURRENT image), including the question number and all steps/diagrams of that solution without overlapping neighboring questions. " +
    "Do not invent numbers that are not written on the page.";

  const generationConfig = {
    temperature: 0.1,
    maxOutputTokens: 8192,
    responseMimeType: "application/json",
    thinkingConfig: { thinkingLevel: modelSpec.thinkingLevel },
    responseSchema: {
      type: "OBJECT",
      properties: {
        rotate_cw: { type: "INTEGER" },
        questions: {
          type: "ARRAY",
          items: {
            type: "OBJECT",
            properties: {
              number: { type: "INTEGER" },
              box_2d: { type: "ARRAY", items: { type: "INTEGER" } }
            },
            required: ["number", "box_2d"]
          }
        }
      },
      required: ["rotate_cw", "questions"]
    }
  };

  const res = await fetch(
    `https://generativelanguage.googleapis.com/v1beta/models/${modelSpec.id}:generateContent?key=${encodeURIComponent(apiKey)}`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        contents: [{
          parts: [
            { text: prompt },
            { inline_data: { mime_type: "image/jpeg", data: base64Data } }
          ]
        }],
        generationConfig
      })
    }
  );

  if (!res.ok) {
    const errBody = await res.json().catch(() => null);
    const msg = errBody?.error?.message || (await res.text().catch(() => "")) || `HTTP ${res.status}`;
    const err = new Error(`${modelSpec.id} (${res.status}): ${msg.slice(0, 140)}`);
    err.status = res.status;
    throw err;
  }

  const data = await res.json();
  const rawText = data?.candidates?.[0]?.content?.parts?.[0]?.text || "{}";
  const parsed = JSON.parse(rawText);
  const rotateCw = [0, 90, 180, 270].includes(Number(parsed?.rotate_cw)) ? Number(parsed.rotate_cw) : 0;
  const list = Array.isArray(parsed?.questions) ? parsed.questions : [];

  const valid = [];
  for (const item of list) {
    const num = Number(item?.number);
    if (!Number.isInteger(num) || num < 1 || num > 500) continue;
    if (!Array.isArray(item?.box_2d) || item.box_2d.length !== 4) continue;
    const [ymin, xmin, ymax, xmax] = item.box_2d.map(Number);
    if (![ymin, xmin, ymax, xmax].every(Number.isFinite)) continue;
    const y0 = Math.max(0, Math.min(1000, ymin - 8));
    const x0 = Math.max(0, Math.min(1000, xmin - 8));
    const y1 = Math.max(0, Math.min(1000, ymax + 8));
    const x1 = Math.max(0, Math.min(1000, xmax + 8));
    if (y1 - y0 < 25 || x1 - x0 < 40) continue;
    valid.push({
      n: num,
      x: (x0 / 1000) * canvas.width,
      y: (y0 / 1000) * canvas.height,
      w: ((x1 - x0) / 1000) * canvas.width,
      h: ((y1 - y0) / 1000) * canvas.height
    });
  }
  return { rotateCw, rects: valid };
}

function mapRectsForRotation(rects, origW, origH, rotateCw) {
  const norm = ((rotateCw % 360) + 360) % 360;
  if (norm === 0) return rects;
  return rects.map(r => {
    if (norm === 90) {
      return { n: r.n, x: origH - (r.y + r.h), y: r.x, w: r.h, h: r.w };
    }
    if (norm === 180) {
      return { n: r.n, x: origW - (r.x + r.w), y: origH - (r.y + r.h), w: r.w, h: r.h };
    }
    return { n: r.n, x: r.y, y: origW - (r.x + r.w), w: r.h, h: r.w };
  });
}

async function detectWithGeminiCascade(canvas, keys, pageIdx, label, baseProg) {
  let lastErr = null;
  for (let mIdx = 0; mIdx < GEMINI_MODELS.length; mIdx++) {
    const modelSpec = GEMINI_MODELS[mIdx];
    for (let kOffset = 0; kOffset < keys.length; kOffset++) {
      const kIdx = (keyRotationIndex + kOffset) % keys.length;
      const apiKey = keys[kIdx];
      progress(
        baseProg,
        `AI Vision (${modelSpec.id}${keys.length > 1 ? ` · key ${kIdx + 1}/${keys.length}` : ""}) on ${label}…`
      );
      try {
        const { rotateCw, rects } = await callGeminiModel(canvas, apiKey, modelSpec);
        keyRotationIndex = (kIdx + 1) % keys.length;
        if (rotateCw !== 0) {
          const rotated = rotateCanvas(canvas, rotateCw);
          pages[pageIdx] = { canvas: rotated, view: thumb(rotated, 900) };
          $("scan-live-img").src = pages[pageIdx].view;
          const mapped = mapRectsForRotation(rects, canvas.width, canvas.height, rotateCw);
          return mapped.map(r => ({ ...r, page: pageIdx }));
        }
        return rects.map(r => ({ ...r, page: pageIdx }));
      } catch (err) {
        lastErr = err;
        if (err.status === 429) {
          await new Promise(r => setTimeout(r, 350));
        }
      }
    }
  }
  throw lastErr || new Error("All Gemini models/keys failed");
}

// ---------- Offline On-Device OCR + Layout Detector ----------
function prep(src, binarize = true) {
  const maxDim = Math.max(src.width, src.height);
  const s = maxDim < 2000 ? 2000 / maxDim : 1;
  const c = document.createElement("canvas");
  c.width = Math.round(src.width * s);
  c.height = Math.round(src.height * s);
  const x = c.getContext("2d");
  x.drawImage(src, 0, 0, c.width, c.height);
  const im = x.getImageData(0, 0, c.width, c.height), d = im.data, hist = new Uint32Array(256);

  for (let i = 0; i < d.length; i += 4) {
    const g = Math.max(0, Math.min(255, (d[i] * 0.55 + d[i + 1] * 0.35 + d[i + 2] * 0.10) | 0));
    d[i] = g;
    hist[g]++;
  }
  const n = d.length / 4;
  let lo = 0, hi = 255, a = 0;
  while (lo < 254 && (a += hist[lo]) < n * 0.01) lo++;
  a = 0;
  while (hi > lo + 1 && (a += hist[hi]) < n * 0.12) hi--;
  const k = 255 / Math.max(1, hi - lo);

  for (let i = 0; i < d.length; i += 4) {
    let v = (d[i] - lo) * k;
    v = binarize ? (v > 180 ? 255 : Math.max(0, v * 0.72)) : (v < 128 ? (v * v) / 128 : 255 - ((255 - v) * (255 - v)) / 128);
    v = Math.max(0, Math.min(255, v));
    d[i] = d[i + 1] = d[i + 2] = v;
  }
  x.putImageData(im, 0, 0);
  return { c, s };
}

function cropMarginStrip(preppedCanvas, stripRatio = 0.24) {
  const sw = Math.round(preppedCanvas.width * stripRatio);
  const sc = document.createElement("canvas");
  sc.width = sw;
  sc.height = preppedCanvas.height;
  sc.getContext("2d").drawImage(preppedCanvas, 0, 0, sw, preppedCanvas.height, 0, 0, sw, preppedCanvas.height);
  return sc;
}

function parseQNum(raw, allowBareNumber = false) {
  let t = raw.trim().replace(/^[|¦\/[\]()]+/, "").replace(/[\]]+$/, "");
  t = t
    .replace(/^[lI|](?=[.):\s]|$)/, "1")
    .replace(/^1[oO](?=[.):\s]|$)/, "10")
    .replace(/^[oO](?=[.):\s]|$)/, "0")
    .replace(/^[qQg](?=[.\s]?\d)/, "Q");

  const m = t.match(/^(?:Q(?:ue)?\.?\s*)?(\d{1,3})[.):\-]$/i)
         || t.match(/^Q\.?\s*(\d{1,3})$/i)
         || t.match(/^\(?(\d{1,3})\)$/)
         || (allowBareNumber ? t.match(/^(\d{1,3})$/) : null);
  if (!m) return null;
  const num = +m[1];
  return (num >= 1 && num <= 250) ? num : null;
}

function detectQuestions(words, W, H, marginWords = []) {
  const cand = [];
  for (const w of words) {
    const n = parseQNum(w.text, false);
    if (n !== null && w.bbox.x0 < W * 0.75) cand.push({ n, x: w.bbox.x0, y: w.bbox.y0, x1: w.bbox.x1, y1: w.bbox.y1 });
  }
  for (const w of marginWords) {
    const n = parseQNum(w.text, true);
    if (n !== null) {
      const dup = cand.some(c => c.n === n && Math.abs(c.y - w.bbox.y0) < H * 0.03);
      if (!dup) cand.push({ n, x: w.bbox.x0, y: w.bbox.y0, x1: w.bbox.x1, y1: w.bbox.y1 });
    }
  }
  if (!cand.length) return [];

  cand.sort((a, b) => a.x - b.x);
  const groups = [];
  cand.forEach(c => {
    const g = groups[groups.length - 1];
    if (g && c.x - g.x1 < W * 0.08) { g.items.push(c); g.x1 = Math.max(g.x1, c.x); }
    else groups.push({ items: [c], x1: c.x });
  });

  groups.forEach(g => {
    g.items.sort((a, b) => a.y - b.y);
    g.x = g.items.reduce((s, c) => s + c.x, 0) / g.items.length;
    const best = g.items.map(() => 1), prev = g.items.map(() => -1);
    g.items.forEach((c, i) => {
      for (let j = 0; j < i; j++) {
        const diff = c.n - g.items[j].n;
        if (diff >= 1 && diff <= 5 && best[j] + 1 > best[i]) { best[i] = best[j] + 1; prev[i] = j; }
      }
    });
    let k = best.indexOf(Math.max(...best));
    g.keep = [];
    g.score = best[k];
    for (; k >= 0; k = prev[k]) g.keep.unshift(g.items[k]);
  });

  const top = groups.reduce((a, b) => b.score > a.score || (b.score === a.score && b.x < a.x) ? b : a);
  const cols = [top];
  groups.forEach(g => {
    if (g !== top && g.score >= Math.max(2, top.score * 0.5) && cols.every(c => Math.abs(c.x - g.x) > W * 0.3)) cols.push(g);
  });
  cols.sort((a, b) => a.x - b.x);

  const pad = H * 0.014, out = [];
  cols.forEach((col, ci) => {
    const left = Math.max(0, col.x - W * 0.04);
    const right = cols[ci + 1] ? cols[ci + 1].x - W * 0.01 : W;
    col.keep.forEach((q, i) => {
      const nx = col.keep[i + 1];
      const t = Math.max(0, q.y - pad);
      const inCol = words.filter(w => w.bbox.x0 >= left && w.bbox.x0 < right && w.bbox.y0 >= q.y - 4);
      const bottom = nx ? Math.max(t + 30, nx.y - pad) : Math.min(H, Math.max(q.y + H * 0.08, ...inCol.map(w => w.bbox.y1)) + pad);
      out.push({ n: q.n, x: left, y: t, w: right - left, h: Math.max(30, bottom - t) });
    });
  });
  return out;
}

function buildFallbackBands(pageIdx = 0, bands = 3) {
  const p = pages[pageIdx];
  if (!p) return [];
  const W = p.canvas.width, H = p.canvas.height;
  const bandH = H / bands;
  const startN = nextQNumber || 1;
  return Array.from({ length: bands }, (_, idx) => ({
    n: startN + idx,
    page: pageIdx,
    x: W * 0.03,
    y: Math.max(0, idx * bandH + H * 0.01),
    w: W * 0.94,
    h: Math.max(40, bandH - H * 0.02)
  }));
}

const thumb = (c, w = 700) => {
  const t = document.createElement("canvas"), k = Math.min(1, w / c.width);
  t.width = c.width * k;
  t.height = c.height * k;
  t.getContext("2d").drawImage(c, 0, 0, t.width, t.height);
  return t.toDataURL("image/jpeg", 0.75);
};
function cropCanvas(c) {
  const p = pages[c.page].canvas, o = document.createElement("canvas");
  o.width = Math.round(c.w);
  o.height = Math.round(c.h);
  o.getContext("2d").drawImage(p, c.x, c.y, c.w, c.h, 0, 0, o.width, o.height);
  return o;
}
const cropUrl = c => shrink(cropCanvas(c));

const picks = () => {
  $("pick-file").onclick = () => $("scan-file").click();
  $("pick-cam").onclick = () => $("scan-cam").click();
};
picks();
const wordsOf = d => d.words || (d.blocks || []).flatMap(b => b.paragraphs.flatMap(p => p.lines.flatMap(l => l.words)));

async function recognizeWithOfflineOcr(baseCanvas, isPdf, pageIdx, label) {
  let fullWorker, marginWorker;
  try {
    [fullWorker, marginWorker] = await Promise.all([Tesseract.createWorker("eng"), Tesseract.createWorker("eng")]);
    await fullWorker.setParameters({ tessedit_pageseg_mode: "3" });
    await marginWorker.setParameters({ tessedit_pageseg_mode: "11", tessedit_char_whitelist: "0123456789Qq.():-oOlI" });

    const angles = isPdf ? [0] : (baseCanvas.width > baseCanvas.height ? [270, 90, 0, 180] : [0, 270, 90, 180]);
    let bestResult = { canvas: baseCanvas, rects: [], score: -1 };

    for (let ai = 0; ai < angles.length; ai++) {
      const deg = angles[ai];
      const candCanvas = deg === 0 ? baseCanvas : rotateCanvas(baseCanvas, deg);
      $("scan-live-img").src = thumb(candCanvas, 900);
      progress(0.2 + 0.6 * (ai / angles.length), `Offline OCR scanning ${label}${deg ? ` (${deg}°)` : ""}…`);

      const { c, s } = prep(candCanvas, true);
      const strip = cropMarginStrip(c, 0.24);
      const [fullRes, marginRes] = await Promise.all([fullWorker.recognize(c), marginWorker.recognize(strip)]);

      const rects = detectQuestions(wordsOf(fullRes.data), c.width, c.height, wordsOf(marginRes.data)).map(r => ({
        n: r.n, page: pageIdx, x: r.x / s, y: r.y / s, w: r.w / s, h: r.h / s
      }));
      const score = rects.length * 6 + (rects.length >= 2 ? 15 : 0) + (fullRes.data.confidence || 0) * 0.05;
      if (score > bestResult.score) bestResult = { canvas: candCanvas, rects, score };
      if (rects.length >= 2) break;
    }

    pages[pageIdx] = { canvas: bestResult.canvas, view: thumb(bestResult.canvas, 900) };
    $("scan-live-img").src = pages[pageIdx].view;
    return bestResult.rects;
  } finally {
    try { fullWorker && await fullWorker.terminate(); marginWorker && await marginWorker.terminate(); } catch (e) {}
  }
}

async function runScan(files) {
  if (!files || !files.length) return;
  await executeScan(files);
}

async function executeScan(files) {
  if (!files || !files.length) return;
  crops = [];
  pages = [];
  $("scan-results").innerHTML = "";
  $("scan-error").textContent = "";
  ["scan-summary", "btn-scan-save", "btn-scan-add", "btn-scan-rescan", "scan-done"].forEach(i => $(i).classList.add("hidden"));
  $("scan-pick").classList.add("hidden");
  $("scan-live").classList.remove("hidden");
  openCard($("scan-modal-card"));

  await pullKeysFromAccount();
  const keys = getGeminiKeys();
  let geminiErrMsg = "";
  try {
    progress(0.05, "Loading pages…");
    const rawPages = [];
    for (const f of files) {
      await pagesFromFile(f, async (canvas, label, isPdf) => {
        const pi = pages.push({ canvas, view: thumb(canvas, 900) }) - 1;
        rawPages.push({ canvas, label, isPdf, pi });
        if (pi === 0) $("scan-live-img").src = pages[0].view;
      });
    }

    let usedFallback = false;
    for (let i = 0; i < rawPages.length; i++) {
      const rp = rawPages[i];
      const baseProg = 0.15 + 0.7 * (i / rawPages.length);
      let found = [];

      if (keys.length) {
        try {
          found = await detectWithGeminiCascade(rp.canvas, keys, rp.pi, rp.label, baseProg);
        } catch (gemErr) {
          geminiErrMsg = gemErr.message || "Gemini API error";
          found = await recognizeWithOfflineOcr(rp.canvas, rp.isPdf, rp.pi, rp.label);
        }
      } else {
        found = await recognizeWithOfflineOcr(rp.canvas, rp.isPdf, rp.pi, rp.label);
      }

      crops.push(...found);
    }

    const seen = new Set();
    crops = crops.filter(c => !seen.has(`${c.page}-${c.n}`) && seen.add(`${c.page}-${c.n}`));
    if (!crops.length && pages.length) {
      crops = buildFallbackBands(0, 3);
      usedFallback = true;
    }

    crops.sort((a, b) => a.n - b.n);
    crops.forEach(c => c.url = cropUrl(c));
    progress(1, "Done");
    navigator.vibrate?.(30);

    $("scan-progress").classList.add("hidden");
    if (geminiErrMsg) {
      $("scan-error").textContent = `Gemini fallback (${geminiErrMsg}). Review boxes below or tap Edit Key.`;
    } else if (usedFallback) {
      $("scan-error").textContent = "Created 3 starter crop boxes — tap Adjust to fit each question or update the Q numbers.";
    }
    renderCrops();
    $("btn-scan-add").classList.remove("hidden");
    $("btn-scan-rescan").classList.remove("hidden");
  } catch (err) {
    $("scan-error").textContent = "Scan failed: " + err.message;
    $("scan-pick").classList.remove("hidden");
    $("scan-progress").classList.add("hidden");
  }
}
$("scan-file").addEventListener("change", e => runScan([...e.target.files]));
$("scan-cam").addEventListener("change", e => runScan([...e.target.files]));

$("btn-scan-rescan").addEventListener("click", async () => {
  if (!pages.length) return;
  $("scan-error").textContent = "";
  ["scan-summary", "btn-scan-save", "btn-scan-add", "btn-scan-rescan"].forEach(i => $(i).classList.add("hidden"));
  $("scan-results").innerHTML = "";
  progress(0.1, "Rotating 90° & re-scanning…");
  try {
    crops = [];
    const keys = getGeminiKeys();
    for (let i = 0; i < pages.length; i++) {
      const rot = rotateCanvas(pages[i].canvas, 90);
      pages[i] = { canvas: rot, view: thumb(rot, 900) };
      $("scan-live-img").src = pages[i].view;
      let found = [];
      if (keys.length) {
        try {
          found = await detectWithGeminiCascade(rot, keys, i, `Page ${i + 1}`, 0.2 + 0.7 * (i / pages.length));
        } catch (e) {
          found = await recognizeWithOfflineOcr(rot, false, i, `Page ${i + 1}`);
        }
      } else {
        found = await recognizeWithOfflineOcr(rot, false, i, `Page ${i + 1}`);
      }
      crops.push(...found);
      progress(0.2 + 0.7 * ((i + 1) / pages.length), `Scanned rotated page ${i + 1}/${pages.length}…`);
    }
    const seen = new Set();
    crops = crops.filter(c => !seen.has(`${c.page}-${c.n}`) && seen.add(`${c.page}-${c.n}`));
    if (!crops.length && pages.length) {
      crops = buildFallbackBands(0, 3);
      $("scan-error").textContent = "Created 3 starter crop boxes — tap Adjust to fit each question.";
    }
    crops.sort((a, b) => a.n - b.n);
    crops.forEach(c => c.url = cropUrl(c));
    $("scan-progress").classList.add("hidden");
    $("btn-scan-add").classList.remove("hidden");
    $("btn-scan-rescan").classList.remove("hidden");
    renderCrops();
  } catch (err) {
    $("scan-progress").classList.add("hidden");
    $("scan-error").textContent = "Rotate failed: " + err.message;
  }
});

async function saveCrops() {
  const todo = crops.filter(c => !existingNums.has(c.n)), skipped = crops.length - todo.length;
  $("scan-progress").classList.remove("hidden");
  $("btn-scan-save").classList.add("hidden");
  for (let i = 0; i < todo.length; i += 6) {
    progress(0.5 + 0.5 * i / todo.length, `Saving questions ${i + 1}–${Math.min(todo.length, i + 6)} of ${todo.length}…`);
    await Promise.all(todo.slice(i, i + 6).map(c => addDoc(collection(db, "questions"), {
      userId: currentUser.uid,
      date: today(),
      dppId: selectedDppId,
      number: c.n,
      notes: "",
      fileDataStream: c.url || cropUrl(c),
      mimeType: "image/jpeg"
    })));
  }
  $("scan-progress").classList.add("hidden");
  $("scan-results").innerHTML = "";
  $("scan-summary").classList.add("hidden");
  $("btn-scan-add").classList.add("hidden");
  $("btn-scan-rescan").classList.add("hidden");
  $("done-text").textContent = `${todo.length} question${todo.length === 1 ? "" : "s"} added` + (skipped ? ` · ${skipped} already saved` : "");
  $("scan-done").classList.remove("hidden");
  navigator.vibrate?.([20, 40, 20]);
  setTimeout(() => { closeModal(); navigateToQuestions(); }, 1400);
}

function renderCrops() {
  crops.sort((a, b) => a.n - b.n);
  const g = $("scan-results");
  g.innerHTML = "";
  crops.forEach((c, i) => {
    const d = document.createElement("div");
    d.className = "scan-item";
    d.style.animationDelay = i * 40 + "ms";
    d.innerHTML = `<img src="${c.url}"><span class="edit-tag"><span class="material-icons">crop</span>Adjust</span><div>Q<input type="number" inputmode="numeric" value="${c.n}"><button title="Remove"><span class="material-icons">delete</span></button></div>`;
    d.querySelector("img").addEventListener("click", () => openEditor(c));
    d.querySelector(".edit-tag").addEventListener("click", () => openEditor(c));
    d.querySelector("input").addEventListener("change", e => { c.n = +e.target.value; renderCrops(); });
    d.querySelector("button").addEventListener("click", () => { crops.splice(crops.indexOf(c), 1); renderCrops(); });
    g.appendChild(d);
  });
  const nums = crops.map(c => c.n), missing = [];
  if (nums.length) for (let n = Math.min(...nums); n <= Math.max(...nums); n++) if (!nums.includes(n)) missing.push(n);
  const sm = $("scan-summary");
  sm.classList.toggle("hidden", !crops.length);
  sm.innerHTML = `<span class="material-icons">${missing.length ? "info" : "check_circle"}</span><div><b>${crops.length} question${crops.length === 1 ? "" : "s"} ready</b>${missing.length ? `<br>Gap at Q${missing.join(", Q")} — edit Q numbers or tap <b>Add missing</b>` : "<br>Numbers run in sequence — tap <b>Adjust</b> on any box if needed"}</div>`;
  sm.classList.toggle("warn", missing.length > 0);
  $("btn-scan-save").classList.toggle("hidden", !crops.length);
  $("btn-scan-save").textContent = `Save ${crops.length} question${crops.length === 1 ? "" : "s"}`;
}

$("btn-scan-add").addEventListener("click", () => {
  const nums = crops.map(c => c.n), miss = [];
  if (nums.length) for (let n = Math.min(...nums); n <= Math.max(...nums); n++) if (!nums.includes(n)) { miss.push(n); break; }
  const p = pages[pages.length - 1];
  if (!p) return;
  const fallbackN = miss[0] || (nums.length ? Math.max(...nums) + 1 : nextQNumber);
  const c = { n: fallbackN, page: pages.length - 1, x: p.canvas.width * 0.04, y: p.canvas.height * 0.2, w: p.canvas.width * 0.92, h: p.canvas.height * 0.25 };
  c.url = cropUrl(c);
  crops.push(c);
  renderCrops();
  openEditor(c);
});

// ---------- Crop editor ----------
let edCrop = null;
const edImg = $("ed-img"), edBox = $("ed-box");
function openEditor(c) {
  edCrop = c;
  $("ed-title").textContent = `Adjust Q${c.n}`;
  openCard($("edit-card"));
  edImg.onload = place;
  edImg.src = pages[c.page].view;
  if (edImg.complete) place();
  setTimeout(() => edBox.scrollIntoView({ block: "center" }), 80);
}
function place() {
  const p = pages[edCrop.page].canvas, k = edImg.clientWidth / p.width;
  Object.assign(edBox.style, {
    left: edCrop.x * k + "px",
    top: edCrop.y * k + "px",
    width: edCrop.w * k + "px",
    height: edCrop.h * k + "px"
  });
}
edBox.querySelectorAll("b").forEach(hd => {
  hd.addEventListener("pointerdown", e => {
    e.preventDefault();
    hd.setPointerCapture(e.pointerId);
    const p = pages[edCrop.page].canvas, k = edImg.clientWidth / p.width, s = { ...edCrop }, x0 = e.clientX, y0 = e.clientY, side = hd.dataset.h, MIN = 40;
    const mv = ev => {
      const dx = (ev.clientX - x0) / k, dy = (ev.clientY - y0) / k, c = edCrop;
      if (side === "t") { c.y = Math.min(s.y + s.h - MIN, Math.max(0, s.y + dy)); c.h = s.y + s.h - c.y; }
      if (side === "b") c.h = Math.min(p.height - s.y, Math.max(MIN, s.h + dy));
      if (side === "l") { c.x = Math.min(s.x + s.w - MIN, Math.max(0, s.x + dx)); c.w = s.x + s.w - c.x; }
      if (side === "r") c.w = Math.min(p.width - s.x, Math.max(MIN, s.w + dx));
      place();
    };
    const up = () => {
      hd.removeEventListener("pointermove", mv);
      hd.removeEventListener("pointerup", up);
      hd.removeEventListener("pointercancel", up);
    };
    hd.addEventListener("pointermove", mv);
    hd.addEventListener("pointerup", up);
    hd.addEventListener("pointercancel", up);
  });
});
window.addEventListener("resize", () => { if (edCrop && !$("edit-card").classList.contains("hidden")) place(); });
$("btn-ed-done").addEventListener("click", () => {
  edCrop.url = cropUrl(edCrop);
  openCard($("scan-modal-card"));
  renderCrops();
});

$("btn-scan-save").addEventListener("click", async () => {
  const btn = $("btn-scan-save");
  btn.disabled = true;
  try { await saveCrops(); } catch (err) { $("scan-error").textContent = err.message; renderCrops(); }
  btn.disabled = false;
});

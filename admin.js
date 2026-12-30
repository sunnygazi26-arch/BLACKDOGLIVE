import { initializeApp } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-app.js";
import {
  getAuth, signInWithEmailAndPassword, onAuthStateChanged, signOut
} from "https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js";
import {
  getDatabase, ref, set, get, update, remove, onValue
} from "https://www.gstatic.com/firebasejs/10.12.2/firebase-database.js";
import { firebaseConfig, ICE_SERVERS, QUALITY, BUILD_STAMP } from "./config.js";

const app = initializeApp(firebaseConfig);
const db = getDatabase(app);
const auth = getAuth(app);
const R = (path) => ref(db, `live/${path}`);

const $ = (id) => document.getElementById(id);
const loginScreen = $("loginScreen");
const dashboard = $("dashboard");
const emailInput = $("emailInput");
const passInput = $("passInput");
const loginBtn = $("loginBtn");
const loginError = $("loginError");
const authPill = $("authPill");
const signOutBtn = $("signOutBtn");
const titleInput = $("titleInput");
const qualitySel = $("qualitySel");
const startBtn = $("startBtn");
const stopBtn = $("stopBtn");
const screenBtn = $("screenBtn");
const camBtn = $("camBtn");
const preview = $("preview");
const previewWrap = $("previewWrap");
const viewerList = $("viewerList");
const viewerCount = $("viewerCount");
const toastEl = $("toast");
$("stamp").textContent = BUILD_STAMP;

/* ---------------- state ---------------- */
let localStream = null;
let screenTrack = null;
let liveOn = false;
const pcs = new Map();        // viewerId -> { pc, videoSender, audioSender, unsubs: [] }
const voicePcs = new Map();   // viewerId -> { pc, sdp, audioEl }
let viewersCache = {};
let mutesCache = {};

/* ---------------- helpers ---------------- */
function waitIce(conn, timeout = 3000) {
  return new Promise((resolve) => {
    if (conn.iceGatheringState === "complete") return resolve();
    let done = false;
    const finish = () => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      conn.removeEventListener("icegatheringstatechange", check);
      resolve();
    };
    const check = () => { if (conn.iceGatheringState === "complete") finish(); };
    const timer = setTimeout(finish, timeout);
    conn.addEventListener("icegatheringstatechange", check);
  });
}

let toastTimer = null;
function toast(msg) {
  toastEl.textContent = msg;
  toastEl.classList.add("show");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toastEl.classList.remove("show"), 2600);
}

function escapeHtml(s) {
  return String(s).replace(/[&<>"']/g, (c) => (
    { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]
  ));
}

async function applyBitrate(sender, bps) {
  try {
    const params = sender.getParameters();
    if (!params.encodings || !params.encodings.length) params.encodings = [{}];
    params.encodings[0].maxBitrate = bps;
    params.degradationPreference = "maintain-resolution";
    await sender.setParameters(params);
  } catch (err) {
    console.warn("bitrate not applied", err);
  }
}

/* ---------------- auth ---------------- */
loginBtn.addEventListener("click", async () => {
  loginError.textContent = "";
  const email = emailInput.value.trim();
  const pass = passInput.value;
  if (!email || !pass) { loginError.textContent = "Email and password required."; return; }
  loginBtn.disabled = true;
  try {
    await signInWithEmailAndPassword(auth, email, pass);
  } catch (err) {
    loginError.textContent = "Sign in failed: " + (err.code || err.message);
  } finally {
    loginBtn.disabled = false;
  }
});

passInput.addEventListener("keydown", (e) => { if (e.key === "Enter") loginBtn.click(); });

signOutBtn.addEventListener("click", async () => {
  if (liveOn) await stopLive();
  await signOut(auth);
});

onAuthStateChanged(auth, (user) => {
  if (user) {
    loginScreen.classList.add("hidden");
    dashboard.classList.remove("hidden");
    authPill.textContent = user.email || "Admin";
    authPill.className = "pill pill-live";
    signOutBtn.classList.remove("hidden");
  } else {
    loginScreen.classList.remove("hidden");
    dashboard.classList.add("hidden");
    authPill.textContent = "Not signed in";
    authPill.className = "pill";
    signOutBtn.classList.add("hidden");
  }
});

/* ---------------- go live ---------------- */
startBtn.addEventListener("click", startLive);
stopBtn.addEventListener("click", stopLive);
screenBtn.addEventListener("click", startScreen);
camBtn.addEventListener("click", stopScreen);

async function startLive() {
  if (liveOn) return;
  const qKey = qualitySel.value;
  const q = QUALITY[qKey] || QUALITY["1080p"];
  try {
    localStream = await navigator.mediaDevices.getUserMedia({
      video: {
        width: { ideal: q.width },
        height: { ideal: q.height },
        frameRate: { ideal: q.fps }
      },
      audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true }
    });
  } catch (err) {
    toast("Camera / mic permission needed: " + (err.name || err.message));
    return;
  }

  preview.srcObject = localStream;
  previewWrap.classList.add("live");
  preview.play().catch(() => {});

  await set(R("state"), {
    active: true,
    hostId: auth.currentUser ? auth.currentUser.uid : null,
    title: (titleInput.value || "").trim().slice(0, 80) || "Live Stream",
    quality: qKey,
    startedAt: Date.now()
  });

  liveOn = true;
  startBtn.classList.add("hidden");
  stopBtn.classList.remove("hidden");
  watchViewers();
  toast("You are LIVE");
}

async function stopLive() {
  if (!liveOn && !localStream) return;
  liveOn = false;

  for (const vid of [...pcs.keys()]) closePeer(vid);
  for (const vid of [...voicePcs.keys()]) closeVoice(vid);

  if (screenTrack) { try { screenTrack.stop(); } catch (e) {} screenTrack = null; }
  if (localStream) {
    localStream.getTracks().forEach((t) => t.stop());
    localStream = null;
  }
  preview.srcObject = null;
  previewWrap.classList.remove("live");

  try {
    await update(R("state"), { active: false, endedAt: Date.now() });
    for (const vid of Object.keys(viewersCache)) {
      await remove(R(`viewers/${vid}`)).catch(() => {});
      await remove(R(`mute/${vid}`)).catch(() => {});
      await remove(R(`signals/${vid}`)).catch(() => {});
    }
  } catch (err) { console.warn(err); }

  startBtn.classList.remove("hidden");
  stopBtn.classList.add("hidden");
  toast("Live ended");
}

/* ---------------- screen share ---------------- */
async function startScreen() {
  if (!liveOn) { toast("Go live first"); return; }
  try {
    const s = await navigator.mediaDevices.getDisplayMedia({ video: { frameRate: 30 }, audio: false });
    screenTrack = s.getVideoTracks()[0];
    if ("contentHint" in screenTrack) screenTrack.contentHint = "motion";
    for (const entry of pcs.values()) {
      if (entry.videoSender) await entry.videoSender.replaceTrack(screenTrack);
    }
    preview.srcObject = new MediaStream([screenTrack, ...localStream.getAudioTracks()]);
    preview.play().catch(() => {});
    screenTrack.onended = () => stopScreen();
    toast("Screen share started");
  } catch (err) {
    console.warn("screen share cancelled", err);
  }
}

async function stopScreen() {
  if (!screenTrack) return;
  try { screenTrack.stop(); } catch (e) {}
  screenTrack = null;
  const camTrack = localStream ? localStream.getVideoTracks()[0] : null;
  for (const entry of pcs.values()) {
    if (entry.videoSender && camTrack) await entry.videoSender.replaceTrack(camTrack);
  }
  if (localStream) {
    preview.srcObject = localStream;
    preview.play().catch(() => {});
  }
  toast("Back to camera");
}

/* ---------------- viewers ---------------- */
let viewersUnsub = null;

function watchViewers() {
  if (viewersUnsub) return;
  viewersUnsub = onValue(R("viewers"), (snap) => {
    viewersCache = snap.val() || {};
    for (const vid of [...pcs.keys()]) {
      if (!viewersCache[vid]) closePeer(vid);
    }
    for (const vid of Object.keys(viewersCache)) {
      if (!pcs.has(vid)) connectViewer(vid);
    }
    renderViewers();
  });
  onValue(R("mute"), (snap) => {
    mutesCache = snap.val() || {};
    for (const vid of Object.keys(mutesCache)) {
      if (mutesCache[vid] !== false) closeVoice(vid);
    }
    renderViewers();
  });
}

async function connectViewer(vid) {
  if (!localStream) return;
  const pconn = new RTCPeerConnection({ iceServers: ICE_SERVERS });
  const entry = { pc: pconn, videoSender: null, audioSender: null, unsubs: [] };
  pcs.set(vid, entry);

  const vt = localStream.getVideoTracks()[0];
  const at = localStream.getAudioTracks()[0];
  if (vt) entry.videoSender = pconn.addTrack(vt, localStream);
  if (at) entry.audioSender = pconn.addTrack(at, localStream);

  pconn.onconnectionstatechange = () => renderViewers();

  entry.unsubs.push(onValue(R(`signals/${vid}/answer`), async (snap) => {
    const a = snap.val();
    if (a && pconn.signalingState === "have-local-offer") {
      try { await pconn.setRemoteDescription(new RTCSessionDescription(a)); }
      catch (err) { console.warn("answer", err); }
    }
  }));

  entry.unsubs.push(onValue(R(`signals/${vid}/voiceOffer`), (snap) => {
    handleVoiceOffer(vid, snap.val());
  }));

  try {
    const offer = await pconn.createOffer();
    await pconn.setLocalDescription(offer);
    await waitIce(pconn);
    await set(R(`signals/${vid}/offer`), {
      type: pconn.localDescription.type,
      sdp: pconn.localDescription.sdp
    });
    const q = QUALITY[qualitySel.value] || QUALITY["1080p"];
    if (entry.videoSender) applyBitrate(entry.videoSender, q.bitrate);
    if (entry.audioSender) applyBitrate(entry.audioSender, 128000);
  } catch (err) {
    console.error("offer to viewer failed", err);
  }
  renderViewers();
}

function closePeer(vid) {
  const entry = pcs.get(vid);
  if (!entry) return;
  entry.unsubs.forEach((u) => { try { u(); } catch (e) {} });
  try { entry.pc.close(); } catch (e) {}
  pcs.delete(vid);
  closeVoice(vid);
  remove(R(`signals/${vid}`)).catch(() => {});
}

/* ---------------- viewer voice (viewer -> host) ---------------- */
async function handleVoiceOffer(vid, offer) {
  if (!offer || !offer.sdp) { closeVoice(vid); return; }
  // Only let a viewer talk when the admin has explicitly unmuted them.
  const muteSnap = await get(R(`mute/${vid}`));
  if (muteSnap.val() !== false) { closeVoice(vid); return; }
  const cur = voicePcs.get(vid);
  if (cur && cur.sdp === offer.sdp) return;
  if (cur) closeVoice(vid);

  const vpc = new RTCPeerConnection({ iceServers: ICE_SERVERS });
  const audioEl = document.createElement("audio");
  audioEl.autoplay = true;
  audioEl.style.display = "none";
  document.body.appendChild(audioEl);

  const rec = { pc: vpc, sdp: offer.sdp, audioEl };
  voicePcs.set(vid, rec);

  vpc.ontrack = (e) => {
    audioEl.srcObject = (e.streams && e.streams[0]) || new MediaStream([e.track]);
    audioEl.play().catch(() => {});
  };

  try {
    await vpc.setRemoteDescription(new RTCSessionDescription(offer));
    const ans = await vpc.createAnswer();
    await vpc.setLocalDescription(ans);
    await waitIce(vpc);
    await set(R(`signals/${vid}/voiceAnswer`), {
      type: vpc.localDescription.type,
      sdp: vpc.localDescription.sdp
    });
  } catch (err) {
    console.error("voice answer failed", err);
    closeVoice(vid);
  }
}

function closeVoice(vid) {
  const rec = voicePcs.get(vid);
  if (!rec) return;
  try { rec.pc.close(); } catch (e) {}
  if (rec.audioEl && rec.audioEl.parentNode) rec.audioEl.parentNode.removeChild(rec.audioEl);
  voicePcs.delete(vid);
}

/* ---------------- viewer list UI ---------------- */
function renderViewers() {
  const ids = Object.keys(viewersCache);
  viewerCount.textContent = String(ids.length);
  if (!ids.length) {
    viewerList.innerHTML = '<div class="empty">No viewers yet.</div>';
    return;
  }
  viewerList.innerHTML = "";
  ids.forEach((vid) => {
    const v = viewersCache[vid] || {};
    const entry = pcs.get(vid);
    const muted = mutesCache[vid] !== false;
    const state = entry && entry.pc ? entry.pc.connectionState : "connecting";
    const name = v.name || "Guest";

    const row = document.createElement("div");
    row.className = "viewer-row";
    row.innerHTML =
      '<div class="v-avatar">' + escapeHtml(name.charAt(0).toUpperCase()) + "</div>" +
      '<div class="v-info">' +
        '<div class="v-name">' + escapeHtml(name) + "</div>" +
        '<div class="v-state ' + escapeHtml(state) + '">' + escapeHtml(state) + "</div>" +
      "</div>" +
      '<button class="btn ' + (muted ? "btn-mic-on" : "btn-mic-off") + '">' +
        (muted ? "Allow mic" : "Mute") +
      "</button>";

    row.querySelector("button").addEventListener("click", () => {
      set(R(`mute/${vid}`), muted ? false : true);
    });
    viewerList.appendChild(row);
  });
}

window.addEventListener("beforeunload", () => {
  if (liveOn) {
    try { update(R("state"), { active: false, endedAt: Date.now() }); } catch (e) {}
  }
});

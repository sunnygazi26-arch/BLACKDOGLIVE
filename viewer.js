import { initializeApp } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-app.js";
import {
  getDatabase, ref, set, onValue, onDisconnect
} from "https://www.gstatic.com/firebasejs/10.12.2/firebase-database.js";
import { firebaseConfig, ICE_SERVERS, BUILD_STAMP } from "./config.js";

const app = initializeApp(firebaseConfig);
const db = getDatabase(app);
const R = (path) => ref(db, `live/${path}`);

const $ = (id) => document.getElementById(id);
const video = $("remoteVideo");
const overlay = $("overlay");
const overlayDot = $("overlayDot");
const overlayTitle = $("overlayTitle");
const overlayText = $("overlayText");
const nameInput = $("nameInput");
const joinBtn = $("joinBtn");
const statusPill = $("statusPill");
const viewerPill = $("viewerPill");
const liveBadge = $("liveBadge");
const titleBar = $("titleBar");
const micBadge = $("micBadge");
const toastEl = $("toast");
$("stamp").textContent = BUILD_STAMP;

/* ---------------- state ---------------- */
const viewerId = "v_" + Math.random().toString(36).slice(2, 10) + Date.now().toString(36);
let joined = false;
let pc = null;
let lastOfferSdp = null;
let voicePc = null;
let micStream = null;
let voiceBusy = false;
let liveTitle = "";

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

/* ---------------- overlay ---------------- */
function showOverlay(title, text, dotState, showJoin) {
  overlayTitle.textContent = title;
  overlayText.textContent = text;
  overlayDot.className = "overlay-dot" + (dotState === "live" ? "" : " offline");
  overlay.classList.remove("hidden");
  nameInput.classList.toggle("hidden", !showJoin);
  joinBtn.classList.toggle("hidden", !showJoin);
}

function hideOverlay() {
  overlay.classList.add("hidden");
}

/* ---------------- live state ---------------- */
onValue(R("state"), (snap) => {
  const st = snap.val();
  if (st && st.active) {
    liveTitle = st.title || "Live Stream";
    statusPill.textContent = "LIVE";
    statusPill.className = "pill pill-live";
    liveBadge.classList.add("show");
    titleBar.textContent = liveTitle;
    titleBar.classList.add("show");
    if (!joined) {
      showOverlay("LIVE NOW", liveTitle, "live", true);
    }
  } else {
    statusPill.textContent = "OFFLINE";
    statusPill.className = "pill";
    liveBadge.classList.remove("show");
    titleBar.classList.remove("show");
    if (joined) leaveLive();
    showOverlay("No live stream right now", "The stream starts automatically when the admin goes live.", "offline", false);
  }
});

onValue(R("viewers"), (snap) => {
  const n = Object.keys(snap.val() || {}).length;
  viewerPill.textContent = n + (n === 1 ? " watching" : " watching");
});

/* ---------------- join / leave ---------------- */
joinBtn.addEventListener("click", joinLive);

async function joinLive() {
  if (joined) return;
  joined = true;
  hideOverlay();
  const name = (nameInput.value || "").trim().slice(0, 24) || "Guest";
  try {
    await set(R(`viewers/${viewerId}`), { name, joinedAt: Date.now() });
    onDisconnect(R(`viewers/${viewerId}`)).remove();
    await set(R(`mute/${viewerId}`), true);
  } catch (err) {
    console.error("join failed", err);
    toast("Could not join. Check your connection.");
  }
}

function leaveLive() {
  joined = false;
  stopVoice();
  if (pc) { try { pc.close(); } catch (e) {} pc = null; }
  lastOfferSdp = null;
  video.srcObject = null;
}

/* ---------------- main peer connection (host -> viewer) ---------------- */
onValue(R(`signals/${viewerId}/offer`), (snap) => {
  const offer = snap.val();
  if (offer && offer.sdp) handleOffer(offer);
});

async function handleOffer(offer) {
  if (!joined) return;
  if (offer.sdp === lastOfferSdp) return;
  lastOfferSdp = offer.sdp;
  try {
    if (pc) { try { pc.close(); } catch (e) {} }
    pc = new RTCPeerConnection({ iceServers: ICE_SERVERS });

    pc.ontrack = (e) => {
      const st = e.streams && e.streams[0];
      if (!st) return;
      if (video.srcObject !== st) video.srcObject = st;
      video.play().catch(() => {
        // Browser blocked autoplay with sound — start muted, ask for a tap.
        video.muted = true;
        video.play().catch(() => {});
        toast("Tap the video to turn the sound on");
      });
    };
    pc.onconnectionstatechange = () => {
      if (!pc) return;
      const s = pc.connectionState;
      if (s === "failed") toast("Connection failed — reloading…");
    };

    await pc.setRemoteDescription(new RTCSessionDescription(offer));
    const answer = await pc.createAnswer();
    await pc.setLocalDescription(answer);
    await waitIce(pc);
    await set(R(`signals/${viewerId}/answer`), {
      type: pc.localDescription.type,
      sdp: pc.localDescription.sdp
    });
  } catch (err) {
    console.error("offer handling failed", err);
    lastOfferSdp = null;
  }
}

/* ---------------- mic (admin-controlled) ---------------- */
onValue(R(`mute/${viewerId}`), (snap) => {
  const muted = snap.val() !== false;
  micBadge.classList.toggle("show", !muted && joined);
  if (!joined) return;
  if (muted) stopVoice();
  else startVoice();
});

async function startVoice() {
  if (voiceBusy || voicePc) return;
  voiceBusy = true;
  try {
    micStream = await navigator.mediaDevices.getUserMedia({
      audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true }
    });
    voicePc = new RTCPeerConnection({ iceServers: ICE_SERVERS });
    voicePc.addTrack(micStream.getAudioTracks()[0], micStream);

    const offer = await voicePc.createOffer();
    await voicePc.setLocalDescription(offer);
    await waitIce(voicePc);
    await set(R(`signals/${viewerId}/voiceOffer`), {
      type: voicePc.localDescription.type,
      sdp: voicePc.localDescription.sdp
    });

    onValue(R(`signals/${viewerId}/voiceAnswer`), async (s) => {
      const a = s.val();
      if (a && voicePc && voicePc.signalingState === "have-local-offer") {
        try { await voicePc.setRemoteDescription(new RTCSessionDescription(a)); }
        catch (err) { console.warn(err); }
      }
    });
    toast("You are live on the mic");
  } catch (err) {
    console.error("mic failed", err);
    toast("Allow microphone access to speak");
    stopVoice();
  } finally {
    voiceBusy = false;
  }
}

function stopVoice() {
  if (voicePc) { try { voicePc.close(); } catch (e) {} voicePc = null; }
  if (micStream) {
    micStream.getTracks().forEach((t) => t.stop());
    micStream = null;
  }
  micBadge.classList.remove("show");
}

video.addEventListener("click", () => {
  video.muted = false;
  video.play().catch(() => {});
});

window.addEventListener("beforeunload", () => {
  stopVoice();
  if (pc) { try { pc.close(); } catch (e) {} }
});

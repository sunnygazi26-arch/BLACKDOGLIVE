// ---------------------------------------------------------------
// ARSHOOTER LIVE — shared configuration
// ---------------------------------------------------------------
// This is a Firebase *web* config. Web API keys are public by design:
// they only identify the project. Real protection comes from the
// Realtime Database rules in database.rules.json (admin-only writes).
// ---------------------------------------------------------------

export const firebaseConfig = {
  apiKey: "AIzaSyBY2WujKS4lU55-hY2vmAk34TD8Dxo3Cm4",
  authDomain: "arshooter-80ced.firebaseapp.com",
  databaseURL: "https://arshooter-80ced-default-rtdb.firebaseio.com",
  projectId: "arshooter-80ced",
  storageBucket: "arshooter-80ced.firebasestorage.app",
  messagingSenderId: "659178108663",
  appId: "1:659178108663:web:aa36301fb25f7404d6c5f2"
};

// STUN is enough for most home Wi-Fi. For viewers on mobile data or
// strict NATs you MUST add a TURN server, otherwise those viewers
// will not connect. Free option: https://www.metered.ca/tools/openrelay/
export const ICE_SERVERS = [
  { urls: "stun:stun.l.google.com:19302" },
  { urls: "stun:stun1.l.google.com:19302" }
  // ,{ urls: "turn:YOUR_TURN_HOST:3478", username: "USER", credential: "PASS" }
];

// "VIP quality" presets. bitrate is in bits per second.
export const QUALITY = {
  "1080p": { width: 1920, height: 1080, fps: 30, bitrate: 6000000, label: "VIP 1080p" },
  "720p":  { width: 1280, height: 720,  fps: 30, bitrate: 3500000, label: "HD 720p" },
  "480p":  { width: 854,  height: 480,  fps: 30, bitrate: 1500000, label: "SD 480p" }
};

export const BUILD_STAMP = "v1.0 · 2026-12-30";

# ARSHOOTER LIVE — Firebase Live Streaming System

একজন এডমিন লাইভ করবে (ক্যামেরা + ভয়েস + স্ক্রিন শেয়ার), আর সবাই অ্যাকাউন্ট ছাড়াই
`index.html` খুলে লাইভ দেখবে ও শুনবে। সব ভিউয়ার ডিফল্টে মিউট থাকে; এডমিন চাইলে
কাউকে "Allow mic" দিয়ে কথা বলার অনুমতি দিতে পারবে।

---

## ফাইলগুলো

| ফাইল | কাজ |
|---|---|
| `index.html` | ভিউয়ার পেজ — সবাই এখানে আসে, কোনো লগইন লাগে না |
| `admin.html` | এডমিন পেজ — লগইন, Go Live, স্ক্রিন শেয়ার, ভিউয়ার মিউট কন্ট্রোল |
| `viewer.js` / `admin.js` | WebRTC + Firebase Realtime Database সিগন্যালিং |
| `config.js` | আপনার Firebase কনফিগ, TURN সার্ভার, কোয়ালিটি প্রিসেট |
| `styles.css` | ডিজাইন |
| `database.rules.json` | Realtime Database সিকিউরিটি রুল |

---

## সেটআপ (একবারই, ৫ মিনিট)

### ১. Firebase Console
1. https://console.firebase.google.com → প্রজেক্ট **arshooter-80ced** খুলুন।
2. **Build → Authentication → Sign-in method → Email/Password → Enable**।
3. **Users → Add user** → এডমিনের ইমেইল ও পাসওয়ার্ড দিন।
   এটাই একমাত্র অ্যাকাউন্ট — এটা দিয়ে `admin.html`-এ লগইন হবে।
   (ভিউয়ারদের কোনো অ্যাকাউন্ট লাগবে না।)
4. **Build → Realtime Database → Create Database** → লোকেশন দিন → **Start in locked mode**।
5. Realtime Database → **Rules** ট্যাব → `database.rules.json`-এর পুরো কনটেন্ট পেস্ট করে **Publish**।

### ২. হোস্টিং
এই ফোল্ডারের সব ফাইল যেকোনো স্ট্যাটিক হোস্টে দিন — Firebase Hosting, Netlify, Vercel, GitHub Pages।
Firebase Hosting হলে:

```bash
firebase init hosting        # public directory: এই ফোল্ডার
firebase deploy --only hosting
```

> **জরুরি:** HTTPS লাগবে (ক্যামেরা/মাইক শুধু HTTPS বা localhost-এ চলে)।

### ৩. চালান
- এডমিন: `https://your-site/admin.html` → লগইন → টাইটেল ও কোয়ালিটি বেছে **Go Live**।
- সবাই: `https://your-site/` → **LIVE NOW** দেখালে **Join Live** চাপবে।
  লাইভ শুরু হলেই সবাই নিজে থেকে "Join Live" দেখতে পাবে।

---

## TURN সার্ভার (মোবাইল ডাটায় ভিউয়ারদের জন্য জরুরি)

`config.js`-এ শুধু Google STUN দেওয়া আছে। এটা ঘরের ওয়াইফাইতে ভালো কাজ করে, কিন্তু
মোবাইল ডাটা বা কড়া NAT-এর নেটওয়ার্কে ভিউয়ার কানেক্ট নাও হতে পারে। তখন `config.js`-এ
একটা TURN সার্ভার যোগ করুন:

```js
{ urls: "turn:YOUR_HOST:3478", username: "USER", credential: "PASS" }
```

ফ্রি TURN: https://www.metered.ca/tools/openrelay/

---

## কীভাবে কাজ করে

- Firebase Realtime Database শুধু **সিগন্যালিং** (offer / answer / presence / mute) করে।
  ভিডিও-অডিও সরাসরি WebRTC peer-to-peer যায় — Firebase দিয়ে ভিডিও ট্রান্সফার হয় না।
- এডমিন `live/state` লিখতে পারে শুধু লগইন করা অ্যাকাউন্ট (rules-এ `auth != null`)।
- প্রতিটা ভিউয়ারের জন্য এডমিন আলাদা RTCPeerConnection বানায়।
- ভিউয়ার → এডমিন অডিওর জন্য আলাদা "voice" কানেকশন, যা এডমিন "Allow mic" দিলে তৈরি হয়।
- স্ক্রিন শেয়ারে ক্যামেরা ট্র্যাকটা `replaceTrack()` দিয়ে বদলে দেওয়া হয় — রিকানেক্ট লাগে না।

---

## সীমাবদ্ধতা (জেনে রাখুন)

- এটি **mesh** মডেল — এডমিনের আপলোড ব্যান্ডউইথ ভিউয়ার সংখ্যার সাথে ভাগ হয়।
  1080p (6 Mbps)-এ ~৫–১০ জন ভিউয়ার আরামসে চলে; বেশি লাগলে 720p নিন বা
  Cloudflare Stream / Mux-এর মতো SFU ব্যবহার করতে হবে।
- ভিউয়ার সংখ্যা বেশি হলে (৫০+) mesh চলবে না — তখন SFU দরকার।
- ওয়েবক্যামের ক্যামেরা/মাইক শুধু HTTPS-এ কাজ করে।
- `apiKey` পাবলিক — এটা লুকানোর জিনিস না। আসল সুরক্ষা rules-এ।

---

## পরীক্ষা করার ধাপ

1. `admin.html` খুলুন, লগইন করুন, **Go Live** চাপুন → প্রিভিউতে ক্যামেরা দেখা যাবে।
2. অন্য ব্রাউজার/ফোনে `index.html` খুলুন → **Join Live** চাপুন → ভিডিও + সাউন্ড আসবে।
3. এডমিন প্যানেলের **Viewers** লিস্টে ভিউয়ার দেখাবে; **Allow mic** চাপলে ভিউয়ারের
   মাইক চালু হবে এবং এডমিনের কাছে শোনা যাবে।
4. **Share Screen** চাপলে সব ভিউয়ারের কাছে স্ক্রিন দেখা যাবে; **Back to Camera** দিয়ে ফেরত।
5. **End Live** → ভিউয়ার পেজে "No live stream right now" দেখাবে।

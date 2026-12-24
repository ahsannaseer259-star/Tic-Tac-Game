# TIC TAC TOE ARENA — Real-Time Multiplayer Setup & Deployment Guide

A production-ready, mobile-first React + Vite + Firebase Realtime Database Tic-Tac-Toe app with unique shareable links (`/game/ROOMID`), WhatsApp sharing, anonymous authentication, atomic turn validation, presence/disconnect handling, rematch flow, random matchmaking, confetti, Web Audio sound effects, match history, and leaderboard.

---

## 1. Create & Configure Firebase

1. Go to [Firebase Console](https://console.firebase.google.com/) and create a new project.
2. **Enable Anonymous Authentication:**
   - Open **Build → Authentication → Get Started**.
   - Under **Sign-in method**, enable **Anonymous** and save.
3. **Create Realtime Database:**
   - Open **Build → Realtime Database → Create Database**.
   - Choose a region close to your users (e.g., `europe-west1` or `us-central1`) and start in **locked mode**.
4. **Deploy Security Rules:**
   - Copy the contents of `database.rules.json` into **Realtime Database → Rules** and click **Publish** (or run `firebase deploy --only database`).
   - These rules prevent unauthorized writes, keep player slots locked after joining, and block a third player from modifying the board.
5. **Register a Web App:**
   - Go to **Project Settings → General → Your apps → Web (`</>`)**.
   - Copy the config values into a new `.env` file based on `.env.example`.

---

## 2. Run Locally

```bash
npm install
cp .env.example .env
# Edit .env with your Firebase project values
npm run dev
```

To test on two phones on the same Wi-Fi, open the `Network:` URL printed by Vite (e.g., `http://192.168.1.x:5173`).

---

## 3. Deploy Online (Public HTTPS URL)

### Option A: Vercel (Fastest)
1. Push this folder to a GitHub repository.
2. Import the repo at [vercel.com/new](https://vercel.com/new).
3. Add all 7 `VITE_FIREBASE_*` variables from `.env` in **Project Settings → Environment Variables**.
4. Click **Deploy**. `vercel.json` is already configured so direct `/game/ROOMID` invite links resolve cleanly.

### Option B: Firebase Hosting
```bash
npm install -g firebase-tools
firebase login
firebase init hosting   # Select existing project, public directory: dist, SPA rewrite: Yes
npm run build
firebase deploy
```
`firebase.json` already configures Hosting SPA rewrites and `database.rules.json`.

---

## 4. Abandoned Room Cleanup (Optional Cloud Function)

Rooms automatically store an `expiresAt` timestamp (24 hours after the last move) and are rejected client-side if expired. To delete stale rooms automatically on the server, add this scheduled Firebase Cloud Function:

```js
const { onSchedule } = require('firebase-functions/v2/scheduler');
const admin = require('firebase-admin');
admin.initializeApp();

exports.cleanupExpiredRooms = onSchedule('every 6 hours', async () => {
  const db = admin.database();
  const now = Date.now();
  const snap = await db.ref('rooms').orderByChild('updatedAt').endAt(now - 24 * 60 * 60 * 1000).get();
  const updates = {};
  snap.forEach((child) => { updates[child.key] = null; });
  if (Object.keys(updates).length) {
    await db.ref('rooms').update(updates);
  }
});
```

---

## 5. Two-Phone Testing Checklist

- [ ] Open your deployed HTTPS URL on **Mobile 1**.
- [ ] Enter a nickname, pick an avatar, tap **Create New Game**.
- [ ] Tap **WhatsApp Share** (or **Copy Link**) and send the URL to **Mobile 2**.
- [ ] Open the link on **Mobile 2** — confirm it lands directly on the invite screen, enter a nickname, tap **Join Game Now**.
- [ ] Confirm **Mobile 1** shows **Player O** joined immediately and turns switch in real time.
- [ ] Refresh **Mobile 2** mid-game — confirm the board and role persist.
- [ ] Open the same link on a **3rd browser/device** — confirm it enters **Spectator** mode and cannot tap cells.
- [ ] Finish a game (win and draw), confirm confetti/sound/score update, and test **Rematch**.

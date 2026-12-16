# FixNow — Full-Stack Host + Real-Time GitHub-to-APK Guide

## How Real-Time Updates Work in the APK
1. Your **Full-Stack Host** (Render, Google Cloud Run, Railway, or Fly.io) is connected to your GitHub `main` branch (`npm install && npm run build`, start command `npm start`).
2. Every time you push code to GitHub, the host automatically rebuilds and restarts `server.ts` (serving both the React frontend and `/api/*` C++ DSA / Maps / Tracking / Notification routes, with `no-store` headers on `index.html`).
3. Your installed **FixNow Android APK** loads that live HTTPS server URL via Capacitor (`CAPACITOR_SERVER_URL`), so every GitHub push appears inside the APK on your phone automatically without rebuilding or reinstalling the APK.

---

## Step 1 — Push This App to GitHub
Use the **GitHub** panel in AI Studio (or `git push origin main`) to sync this repository to your GitHub account.

---

## Step 2 — Connect a Full-Stack Host to GitHub (Option A)
All host configuration files are already included in this repository:

- **Render** (`render.yaml` included):
  1. In Render, click **New → Blueprint** (or **Web Service**) and select your GitHub repo.
  2. Render reads `render.yaml` (`npm install && npm run build`, `npm start`, `/api/health`) and turns on **Auto-Deploy** on every GitHub push.
  3. No Firebase keys are needed; you can optionally add `GEMINI_API_KEY` later in Render's **Environment** tab if you want AI area insights enabled.
- **Google Cloud Run** (`Dockerfile` included):
  1. In Cloud Run, click **Create Service → Continuously deploy from a repository (GitHub)** and choose **Dockerfile**.
  2. Set container port to `3000` and add your environment variables.
- **Railway** (`railway.json` + `.nvmrc` included):
  1. Click **New Project → Deploy from GitHub repo**.
  2. Railway auto-uses `npm install && npm run build` and `npm start` on Node 22.
- **Fly.io** (`fly.toml` + `Dockerfile` included):
  1. Run `fly launch --no-deploy` once, set secrets (`fly secrets set GEMINI_API_KEY=...`), and deploy with `fly deploy` (or attach GitHub Actions).

Once deployed, copy your live HTTPS URL (for example, `https://fixnow-smart-home-repairs.onrender.com`).

---

## Step 3 — Generate the APK in GitHub Actions (No Local Android Studio Needed)
1. In your GitHub repo, go to **Settings → Secrets and variables → Actions → Variables** and add:
   - `FIXNOW_LIVE_URL` = your live HTTPS URL from Step 2.
2. Open the **Actions** tab in GitHub → **Build FixNow Android APK** → **Run workflow**.
3. Wait ~3–4 minutes, open the finished workflow run, and download **FixNow-Android-APK** (`app-debug.apk`).
4. Install `app-debug.apk` on your Android phone (enable *Install unknown apps* if prompted).

From now on, whenever you push changes to GitHub:
- Your Full-Stack Host auto-deploys in ~1–2 minutes.
- Reopening (or refreshing) the FixNow APK on your phone loads the updated app in real time!

---

## Optional: Local Android Studio Build
If you prefer building locally:
```bash
npm install
npm run build
npm install --no-save @capacitor/core @capacitor/cli @capacitor/android
CAPACITOR_SERVER_URL=https://YOUR_LIVE_HOST_URL npx cap add android
node scripts/configure-capacitor-android.mjs
CAPACITOR_SERVER_URL=https://YOUR_LIVE_HOST_URL npx cap sync android
npx cap open android
```
Then choose **Build → Build Bundle(s) / APK(s) → Build APK(s)** in Android Studio.

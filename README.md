# LocalLeads AI 🚀

AI-powered local business lead generation tool for Indian cities — built with React + Vite, deployed on Vercel.

---

## 🖥️ Local Development

### 1. Install dependencies
```bash
npm install
```

### 2. Run locally
```bash
npm run dev
```
Open http://localhost:5173 in your browser.

---

## ☁️ Deploy to Vercel (Step-by-Step)

### Option A — Vercel CLI (Fastest)

**Step 1:** Install Vercel CLI globally
```bash
npm install -g vercel
```

**Step 2:** Login to Vercel
```bash
vercel login
```

**Step 3:** Deploy from the project folder
```bash
vercel
```
Follow the prompts:
- Set up and deploy? → **Y**
- Which scope? → Select your account
- Link to existing project? → **N**
- Project name? → `localleads-ai` (or any name)
- In which directory is your code? → `.` (press Enter)
- Want to override settings? → **N**

Your app will be live at `https://localleads-ai-xxxx.vercel.app` 🎉

For future deployments, just run:
```bash
vercel --prod
```

---

### Option B — GitHub + Vercel Dashboard (Recommended for ongoing use)

**Step 1:** Push this project to GitHub
```bash
git init
git add .
git commit -m "Initial commit"
git remote add origin https://github.com/YOUR_USERNAME/localleads-ai.git
git push -u origin main
```

**Step 2:** Go to [vercel.com](https://vercel.com) → Sign in

**Step 3:** Click **"Add New Project"** → **"Import Git Repository"**

**Step 4:** Select your `localleads-ai` repo

**Step 5:** Vercel auto-detects Vite. Click **"Deploy"**

Done! Every `git push` will auto-deploy your latest changes.

---

## ⚠️ Important: API Key Security

This app currently calls the Anthropic API directly from the browser. **This exposes your API key in production.**

### Secure setup (Recommended before going live):

1. Create a `/api/generate.js` serverless function in your project
2. Store your key as a Vercel Environment Variable:
   - Go to Vercel Dashboard → Project → Settings → Environment Variables
   - Add `ANTHROPIC_API_KEY` = your key
3. Route all `fetch("https://api.anthropic.com/...")` calls through `/api/generate` instead

For personal/demo use, you can use the app as-is — just don't share the deployed URL publicly with your API key baked in.

---

## 📁 Project Structure

```
localleads-ai/
├── index.html          ← HTML entry point
├── vite.config.js      ← Vite config
├── vercel.json         ← Vercel deployment config
├── package.json        ← Dependencies
└── src/
    ├── main.jsx        ← React root
    └── App.jsx         ← Main app (your localleads-ai.jsx)
```

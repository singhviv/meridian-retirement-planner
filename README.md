# Meridian Retirement Planner (Multi-Tenant Cloud & Self-Hostable Edition)

> **Live Public Demo (Local-First — Zero Sign-In):** https://singhviv.github.io/meridian-retirement-planner/

An interactive, privacy-first retirement planning web application with **2026 IRS federal & 50-state tax modeling**, **500-trial correlated Monte Carlo simulation**, **4 historical bear-market crash replays**, **6-policy Roth conversion optimization + Tax Funding Cash-Sourcing Playbook**, **Medicare IRMAA 2-year lookback**, **SECURE 2.0 RMDs & heir legacy valuation**, **live Choice Trade-Offs (Pros & Cons) popups**, and **5-layer Hover Help with live plan numbers**.

All financial math executes **100% client-side in your browser** with zero bank linking and starts with a completely fictitious sample household (**Alex & Maya**).

---

## Option 3: Quick Start (Local-First / Static Mode — Zero Backend)

Works out of the box with zero cloud setup. All plans auto-save to your browser's `localStorage` with one-click **Save / Load JSON** backup.

```bash
npm install
npm run dev
```

Or build a static bundle for **GitHub Pages, Cloudflare Pages, Netlify, or Vercel**:

```bash
npm run build   # outputs to dist/
```

Run the 10-suite financial engine verification test suite anytime:

```bash
node tests/verify_engine.mjs
```

---

## Option 2: Multi-Tenant Cloud Edition (Separate Private Vault Per Google User)

To host Meridian for friends, family, or the public with **Google Sign-In + multi-device cloud sync** where every signed-in user gets their own isolated Firestore vault:

1. **Create a new Firebase / Google Cloud project** (completely separate from any personal prototype).
2. Enable **Authentication → Sign-in method → Google** and **Cloud Firestore**.
3. Deploy the included strict per-UID security rules (`firestore.rules`):
   - Every `retirementPlans` and `userSettings` document enforces `ownerId == request.auth.uid`.
   - Zero cross-user reads, lists, or writes are allowed.
4. Copy `.env.example` to `.env` and fill in your Firebase Web App credentials (`VITE_FIREBASE_*`).
5. Deploy to Google Cloud Run:
   ```bash
   PROJECT_ID=your-gcp-project REGION=us-east1 ./deploy-cloudrun.sh
   ```
6. Add your deployed Cloud Run domain under **Firebase Console → Authentication → Settings → Authorized domains**.

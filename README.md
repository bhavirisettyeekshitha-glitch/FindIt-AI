# FindIt AI – The Lost & Found Detective

**Tagline:** *"Lost something? Let AI find it."*

FindIt AI is a responsive, privacy-first Lost and Found Management Web Application powered by **Firebase Email/Password Authentication**, **Cloud Firestore**, and a functional client-side multi-agent matching & verification workflow.

---

## 1. Project Files

- `index.html` – Application UI + Firebase JS CDN SDKs (`v13.4.0` Modular: `firebase-app`, `firebase-analytics`, `firebase-auth`, `firebase-firestore`) configured for project `findit-ai-d9c08`.
- `styles.css` – Navy Blue, White, and Soft Purple responsive design system.
- `app.js` – Firebase Auth & Firestore data layer (`FirebaseStore`), PII guardrails, role-based UI (`AppUI`), and three functional JavaScript agents (`MatchingAgent`, `VerificationAgent`, `NotificationRecoveryAgent`).
- `firestore.rules` – Role-based Firestore Security Rules separating `publicReports` from `privateReports` and `verifications`.
- `tests/verify.mjs` – Automated Node.js test suite verifying DOM/CSS integrity, Firebase configuration, zero `localStorage` usage, scoring/normalization, PII guardrails, and privacy isolation.

---

## 2. How to Run Locally

Because the app uses Firebase JS CDN ES modules (`<script type="module">`) and Firebase Authentication, serve the folder over HTTP/HTTPS (not `file://`):

```powershell
npx --yes serve .
```
Then open the printed `http://localhost:...` URL in your browser.

---

## 3. Firebase Console Setup Checklist (`findit-ai-d9c08`)

1. **Enable Email/Password Auth**:
   - Firebase Console → **Authentication** → **Sign-in method** → Enable **Email/Password**.
2. **Create Cloud Firestore Database**:
   - Firebase Console → **Firestore Database** → **Create database**.
3. **Publish Security Rules**:
   - Copy the contents of `firestore.rules` into **Firestore Database → Rules** and click **Publish**.
4. **Create an Administrator Account**:
   - Register an account normally inside the FindIt AI web app.
   - In **Firestore Database → `users/{your-uid}`**, update `role` from `"student"` to `"admin"`.
   - Refresh the app; the **Admin Dashboard** tab and **Seed Sample Reports to Firestore** button will appear.

---

## 4. Real Features vs. Honest Capability Boundaries

- **Real Authentication & Database**: Uses Firebase Email/Password Auth and real-time Cloud Firestore (`onSnapshot`) listeners across `users`, `publicReports`, `privateReports`, `matches`, `verifications`, `notifications`, and `agentLogs`. `localStorage` is not used.
- **Smart Matching (`MatchingAgent`)**: Transparent rule-based weighted scoring (Category 25%, Colour 20%, Brand 15%, Name/Description 15%, Location 15%, Date/Time 10%) with automatic normalization for missing fields.
- **Image Intelligence**: Uploaded photos are validated, compressed on `<canvas>`, and saved in Firestore. Gemini Vision is **not** connected in static frontend code (to avoid exposing secret API keys), so every match honestly displays `Image Analysis Unavailable`.
- **Notifications**: In-app only via Firestore `notifications` (SMS, WhatsApp, and email are not connected).

---

## 5. Testing

```powershell
node tests/verify.mjs
```

---

## 6. GitHub Export & Free Deployment

### GitHub Pages
```powershell
git init
git add .
git commit -m "FindIt AI with Firebase Auth and Cloud Firestore"
git branch -M main
git remote add origin https://github.com/<your-username>/findit-ai.git
git push -u origin main
```
Enable GitHub Pages in **Settings → Pages** (`main` branch, `/ (root)`). Note: add `<your-username>.github.io` under **Firebase Console → Authentication → Settings → Authorized domains**.

### Firebase Hosting
```powershell
npm install -g firebase-tools
firebase login
firebase init hosting
firebase deploy
```

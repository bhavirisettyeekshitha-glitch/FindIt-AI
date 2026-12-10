/**
 * Optional Free-Tier Firebase Configuration Template
 *
 * How to enable a real shared backend later:
 * 1. Create a free Firebase Spark plan project at https://console.firebase.google.com/
 * 2. Enable Authentication (Email/Password) and Cloud Firestore.
 * 3. Copy this file to `firebase-config.js` and paste your Firebase Web App config below.
 * 4. Deploy `firestore.rules` to enforce server-side role-based access control.
 *
 * NOTE: Never put Gemini API secret keys in this frontend file.
 * Gemini Vision calls must run on a backend/Cloud Function so API keys remain secret.
 */
window.FINDIT_FIREBASE_CONFIG = {
  apiKey: "YOUR_FIREBASE_WEB_API_KEY",
  authDomain: "your-project-id.firebaseapp.com",
  projectId: "your-project-id",
  storageBucket: "your-project-id.appspot.com",
  messagingSenderId: "YOUR_MESSAGING_SENDER_ID",
  appId: "YOUR_APP_ID"
};

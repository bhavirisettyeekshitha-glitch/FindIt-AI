import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import assert from 'node:assert/strict';

const rootDir = path.resolve(import.meta.dirname, '..');
const html = fs.readFileSync(path.join(rootDir, 'index.html'), 'utf8');
const css = fs.readFileSync(path.join(rootDir, 'styles.css'), 'utf8');
const js = fs.readFileSync(path.join(rootDir, 'app.js'), 'utf8');

// 1. Verify localStorage is completely removed from index.html & app.js
assert(!html.includes('localStorage'), 'index.html must not use localStorage');
assert(!js.includes('localStorage'), 'app.js must not use localStorage');
console.log('PASS: Zero localStorage usage confirmed in index.html and app.js.');

// 2. Verify Firebase CDN SDKs and config are present in index.html
assert(html.includes('https://www.gstatic.com/firebasejs/13.4.0/firebase-app.js'), 'Missing Firebase App CDN import');
assert(html.includes('https://www.gstatic.com/firebasejs/13.4.0/firebase-auth.js'), 'Missing Firebase Auth CDN import');
assert(html.includes('https://www.gstatic.com/firebasejs/13.4.0/firebase-firestore.js'), 'Missing Firebase Firestore CDN import');
assert(html.includes('https://www.gstatic.com/firebasejs/13.4.0/firebase-analytics.js'), 'Missing Firebase Analytics CDN import');
assert(html.includes('projectId: "findit-ai-d9c08"'), 'Missing projectId in Firebase config');
console.log('PASS: Firebase CDN SDK v13.4.0 and project config verified in index.html.');

// 3. Verify all DOM IDs referenced in app.js exist in index.html or dynamic modal templates
const allDeclaredIds = new Set([...(html + '\n' + js).matchAll(/\bid="([^"]+)"/g)].map((m) => m[1]));
const jsStaticIds = [...js.matchAll(/document\.getElementById\('([^']+)'\)/g)].map((m) => m[1]);
const missingIds = jsStaticIds.filter((id) => !allDeclaredIds.has(id));
assert.deepEqual(missingIds, [], `Missing element IDs: ${missingIds.join(', ')}`);
console.log(`PASS: All ${jsStaticIds.length} DOM IDs referenced in app.js are declared.`);

// 4. Verify navigation targets
const htmlOnlyIds = new Set([...html.matchAll(/\bid="([^"]+)"/g)].map((m) => m[1]));
const viewTargets = [...html.matchAll(/data-view(?:-[a-z]+)?="([^"]+)"/g)].map((m) => m[1]);
const missingViews = viewTargets.filter((v) => !htmlOnlyIds.has(`view-${v}`));
assert.deepEqual(missingViews, [], `Missing view sections: ${missingViews.join(', ')}`);
console.log(`PASS: All ${viewTargets.length} navigation targets map to valid view sections.`);

// 5. Verify CSS responsive breakpoints & theme tokens
assert(css.includes('@media (max-width: 1024px)'), 'Missing tablet media query');
assert(css.includes('@media (max-width: 768px)'), 'Missing mobile media query');
assert(css.includes('--navy-900') && css.includes('--purple-500'), 'Missing navy/purple theme variables');
console.log('PASS: Responsive CSS breakpoints and theme tokens verified.');

// 6. Load app.js in VM with mock Firebase SDK to test FirebaseStore + 3 Agents end-to-end
const collections = {
  users: new Map(),
  publicReports: new Map(),
  privateReports: new Map(),
  matches: new Map(),
  verifications: new Map(),
  notifications: new Map(),
  agentLogs: new Map()
};

const mockDb = { _collections: collections };
const mockAuth = { currentUser: null };

const firestoreApi = {
  collection: (_db, name) => ({ _type: 'collection', name }),
  doc: (_db, name, id) => ({ _type: 'doc', name, id }),
  query: (col, ...constraints) => ({ _type: 'query', col, constraints }),
  where: (field, op, value) => ({ field, op, value }),
  orderBy: () => ({}),
  getDoc: async (ref) => {
    const data = collections[ref.name].get(ref.id);
    return { exists: () => Boolean(data), data: () => data };
  },
  getDocs: async () => ({ docs: [] }),
  setDoc: async (ref, data) => {
    collections[ref.name].set(ref.id, structuredClone(data));
  },
  updateDoc: async (ref, updates) => {
    const cur = collections[ref.name].get(ref.id) || {};
    collections[ref.name].set(ref.id, { ...cur, ...structuredClone(updates) });
  },
  writeBatch: () => {
    const ops = [];
    return {
      set: (ref, data) => ops.push(() => firestoreApi.setDoc(ref, data)),
      update: (ref, updates) => ops.push(() => firestoreApi.updateDoc(ref, updates)),
      commit: async () => {
        for (const fn of ops) await fn();
      }
    };
  },
  onSnapshot: () => () => {}
};

const authApi = {
  createUserWithEmailAndPassword: async (_auth, email) => ({
    user: { uid: 'uid-' + email.split('@')[0], email, displayName: '' }
  }),
  signInWithEmailAndPassword: async (_auth, email) => ({
    user: { uid: 'uid-' + email.split('@')[0], email }
  }),
  updateProfile: async (user, { displayName }) => {
    user.displayName = displayName;
  },
  signOut: async () => {},
  onAuthStateChanged: () => () => {}
};

const sandbox = {
  window: undefined,
  globalThis: undefined,
  console,
  FindItFirebase: {
    app: {},
    auth: mockAuth,
    db: mockDb,
    projectId: 'findit-ai-d9c08',
    authApi,
    firestoreApi
  }
};
sandbox.window = sandbox;
sandbox.globalThis = sandbox;
vm.runInNewContext(js, sandbox);

const {
  CATEGORIES,
  RECOVERY_STAGES,
  VERIFICATION_STATUSES,
  containsSensitivePII,
  MatchingAgent,
  VerificationAgent,
  NotificationRecoveryAgent,
  FirebaseStore,
  AppUI
} = sandbox.FindItApp;

assert.equal(CATEGORIES.length, 10);
assert.equal(RECOVERY_STAGES.length, 7);

// Test PII guardrail
assert.equal(containsSensitivePII('Call me at 9876543210'), true);
assert.equal(containsSensitivePII('Email test@campus.edu'), true);
assert.equal(containsSensitivePII('Blue matte metal bottle'), false);
console.log('PASS: PII detection guardrail verified.');

// Test Firebase registration & profile separation
const student = await FirebaseStore.registerUser({
  name: 'Aarav Sharma',
  email: 'aarav@campus.edu',
  password: 'password123',
  role: 'student'
});
assert.equal(student.role, 'student');
assert.equal(collections.users.get(student.uid).email, 'aarav@campus.edu');

// Ensure attempting to pass role='admin' during self-registration is blocked
const attemptedAdmin = await FirebaseStore.registerUser({
  name: 'Sneaky User',
  email: 'sneaky@campus.edu',
  password: 'password123',
  role: 'admin'
});
assert.equal(attemptedAdmin.role, 'student', 'Self-registration must never grant admin role');

const finder = await FirebaseStore.registerUser({
  name: 'Priya Nair',
  email: 'priya@campus.edu',
  password: 'password123',
  role: 'finder'
});
assert.equal(finder.role, 'finder');

const admin = { uid: 'uid-admin', name: 'Campus Admin', email: 'admin@campus.edu', role: 'admin' };
FirebaseStore.state.currentUser = student;

// Submit Lost & Found reports via FirebaseStore.saveReport
const lostPublic = {
  id: 'LOST-TEST-1',
  type: 'lost',
  userId: student.uid,
  userName: student.name,
  itemName: 'Insulated Water Bottle',
  category: 'Water Bottles',
  colour: 'Blue',
  brand: 'Milton',
  date: '2026-12-10',
  time: '09:30',
  location: 'Central Library',
  description: 'Matte blue stainless steel water bottle with flip cap.',
  photoDataUrl: '',
  stage: 'Searching for Matches',
  withdrawn: false,
  isDemo: false,
  createdAt: new Date().toISOString(),
  history: []
};
const lostPrivate = {
  reportId: lostPublic.id,
  userId: student.uid,
  identifyingInfo: 'Rocket sticker on bottom and dent near cap',
  contactMethod: 'In-App Notification & Campus Desk Pickup',
  createdAt: lostPublic.createdAt
};
await FirebaseStore.saveReport(lostPublic, lostPrivate);

// Verify publicReports does NOT contain identifyingInfo or contactMethod
assert.equal('identifyingInfo' in collections.publicReports.get(lostPublic.id), false);
assert.equal('contactMethod' in collections.publicReports.get(lostPublic.id), false);
assert.equal(collections.privateReports.get(lostPublic.id).identifyingInfo, lostPrivate.identifyingInfo);

const foundPublic = {
  id: 'FOUND-TEST-1',
  type: 'found',
  userId: finder.uid,
  userName: finder.name,
  itemName: 'Blue Water Bottle',
  category: 'Water Bottles',
  colour: 'Blue',
  brand: 'Milton',
  date: '2026-12-10',
  time: '10:00',
  location: 'Near Central Library',
  description: 'Blue metal water bottle left near library reading bench.',
  photoDataUrl: '',
  stage: 'Searching for Matches',
  withdrawn: false,
  isDemo: false,
  createdAt: new Date().toISOString(),
  history: []
};
const foundPrivate = {
  reportId: foundPublic.id,
  userId: finder.uid,
  identifyingInfo: '',
  contactMethod: 'Drop-off at Security Desk',
  createdAt: foundPublic.createdAt
};
await FirebaseStore.saveReport(foundPublic, foundPrivate);

// Sync local mirror state for MatchingAgent
FirebaseStore.state.reports = [...collections.publicReports.values()];
FirebaseStore.state.privateReportsById[lostPublic.id] = lostPrivate;

const createdMatches = await MatchingAgent.runForReport(FirebaseStore.state, foundPublic);
assert.equal(createdMatches.length, 1);
const match = createdMatches[0].match;
assert(match.score >= 85, `Expected match >= 85%, got ${match.score}%`);
assert.equal(match.imageAnalysis.available, false);
assert.equal(match.isProofOfOwnership, false);

// Ensure matches doc does NOT store claimantAnswers
assert.equal('claimantAnswers' in collections.matches.get(match.id), false);

// Submit verification as Student
const evalRes = await VerificationAgent.evaluateSubmission(FirebaseStore.state, match, student, [
  'There is a rocket sticker on the bottom and a dent near the cap',
  'Flip cap'
]);
assert.equal(evalRes.status, VERIFICATION_STATUSES.PASSED);
assert(collections.verifications.has(match.id), 'Verification answers must be stored in restricted verifications collection');

// Sync updated reports and run Admin approval & return
FirebaseStore.state.reports = [...collections.publicReports.values()];
await NotificationRecoveryAgent.onAdminDecision(FirebaseStore.state, match, 'approved', 'Collect at Security Desk', admin);
assert.equal(collections.publicReports.get(lostPublic.id).stage, 'Ready for Collection');
assert.equal(collections.publicReports.get(foundPublic.id).stage, 'Ready for Collection');

FirebaseStore.state.reports = [...collections.publicReports.values()];
await NotificationRecoveryAgent.onAdminDecision(FirebaseStore.state, match, 'returned', 'Handed over', admin);
assert.equal(collections.publicReports.get(lostPublic.id).stage, 'Successfully Returned');
assert.equal(collections.publicReports.get(foundPublic.id).stage, 'Successfully Returned');

// Check notifications created in Firestore
const notifTitles = [...collections.notifications.values()].map((n) => n.title);
assert(notifTitles.some((t) => t.includes('Potential Match Found')));
assert(notifTitles.some((t) => t.includes('Claim Approved')));
assert(notifTitles.some((t) => t.includes('Item Successfully Recovered')));

// Verify privacy isolation by rendering actual HTML for public, finder, and admin views
FirebaseStore.state.verificationsById[match.id] = collections.verifications.get(match.id);
FirebaseStore.state.matches = [...collections.matches.values()];

const publicCardHtml = AppUI.renderPublicReportCard(lostPublic);
assert(!publicCardHtml.includes('Rocket sticker on bottom'), 'Public report card must NEVER expose private clues');
assert(!publicCardHtml.includes('Campus Desk Pickup'), 'Public report card must NEVER expose contact method');

FirebaseStore.state.currentUser = finder;
const finderMatchHtml = AppUI.renderMatchCard(match, { isAdminView: false });
assert(!finderMatchHtml.includes('Rocket sticker on bottom'), 'Finder view must NEVER expose owner private clues');
assert(!finderMatchHtml.includes('dent near the cap'), 'Finder view must NEVER expose claimant verification answers');

FirebaseStore.state.currentUser = admin;
const adminMatchHtml = AppUI.renderMatchCard(match, { isAdminView: true });
assert(adminMatchHtml.includes('Rocket sticker on bottom'), 'Admin review must show owner private clues');
assert(adminMatchHtml.includes('dent near the cap'), 'Admin review must show claimant verification answers');

console.log('PASS: End-to-end Firebase Auth, Firestore separation, Multi-Agent workflow, and RBAC privacy checks passed.');

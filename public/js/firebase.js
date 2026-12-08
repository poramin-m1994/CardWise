/**
 * CardWise Firebase Initialization Module
 * Singleton initializer for Firebase App, Auth, and Firestore (with persistent offline cache).
 */

import {
  initializeApp,
  getApps,
  getApp
} from 'https://www.gstatic.com/firebasejs/11.6.1/firebase-app.js';
import { getAuth } from 'https://www.gstatic.com/firebasejs/11.6.1/firebase-auth.js';
import {
  initializeFirestore,
  getFirestore,
  persistentLocalCache,
  persistentMultipleTabManager
} from 'https://www.gstatic.com/firebasejs/11.6.1/firebase-firestore.js';

import { getFirebaseConfig, isFirebaseConfigured } from './config.js?v=2.0.0';

export const FIREBASE_SDK_VERSION = '11.6.1';

let servicesInstance = null;
let initPromise = null;

/**
 * Build a clear Thai + English configuration error listing missing keys.
 * @param {Object} fbConfig
 * @returns {Error}
 */
function createNotConfiguredError(fbConfig = {}) {
  const requiredKeys = ['apiKey', 'projectId', 'appId'];
  const missing = requiredKeys.filter((k) => !String(fbConfig?.[k] || '').trim());
  const missingList = missing.length > 0 ? missing.join(', ') : 'apiKey, projectId, appId';

  const err = new Error(
    `ยังไม่ได้ตั้งค่า Firebase Config (ขาดค่า: ${missingList}) กรุณาใส่ค่าในไฟล์ public/config.yaml จาก Firebase Console -> Project Settings -> Your apps (Web app). ` +
    `[Firebase config incomplete: missing ${missingList} in public/config.yaml]`
  );
  err.code = 'firebase/not-configured';
  err.missingKeys = missing;
  return err;
}

/**
 * Initialize and return singleton Firebase services: { app, auth, db, config }.
 * @returns {Promise<{app: Object, auth: Object, db: Object, config: Object}>}
 */
export async function getFirebaseServices() {
  if (servicesInstance) {
    return servicesInstance;
  }

  if (initPromise) {
    return initPromise;
  }

  initPromise = (async () => {
    try {
      const firebaseConfig = await getFirebaseConfig();

      if (!isFirebaseConfigured(firebaseConfig)) {
        throw createNotConfiguredError(firebaseConfig);
      }

      const app = getApps().length > 0 ? getApp() : initializeApp(firebaseConfig);
      const auth = getAuth(app);

      let db;
      try {
        db = initializeFirestore(app, {
          localCache: persistentLocalCache({
            tabManager: persistentMultipleTabManager()
          })
        });
      } catch (err) {
        // Fallback if Firestore was already initialized or IndexedDB is unavailable (e.g. private browsing)
        console.warn('[Firebase] Persistent cache unavailable, falling back to getFirestore():', err?.message || err);
        db = getFirestore(app);
      }

      servicesInstance = {
        app,
        auth,
        db,
        config: firebaseConfig
      };
      return servicesInstance;
    } catch (err) {
      initPromise = null;
      throw err;
    }
  })();

  return initPromise;
}

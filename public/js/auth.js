/**
 * CardWise Authentication Module (Firebase Auth)
 */

import {
  onAuthStateChanged,
  signOut
} from 'https://www.gstatic.com/firebasejs/11.6.1/firebase-auth.js';
import { getFirebaseServices } from './firebase.js';

const SESSION_KEY = 'userSession';

let currentUser = null;
let authInstance = null;

/**
 * Sync lightweight user profile to localStorage for UI display.
 * @param {import('firebase/auth').User | null} user
 */
function syncUserSession(user) {
  try {
    if (user) {
      localStorage.setItem(
        SESSION_KEY,
        JSON.stringify({
          uid: user.uid,
          email: user.email || '',
          displayName: user.displayName || user.email || ''
        })
      );
    } else {
      localStorage.removeItem(SESSION_KEY);
    }
  } catch (err) {
    console.warn('[Auth] Unable to sync userSession in localStorage:', err);
  }
}

/**
 * Ensure the user is authenticated via Firebase Auth.
 * Resolves with the Firebase User if signed in; otherwise redirects to index.html.
 * @returns {Promise<Object|null>}
 */
export async function requireAuth() {
  try {
    const { auth } = await getFirebaseServices();
    authInstance = auth;

    return await new Promise((resolve) => {
      const unsubscribe = onAuthStateChanged(auth, (user) => {
        unsubscribe();
        currentUser = user || null;
        if (user) {
          syncUserSession(user);
          resolve(user);
        } else {
          syncUserSession(null);
          window.location.href = 'index.html';
          resolve(null);
        }
      });
    });
  } catch (err) {
    console.error('[Auth] Failed to verify Firebase Auth state:', err);
    syncUserSession(null);
    window.location.href = 'index.html';
    return null;
  }
}

/**
 * Backward-compatible alias for requireAuth().
 * @returns {Promise<Object|null>}
 */
export function checkLogin() {
  return requireAuth();
}

/**
 * Return the currently signed-in Firebase User, or null.
 * @returns {Object|null}
 */
export function getCurrentUser() {
  return currentUser || authInstance?.currentUser || null;
}

/**
 * Sign out of Firebase Auth, clear local session, and redirect to index.html.
 * @returns {Promise<void>}
 */
export async function logout() {
  try {
    const { auth } = await getFirebaseServices();
    await signOut(auth);
  } catch (err) {
    console.warn('[Auth] Sign-out warning:', err);
  } finally {
    currentUser = null;
    syncUserSession(null);
    window.location.href = 'index.html';
  }
}

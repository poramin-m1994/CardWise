/**
 * CardWise Login Handler (Firebase Auth: Email/Password + Google Sign-In)
 */

import {
  signInWithEmailAndPassword,
  signInWithPopup,
  GoogleAuthProvider,
  onAuthStateChanged
} from 'https://www.gstatic.com/firebasejs/11.6.1/firebase-auth.js';
import { getFirebaseServices } from './firebase.js';
import { getFirebaseConfig, isFirebaseConfigured } from './config.js?v=2.0.0';

const SESSION_KEY = 'userSession';
let loginPageInitialized = false;

/**
 * Map Firebase Auth error codes to user-friendly Thai messages.
 * @param {any} err
 * @returns {string}
 */
function mapAuthErrorToThai(err) {
  const code = err?.code || '';
  switch (code) {
    case 'auth/invalid-credential':
      return 'อีเมลหรือรหัสผ่านไม่ถูกต้อง';
    case 'auth/user-not-found':
      return 'ไม่พบบัญชีผู้ใช้นี้ในระบบ';
    case 'auth/wrong-password':
      return 'รหัสผ่านไม่ถูกต้อง';
    case 'auth/invalid-email':
      return 'รูปแบบอีเมลไม่ถูกต้อง';
    case 'auth/user-disabled':
      return 'บัญชีผู้ใช้นี้ถูกระงับการใช้งาน';
    case 'auth/too-many-requests':
      return 'พยายามเข้าสู่ระบบหลายครั้งเกินไป กรุณารอสักครู่แล้วลองใหม่อีกครั้ง';
    case 'auth/network-request-failed':
      return 'ไม่สามารถเชื่อมต่อเครือข่ายได้ กรุณาตรวจสอบอินเทอร์เน็ตของคุณ';
    case 'auth/popup-closed-by-user':
      return 'ยกเลิกการเข้าสู่ระบบด้วย Google';
    case 'auth/cancelled-popup-request':
      return 'มีการเปิดหน้าต่างเข้าสู่ระบบซ้อนกัน กรุณาลองใหม่อีกครั้ง';
    case 'auth/popup-blocked':
      return 'เบราว์เซอร์บล็อกหน้าต่างป๊อปอัป กรุณาอนุญาตป๊อปอัปแล้วลองใหม่';
    case 'auth/unauthorized-domain':
      return 'โดเมนนี้ยังไม่ได้รับอนุญาตใน Firebase Authentication (Authorized domains)';
    case 'auth/operation-not-allowed':
      return 'ยังไม่ได้เปิดใช้งานวิธีเข้าสู่ระบบนี้ใน Firebase Console';
    case 'auth/account-exists-with-different-credential':
      return 'อีเมลนี้ถูกใช้งานแล้วด้วยวิธีเข้าสู่ระบบอื่น';
    case 'firebase/not-configured':
      return err.message || 'ยังไม่ได้ตั้งค่า Firebase Config ใน public/config.yaml';
    default:
      return 'ไม่สามารถเข้าสู่ระบบได้ กรุณาลองใหม่อีกครั้ง';
  }
}

function saveUserSession(user) {
  if (!user) return;
  try {
    localStorage.setItem(
      SESSION_KEY,
      JSON.stringify({
        uid: user.uid,
        email: user.email || '',
        displayName: user.displayName || user.email || ''
      })
    );
  } catch (err) {
    console.warn('[Login] Failed to save userSession:', err);
  }
}

function showSuccessAndRedirect() {
  const toast = document.getElementById('toast');
  if (toast) {
    toast.classList.remove('hidden');
  }
  setTimeout(() => {
    if (toast) toast.classList.add('hidden');
    window.location.href = 'landing.html';
  }, 800);
}

function setLoading(isLoading) {
  const loading = document.getElementById('loadingOverlay');
  if (!loading) return;
  if (isLoading) {
    loading.classList.remove('hidden');
  } else {
    loading.classList.add('hidden');
  }
}

function showError(message) {
  const error = document.getElementById('errorMsg');
  if (!error) return;
  error.textContent = message;
  error.classList.remove('hidden');
}

function clearError() {
  const error = document.getElementById('errorMsg');
  if (!error) return;
  error.classList.add('hidden');
}

/**
 * Handle Email / Password login form submission.
 * @param {SubmitEvent} e
 */
export async function loginUser(e) {
  e.preventDefault();
  clearError();

  const emailInput = document.getElementById('email') || document.getElementById('username');
  const passwordInput = document.getElementById('password');
  const email = (emailInput?.value || '').trim();
  const password = (passwordInput?.value || '').trim();

  if (!email || !password) {
    showError('กรุณากรอกอีเมลและรหัสผ่าน');
    return;
  }

  setLoading(true);
  try {
    const { auth } = await getFirebaseServices();
    const credential = await signInWithEmailAndPassword(auth, email, password);
    saveUserSession(credential.user);
    showSuccessAndRedirect();
  } catch (err) {
    console.error('[Login] Email/Password sign-in error:', err);
    showError(mapAuthErrorToThai(err));
  } finally {
    setLoading(false);
  }
}

/**
 * Handle Google Sign-In popup flow.
 */
export async function loginWithGoogle() {
  clearError();
  setLoading(true);

  try {
    const { auth } = await getFirebaseServices();
    const provider = new GoogleAuthProvider();
    provider.setCustomParameters({ prompt: 'select_account' });

    const credential = await signInWithPopup(auth, provider);
    saveUserSession(credential.user);
    showSuccessAndRedirect();
  } catch (err) {
    console.error('[Login] Google sign-in error:', err);
    showError(mapAuthErrorToThai(err));
  } finally {
    setLoading(false);
  }
}

/**
 * Initialize login page: check Firebase config, bind Google Sign-In button,
 * and auto-redirect to landing.html if already authenticated.
 */
export async function initLoginPage() {
  if (loginPageInitialized) return;
  loginPageInitialized = true;

  const googleBtn = document.getElementById('googleSignInBtn');
  if (googleBtn) {
    googleBtn.addEventListener('click', loginWithGoogle);
  }

  const configWarning = document.getElementById('configWarning');
  const configWarningDetails = document.getElementById('configWarningDetails');

  try {
    const fbConfig = await getFirebaseConfig();
    if (!isFirebaseConfigured(fbConfig)) {
      const missing = ['apiKey', 'projectId', 'appId'].filter(
        (key) => !String(fbConfig?.[key] || '').trim()
      );
      if (configWarning) {
        configWarning.classList.remove('hidden');
      }
      if (configWarningDetails && missing.length > 0) {
        configWarningDetails.textContent = `ค่าที่ยังว่างอยู่: ${missing.join(', ')}`;
      }
      return;
    }

    if (configWarning) {
      configWarning.classList.add('hidden');
    }

    const { auth } = await getFirebaseServices();
    onAuthStateChanged(auth, (user) => {
      if (user) {
        saveUserSession(user);
        window.location.href = 'landing.html';
      }
    });
  } catch (err) {
    console.error('[Login] Initialization error:', err);
    if (configWarning && err?.code === 'firebase/not-configured') {
      configWarning.classList.remove('hidden');
    }
  }
}

// Auto-initialize when loaded on the login page
if (typeof document !== 'undefined') {
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', () => {
      initLoginPage();
    });
  } else {
    initLoginPage();
  }
}

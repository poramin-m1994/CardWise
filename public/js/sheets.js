/**
 * CardWise Data Compatibility Layer (sheets.js)
 *
 * All primary CRUD operations are now backed by Firebase Firestore via firestore-service.js.
 * Also exports `fetchLegacyGoogleSheet(sheetName)` for the one-time Google Sheets -> Firestore migration tool.
 */

import { getGoogleSheetUrl, getConfigSync } from './config.js?v=2.0.0';
import {
  getTransactions,
  createTransaction,
  getCards,
  getCategories,
  getFixedCosts,
  createFixedCost,
  deleteFixedCost as deleteFirestoreFixedCost,
  getLastSyncTime
} from './firestore-service.js';

// Kept for backward compatibility
const SHEET_URL = getConfigSync('google_sheets.script_url', '');

const CACHE_KEYS = {
  EXPENSES: getConfigSync('cache.keys.expenses', 'cardwise_cache_expenses'),
  CARDS: getConfigSync('cache.keys.cards', 'cardwise_cache_cards'),
  CATEGORIES: getConfigSync('cache.keys.categories', 'cardwise_cache_categories'),
  FIXED_COSTS: getConfigSync('cache.keys.fixed_costs', 'cardwise_cache_fixed_costs'),
  LAST_SYNC: getConfigSync('cache.keys.last_sync', 'cardwise_last_sync_time')
};

function getCache(key) {
  try {
    const raw = localStorage.getItem(key);
    return raw ? JSON.parse(raw) : null;
  } catch (e) {
    console.warn(`[Cache] Error reading ${key}:`, e);
    return null;
  }
}

function setCache(key, data) {
  try {
    localStorage.setItem(key, JSON.stringify(data));
    localStorage.setItem(CACHE_KEYS.LAST_SYNC, new Date().toISOString());
  } catch (e) {
    console.warn(`[Cache] Error saving ${key}:`, e);
  }
}

function invalidateCache(key = null) {
  try {
    if (key) {
      localStorage.removeItem(key);
    } else {
      Object.values(CACHE_KEYS).forEach((k) => localStorage.removeItem(k));
    }
  } catch (e) {
    console.warn('[Cache] Error clearing cache:', e);
  }
}

/**
 * Clear all legacy localStorage cache keys (without touching auth/theme state).
 */
function clearAllCache() {
  invalidateCache(null);
}

/**
 * Fetch a logical sheet/collection backed by Firestore.
 * @param {string} sheetName - 'Cards' | 'Categories' | 'FixedCosts' | 'Data'
 * @param {Object} [options]
 * @returns {Promise<Array>}
 */
async function fetchSheet(sheetName, { onFreshData = null } = {}) {
  const lower = String(sheetName || '').toLowerCase();
  let data = [];

  if (lower === 'cards') {
    data = await getCards();
  } else if (lower === 'categories') {
    data = await getCategories();
  } else if (lower === 'fixedcosts' || lower === 'fixed_costs') {
    data = await getFixedCosts();
  } else if (lower === 'data' || lower === 'expenses' || lower === 'transactions') {
    data = await getTransactions();
  } else {
    console.warn(`[Sheets] Unknown sheetName "${sheetName}", returning empty array.`);
    return [];
  }

  if (typeof onFreshData === 'function') {
    onFreshData(data);
  }
  return data;
}

/**
 * Fetch all transactions (Expenses) backed by Firestore.
 * @param {Object} [options]
 * @returns {Promise<Array>}
 */
async function fetchExpenses({ onFreshData = null } = {}) {
  const data = await getTransactions();
  if (typeof onFreshData === 'function') {
    onFreshData(data);
  }
  return data;
}

/**
 * Create a new transaction (Expense) backed by Firestore.
 * @param {Object} data
 * @returns {Promise<Object>}
 */
async function postExpense(data) {
  return await createTransaction(data);
}

/**
 * Fetch Fixed Costs list backed by Firestore.
 * @param {Object} [options]
 * @returns {Promise<Array>}
 */
async function fetchFixedCosts({ onFreshData = null } = {}) {
  const data = await getFixedCosts();
  if (typeof onFreshData === 'function') {
    onFreshData(data);
  }
  return data;
}

/**
 * Create a new Fixed Cost item backed by Firestore.
 * @param {Object} itemData
 * @returns {Promise<Object>}
 */
async function postFixedCost(itemData) {
  return await createFixedCost(itemData);
}

/**
 * Delete a Fixed Cost item by document ID (or fallback lookup by name) backed by Firestore.
 * @param {string} id
 * @param {string} [name]
 * @returns {Promise<boolean>}
 */
async function deleteFixedCost(id, name) {
  if (id) {
    return await deleteFirestoreFixedCost(id);
  }
  if (name) {
    const all = await getFixedCosts();
    const match = all.find(
      (item) => String(item.name || '').trim().toLowerCase() === String(name).trim().toLowerCase()
    );
    if (match?.id) {
      return await deleteFirestoreFixedCost(match.id);
    }
  }
  throw new Error('ไม่พบรายการค่าใช้จ่ายคงที่ที่ต้องการลบ');
}

/**
 * Legacy read-only helper: fetch rows directly from Google Sheets Apps Script Web App.
 * Used exclusively by the one-time migration tool (migration.js).
 * @param {string} [sheetName] - 'Data' (default), 'Cards', 'Categories', 'FixedCosts'
 * @returns {Promise<Array>}
 */
async function fetchLegacyGoogleSheet(sheetName = 'Data') {
  const targetUrl = await getGoogleSheetUrl();
  if (!targetUrl) {
    throw new Error('google_sheets.script_url is not configured in public/config.yaml');
  }

  const normalized = String(sheetName || '').trim();
  const isDefaultData = !normalized || normalized.toLowerCase() === 'data';
  const requestUrl = isDefaultData
    ? targetUrl
    : `${targetUrl}?sheet=${encodeURIComponent(normalized)}`;

  const res = await fetch(requestUrl);
  if (!res.ok) {
    throw new Error(`Failed to fetch legacy Google Sheet "${normalized || 'Data'}" (HTTP ${res.status})`);
  }

  const json = await res.json();
  return Array.isArray(json) ? json : [];
}

// Explicit Exports
export {
  SHEET_URL,
  CACHE_KEYS,
  getGoogleSheetUrl,
  fetchSheet,
  fetchExpenses,
  fetchFixedCosts,
  postFixedCost,
  deleteFixedCost,
  postExpense,
  getCache,
  setCache,
  invalidateCache,
  clearAllCache,
  getLastSyncTime,
  fetchLegacyGoogleSheet
};

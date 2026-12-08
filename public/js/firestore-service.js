/**
 * CardWise Firestore Service (CRUD Repository)
 * Uses DTOs and Firestore converters from ./dto/index.js for all collections.
 */

import {
  collection,
  doc,
  getDocs,
  getDoc,
  addDoc,
  setDoc,
  deleteDoc,
  writeBatch
} from 'https://www.gstatic.com/firebasejs/11.6.1/firebase-firestore.js';

import { getFirebaseServices } from './firebase.js';
import { getCollectionName, getConfigSync } from './config.js?v=2.0.0';
import {
  TransactionDTO,
  transactionConverter,
  CardDTO,
  cardConverter,
  CategoryDTO,
  categoryConverter,
  FixedCostDTO,
  fixedCostConverter
} from './dto/index.js';

const BATCH_LIMIT = 450;

function getLastSyncKey() {
  return getConfigSync('cache.keys.last_sync', 'cardwise_last_sync_time');
}

/**
 * Record the current timestamp as the latest Firestore sync time.
 */
export function recordSyncTime() {
  try {
    localStorage.setItem(getLastSyncKey(), new Date().toISOString());
  } catch (err) {
    console.warn('[Firestore] Failed to record last sync time:', err);
  }
}

/**
 * Get formatted last sync time string (HH:MM in th-TH locale) or null.
 * @returns {string|null}
 */
export function getLastSyncTime() {
  try {
    const raw = localStorage.getItem(getLastSyncKey());
    if (!raw) return null;
    const date = new Date(raw);
    if (Number.isNaN(date.getTime())) return null;
    return date.toLocaleTimeString('th-TH', { hour: '2-digit', minute: '2-digit' });
  } catch {
    return null;
  }
}

async function getTypedCollection(logicalKey, converter) {
  const { db } = await getFirebaseServices();
  const colName = await getCollectionName(logicalKey);
  return collection(db, colName).withConverter(converter);
}

async function getTypedDoc(logicalKey, id, converter) {
  const { db } = await getFirebaseServices();
  const colName = await getCollectionName(logicalKey);
  return doc(db, colName, id).withConverter(converter);
}

function normalizeName(name) {
  return String(name || '').trim().toLowerCase();
}

// ==========================================
// Transactions (Data)
// ==========================================

/**
 * Fetch all transactions sorted by dateIso descending (client-side so partial/legacy docs are never excluded).
 * @returns {Promise<TransactionDTO[]>}
 */
export async function getTransactions() {
  const colRef = await getTypedCollection('transactions', transactionConverter);
  const snapshot = await getDocs(colRef);
  recordSyncTime();

  const items = snapshot.docs.map((docSnap) => docSnap.data());
  items.sort((a, b) => {
    const dateCmp = String(b.dateIso || '').localeCompare(String(a.dateIso || ''));
    if (dateCmp !== 0) return dateCmp;
    return String(b.createdAt || '').localeCompare(String(a.createdAt || ''));
  });
  return items;
}

/**
 * Fetch a single transaction by Firestore document ID.
 * @param {string} id
 * @returns {Promise<TransactionDTO|null>}
 */
export async function getTransactionById(id) {
  if (!id) return null;
  const docRef = await getTypedDoc('transactions', id, transactionConverter);
  const snapshot = await getDoc(docRef);
  return snapshot.exists() ? snapshot.data() : null;
}

/**
 * Create a new transaction document.
 * @param {Object|TransactionDTO} input
 * @returns {Promise<TransactionDTO>}
 */
export async function createTransaction(input) {
  const dto = input instanceof TransactionDTO ? input : new TransactionDTO(input);
  dto.assertValid();

  const colRef = await getTypedCollection('transactions', transactionConverter);
  const docRef = await addDoc(colRef, dto);
  recordSyncTime();

  return new TransactionDTO({ ...dto, id: docRef.id });
}

/**
 * Update an existing transaction by document ID.
 * @param {string} id
 * @param {Object} updates
 * @returns {Promise<TransactionDTO>}
 */
export async function updateTransaction(id, updates) {
  if (!id) throw new Error('Transaction ID is required for update');

  const existing = await getTransactionById(id);
  if (!existing) {
    throw new Error(`ไม่พบรายการที่ต้องการแก้ไข (ID: ${id})`);
  }

  const merged = new TransactionDTO({
    ...existing,
    ...updates,
    id,
    createdAt: existing.createdAt,
    updatedAt: new Date().toISOString()
  });
  merged.assertValid();

  const docRef = await getTypedDoc('transactions', id, transactionConverter);
  await setDoc(docRef, merged);
  recordSyncTime();

  return merged;
}

/**
 * Delete a transaction by document ID.
 * @param {string} id
 * @returns {Promise<boolean>}
 */
export async function deleteTransaction(id) {
  if (!id) throw new Error('Transaction ID is required for delete');

  const { db } = await getFirebaseServices();
  const colName = await getCollectionName('transactions');
  await deleteDoc(doc(db, colName, id));
  recordSyncTime();
  return true;
}

/**
 * Create multiple transactions in chunked Firestore writeBatches (<= 450 docs per batch).
 * If an item includes a non-empty `id`, that ID is used (enabling idempotent writes);
 * otherwise Firestore auto-generates an ID.
 * @param {Array<Object|TransactionDTO>} items
 * @returns {Promise<TransactionDTO[]>}
 */
export async function createTransactionsBatch(items = []) {
  if (!Array.isArray(items) || items.length === 0) {
    return [];
  }

  const { db } = await getFirebaseServices();
  const colName = await getCollectionName('transactions');
  const colRef = collection(db, colName).withConverter(transactionConverter);

  // Validate all items up front before committing any batch
  const validated = items.map((item) => {
    const dto = item instanceof TransactionDTO ? item : new TransactionDTO(item);
    dto.assertValid();
    return dto;
  });

  const created = [];

  for (let i = 0; i < validated.length; i += BATCH_LIMIT) {
    const chunk = validated.slice(i, i + BATCH_LIMIT);
    const batch = writeBatch(db);

    for (const dto of chunk) {
      const targetRef = dto.id
        ? doc(db, colName, dto.id).withConverter(transactionConverter)
        : doc(colRef);
      batch.set(targetRef, dto);
      created.push(new TransactionDTO({ ...dto, id: targetRef.id }));
    }

    await batch.commit();
  }

  recordSyncTime();
  return created;
}

// ==========================================
// Cards
// ==========================================

/**
 * Fetch all cards sorted alphabetically by name.
 * @returns {Promise<CardDTO[]>}
 */
export async function getCards() {
  const colRef = await getTypedCollection('cards', cardConverter);
  const snapshot = await getDocs(colRef);
  recordSyncTime();

  const items = snapshot.docs.map((docSnap) => docSnap.data());
  items.sort((a, b) => String(a.name || '').localeCompare(String(b.name || ''), 'th'));
  return items;
}

/**
 * Create a new card, preventing case-insensitive duplicate names.
 * @param {string|Object|CardDTO} input
 * @returns {Promise<CardDTO>}
 */
export async function createCard(input) {
  const raw = typeof input === 'string' ? { name: input } : input;
  const dto = raw instanceof CardDTO ? raw : new CardDTO(raw);
  dto.assertValid();

  const existing = await getCards();
  const targetKey = normalizeName(dto.name);
  if (existing.some((c) => normalizeName(c.name) === targetKey)) {
    throw new Error(`ชื่อบัตร "${dto.name}" มีอยู่ในระบบแล้ว`);
  }

  const colRef = await getTypedCollection('cards', cardConverter);
  const docRef = await addDoc(colRef, dto);
  recordSyncTime();

  return new CardDTO({ ...dto, id: docRef.id });
}

/**
 * Update an existing card, preventing case-insensitive duplicate names.
 * @param {string} id
 * @param {string|Object|CardDTO} input
 * @returns {Promise<CardDTO>}
 */
export async function updateCard(id, input) {
  if (!id) throw new Error('Card ID is required for update');

  const raw = typeof input === 'string' ? { name: input } : input;
  const existingCards = await getCards();
  const current = existingCards.find((c) => c.id === id);
  if (!current) {
    throw new Error(`ไม่พบบัตรที่ต้องการแก้ไข (ID: ${id})`);
  }

  const merged = new CardDTO({
    ...current,
    ...raw,
    id,
    createdAt: current.createdAt,
    updatedAt: new Date().toISOString()
  });
  merged.assertValid();

  const targetKey = normalizeName(merged.name);
  if (existingCards.some((c) => c.id !== id && normalizeName(c.name) === targetKey)) {
    throw new Error(`ชื่อบัตร "${merged.name}" มีอยู่ในระบบแล้ว`);
  }

  const docRef = await getTypedDoc('cards', id, cardConverter);
  await setDoc(docRef, merged);
  recordSyncTime();

  return merged;
}

/**
 * Delete a card by document ID.
 * @param {string} id
 * @returns {Promise<boolean>}
 */
export async function deleteCard(id) {
  if (!id) throw new Error('Card ID is required for delete');

  const { db } = await getFirebaseServices();
  const colName = await getCollectionName('cards');
  await deleteDoc(doc(db, colName, id));
  recordSyncTime();
  return true;
}

// ==========================================
// Categories
// ==========================================

/**
 * Fetch all categories sorted alphabetically by name.
 * @returns {Promise<CategoryDTO[]>}
 */
export async function getCategories() {
  const colRef = await getTypedCollection('categories', categoryConverter);
  const snapshot = await getDocs(colRef);
  recordSyncTime();

  const items = snapshot.docs.map((docSnap) => docSnap.data());
  items.sort((a, b) => String(a.name || '').localeCompare(String(b.name || ''), 'th'));
  return items;
}

/**
 * Create a new category, preventing case-insensitive duplicate names.
 * @param {string|Object|CategoryDTO} input
 * @returns {Promise<CategoryDTO>}
 */
export async function createCategory(input) {
  const raw = typeof input === 'string' ? { name: input } : input;
  const dto = raw instanceof CategoryDTO ? raw : new CategoryDTO(raw);
  dto.assertValid();

  const existing = await getCategories();
  const targetKey = normalizeName(dto.name);
  if (existing.some((c) => normalizeName(c.name) === targetKey)) {
    throw new Error(`หมวดหมู่ "${dto.name}" มีอยู่ในระบบแล้ว`);
  }

  const colRef = await getTypedCollection('categories', categoryConverter);
  const docRef = await addDoc(colRef, dto);
  recordSyncTime();

  return new CategoryDTO({ ...dto, id: docRef.id });
}

/**
 * Update an existing category, preventing case-insensitive duplicate names.
 * @param {string} id
 * @param {string|Object|CategoryDTO} input
 * @returns {Promise<CategoryDTO>}
 */
export async function updateCategory(id, input) {
  if (!id) throw new Error('Category ID is required for update');

  const raw = typeof input === 'string' ? { name: input } : input;
  const existingCategories = await getCategories();
  const current = existingCategories.find((c) => c.id === id);
  if (!current) {
    throw new Error(`ไม่พบหมวดหมู่ที่ต้องการแก้ไข (ID: ${id})`);
  }

  const merged = new CategoryDTO({
    ...current,
    ...raw,
    id,
    createdAt: current.createdAt,
    updatedAt: new Date().toISOString()
  });
  merged.assertValid();

  const targetKey = normalizeName(merged.name);
  if (existingCategories.some((c) => c.id !== id && normalizeName(c.name) === targetKey)) {
    throw new Error(`หมวดหมู่ "${merged.name}" มีอยู่ในระบบแล้ว`);
  }

  const docRef = await getTypedDoc('categories', id, categoryConverter);
  await setDoc(docRef, merged);
  recordSyncTime();

  return merged;
}

/**
 * Delete a category by document ID.
 * @param {string} id
 * @returns {Promise<boolean>}
 */
export async function deleteCategory(id) {
  if (!id) throw new Error('Category ID is required for delete');

  const { db } = await getFirebaseServices();
  const colName = await getCollectionName('categories');
  await deleteDoc(doc(db, colName, id));
  recordSyncTime();
  return true;
}

// ==========================================
// Fixed Costs
// ==========================================

/**
 * Fetch all fixed costs sorted by due_day ascending, then name ascending.
 * @returns {Promise<FixedCostDTO[]>}
 */
export async function getFixedCosts() {
  const colRef = await getTypedCollection('fixed_costs', fixedCostConverter);
  const snapshot = await getDocs(colRef);
  recordSyncTime();

  const items = snapshot.docs.map((docSnap) => docSnap.data());
  items.sort((a, b) => {
    const dayDiff = (Number(a.due_day) || 0) - (Number(b.due_day) || 0);
    if (dayDiff !== 0) return dayDiff;
    return String(a.name || '').localeCompare(String(b.name || ''), 'th');
  });
  return items;
}

/**
 * Create a new fixed cost item.
 * If input includes a non-empty `id`, writes with that ID; otherwise auto-generates an ID.
 * @param {Object|FixedCostDTO} input
 * @returns {Promise<FixedCostDTO>}
 */
export async function createFixedCost(input) {
  const dto = input instanceof FixedCostDTO ? input : new FixedCostDTO(input);
  dto.assertValid();

  const colRef = await getTypedCollection('fixed_costs', fixedCostConverter);
  let docId;
  if (dto.id) {
    const docRef = await getTypedDoc('fixed_costs', dto.id, fixedCostConverter);
    await setDoc(docRef, dto);
    docId = dto.id;
  } else {
    const docRef = await addDoc(colRef, dto);
    docId = docRef.id;
  }

  recordSyncTime();
  return new FixedCostDTO({ ...dto, id: docId });
}

/**
 * Update an existing fixed cost item by document ID.
 * @param {string} id
 * @param {Object} updates
 * @returns {Promise<FixedCostDTO>}
 */
export async function updateFixedCost(id, updates) {
  if (!id) throw new Error('FixedCost ID is required for update');

  const docRef = await getTypedDoc('fixed_costs', id, fixedCostConverter);
  const snapshot = await getDoc(docRef);
  if (!snapshot.exists()) {
    throw new Error(`ไม่พบรายการค่าใช้จ่ายคงที่ที่ต้องการแก้ไข (ID: ${id})`);
  }

  const existing = snapshot.data();
  const merged = new FixedCostDTO({
    ...existing,
    ...updates,
    id,
    createdAt: existing.createdAt,
    updatedAt: new Date().toISOString()
  });
  merged.assertValid();

  await setDoc(docRef, merged);
  recordSyncTime();
  return merged;
}

/**
 * Delete a fixed cost item by document ID.
 * @param {string} id
 * @returns {Promise<boolean>}
 */
export async function deleteFixedCost(id) {
  if (!id) throw new Error('FixedCost ID is required for delete');

  const { db } = await getFirebaseServices();
  const colName = await getCollectionName('fixed_costs');
  await deleteDoc(doc(db, colName, id));
  recordSyncTime();
  return true;
}

/**
 * CardWise One-Time Migration Tool (Google Sheets -> Firebase Firestore)
 *
 * Idempotently imports Cards, Categories, FixedCosts, and Data (transactions)
 * from the legacy Google Sheets Apps Script Web App into Firestore.
 */

import { fetchLegacyGoogleSheet } from './sheets.js?v=2.0.0';
import {
  CardDTO,
  CategoryDTO,
  FixedCostDTO,
  TransactionDTO
} from './dto/index.js';
import {
  getCards,
  createCard,
  getCategories,
  createCategory,
  getFixedCosts,
  createFixedCost,
  getTransactions,
  createTransactionsBatch
} from './firestore-service.js';

const TX_CHUNK_SIZE = 400;

function emitProgress(onProgress, message) {
  if (typeof onProgress === 'function') {
    try {
      onProgress(message);
    } catch (err) {
      console.warn('[Migration] onProgress callback error:', err);
    }
  }
}

function normalizeName(value) {
  return String(value || '').trim().toLowerCase();
}

function makeFixedCostCompositeKey(item) {
  const name = normalizeName(item?.name);
  const card = normalizeName(item?.card);
  const dueDay = item?.due_day !== null && item?.due_day !== undefined ? String(Number(item.due_day)) : '';
  return `${name}|${card}|${dueDay}`;
}

function makeTransactionFallbackKey(tx) {
  const datePart = String(tx?.dateIso || tx?.date || '').trim();
  const amountPart = Number.isFinite(Number(tx?.amount)) ? String(Number(tx.amount)) : '';
  const cardPart = normalizeName(tx?.card);
  const categoryPart = normalizeName(tx?.category);
  const notePart = normalizeName(tx?.note);
  return `${datePart}|${amountPart}|${cardPart}|${categoryPart}|${notePart}`;
}

function isBlankRow(row) {
  if (row === null || row === undefined) return true;
  if (typeof row === 'string') return row.trim() === '';
  if (typeof row !== 'object') return false;
  return Object.values(row).every((v) => v === null || v === undefined || String(v).trim() === '');
}

/**
 * Migrate legacy Google Sheets data (`Cards`, `Categories`, `FixedCosts`, `Data`)
 * into Firebase Firestore idempotently without creating duplicates.
 *
 * @param {Object} [options]
 * @param {(message: string) => void} [options.onProgress]
 * @returns {Promise<{
 *   cards: { added: number, skipped: number },
 *   categories: { added: number, skipped: number },
 *   fixedCosts: { added: number, skipped: number },
 *   transactions: { added: number, skipped: number },
 *   errors: string[]
 * }>}
 */
export async function migrateFromGoogleSheets({ onProgress } = {}) {
  const result = {
    cards: { added: 0, skipped: 0 },
    categories: { added: 0, skipped: 0 },
    fixedCosts: { added: 0, skipped: 0 },
    transactions: { added: 0, skipped: 0 },
    errors: []
  };

  emitProgress(onProgress, 'เริ่มต้นการย้ายข้อมูลจาก Google Sheets ไปยัง Firestore...');

  // 1. Migrate Cards
  try {
    emitProgress(onProgress, '[1/4] กำลังดึงข้อมูลบัตรเครดิต (Cards)...');
    const [legacyCards, existingCards] = await Promise.all([
      fetchLegacyGoogleSheet('Cards'),
      getCards()
    ]);

    const existingNames = new Set(existingCards.map((c) => normalizeName(c.name)).filter(Boolean));
    emitProgress(
      onProgress,
      `[1/4] พบข้อมูล Cards จาก Google Sheets ${legacyCards.length} รายการ (ใน Firestore มีอยู่แล้ว ${existingCards.length} รายการ)`
    );

    for (let idx = 0; idx < legacyCards.length; idx++) {
      const row = legacyCards[idx];
      if (isBlankRow(row)) {
        result.cards.skipped += 1;
        continue;
      }

      const dto = CardDTO.fromLegacySheet(row, idx);
      const { valid, errors } = dto.validate();
      if (!valid) {
        result.cards.skipped += 1;
        result.errors.push(`Cards แถวที่ ${idx + 1}: ${errors.join(', ')}`);
        continue;
      }

      const key = normalizeName(dto.name);
      if (existingNames.has(key)) {
        result.cards.skipped += 1;
        continue;
      }

      try {
        await createCard(dto);
        existingNames.add(key);
        result.cards.added += 1;
      } catch (err) {
        result.cards.skipped += 1;
        result.errors.push(`Cards "${dto.name}": ${err?.message || String(err)}`);
      }
    }

    emitProgress(
      onProgress,
      `[1/4] เสร็จสิ้น Cards: เพิ่มใหม่ ${result.cards.added}, ข้ามซ้ำ/ไม่สมบูรณ์ ${result.cards.skipped}`
    );
  } catch (err) {
    const msg = `Cards: ไม่สามารถย้ายข้อมูลได้ (${err?.message || String(err)})`;
    result.errors.push(msg);
    emitProgress(onProgress, `[1/4] ข้อผิดพลาด: ${msg}`);
  }

  // 2. Migrate Categories
  try {
    emitProgress(onProgress, '[2/4] กำลังดึงข้อมูลหมวดหมู่ (Categories)...');
    const [legacyCategories, existingCategories] = await Promise.all([
      fetchLegacyGoogleSheet('Categories'),
      getCategories()
    ]);

    const existingNames = new Set(existingCategories.map((c) => normalizeName(c.name)).filter(Boolean));
    emitProgress(
      onProgress,
      `[2/4] พบข้อมูล Categories จาก Google Sheets ${legacyCategories.length} รายการ (ใน Firestore มีอยู่แล้ว ${existingCategories.length} รายการ)`
    );

    for (let idx = 0; idx < legacyCategories.length; idx++) {
      const row = legacyCategories[idx];
      if (isBlankRow(row)) {
        result.categories.skipped += 1;
        continue;
      }

      const dto = CategoryDTO.fromLegacySheet(row, idx);
      const { valid, errors } = dto.validate();
      if (!valid) {
        result.categories.skipped += 1;
        result.errors.push(`Categories แถวที่ ${idx + 1}: ${errors.join(', ')}`);
        continue;
      }

      const key = normalizeName(dto.name);
      if (existingNames.has(key)) {
        result.categories.skipped += 1;
        continue;
      }

      try {
        await createCategory(dto);
        existingNames.add(key);
        result.categories.added += 1;
      } catch (err) {
        result.categories.skipped += 1;
        result.errors.push(`Categories "${dto.name}": ${err?.message || String(err)}`);
      }
    }

    emitProgress(
      onProgress,
      `[2/4] เสร็จสิ้น Categories: เพิ่มใหม่ ${result.categories.added}, ข้ามซ้ำ/ไม่สมบูรณ์ ${result.categories.skipped}`
    );
  } catch (err) {
    const msg = `Categories: ไม่สามารถย้ายข้อมูลได้ (${err?.message || String(err)})`;
    result.errors.push(msg);
    emitProgress(onProgress, `[2/4] ข้อผิดพลาด: ${msg}`);
  }

  // 3. Migrate FixedCosts
  try {
    emitProgress(onProgress, '[3/4] กำลังดึงข้อมูลค่าใช้จ่ายคงที่ (FixedCosts)...');
    const [legacyFixedCosts, existingFixedCosts] = await Promise.all([
      fetchLegacyGoogleSheet('FixedCosts'),
      getFixedCosts()
    ]);

    const existingIds = new Set(
      existingFixedCosts.map((fc) => String(fc.id || '').trim()).filter(Boolean)
    );
    const existingCompositeKeys = new Set(
      existingFixedCosts.map((fc) => makeFixedCostCompositeKey(fc))
    );

    emitProgress(
      onProgress,
      `[3/4] พบข้อมูล FixedCosts จาก Google Sheets ${legacyFixedCosts.length} รายการ (ใน Firestore มีอยู่แล้ว ${existingFixedCosts.length} รายการ)`
    );

    for (let idx = 0; idx < legacyFixedCosts.length; idx++) {
      const row = legacyFixedCosts[idx];
      if (isBlankRow(row)) {
        result.fixedCosts.skipped += 1;
        continue;
      }

      const dto = FixedCostDTO.fromLegacySheet(row, idx);
      const { valid, errors } = dto.validate();
      if (!valid) {
        result.fixedCosts.skipped += 1;
        result.errors.push(`FixedCosts แถวที่ ${idx + 1} (${dto.name || 'ไม่ระบุชื่อ'}): ${errors.join(', ')}`);
        continue;
      }

      const compositeKey = makeFixedCostCompositeKey(dto);
      if ((dto.id && existingIds.has(dto.id)) || existingCompositeKeys.has(compositeKey)) {
        result.fixedCosts.skipped += 1;
        continue;
      }

      try {
        const created = await createFixedCost(dto);
        if (created?.id) existingIds.add(created.id);
        if (dto.id) existingIds.add(dto.id);
        existingCompositeKeys.add(compositeKey);
        result.fixedCosts.added += 1;
      } catch (err) {
        result.fixedCosts.skipped += 1;
        result.errors.push(`FixedCosts "${dto.name}": ${err?.message || String(err)}`);
      }
    }

    emitProgress(
      onProgress,
      `[3/4] เสร็จสิ้น FixedCosts: เพิ่มใหม่ ${result.fixedCosts.added}, ข้ามซ้ำ/ไม่สมบูรณ์ ${result.fixedCosts.skipped}`
    );
  } catch (err) {
    const msg = `FixedCosts: ไม่สามารถย้ายข้อมูลได้ (${err?.message || String(err)})`;
    result.errors.push(msg);
    emitProgress(onProgress, `[3/4] ข้อผิดพลาด: ${msg}`);
  }

  // 4. Migrate Data -> transactions
  try {
    emitProgress(onProgress, '[4/4] กำลังดึงข้อมูลรายการใช้จ่าย (Data -> transactions)...');
    const [legacyRows, existingTxs] = await Promise.all([
      fetchLegacyGoogleSheet('Data'),
      getTransactions()
    ]);

    const existingLegacyKeys = new Set();
    const existingFallbackCounts = new Map();

    for (const tx of existingTxs) {
      if (tx.legacyKey) {
        existingLegacyKeys.add(String(tx.legacyKey).trim());
      } else {
        const fbKey = makeTransactionFallbackKey(tx);
        existingFallbackCounts.set(fbKey, (existingFallbackCounts.get(fbKey) || 0) + 1);
      }
    }

    emitProgress(
      onProgress,
      `[4/4] พบข้อมูล Data จาก Google Sheets ${legacyRows.length} รายการ (ใน Firestore มีอยู่แล้ว ${existingTxs.length} รายการ)`
    );

    const toCreate = [];

    for (let idx = 0; idx < legacyRows.length; idx++) {
      const row = legacyRows[idx];
      if (isBlankRow(row)) {
        result.transactions.skipped += 1;
        continue;
      }

      const dto = TransactionDTO.fromLegacySheet(row, idx);
      const { valid, errors } = dto.validate();
      if (!valid) {
        result.transactions.skipped += 1;
        result.errors.push(`Data แถวที่ ${idx + 1}: ${errors.join(', ')}`);
        continue;
      }

      if (dto.legacyKey && existingLegacyKeys.has(dto.legacyKey)) {
        result.transactions.skipped += 1;
        continue;
      }

      const fbKey = makeTransactionFallbackKey(dto);
      const remainingFallback = existingFallbackCounts.get(fbKey) || 0;
      if (remainingFallback > 0) {
        existingFallbackCounts.set(fbKey, remainingFallback - 1);
        result.transactions.skipped += 1;
        continue;
      }

      if (dto.legacyKey) {
        existingLegacyKeys.add(dto.legacyKey);
      }
      toCreate.push(dto);
    }

    if (toCreate.length > 0) {
      const totalChunks = Math.ceil(toCreate.length / TX_CHUNK_SIZE);
      for (let i = 0; i < toCreate.length; i += TX_CHUNK_SIZE) {
        const chunkIndex = Math.floor(i / TX_CHUNK_SIZE) + 1;
        const chunk = toCreate.slice(i, i + TX_CHUNK_SIZE);
        emitProgress(
          onProgress,
          `[4/4] กำลังบันทึกรายการใช้จ่ายชุดที่ ${chunkIndex}/${totalChunks} (${chunk.length} รายการ)...`
        );
        try {
          const written = await createTransactionsBatch(chunk);
          result.transactions.added += written.length;
        } catch (err) {
          result.transactions.skipped += chunk.length;
          result.errors.push(
            `Transactions ชุดที่ ${chunkIndex}/${totalChunks}: ${err?.message || String(err)}`
          );
        }
      }
    }

    emitProgress(
      onProgress,
      `[4/4] เสร็จสิ้น Transactions: เพิ่มใหม่ ${result.transactions.added}, ข้ามซ้ำ/ไม่สมบูรณ์ ${result.transactions.skipped}`
    );
  } catch (err) {
    const msg = `Data/Transactions: ไม่สามารถย้ายข้อมูลได้ (${err?.message || String(err)})`;
    result.errors.push(msg);
    emitProgress(onProgress, `[4/4] ข้อผิดพลาด: ${msg}`);
  }

  emitProgress(onProgress, 'การย้ายข้อมูลเสร็จสมบูรณ์!');
  return result;
}

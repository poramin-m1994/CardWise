/**
 * Pure ES Module reporting utilities for CardWise.
 * Works directly in both modern browsers and Node.js with zero external dependencies.
 */

import { beToIsoDate, isoToBeDate, normalizeTimestamp } from './dto/date-utils.js';

const BE_OFFSET = 543;
const BE_YEAR_THRESHOLD = 2400;

/**
 * Pad a number to 2 digits.
 * @param {number} n
 * @returns {string}
 */
function pad2(n) {
  return String(n).padStart(2, '0');
}

/**
 * Round a numeric value to 2 decimal places cleanly (no -0 or float noise).
 * @param {unknown} value
 * @returns {number}
 */
function roundMoney(value) {
  const num = Number(value);
  if (!Number.isFinite(num)) return 0;
  const rounded = Math.round(num * 100) / 100;
  return Object.is(rounded, -0) ? 0 : rounded;
}

/**
 * Parse a numeric input (number or comma-formatted string). Returns 0 if invalid.
 * @param {unknown} value
 * @returns {number}
 */
function parseSafeAmount(value) {
  if (typeof value === 'number') {
    return Number.isFinite(value) ? value : 0;
  }
  if (typeof value === 'string') {
    const cleaned = value.trim().replace(/,/g, '');
    if (!cleaned) return 0;
    const parsed = Number(cleaned);
    return Number.isFinite(parsed) ? parsed : 0;
  }
  return 0;
}

/**
 * Validate a strict canonical ISO date string `YYYY-MM-DD`.
 * @param {string} value
 * @returns {boolean}
 */
function isValidIsoDateString(value) {
  if (typeof value !== 'string') return false;
  const trimmed = value.trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) return false;
  return beToIsoDate(trimmed) === trimmed;
}

/**
 * Format Gregorian year, month (1-12), day (1-31) into `YYYY-MM-DD`.
 * @param {number} year
 * @param {number} month
 * @param {number} day
 * @returns {string}
 */
function formatIsoDate(year, month, day) {
  return `${String(year).padStart(4, '0')}-${pad2(month)}-${pad2(day)}`;
}

/**
 * Return the last day (28-31) of the given Gregorian year and month (1-12).
 * @param {number} year
 * @param {number} month
 * @returns {number}
 */
function getLastDayOfMonth(year, month) {
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

/**
 * Format a Date object into Thai Buddhist Era timestamp `DD/MM/YYYY HH:mm`.
 * @param {Date|string|number} value
 * @returns {string}
 */
function formatGeneratedAtText(value) {
  const d = value instanceof Date ? value : new Date(value);
  const safeDate = Number.isNaN(d.getTime()) ? new Date() : d;
  const dateBe = isoToBeDate(
    formatIsoDate(safeDate.getFullYear(), safeDate.getMonth() + 1, safeDate.getDate())
  );
  const timeText = `${pad2(safeDate.getHours())}:${pad2(safeDate.getMinutes())}`;
  return `${dateBe} ${timeText}`.trim();
}

/**
 * Return canonical `YYYY-MM-DD` date from `tx?.dateIso || tx?.date` using `beToIsoDate`, or `''`.
 *
 * @param {object|null|undefined} tx
 * @returns {string}
 */
export function getTransactionIsoDate(tx) {
  if (!tx || typeof tx !== 'object') return '';
  if (tx.dateIso) {
    const fromIso = beToIsoDate(tx.dateIso);
    if (fromIso) return fromIso;
  }
  if (tx.date) {
    return beToIsoDate(tx.date);
  }
  return '';
}

/**
 * Validate a pair of ISO `YYYY-MM-DD` start/end dates.
 *
 * @param {string} [startDate='']
 * @param {string} [endDate='']
 * @param {{ requireBoth?: boolean }} [options]
 * @returns {{ valid: boolean, error: string }}
 */
export function validateDateRange(startDate = '', endDate = '', { requireBoth = false } = {}) {
  const start = startDate === null || startDate === undefined ? '' : String(startDate).trim();
  const end = endDate === null || endDate === undefined ? '' : String(endDate).trim();

  if (requireBoth && (!start || !end)) {
    return {
      valid: false,
      error: 'กรุณาเลือกวันที่เริ่มต้นและวันที่สิ้นสุด'
    };
  }

  if (start && !isValidIsoDateString(start)) {
    return {
      valid: false,
      error: 'รูปแบบวันที่เริ่มต้นไม่ถูกต้อง'
    };
  }

  if (end && !isValidIsoDateString(end)) {
    return {
      valid: false,
      error: 'รูปแบบวันที่สิ้นสุดไม่ถูกต้อง'
    };
  }

  if (start && end && start > end) {
    return {
      valid: false,
      error: 'วันที่เริ่มต้นต้องไม่มากกว่าวันที่สิ้นสุด'
    };
  }

  return { valid: true, error: '' };
}

/**
 * Filter transactions by search query, exact category, exact card, and inclusive ISO date range.
 *
 * @param {Array<object>} [transactions=[]]
 * @param {{ query?: string, category?: string, card?: string, startDate?: string, endDate?: string }} [filters]
 * @returns {Array<object>}
 */
export function filterTransactions(
  transactions = [],
  { query = '', category = '', card = '', startDate = '', endDate = '' } = {}
) {
  if (!Array.isArray(transactions) || transactions.length === 0) return [];

  const normalizedQuery = query ? String(query).trim().toLowerCase() : '';
  const normalizedCategory = category ? String(category).trim() : '';
  const normalizedCard = card ? String(card).trim() : '';
  const start = startDate ? String(startDate).trim() : '';
  const end = endDate ? String(endDate).trim() : '';
  const hasDateFilter = Boolean(start || end);

  return transactions.filter((tx) => {
    if (!tx || typeof tx !== 'object') return false;

    if (hasDateFilter) {
      const txIso = getTransactionIsoDate(tx);
      if (!txIso) return false;
      if (start && txIso < start) return false;
      if (end && txIso > end) return false;
    }

    if (normalizedCategory) {
      const txCategory = tx.category !== undefined && tx.category !== null ? String(tx.category).trim() : '';
      if (txCategory !== normalizedCategory) return false;
    }

    if (normalizedCard) {
      const txCard = tx.card !== undefined && tx.card !== null ? String(tx.card).trim() : '';
      if (txCard !== normalizedCard) return false;
    }

    if (normalizedQuery) {
      const note = tx.note !== undefined && tx.note !== null ? String(tx.note).toLowerCase() : '';
      const cat = tx.category !== undefined && tx.category !== null ? String(tx.category).toLowerCase() : '';
      const crd = tx.card !== undefined && tx.card !== null ? String(tx.card).toLowerCase() : '';
      if (
        !note.includes(normalizedQuery) &&
        !cat.includes(normalizedQuery) &&
        !crd.includes(normalizedQuery)
      ) {
        return false;
      }
    }

    return true;
  });
}

/**
 * Compute `{ startDate, endDate }` in `YYYY-MM-DD` for common report presets.
 *
 * Supported presets:
 * - `'selected_month'`: 1st to last day of `selectedYear`/`selectedMonth` (fallback to `today`'s month)
 * - `'this_month'`: 1st to last day of `today`'s month
 * - `'last_3_months'`: 1st day of (today's month - 2 months) through `today`'s ISO date
 * - `'this_year'`: `YYYY-01-01` to `YYYY-12-31` of `today`'s year
 *
 * @param {string} presetKey
 * @param {{ selectedYear?: number, selectedMonth?: number, today?: Date }} [options]
 * @returns {{ startDate: string, endDate: string }}
 */
export function getDateRangePreset(
  presetKey,
  { selectedYear, selectedMonth, today = new Date() } = {}
) {
  const refDate = today instanceof Date && !Number.isNaN(today.getTime()) ? today : new Date();
  const todayYear = refDate.getFullYear();
  const todayMonth = refDate.getMonth() + 1;
  const todayDay = refDate.getDate();

  switch (presetKey) {
    case 'selected_month': {
      let year = Number(selectedYear);
      if (Number.isInteger(year) && year >= BE_YEAR_THRESHOLD) {
        year -= BE_OFFSET;
      }
      if (!Number.isInteger(year) || year < 1000 || year > 9999) {
        year = todayYear;
      }

      const monthNum = Number(selectedMonth);
      const month = Number.isInteger(monthNum) && monthNum >= 1 && monthNum <= 12
        ? monthNum
        : todayMonth;

      return {
        startDate: formatIsoDate(year, month, 1),
        endDate: formatIsoDate(year, month, getLastDayOfMonth(year, month))
      };
    }

    case 'this_month': {
      return {
        startDate: formatIsoDate(todayYear, todayMonth, 1),
        endDate: formatIsoDate(todayYear, todayMonth, getLastDayOfMonth(todayYear, todayMonth))
      };
    }

    case 'last_3_months': {
      const startObj = new Date(Date.UTC(todayYear, todayMonth - 1 - 2, 1));
      const startYear = startObj.getUTCFullYear();
      const startMonth = startObj.getUTCMonth() + 1;
      return {
        startDate: formatIsoDate(startYear, startMonth, 1),
        endDate: formatIsoDate(todayYear, todayMonth, todayDay)
      };
    }

    case 'this_year': {
      return {
        startDate: formatIsoDate(todayYear, 1, 1),
        endDate: formatIsoDate(todayYear, 12, 31)
      };
    }

    default:
      return { startDate: '', endDate: '' };
  }
}

/**
 * Build sorted breakdown rows for a grouping key (category or card).
 *
 * @param {Array<{ amount: number }>} items
 * @param {(item: object) => string} getKey
 * @returns {Array<{ name: string, count: number, total: number, positiveTotal: number, negativeTotal: number, percent: number }>}
 */
function buildGroupBreakdown(items, getKey) {
  const map = new Map();

  for (const item of items) {
    const name = getKey(item);
    let entry = map.get(name);
    if (!entry) {
      entry = {
        name,
        count: 0,
        total: 0,
        positiveTotal: 0,
        negativeTotal: 0,
        percent: 0
      };
      map.set(name, entry);
    }

    entry.count += 1;
    entry.total += item.amount;
    if (item.amount > 0) {
      entry.positiveTotal += item.amount;
    } else if (item.amount < 0) {
      entry.negativeTotal += item.amount;
    }
  }

  const rows = Array.from(map.values()).map((entry) => ({
    name: entry.name,
    count: entry.count,
    total: roundMoney(entry.total),
    positiveTotal: roundMoney(entry.positiveTotal),
    negativeTotal: roundMoney(entry.negativeTotal),
    percent: 0
  }));

  const totalAbsVolume = rows.reduce((sum, row) => sum + Math.abs(row.total), 0);
  if (totalAbsVolume > 0) {
    for (const row of rows) {
      row.percent = roundMoney((Math.abs(row.total) / totalAbsVolume) * 100);
    }
  }

  rows.sort((a, b) => {
    const absDiff = Math.abs(b.total) - Math.abs(a.total);
    if (absDiff !== 0) return absDiff;
    const countDiff = b.count - a.count;
    if (countDiff !== 0) return countDiff;
    return a.name.localeCompare(b.name, 'th');
  });

  return rows;
}

/**
 * Build structured report data (meta, summary, byCategory, byCard, normalized transactions).
 *
 * @param {Array<object>} [transactions=[]]
 * @param {{ startDate?: string, endDate?: string, category?: string, card?: string, generatedAt?: Date }} [options]
 * @returns {{
 *   meta: {
 *     startDate: string,
 *     endDate: string,
 *     startDateBe: string,
 *     endDateBe: string,
 *     categoryLabel: string,
 *     cardLabel: string,
 *     generatedAtText: string
 *   },
 *   summary: {
 *     count: number,
 *     netTotal: number,
 *     positiveTotal: number,
 *     negativeTotal: number,
 *     positiveCount: number,
 *     negativeCount: number
 *   },
 *   byCategory: Array<{ name: string, count: number, total: number, positiveTotal: number, negativeTotal: number, percent: number }>,
 *   byCard: Array<{ name: string, count: number, total: number, positiveTotal: number, negativeTotal: number, percent: number }>,
 *   transactions: Array<{ id: string|null, date: string, dateIso: string, dateBe: string, card: string, category: string, note: string, amount: number }>
 * }}
 */
export function buildReportData(
  transactions = [],
  { startDate = '', endDate = '', category = '', card = '', generatedAt = new Date() } = {}
) {
  const cleanStart = startDate ? String(startDate).trim() : '';
  const cleanEnd = endDate ? String(endDate).trim() : '';
  const cleanCategory = category ? String(category).trim() : '';
  const cleanCard = card ? String(card).trim() : '';

  const matched = filterTransactions(transactions, {
    startDate: cleanStart,
    endDate: cleanEnd,
    category: cleanCategory,
    card: cleanCard
  });

  const decorated = matched.map((tx) => {
    const dateIso = getTransactionIsoDate(tx);
    const dateBe = dateIso
      ? isoToBeDate(dateIso)
      : (tx?.date !== undefined && tx?.date !== null ? String(tx.date).trim() : '');
    const rawDate = tx?.date !== undefined && tx?.date !== null ? String(tx.date).trim() : '';
    const amount = roundMoney(parseSafeAmount(tx?.amount));
    const createdAtIso = normalizeTimestamp(tx?.createdAt) || '';

    return {
      createdAtIso,
      normalized: {
        id: tx?.id !== undefined && tx?.id !== null && String(tx.id).trim() !== ''
          ? String(tx.id).trim()
          : null,
        date: rawDate || dateBe,
        dateIso,
        dateBe,
        card: tx?.card !== undefined && tx?.card !== null ? String(tx.card).trim() : '',
        category: tx?.category !== undefined && tx?.category !== null ? String(tx.category).trim() : '',
        note: tx?.note !== undefined && tx?.note !== null ? String(tx.note).trim() : '',
        amount
      }
    };
  });

  decorated.sort((a, b) => {
    if (b.normalized.dateIso !== a.normalized.dateIso) {
      return b.normalized.dateIso > a.normalized.dateIso ? 1 : -1;
    }
    if (b.createdAtIso !== a.createdAtIso) {
      return b.createdAtIso > a.createdAtIso ? 1 : -1;
    }
    return 0;
  });

  const normalizedTransactions = decorated.map((item) => item.normalized);

  let netTotal = 0;
  let positiveTotal = 0;
  let negativeTotal = 0;
  let positiveCount = 0;
  let negativeCount = 0;

  for (const tx of normalizedTransactions) {
    netTotal += tx.amount;
    if (tx.amount > 0) {
      positiveTotal += tx.amount;
      positiveCount += 1;
    } else if (tx.amount < 0) {
      negativeTotal += tx.amount;
      negativeCount += 1;
    }
  }

  const summary = {
    count: normalizedTransactions.length,
    netTotal: roundMoney(netTotal),
    positiveTotal: roundMoney(positiveTotal),
    negativeTotal: roundMoney(negativeTotal),
    positiveCount,
    negativeCount
  };

  const byCategory = buildGroupBreakdown(
    normalizedTransactions,
    (tx) => tx.category || 'ทั่วไป'
  );

  const byCard = buildGroupBreakdown(
    normalizedTransactions,
    (tx) => tx.card || 'ไม่ระบุบัตร'
  );

  const meta = {
    startDate: cleanStart,
    endDate: cleanEnd,
    startDateBe: isoToBeDate(cleanStart),
    endDateBe: isoToBeDate(cleanEnd),
    categoryLabel: cleanCategory || 'ทุกหมวดหมู่',
    cardLabel: cleanCard || 'ทุกบัตร',
    generatedAtText: formatGeneratedAtText(generatedAt)
  };

  return {
    meta,
    summary,
    byCategory,
    byCard,
    transactions: normalizedTransactions
  };
}

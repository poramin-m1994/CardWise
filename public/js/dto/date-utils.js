/**
 * Pure ES Module date & migration-key utilities for CardWise DTOs.
 * Works directly in both modern browsers and Node.js with zero dependencies.
 */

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
 * Validate a Gregorian calendar date (year, month 1..12, day 1..31).
 * Uses UTC so local DST transitions cannot affect validation.
 * @param {number} year
 * @param {number} month
 * @param {number} day
 * @returns {boolean}
 */
function isValidCalendarDate(year, month, day) {
  if (!Number.isInteger(year) || !Number.isInteger(month) || !Number.isInteger(day)) {
    return false;
  }
  if (year < 1000 || year > 9999 || month < 1 || month > 12 || day < 1 || day > 31) {
    return false;
  }
  const d = new Date(Date.UTC(year, month - 1, day));
  return (
    d.getUTCFullYear() === year &&
    d.getUTCMonth() === month - 1 &&
    d.getUTCDate() === day
  );
}

/**
 * Convert Thai Buddhist Era `DD/MM/YYYY` (e.g. "07/12/2569") to ISO `"2026-12-07"`.
 * Also handles AD `DD/MM/YYYY` (year < 2400) and already-ISO `YYYY-MM-DD` gracefully.
 * Returns `""` if invalid or empty.
 *
 * @param {string|Date|null|undefined} beDateStr
 * @returns {string}
 */
export function beToIsoDate(beDateStr) {
  if (beDateStr === null || beDateStr === undefined) return '';

  if (beDateStr instanceof Date) {
    if (Number.isNaN(beDateStr.getTime())) return '';
    return `${beDateStr.getFullYear()}-${pad2(beDateStr.getMonth() + 1)}-${pad2(beDateStr.getDate())}`;
  }

  const raw = String(beDateStr).trim();
  if (!raw) return '';

  // Strip optional time portion (e.g. "2026-12-07T10:30:00Z" or "07/12/2569 10:30")
  const datePart = raw.split(/[T ]/)[0];

  // Match ISO format: YYYY-MM-DD (or YYYY/MM/DD when first segment is 4 digits)
  const isoMatch = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(datePart);
  if (isoMatch) {
    let year = Number(isoMatch[1]);
    const month = Number(isoMatch[2]);
    const day = Number(isoMatch[3]);
    if (year >= BE_YEAR_THRESHOLD) year -= BE_OFFSET;
    if (!isValidCalendarDate(year, month, day)) return '';
    return `${String(year).padStart(4, '0')}-${pad2(month)}-${pad2(day)}`;
  }

  // Match DD/MM/YYYY or DD-MM-YYYY or DD.MM.YYYY
  const dmyMatch = /^(\d{1,2})[\/\-.](\d{1,2})[\/\-.](\d{4})$/.exec(datePart);
  if (dmyMatch) {
    const day = Number(dmyMatch[1]);
    const month = Number(dmyMatch[2]);
    let year = Number(dmyMatch[3]);
    if (year >= BE_YEAR_THRESHOLD) year -= BE_OFFSET;
    if (!isValidCalendarDate(year, month, day)) return '';
    return `${String(year).padStart(4, '0')}-${pad2(month)}-${pad2(day)}`;
  }

  return '';
}

/**
 * Convert ISO `"2026-12-07"` (or ISO timestamp) to Thai Buddhist Era `"07/12/2569"`.
 * Returns `""` if invalid or empty.
 *
 * @param {string|Date|null|undefined} isoDateStr
 * @returns {string}
 */
export function isoToBeDate(isoDateStr) {
  if (isoDateStr === null || isoDateStr === undefined) return '';

  if (isoDateStr instanceof Date) {
    return formatBeDate(isoDateStr);
  }

  const raw = String(isoDateStr).trim();
  if (!raw) return '';

  const datePart = raw.split(/[T ]/)[0];
  const match = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(datePart);
  if (!match) return '';

  let year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);

  // Normalize to Gregorian for calendar validation (handles leap years accurately)
  const adYear = year >= BE_YEAR_THRESHOLD ? year - BE_OFFSET : year;
  if (!isValidCalendarDate(adYear, month, day)) return '';

  const beYear = adYear + BE_OFFSET;
  return `${pad2(day)}/${pad2(month)}/${beYear}`;
}

/**
 * Parse a BE `DD/MM/YYYY` (or AD `DD/MM/YYYY` or ISO `YYYY-MM-DD`) string into a JS Date
 * at local midnight (00:00:00.000), or `null` if invalid/empty.
 *
 * @param {string|Date|null|undefined} beDateStr
 * @returns {Date|null}
 */
export function parseBeDate(beDateStr) {
  const iso = beToIsoDate(beDateStr);
  if (!iso) return null;

  const [year, month, day] = iso.split('-').map(Number);
  const d = new Date(0);
  d.setFullYear(year, month - 1, day);
  d.setHours(0, 0, 0, 0);
  if (Number.isNaN(d.getTime())) return null;
  return d;
}

/**
 * Format a JS Date as Thai Buddhist Era `DD/MM/YYYY`.
 * Returns `""` if invalid.
 *
 * @param {Date} date
 * @returns {string}
 */
export function formatBeDate(date) {
  if (!(date instanceof Date) || Number.isNaN(date.getTime())) return '';
  const day = pad2(date.getDate());
  const month = pad2(date.getMonth() + 1);
  const beYear = date.getFullYear() + BE_OFFSET;
  return `${day}/${month}/${beYear}`;
}

/**
 * Return today's date in Thai Buddhist Era `DD/MM/YYYY`.
 *
 * @returns {string}
 */
export function todayBeDate() {
  return formatBeDate(new Date());
}

/**
 * Normalize a timestamp-like value (ISO string, Firestore Timestamp, JS Date, or null/undefined)
 * into an ISO 8601 string or `null`.
 *
 * @param {string|Date|{toDate?: Function, seconds?: number}|null|undefined} value
 * @returns {string|null}
 */
export function normalizeTimestamp(value) {
  if (value === null || value === undefined || value === '') return null;
  if (typeof value === 'string') return value.trim() || null;
  if (value instanceof Date) {
    return Number.isNaN(value.getTime()) ? null : value.toISOString();
  }
  if (typeof value === 'object') {
    if (typeof value.toDate === 'function') {
      const d = value.toDate();
      return d instanceof Date && !Number.isNaN(d.getTime()) ? d.toISOString() : null;
    }
    if (typeof value.seconds === 'number' && Number.isFinite(value.seconds)) {
      const ms = value.seconds * 1000 + Math.floor((value.nanoseconds || 0) / 1e6);
      const d = new Date(ms);
      return Number.isNaN(d.getTime()) ? null : d.toISOString();
    }
  }
  return null;
}

/**
 * Generate a deterministic FNV-1a 32-bit hex key for idempotent migration deduplication.
 * Safe to use as a Firestore document ID or field value.
 *
 * @param {Array<unknown>|unknown} parts
 * @returns {string}
 */
export function generateLegacyKey(parts) {
  const list = Array.isArray(parts) ? parts : [parts];
  const normalized = list
    .map((p) => (p === null || p === undefined ? '' : String(p).trim().toLowerCase()))
    .join('|');

  const bytes = new TextEncoder().encode(normalized);
  let hash = 0x811c9dc5; // FNV-1a 32-bit offset basis
  for (let i = 0; i < bytes.length; i++) {
    hash ^= bytes[i];
    hash = Math.imul(hash, 0x01000193); // FNV prime
  }

  const hex = (hash >>> 0).toString(16).padStart(8, '0');
  return `leg_${hex}`;
}

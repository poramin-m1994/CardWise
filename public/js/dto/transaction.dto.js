import {
  beToIsoDate,
  isoToBeDate,
  normalizeTimestamp,
  generateLegacyKey
} from './date-utils.js';

/**
 * Parse a numeric input (number or numeric string with optional commas).
 * Returns NaN if empty or non-numeric.
 * @param {unknown} value
 * @returns {number}
 */
function parseAmount(value) {
  if (typeof value === 'number') return value;
  if (typeof value === 'string') {
    const cleaned = value.trim().replace(/,/g, '');
    if (cleaned === '') return NaN;
    return Number(cleaned);
  }
  return NaN;
}

/**
 * Transaction DTO (`Data` sheet -> `transactions` Firestore collection).
 */
export class TransactionDTO {
  /**
   * @param {object} [data={}]
   */
  constructor(data = {}) {
    const src = data && typeof data === 'object' ? data : {};

    this.id = src.id !== undefined && src.id !== null && String(src.id).trim() !== ''
      ? String(src.id).trim()
      : null;

    // Normalize date (BE DD/MM/YYYY) <-> dateIso (ISO YYYY-MM-DD)
    const rawDate = src.date !== undefined && src.date !== null ? String(src.date).trim() : '';
    const rawDateIso = src.dateIso !== undefined && src.dateIso !== null ? String(src.dateIso).trim() : '';

    if (rawDate) {
      const derivedIso = beToIsoDate(rawDate);
      if (derivedIso) {
        this.date = isoToBeDate(derivedIso);
        this.dateIso = rawDateIso && beToIsoDate(rawDateIso) === derivedIso ? derivedIso : derivedIso;
      } else {
        this.date = rawDate;
        this.dateIso = rawDateIso ? beToIsoDate(rawDateIso) : '';
      }
    } else if (rawDateIso) {
      const derivedIso = beToIsoDate(rawDateIso);
      if (derivedIso) {
        this.dateIso = derivedIso;
        this.date = isoToBeDate(derivedIso);
      } else {
        this.date = '';
        this.dateIso = rawDateIso;
      }
    } else {
      this.date = '';
      this.dateIso = '';
    }

    this.amount = parseAmount(src.amount);
    this.card = src.card !== undefined && src.card !== null ? String(src.card).trim() : '';
    this.category = src.category !== undefined && src.category !== null ? String(src.category).trim() : '';
    this.note = src.note !== undefined && src.note !== null ? String(src.note).trim() : '';

    this.fixedCostId =
      src.fixedCostId !== undefined && src.fixedCostId !== null && String(src.fixedCostId).trim() !== ''
        ? String(src.fixedCostId).trim()
        : null;

    this.legacyKey =
      src.legacyKey !== undefined && src.legacyKey !== null && String(src.legacyKey).trim() !== ''
        ? String(src.legacyKey).trim()
        : null;

    this.createdAt = normalizeTimestamp(src.createdAt);
    this.updatedAt = normalizeTimestamp(src.updatedAt);
  }

  /**
   * Validate all fields and return `{ valid, errors }`.
   * @returns {{ valid: boolean, errors: string[] }}
   */
  validate() {
    const errors = [];

    if (!this.date) {
      errors.push('date is required');
    } else if (!beToIsoDate(this.date)) {
      errors.push(`date "${this.date}" is not a valid BE DD/MM/YYYY date`);
    }

    if (!this.dateIso || !/^\d{4}-\d{2}-\d{2}$/.test(this.dateIso)) {
      errors.push('dateIso must be a valid YYYY-MM-DD date');
    }

    if (typeof this.amount !== 'number' || !Number.isFinite(this.amount)) {
      errors.push('amount must be a finite number');
    }

    if (typeof this.card !== 'string') {
      errors.push('card must be a string');
    }

    if (typeof this.category !== 'string') {
      errors.push('category must be a string');
    }

    if (typeof this.note !== 'string') {
      errors.push('note must be a string');
    }

    if (this.fixedCostId !== null && typeof this.fixedCostId !== 'string') {
      errors.push('fixedCostId must be a string or null');
    }

    if (this.legacyKey !== null && typeof this.legacyKey !== 'string') {
      errors.push('legacyKey must be a string or null');
    }

    return { valid: errors.length === 0, errors };
  }

  /**
   * Throw an Error if validation fails; otherwise return `this`.
   * @returns {TransactionDTO}
   */
  assertValid() {
    const { valid, errors } = this.validate();
    if (!valid) {
      throw new Error(`Invalid TransactionDTO: ${errors.join('; ')}`);
    }
    return this;
  }

  /**
   * Serialize to a plain Firestore document object (without `id`, omitting undefined).
   * @returns {object}
   */
  toFirestore() {
    const nowIso = new Date().toISOString();
    const doc = {
      date: this.date,
      dateIso: this.dateIso || beToIsoDate(this.date),
      amount: this.amount,
      card: this.card,
      category: this.category,
      note: this.note,
      fixedCostId: this.fixedCostId,
      legacyKey: this.legacyKey,
      createdAt: this.createdAt || nowIso,
      updatedAt: nowIso
    };

    return Object.fromEntries(Object.entries(doc).filter(([, v]) => v !== undefined));
  }

  /**
   * Hydrate a TransactionDTO from a Firestore DocumentSnapshot.
   * Resilient to partial legacy/test docs such as `{ date: "07/12/2569" }`.
   *
   * @param {object} snapshot
   * @param {object} [options]
   * @returns {TransactionDTO}
   */
  static fromFirestore(snapshot, options) {
    const data = snapshot && typeof snapshot.data === 'function'
      ? snapshot.data(options) || {}
      : (snapshot && typeof snapshot === 'object' ? snapshot : {});

    const parsedAmount = parseAmount(data.amount);
    const safeAmount = Number.isFinite(parsedAmount) ? parsedAmount : 0;

    return new TransactionDTO({
      id: snapshot?.id ?? data.id ?? null,
      date: data.date ?? '',
      dateIso: data.dateIso ?? (data.date ? beToIsoDate(data.date) : ''),
      amount: safeAmount,
      card: data.card ?? '',
      category: data.category ?? '',
      note: data.note ?? '',
      fixedCostId: data.fixedCostId ?? null,
      legacyKey: data.legacyKey ?? null,
      createdAt: data.createdAt ?? null,
      updatedAt: data.updatedAt ?? null
    });
  }

  /**
   * Convert a legacy Google Sheets `Data` row into a TransactionDTO with a deterministic `legacyKey`.
   *
   * @param {object} row
   * @param {number} [rowIndex=0]
   * @returns {TransactionDTO}
   */
  static fromLegacySheet(row, rowIndex = 0) {
    const src = row && typeof row === 'object' ? row : {};
    const rawDate = src.date ?? src.Date ?? '';
    const rawAmount = src.amount ?? src.Amount;
    const rawCard = src.card ?? src.Card ?? '';
    const rawCategory = src.category ?? src.Category ?? '';
    const rawNote = src.note ?? src.Note ?? '';

    const dateIso = beToIsoDate(rawDate);
    const parsedAmount = parseAmount(rawAmount);
    const legacyKey = generateLegacyKey([
      'tx',
      dateIso || String(rawDate).trim(),
      Number.isFinite(parsedAmount) ? parsedAmount : '',
      rawCard,
      rawCategory,
      rawNote,
      rowIndex
    ]);

    return new TransactionDTO({
      date: rawDate,
      dateIso,
      amount: parsedAmount,
      card: rawCard,
      category: rawCategory,
      note: rawNote,
      fixedCostId: src.fixedCostId ?? null,
      legacyKey
    });
  }
}

/**
 * Firestore DataConverter for `transactions`.
 */
export const transactionConverter = {
  toFirestore(model) {
    const dto = model instanceof TransactionDTO ? model : new TransactionDTO(model);
    dto.assertValid();
    return dto.toFirestore();
  },
  fromFirestore(snapshot, options) {
    return TransactionDTO.fromFirestore(snapshot, options);
  }
};

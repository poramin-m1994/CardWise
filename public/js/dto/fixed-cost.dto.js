import {
  beToIsoDate,
  isoToBeDate,
  todayBeDate,
  normalizeTimestamp
} from './date-utils.js';

export const FIXED_COST_TYPES = Object.freeze(['ทั่วไป', 'ผ่อนบัตร']);

/**
 * Parse an optional non-negative target amount.
 * Returns `null` when empty/null/undefined; returns parsed number (possibly NaN) otherwise.
 * @param {unknown} value
 * @returns {number|null}
 */
function parseTargetAmount(value) {
  if (value === null || value === undefined) return null;
  if (typeof value === 'string') {
    const cleaned = value.trim().replace(/,/g, '');
    if (cleaned === '') return null;
    return Number(cleaned);
  }
  if (typeof value === 'number') return value;
  return NaN;
}

/**
 * Parse due_day value into a number or null.
 * @param {unknown} value
 * @returns {number|null}
 */
function parseDueDay(value) {
  if (value === null || value === undefined || value === '') return null;
  const n = typeof value === 'number' ? value : Number(String(value).trim());
  return Number.isNaN(n) ? NaN : n;
}

/**
 * FixedCost DTO (`FixedCosts` sheet -> `fixedCosts` Firestore collection).
 */
export class FixedCostDTO {
  /**
   * @param {object} [data={}]
   */
  constructor(data = {}) {
    const src = data && typeof data === 'object' ? data : {};

    this.id = src.id !== undefined && src.id !== null && String(src.id).trim() !== ''
      ? String(src.id).trim()
      : null;

    this.name = src.name !== undefined && src.name !== null ? String(src.name).trim() : '';
    this.card = src.card !== undefined && src.card !== null ? String(src.card).trim() : '';
    this.type = src.type !== undefined && src.type !== null && String(src.type).trim() !== ''
      ? String(src.type).trim()
      : 'ทั่วไป';

    this.due_day = parseDueDay(src.due_day);

    // Normalize optional end_date (BE DD/MM/YYYY) <-> endDateIso (ISO YYYY-MM-DD)
    const rawEndDate = src.end_date !== undefined && src.end_date !== null ? String(src.end_date).trim() : '';
    const rawEndDateIso = src.endDateIso !== undefined && src.endDateIso !== null ? String(src.endDateIso).trim() : '';

    if (rawEndDate) {
      const derivedIso = beToIsoDate(rawEndDate);
      if (derivedIso) {
        this.end_date = isoToBeDate(derivedIso);
        this.endDateIso = derivedIso;
      } else {
        this.end_date = rawEndDate;
        this.endDateIso = rawEndDateIso ? beToIsoDate(rawEndDateIso) : '';
      }
    } else if (rawEndDateIso) {
      const derivedIso = beToIsoDate(rawEndDateIso);
      if (derivedIso) {
        this.endDateIso = derivedIso;
        this.end_date = isoToBeDate(derivedIso);
      } else {
        this.end_date = '';
        this.endDateIso = rawEndDateIso;
      }
    } else {
      this.end_date = '';
      this.endDateIso = '';
    }

    this.target_amount = parseTargetAmount(src.target_amount);

    // Normalize created_at (BE DD/MM/YYYY, default today BE)
    const rawCreatedAtBe = src.created_at !== undefined && src.created_at !== null
      ? String(src.created_at).trim()
      : '';
    if (rawCreatedAtBe) {
      const iso = beToIsoDate(rawCreatedAtBe);
      this.created_at = iso ? isoToBeDate(iso) : rawCreatedAtBe;
    } else {
      this.created_at = todayBeDate();
    }

    this.createdAt = normalizeTimestamp(src.createdAt);
    this.updatedAt = normalizeTimestamp(src.updatedAt);
  }

  /**
   * Validate all fields and return `{ valid, errors }`.
   * @returns {{ valid: boolean, errors: string[] }}
   */
  validate() {
    const errors = [];

    if (typeof this.name !== 'string' || this.name.trim().length === 0) {
      errors.push('name is required and must be a non-empty string');
    }

    if (typeof this.card !== 'string') {
      errors.push('card must be a string');
    }

    if (!FIXED_COST_TYPES.includes(this.type)) {
      errors.push(`type must be one of: ${FIXED_COST_TYPES.join(', ')}`);
    }

    if (!Number.isInteger(this.due_day) || this.due_day < 1 || this.due_day > 31) {
      errors.push('due_day must be an integer between 1 and 31');
    }

    if (this.end_date !== '' && !beToIsoDate(this.end_date)) {
      errors.push(`end_date "${this.end_date}" is not a valid BE DD/MM/YYYY date`);
    }

    if (this.endDateIso !== '' && !/^\d{4}-\d{2}-\d{2}$/.test(this.endDateIso)) {
      errors.push(`endDateIso "${this.endDateIso}" is not a valid YYYY-MM-DD date`);
    }

    if (
      this.target_amount !== null &&
      (typeof this.target_amount !== 'number' || !Number.isFinite(this.target_amount) || this.target_amount < 0)
    ) {
      errors.push('target_amount must be a number >= 0 or null');
    }

    if (this.created_at !== '' && !beToIsoDate(this.created_at)) {
      errors.push(`created_at "${this.created_at}" is not a valid BE DD/MM/YYYY date`);
    }

    return { valid: errors.length === 0, errors };
  }

  /**
   * Throw an Error if validation fails; otherwise return `this`.
   * @returns {FixedCostDTO}
   */
  assertValid() {
    const { valid, errors } = this.validate();
    if (!valid) {
      throw new Error(`Invalid FixedCostDTO: ${errors.join('; ')}`);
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
      name: this.name,
      card: this.card,
      type: this.type,
      due_day: this.due_day,
      end_date: this.end_date,
      endDateIso: this.endDateIso || (this.end_date ? beToIsoDate(this.end_date) : ''),
      target_amount: this.target_amount,
      created_at: this.created_at,
      createdAt: this.createdAt || nowIso,
      updatedAt: nowIso
    };

    return Object.fromEntries(Object.entries(doc).filter(([, v]) => v !== undefined));
  }

  /**
   * Hydrate a FixedCostDTO from a Firestore DocumentSnapshot.
   * Resilient to partial legacy docs.
   *
   * @param {object} snapshot
   * @param {object} [options]
   * @returns {FixedCostDTO}
   */
  static fromFirestore(snapshot, options) {
    const data = snapshot && typeof snapshot.data === 'function'
      ? snapshot.data(options) || {}
      : (snapshot && typeof snapshot === 'object' ? snapshot : {});

    const parsedDueDay = parseDueDay(data.due_day);
    const safeDueDay = Number.isInteger(parsedDueDay) && parsedDueDay >= 1 && parsedDueDay <= 31
      ? parsedDueDay
      : 1;

    const parsedTarget = parseTargetAmount(data.target_amount);
    const safeTarget = parsedTarget !== null && Number.isFinite(parsedTarget) && parsedTarget >= 0
      ? parsedTarget
      : null;

    return new FixedCostDTO({
      id: snapshot?.id ?? data.id ?? null,
      name: data.name ?? '',
      card: data.card ?? '',
      type: data.type || 'ทั่วไป',
      due_day: safeDueDay,
      end_date: data.end_date ?? '',
      endDateIso: data.endDateIso ?? (data.end_date ? beToIsoDate(data.end_date) : ''),
      target_amount: safeTarget,
      created_at: data.created_at ?? '',
      createdAt: data.createdAt ?? null,
      updatedAt: data.updatedAt ?? null
    });
  }

  /**
   * Convert a legacy Google Sheets `FixedCosts` row into a FixedCostDTO.
   *
   * @param {object} row
   * @param {number} [rowIndex=0]
   * @returns {FixedCostDTO}
   */
  static fromLegacySheet(row, rowIndex = 0) {
    void rowIndex;
    const src = row && typeof row === 'object' ? row : {};
    return new FixedCostDTO({
      id: src.id ?? src.ID ?? null,
      name: src.name ?? src.Name ?? '',
      card: src.card ?? src.Card ?? '',
      type: src.type ?? src.Type ?? 'ทั่วไป',
      due_day: src.due_day ?? src.dueDay ?? src.DueDay,
      end_date: src.end_date ?? src.endDate ?? src.EndDate ?? '',
      target_amount: src.target_amount ?? src.targetAmount ?? src.TargetAmount ?? null,
      created_at: src.created_at ?? src.createdAt ?? ''
    });
  }
}

/**
 * Firestore DataConverter for `fixedCosts`.
 */
export const fixedCostConverter = {
  toFirestore(model) {
    const dto = model instanceof FixedCostDTO ? model : new FixedCostDTO(model);
    dto.assertValid();
    return dto.toFirestore();
  },
  fromFirestore(snapshot, options) {
    return FixedCostDTO.fromFirestore(snapshot, options);
  }
};

import { normalizeTimestamp } from './date-utils.js';

/**
 * Card DTO (`Cards` sheet -> `cards` Firestore collection).
 */
export class CardDTO {
  /**
   * @param {object} [data={}]
   */
  constructor(data = {}) {
    const src = data && typeof data === 'object' ? data : {};

    this.id = src.id !== undefined && src.id !== null && String(src.id).trim() !== ''
      ? String(src.id).trim()
      : null;

    this.name = src.name !== undefined && src.name !== null ? String(src.name).trim() : '';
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

    return { valid: errors.length === 0, errors };
  }

  /**
   * Throw an Error if validation fails; otherwise return `this`.
   * @returns {CardDTO}
   */
  assertValid() {
    const { valid, errors } = this.validate();
    if (!valid) {
      throw new Error(`Invalid CardDTO: ${errors.join('; ')}`);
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
      createdAt: this.createdAt || nowIso,
      updatedAt: nowIso
    };

    return Object.fromEntries(Object.entries(doc).filter(([, v]) => v !== undefined));
  }

  /**
   * Hydrate a CardDTO from a Firestore DocumentSnapshot.
   * @param {object} snapshot
   * @param {object} [options]
   * @returns {CardDTO}
   */
  static fromFirestore(snapshot, options) {
    const data = snapshot && typeof snapshot.data === 'function'
      ? snapshot.data(options) || {}
      : (snapshot && typeof snapshot === 'object' ? snapshot : {});

    return new CardDTO({
      id: snapshot?.id ?? data.id ?? null,
      name: data.name ?? '',
      createdAt: data.createdAt ?? null,
      updatedAt: data.updatedAt ?? null
    });
  }

  /**
   * Convert a legacy Google Sheets `Cards` row into a CardDTO.
   * @param {object|string} row
   * @param {number} [rowIndex=0]
   * @returns {CardDTO}
   */
  static fromLegacySheet(row, rowIndex = 0) {
    void rowIndex;
    if (typeof row === 'string') {
      return new CardDTO({ name: row });
    }
    const src = row && typeof row === 'object' ? row : {};
    return new CardDTO({
      id: src.id ?? null,
      name: src.name ?? src.Name ?? ''
    });
  }
}

/**
 * Firestore DataConverter for `cards`.
 */
export const cardConverter = {
  toFirestore(model) {
    const dto = model instanceof CardDTO ? model : new CardDTO(model);
    dto.assertValid();
    return dto.toFirestore();
  },
  fromFirestore(snapshot, options) {
    return CardDTO.fromFirestore(snapshot, options);
  }
};

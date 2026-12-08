import { normalizeTimestamp } from './date-utils.js';

/**
 * Category DTO (`Categories` sheet -> `categories` Firestore collection).
 */
export class CategoryDTO {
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
   * @returns {CategoryDTO}
   */
  assertValid() {
    const { valid, errors } = this.validate();
    if (!valid) {
      throw new Error(`Invalid CategoryDTO: ${errors.join('; ')}`);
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
   * Hydrate a CategoryDTO from a Firestore DocumentSnapshot.
   * @param {object} snapshot
   * @param {object} [options]
   * @returns {CategoryDTO}
   */
  static fromFirestore(snapshot, options) {
    const data = snapshot && typeof snapshot.data === 'function'
      ? snapshot.data(options) || {}
      : (snapshot && typeof snapshot === 'object' ? snapshot : {});

    return new CategoryDTO({
      id: snapshot?.id ?? data.id ?? null,
      name: data.name ?? '',
      createdAt: data.createdAt ?? null,
      updatedAt: data.updatedAt ?? null
    });
  }

  /**
   * Convert a legacy Google Sheets `Categories` row into a CategoryDTO.
   * @param {object|string} row
   * @param {number} [rowIndex=0]
   * @returns {CategoryDTO}
   */
  static fromLegacySheet(row, rowIndex = 0) {
    void rowIndex;
    if (typeof row === 'string') {
      return new CategoryDTO({ name: row });
    }
    const src = row && typeof row === 'object' ? row : {};
    return new CategoryDTO({
      id: src.id ?? null,
      name: src.name ?? src.Name ?? ''
    });
  }
}

/**
 * Firestore DataConverter for `categories`.
 */
export const categoryConverter = {
  toFirestore(model) {
    const dto = model instanceof CategoryDTO ? model : new CategoryDTO(model);
    dto.assertValid();
    return dto.toFirestore();
  },
  fromFirestore(snapshot, options) {
    return CategoryDTO.fromFirestore(snapshot, options);
  }
};

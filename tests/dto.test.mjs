import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import {
  beToIsoDate,
  isoToBeDate,
  parseBeDate,
  formatBeDate,
  todayBeDate,
  normalizeTimestamp,
  generateLegacyKey,
  TransactionDTO,
  transactionConverter,
  CardDTO,
  cardConverter,
  CategoryDTO,
  categoryConverter,
  FixedCostDTO,
  fixedCostConverter,
  FIXED_COST_TYPES
} from '../public/js/dto/index.js';

function mockSnapshot(id, data) {
  return {
    id,
    data: () => data
  };
}

describe('date-utils', () => {
  it('converts BE DD/MM/YYYY to ISO YYYY-MM-DD (including 07/12/2569 <-> 2026-12-07)', () => {
    assert.equal(beToIsoDate('07/12/2569'), '2026-12-07');
    assert.equal(beToIsoDate('1/1/2568'), '2025-01-01');
    assert.equal(beToIsoDate('29/02/2567'), '2024-02-29'); // 2024 is a leap year
    assert.equal(beToIsoDate('07/12/2569 14:30:00'), '2026-12-07');
  });

  it('handles AD DD/MM/YYYY and already-ISO YYYY-MM-DD gracefully', () => {
    assert.equal(beToIsoDate('07/12/2026'), '2026-12-07');
    assert.equal(beToIsoDate('2026-12-07'), '2026-12-07');
    assert.equal(beToIsoDate('2026-12-07T16:35:41Z'), '2026-12-07');
    assert.equal(beToIsoDate('2569-12-07'), '2026-12-07');
  });

  it('returns empty string for invalid or empty inputs in beToIsoDate', () => {
    assert.equal(beToIsoDate(''), '');
    assert.equal(beToIsoDate(null), '');
    assert.equal(beToIsoDate(undefined), '');
    assert.equal(beToIsoDate('not-a-date'), '');
    assert.equal(beToIsoDate('32/12/2569'), '');
    assert.equal(beToIsoDate('29/02/2568'), ''); // 2025 is not a leap year
    assert.equal(beToIsoDate('15/13/2569'), '');
  });

  it('converts ISO YYYY-MM-DD to BE DD/MM/YYYY', () => {
    assert.equal(isoToBeDate('2026-12-07'), '07/12/2569');
    assert.equal(isoToBeDate('2026-12-07T00:00:00.000Z'), '07/12/2569');
    assert.equal(isoToBeDate('2024-02-29'), '29/02/2567');
    assert.equal(isoToBeDate(''), '');
    assert.equal(isoToBeDate(null), '');
    assert.equal(isoToBeDate('2025-02-29'), '');
    assert.equal(isoToBeDate('07/12/2569'), '');
  });

  it('parses BE date to JS Date and formats back consistently', () => {
    const d = parseBeDate('07/12/2569');
    assert.ok(d instanceof Date);
    assert.equal(d.getFullYear(), 2026);
    assert.equal(d.getMonth(), 11);
    assert.equal(d.getDate(), 7);
    assert.equal(formatBeDate(d), '07/12/2569');

    assert.equal(parseBeDate('invalid'), null);
    assert.equal(parseBeDate(''), null);
    assert.equal(formatBeDate(new Date('invalid')), '');
    assert.equal(formatBeDate(/** @type {any} */ ('not-a-date')), '');
  });

  it('returns today in BE DD/MM/YYYY format', () => {
    const today = todayBeDate();
    assert.match(today, /^\d{2}\/\d{2}\/\d{4}$/);
    const year = Number(today.split('/')[2]);
    assert.ok(year >= 2560);
  });

  it('normalizes string, Date, and Firestore Timestamp-like objects', () => {
    assert.equal(normalizeTimestamp('2026-12-08T16:35:41.015Z'), '2026-12-08T16:35:41.015Z');
    assert.equal(normalizeTimestamp(new Date('2026-12-08T00:00:00.000Z')), '2026-12-08T00:00:00.000Z');
    assert.equal(
      normalizeTimestamp({ toDate: () => new Date('2026-12-08T12:00:00.000Z') }),
      '2026-12-08T12:00:00.000Z'
    );
    assert.equal(normalizeTimestamp({ seconds: 1700000000, nanoseconds: 0 }), new Date(1700000000 * 1000).toISOString());
    assert.equal(normalizeTimestamp(null), null);
    assert.equal(normalizeTimestamp(''), null);
  });

  it('generates deterministic legacy keys for deduplication', () => {
    const k1 = generateLegacyKey(['tx', '2026-12-07', 250, 'KBank', 'อาหาร', 'ข้าวผัด', 0]);
    const k2 = generateLegacyKey(['tx', '2026-12-07', 250, '  kbank  ', 'อาหาร', 'ข้าวผัด', 0]);
    const k3 = generateLegacyKey(['tx', '2026-12-07', 250, 'KBank', 'อาหาร', 'ข้าวผัด', 1]);

    assert.match(k1, /^leg_[0-9a-f]{8}$/);
    assert.equal(k1, k2); // normalized trim + lowercase
    assert.notEqual(k1, k3); // different rowIndex produces distinct key
  });
});

describe('TransactionDTO & transactionConverter', () => {
  it('constructs, auto-derives dateIso from date and vice-versa, and validates', () => {
    const fromBe = new TransactionDTO({
      date: '07/12/2569',
      amount: 350.5,
      card: '  KTC Platinum  ',
      category: ' อาหาร ',
      note: ' มื้อเที่ยง '
    });
    assert.equal(fromBe.date, '07/12/2569');
    assert.equal(fromBe.dateIso, '2026-12-07');
    assert.equal(fromBe.amount, 350.5);
    assert.equal(fromBe.card, 'KTC Platinum');
    assert.equal(fromBe.category, 'อาหาร');
    assert.equal(fromBe.note, 'มื้อเที่ยง');
    assert.equal(fromBe.fixedCostId, null);
    assert.equal(fromBe.legacyKey, null);
    assert.deepEqual(fromBe.validate(), { valid: true, errors: [] });

    const fromIso = new TransactionDTO({
      dateIso: '2026-12-07',
      amount: -120 // negative allowed for cashback/refund
    });
    assert.equal(fromIso.date, '07/12/2569');
    assert.equal(fromIso.dateIso, '2026-12-07');
    assert.equal(fromIso.amount, -120);
    assert.equal(fromIso.validate().valid, true);
  });

  it('fails validation on missing/invalid date or non-finite amount', () => {
    const missing = new TransactionDTO({});
    const res1 = missing.validate();
    assert.equal(res1.valid, false);
    assert.ok(res1.errors.length >= 2);
    assert.throws(() => missing.assertValid(), /Invalid TransactionDTO/);

    const badDate = new TransactionDTO({ date: '99/99/2569', amount: 100 });
    assert.equal(badDate.validate().valid, false);

    const badAmount = new TransactionDTO({ date: '07/12/2569', amount: Infinity });
    assert.equal(badAmount.validate().valid, false);
  });

  it('is resilient to partial Firestore docs like { date: "07/12/2569" }', () => {
    const snap = mockSnapshot('Rtq7dQYL9lyj4la5fr8S', { date: '07/12/2569' });
    const dto = TransactionDTO.fromFirestore(snap);

    assert.equal(dto.id, 'Rtq7dQYL9lyj4la5fr8S');
    assert.equal(dto.date, '07/12/2569');
    assert.equal(dto.dateIso, '2026-12-07');
    assert.equal(dto.amount, 0);
    assert.equal(dto.card, '');
    assert.equal(dto.category, '');
    assert.equal(dto.note, '');
    assert.equal(dto.fixedCostId, null);
    assert.equal(dto.legacyKey, null);
    assert.equal(dto.validate().valid, true);
  });

  it('maps fromLegacySheet with deterministic legacyKey', () => {
    const row = {
      date: '07/12/2569',
      amount: '1,250.75',
      card: 'SCB',
      category: 'ช้อปปิ้ง',
      note: 'ของใช้'
    };
    const dto1 = TransactionDTO.fromLegacySheet(row, 4);
    const dto2 = TransactionDTO.fromLegacySheet(row, 4);

    assert.equal(dto1.date, '07/12/2569');
    assert.equal(dto1.dateIso, '2026-12-07');
    assert.equal(dto1.amount, 1250.75);
    assert.equal(dto1.legacyKey, dto2.legacyKey);
    assert.match(dto1.legacyKey, /^leg_[0-9a-f]{8}$/);
    assert.equal(dto1.validate().valid, true);
  });

  it('round-trips via transactionConverter and accepts plain objects', () => {
    const serialized = transactionConverter.toFirestore({
      id: 'should-not-be-serialized',
      date: '07/12/2569',
      amount: 500,
      card: 'KBANK',
      category: 'อาหาร',
      note: 'กาแฟ'
    });

    assert.equal('id' in serialized, false);
    assert.equal(serialized.date, '07/12/2569');
    assert.equal(serialized.dateIso, '2026-12-07');
    assert.equal(serialized.amount, 500);
    assert.ok(typeof serialized.createdAt === 'string');
    assert.ok(typeof serialized.updatedAt === 'string');

    const hydrated = transactionConverter.fromFirestore(mockSnapshot('tx_1', serialized));
    assert.ok(hydrated instanceof TransactionDTO);
    assert.equal(hydrated.id, 'tx_1');
    assert.equal(hydrated.date, '07/12/2569');
    assert.equal(hydrated.dateIso, '2026-12-07');
    assert.equal(hydrated.amount, 500);
    assert.equal(hydrated.card, 'KBANK');

    assert.throws(() => transactionConverter.toFirestore({ date: 'bad' }), /Invalid TransactionDTO/);
  });
});

describe('CardDTO & cardConverter', () => {
  it('validates, serializes without id, and round-trips via converter', () => {
    const card = new CardDTO({ id: 'c1', name: '  KBank OneSiam  ' });
    assert.equal(card.name, 'KBank OneSiam');
    assert.equal(card.validate().valid, true);

    const payload = cardConverter.toFirestore(card);
    assert.equal('id' in payload, false);
    assert.equal(payload.name, 'KBank OneSiam');
    assert.ok(payload.createdAt);
    assert.ok(payload.updatedAt);

    const hydrated = cardConverter.fromFirestore(mockSnapshot('c1', payload));
    assert.ok(hydrated instanceof CardDTO);
    assert.equal(hydrated.id, 'c1');
    assert.equal(hydrated.name, 'KBank OneSiam');
  });

  it('rejects empty name and maps fromLegacySheet', () => {
    assert.equal(new CardDTO({ name: '   ' }).validate().valid, false);
    assert.throws(() => cardConverter.toFirestore({ name: '' }), /Invalid CardDTO/);

    const fromObj = CardDTO.fromLegacySheet({ name: 'UOB' });
    const fromStr = CardDTO.fromLegacySheet('UOB');
    assert.equal(fromObj.name, 'UOB');
    assert.equal(fromStr.name, 'UOB');
  });
});

describe('CategoryDTO & categoryConverter', () => {
  it('validates, serializes without id, and round-trips via converter', () => {
    const payload = categoryConverter.toFirestore({ name: '  อาหาร  ' });
    assert.equal('id' in payload, false);
    assert.equal(payload.name, 'อาหาร');
    assert.ok(payload.createdAt);
    assert.ok(payload.updatedAt);

    const hydrated = categoryConverter.fromFirestore(mockSnapshot('cat_1', payload));
    assert.ok(hydrated instanceof CategoryDTO);
    assert.equal(hydrated.id, 'cat_1');
    assert.equal(hydrated.name, 'อาหาร');
  });

  it('rejects empty name and maps fromLegacySheet', () => {
    assert.equal(new CategoryDTO({}).validate().valid, false);
    assert.throws(() => categoryConverter.toFirestore({ name: '   ' }), /Invalid CategoryDTO/);

    const fromObj = CategoryDTO.fromLegacySheet({ name: 'เดินทาง' });
    const fromStr = CategoryDTO.fromLegacySheet('เดินทาง');
    assert.equal(fromObj.name, 'เดินทาง');
    assert.equal(fromStr.name, 'เดินทาง');
  });
});

describe('FixedCostDTO & fixedCostConverter', () => {
  it('constructs with defaults, derives endDateIso, and validates', () => {
    assert.deepEqual(FIXED_COST_TYPES, ['ทั่วไป', 'ผ่อนบัตร']);

    const fc = new FixedCostDTO({
      name: '  Netflix  ',
      card: '  KTC  ',
      due_day: 15,
      end_date: '07/12/2569',
      target_amount: '12,000'
    });

    assert.equal(fc.name, 'Netflix');
    assert.equal(fc.card, 'KTC');
    assert.equal(fc.type, 'ทั่วไป');
    assert.equal(fc.due_day, 15);
    assert.equal(fc.end_date, '07/12/2569');
    assert.equal(fc.endDateIso, '2026-12-07');
    assert.equal(fc.target_amount, 12000);
    assert.match(fc.created_at, /^\d{2}\/\d{2}\/\d{4}$/);
    assert.deepEqual(fc.validate(), { valid: true, errors: [] });

    const installment = new FixedCostDTO({
      name: 'iPhone 16',
      type: 'ผ่อนบัตร',
      due_day: 25,
      endDateIso: '2027-06-25',
      target_amount: 35900
    });
    assert.equal(installment.end_date, '25/06/2570');
    assert.equal(installment.endDateIso, '2027-06-25');
    assert.equal(installment.validate().valid, true);
  });

  it('fails validation on invalid due_day, type, end_date, or negative target_amount', () => {
    assert.equal(new FixedCostDTO({ name: '', due_day: 10 }).validate().valid, false);
    assert.equal(new FixedCostDTO({ name: 'Gym', due_day: 0 }).validate().valid, false);
    assert.equal(new FixedCostDTO({ name: 'Gym', due_day: 32 }).validate().valid, false);
    assert.equal(new FixedCostDTO({ name: 'Gym', due_day: 10.5 }).validate().valid, false);
    assert.equal(new FixedCostDTO({ name: 'Gym', due_day: 10, type: 'อื่นๆ' }).validate().valid, false);
    assert.equal(new FixedCostDTO({ name: 'Gym', due_day: 10, end_date: '31/02/2569' }).validate().valid, false);
    assert.equal(new FixedCostDTO({ name: 'Gym', due_day: 10, target_amount: -500 }).validate().valid, false);

    assert.throws(() => fixedCostConverter.toFirestore({ name: 'Gym', due_day: 99 }), /Invalid FixedCostDTO/);
  });

  it('maps fromLegacySheet and handles empty target_amount and end_date', () => {
    const fc = FixedCostDTO.fromLegacySheet({
      id: 'fc_1700000000000',
      name: 'Spotify',
      card: 'SCB',
      type: 'ทั่วไป',
      due_day: '5',
      end_date: '',
      target_amount: '',
      created_at: '01/11/2567'
    });

    assert.equal(fc.id, 'fc_1700000000000');
    assert.equal(fc.due_day, 5);
    assert.equal(fc.end_date, '');
    assert.equal(fc.endDateIso, '');
    assert.equal(fc.target_amount, null);
    assert.equal(fc.created_at, '01/11/2567');
    assert.equal(fc.validate().valid, true);
  });

  it('round-trips via fixedCostConverter and is resilient to partial Firestore docs', () => {
    const payload = fixedCostConverter.toFirestore({
      id: 'ignore-me',
      name: 'Internet Fiber',
      card: 'KBank',
      type: 'ทั่วไป',
      due_day: 20,
      end_date: '',
      target_amount: null
    });

    assert.equal('id' in payload, false);
    assert.equal(payload.name, 'Internet Fiber');
    assert.equal(payload.due_day, 20);
    assert.equal(payload.target_amount, null);

    const hydrated = fixedCostConverter.fromFirestore(mockSnapshot('fc_doc_1', payload));
    assert.ok(hydrated instanceof FixedCostDTO);
    assert.equal(hydrated.id, 'fc_doc_1');
    assert.equal(hydrated.name, 'Internet Fiber');
    assert.equal(hydrated.due_day, 20);

    // Partial legacy doc resilience
    const partial = FixedCostDTO.fromFirestore(mockSnapshot('fc_partial', { name: 'Partial Cost' }));
    assert.equal(partial.id, 'fc_partial');
    assert.equal(partial.name, 'Partial Cost');
    assert.equal(partial.type, 'ทั่วไป');
    assert.equal(partial.due_day, 1);
    assert.equal(partial.target_amount, null);
    assert.equal(partial.validate().valid, true);
  });
});

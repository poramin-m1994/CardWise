import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import {
  getTransactionIsoDate,
  validateDateRange,
  filterTransactions,
  getDateRangePreset,
  buildReportData
} from '../public/js/report-utils.js';

import {
  buildReportFilename,
  generateReportCsv,
  buildExcelSheetsData,
  downloadReportExcel,
  buildPrintableReportHtml
} from '../public/js/report-exporter.js';

describe('getTransactionIsoDate', () => {
  it('parses BE DD/MM/YYYY, AD DD/MM/YYYY, and ISO YYYY-MM-DD dates', () => {
    assert.equal(getTransactionIsoDate({ date: '07/12/2569' }), '2026-12-07');
    assert.equal(getTransactionIsoDate({ date: '29/02/2567' }), '2024-02-29'); // leap year BE
    assert.equal(getTransactionIsoDate({ date: '07/12/2026' }), '2026-12-07'); // AD DD/MM/YYYY
    assert.equal(getTransactionIsoDate({ date: '2026-12-07' }), '2026-12-07'); // ISO
    assert.equal(getTransactionIsoDate({ date: '2026-12-07T14:30:00Z' }), '2026-12-07');
  });

  it('prefers dateIso over date when both are present, and falls back to date if dateIso is invalid', () => {
    assert.equal(
      getTransactionIsoDate({ dateIso: '2026-11-15', date: '07/12/2569' }),
      '2026-11-15'
    );
    assert.equal(
      getTransactionIsoDate({ dateIso: 'invalid-iso', date: '07/12/2569' }),
      '2026-12-07'
    );
    assert.equal(
      getTransactionIsoDate({ dateIso: '', date: '15/01/2569' }),
      '2026-01-15'
    );
  });

  it('returns empty string for invalid or empty inputs', () => {
    assert.equal(getTransactionIsoDate(null), '');
    assert.equal(getTransactionIsoDate(undefined), '');
    assert.equal(getTransactionIsoDate(/** @type {any} */ ('2026-12-07')), '');
    assert.equal(getTransactionIsoDate({}), '');
    assert.equal(getTransactionIsoDate({ date: '' }), '');
    assert.equal(getTransactionIsoDate({ date: 'not-a-date' }), '');
    assert.equal(getTransactionIsoDate({ date: '29/02/2568' }), ''); // 2025 is not a leap year
    assert.equal(getTransactionIsoDate({ dateIso: '2025-02-29', date: '32/13/2569' }), '');
  });
});

describe('validateDateRange', () => {
  it('accepts valid date ranges including single-day ranges', () => {
    assert.deepEqual(validateDateRange('2026-11-01', '2026-12-31'), { valid: true, error: '' });
    assert.deepEqual(validateDateRange('2026-12-07', '2026-12-07'), { valid: true, error: '' });
    assert.deepEqual(
      validateDateRange('2026-01-01', '2026-12-31', { requireBoth: true }),
      { valid: true, error: '' }
    );
  });

  it('accepts start-only, end-only, or empty dates when requireBoth is false', () => {
    assert.deepEqual(validateDateRange('2026-11-01', '', { requireBoth: false }), { valid: true, error: '' });
    assert.deepEqual(validateDateRange('', '2026-12-31', { requireBoth: false }), { valid: true, error: '' });
    assert.deepEqual(validateDateRange('', ''), { valid: true, error: '' });
  });

  it('rejects missing start or end date when requireBoth is true', () => {
    const missingBoth = validateDateRange('', '', { requireBoth: true });
    assert.equal(missingBoth.valid, false);
    assert.equal(missingBoth.error, 'กรุณาเลือกวันที่เริ่มต้นและวันที่สิ้นสุด');

    const missingEnd = validateDateRange('2026-11-01', '', { requireBoth: true });
    assert.equal(missingEnd.valid, false);
    assert.equal(missingEnd.error, 'กรุณาเลือกวันที่เริ่มต้นและวันที่สิ้นสุด');

    const missingStart = validateDateRange('', '2026-12-31', { requireBoth: true });
    assert.equal(missingStart.valid, false);
    assert.equal(missingStart.error, 'กรุณาเลือกวันที่เริ่มต้นและวันที่สิ้นสุด');
  });

  it('rejects when startDate > endDate', () => {
    const res = validateDateRange('2026-12-31', '2026-12-01');
    assert.equal(res.valid, false);
    assert.equal(res.error, 'วันที่เริ่มต้นต้องไม่มากกว่าวันที่สิ้นสุด');
  });

  it('rejects invalid date formats and non-existent calendar dates', () => {
    assert.equal(validateDateRange('07/12/2569', '2026-12-31').valid, false);
    assert.equal(validateDateRange('2026-12-01', '31/12/2569').valid, false);
    assert.equal(validateDateRange('2025-02-29', '2025-03-01').valid, false);
    assert.equal(validateDateRange('2026-1-1', '2026-12-31').valid, false);
    assert.equal(validateDateRange('not-a-date', '').valid, false);
    assert.equal(validateDateRange('', '2026-13-40').valid, false);
  });
});

describe('filterTransactions', () => {
  const sampleTransactions = [
    { id: '1', date: '31/10/2569', dateIso: '2026-10-31', card: 'KBank', category: 'อาหาร', note: 'Before range', amount: 100 },
    { id: '2', date: '01/11/2569', dateIso: '2026-11-01', card: 'KBank', category: 'อาหาร', note: 'Start boundary Coffee', amount: 120 },
    { id: '3', date: '15/11/2569', card: 'SCB Planet', category: 'เดินทาง', note: 'Grab airport', amount: 450 },
    { id: '4', date: '10/12/2569', dateIso: '2026-12-10', card: 'KTC', category: 'ช้อปปิ้ง', note: 'Lazada promo', amount: 890 },
    { id: '5', date: '31/12/2569', dateIso: '2026-12-31', card: 'KBank', category: 'อาหาร', note: 'End boundary Dinner', amount: 650 },
    { id: '6', date: '01/01/2570', dateIso: '2027-01-01', card: 'KBank', category: 'อาหาร', note: 'After range', amount: 200 },
    { id: '7', date: 'invalid-date', card: 'KBank', category: 'อาหาร', note: 'Bad date item', amount: 50 }
  ];

  it('filters cross-month date ranges with inclusive boundaries and excludes invalid dates', () => {
    const res = filterTransactions(sampleTransactions, {
      startDate: '2026-11-01',
      endDate: '2026-12-31'
    });
    assert.deepEqual(
      res.map((t) => t.id),
      ['2', '3', '4', '5']
    );
  });

  it('supports start-date-only and end-date-only filtering', () => {
    const fromDec = filterTransactions(sampleTransactions, { startDate: '2026-12-10' });
    assert.deepEqual(
      fromDec.map((t) => t.id),
      ['4', '5', '6']
    );

    const upToNov15 = filterTransactions(sampleTransactions, { endDate: '2026-11-15' });
    assert.deepEqual(
      upToNov15.map((t) => t.id),
      ['1', '2', '3']
    );
  });

  it('combines date range with case-insensitive query, exact category, and exact card filters', () => {
    // Query matches note case-insensitively
    const byNote = filterTransactions(sampleTransactions, {
      startDate: '2026-11-01',
      endDate: '2026-12-31',
      query: '  COFFEE  '
    });
    assert.deepEqual(byNote.map((t) => t.id), ['2']);

    // Query matches card case-insensitively
    const byCardQuery = filterTransactions(sampleTransactions, {
      startDate: '2026-11-01',
      endDate: '2026-12-31',
      query: 'planet'
    });
    assert.deepEqual(byCardQuery.map((t) => t.id), ['3']);

    // Query matches category
    const byCatQuery = filterTransactions(sampleTransactions, {
      startDate: '2026-11-01',
      endDate: '2026-12-31',
      query: 'ช้อปปิ้ง'
    });
    assert.deepEqual(byCatQuery.map((t) => t.id), ['4']);

    // Combined category + card + date range
    const combined = filterTransactions(sampleTransactions, {
      startDate: '2026-11-01',
      endDate: '2026-12-31',
      category: 'อาหาร',
      card: 'KBank',
      query: 'dinner'
    });
    assert.deepEqual(combined.map((t) => t.id), ['5']);
  });

  it('keeps items with invalid dates when no date filter is active and handles empty arrays', () => {
    const noDateFilter = filterTransactions(sampleTransactions, { query: 'bad date' });
    assert.deepEqual(noDateFilter.map((t) => t.id), ['7']);

    assert.deepEqual(filterTransactions([]), []);
    assert.deepEqual(filterTransactions(/** @type {any} */ (null)), []);
  });
});

describe('getDateRangePreset', () => {
  it('computes selected_month accurately for leap year Feb 2024 vs non-leap Feb 2026', () => {
    assert.deepEqual(
      getDateRangePreset('selected_month', { selectedYear: 2024, selectedMonth: 2 }),
      { startDate: '2024-02-01', endDate: '2024-02-29' }
    );
    assert.deepEqual(
      getDateRangePreset('selected_month', { selectedYear: 2026, selectedMonth: 2 }),
      { startDate: '2026-02-01', endDate: '2026-02-28' }
    );
    // Also supports BE year and fallback to today's month
    assert.deepEqual(
      getDateRangePreset('selected_month', { selectedYear: 2569, selectedMonth: 4 }),
      { startDate: '2026-04-01', endDate: '2026-04-30' }
    );
    assert.deepEqual(
      getDateRangePreset('selected_month', { today: new Date(2026, 10, 15) }),
      { startDate: '2026-11-01', endDate: '2026-11-30' }
    );
  });

  it('computes this_month for today', () => {
    assert.deepEqual(
      getDateRangePreset('this_month', { today: new Date(2026, 11, 8) }),
      { startDate: '2026-12-01', endDate: '2026-12-31' }
    );
    assert.deepEqual(
      getDateRangePreset('this_month', { today: new Date(2024, 1, 10) }),
      { startDate: '2024-02-01', endDate: '2024-02-29' }
    );
  });

  it('computes last_3_months including year boundaries (Jan and Feb)', () => {
    // Mid-year: Dec 8, 2026 -> Oct 1, 2026 to Dec 8, 2026
    assert.deepEqual(
      getDateRangePreset('last_3_months', { today: new Date(2026, 11, 8) }),
      { startDate: '2026-10-01', endDate: '2026-12-08' }
    );
    // January boundary: Jan 15, 2026 -> Nov 1, 2025 to Jan 15, 2026
    assert.deepEqual(
      getDateRangePreset('last_3_months', { today: new Date(2026, 0, 15) }),
      { startDate: '2025-11-01', endDate: '2026-01-15' }
    );
    // February boundary: Feb 10, 2026 -> Dec 1, 2025 to Feb 10, 2026
    assert.deepEqual(
      getDateRangePreset('last_3_months', { today: new Date(2026, 1, 10) }),
      { startDate: '2025-12-01', endDate: '2026-02-10' }
    );
  });

  it('computes this_year and returns empty strings for unknown presets', () => {
    assert.deepEqual(
      getDateRangePreset('this_year', { today: new Date(2026, 5, 20) }),
      { startDate: '2026-01-01', endDate: '2026-12-31' }
    );
    assert.deepEqual(getDateRangePreset('unknown_preset'), { startDate: '', endDate: '' });
  });
});

describe('buildReportData', () => {
  const transactions = [
    {
      id: 'tx1',
      date: '05/11/2569',
      dateIso: '2026-11-05',
      card: 'KBank',
      category: 'อาหาร',
      note: 'อาหารกลางวัน',
      amount: 300.1,
      createdAt: '2026-11-05T05:00:00.000Z'
    },
    {
      id: 'tx2',
      date: '05/11/2569',
      dateIso: '2026-11-05',
      card: 'KBank',
      category: 'อาหาร',
      note: 'กาแฟ',
      amount: 100.2,
      createdAt: '2026-11-05T09:00:00.000Z'
    },
    {
      id: 'tx3',
      date: '20/11/2569',
      dateIso: '2026-11-20',
      card: 'KBank',
      category: 'อาหาร',
      note: 'Cashback',
      amount: -50.3,
      createdAt: '2026-11-20T10:00:00.000Z'
    },
    {
      id: 'tx4',
      date: '15/12/2569',
      dateIso: '2026-12-15',
      card: 'SCB',
      category: 'ช้อปปิ้ง',
      note: 'หูฟัง',
      amount: 650,
      createdAt: '2026-12-15T12:00:00.000Z'
    },
    {
      id: 'tx5',
      date: '18/12/2569',
      dateIso: '2026-12-18',
      card: '',
      category: '',
      note: 'ไม่ระบุบัตรและหมวด',
      amount: 200,
      createdAt: '2026-12-18T12:00:00.000Z'
    },
    {
      id: 'tx_out',
      date: '01/10/2569',
      dateIso: '2026-10-01',
      card: 'KTC',
      category: 'เดินทาง',
      note: 'Outside range',
      amount: 999
    }
  ];

  it('computes accurate summary, breakdowns, fallbacks, sorting, and Buddhist Era metadata', () => {
    const report = buildReportData(transactions, {
      startDate: '2026-11-01',
      endDate: '2026-12-31',
      generatedAt: new Date(2026, 11, 20, 14, 5)
    });

    // Meta
    assert.equal(report.meta.startDate, '2026-11-01');
    assert.equal(report.meta.endDate, '2026-12-31');
    assert.equal(report.meta.startDateBe, '01/11/2569');
    assert.equal(report.meta.endDateBe, '31/12/2569');
    assert.equal(report.meta.categoryLabel, 'ทุกหมวดหมู่');
    assert.equal(report.meta.cardLabel, 'ทุกบัตร');
    assert.equal(report.meta.generatedAtText, '20/12/2569 14:05');

    // Summary (positive: 300.1 + 100.2 + 650 + 200 = 1250.3; negative: -50.3; net: 1200)
    assert.deepEqual(report.summary, {
      count: 5,
      netTotal: 1200,
      positiveTotal: 1250.3,
      negativeTotal: -50.3,
      positiveCount: 4,
      negativeCount: 1
    });

    // Sorted transactions: dateIso desc, then createdAt desc
    assert.deepEqual(
      report.transactions.map((t) => t.id),
      ['tx5', 'tx4', 'tx3', 'tx2', 'tx1']
    );
    assert.equal(report.transactions[0].dateBe, '18/12/2569');

    // byCategory: ช้อปปิ้ง (650), อาหาร (350), ทั่วไป (200) -> totalAbs = 1200
    assert.equal(report.byCategory.length, 3);
    assert.deepEqual(report.byCategory[0], {
      name: 'ช้อปปิ้ง',
      count: 1,
      total: 650,
      positiveTotal: 650,
      negativeTotal: 0,
      percent: 54.17
    });
    assert.deepEqual(report.byCategory[1], {
      name: 'อาหาร',
      count: 3,
      total: 350,
      positiveTotal: 400.3,
      negativeTotal: -50.3,
      percent: 29.17
    });
    assert.deepEqual(report.byCategory[2], {
      name: 'ทั่วไป',
      count: 1,
      total: 200,
      positiveTotal: 200,
      negativeTotal: 0,
      percent: 16.67
    });

    // byCard: SCB (650), KBank (350), ไม่ระบุบัตร (200)
    assert.equal(report.byCard.length, 3);
    assert.equal(report.byCard[0].name, 'SCB');
    assert.equal(report.byCard[0].total, 650);
    assert.equal(report.byCard[1].name, 'KBank');
    assert.equal(report.byCard[1].total, 350);
    assert.equal(report.byCard[2].name, 'ไม่ระบุบัตร');
    assert.equal(report.byCard[2].total, 200);
  });

  it('handles empty datasets and custom category/card labels cleanly', () => {
    const empty = buildReportData([], {
      startDate: '2026-12-01',
      endDate: '2026-12-31',
      category: 'อาหาร',
      card: 'KBank',
      generatedAt: new Date(2026, 11, 8, 9, 0)
    });

    assert.equal(empty.meta.categoryLabel, 'อาหาร');
    assert.equal(empty.meta.cardLabel, 'KBank');
    assert.equal(empty.meta.startDateBe, '01/12/2569');
    assert.equal(empty.meta.endDateBe, '31/12/2569');
    assert.deepEqual(empty.summary, {
      count: 0,
      netTotal: 0,
      positiveTotal: 0,
      negativeTotal: 0,
      positiveCount: 0,
      negativeCount: 0
    });
    assert.deepEqual(empty.byCategory, []);
    assert.deepEqual(empty.byCard, []);
    assert.deepEqual(empty.transactions, []);
  });
});

describe('buildReportFilename & generateReportCsv', () => {
  it('builds clean filenames for full range, partial range, and unfiltered reports', () => {
    assert.equal(
      buildReportFilename({ meta: { startDate: '2026-12-01', endDate: '2026-12-31' } }, 'csv'),
      'CardWise_Report_20261201_20261231.csv'
    );
    assert.equal(
      buildReportFilename({ meta: { startDate: '2026-12-01', endDate: '' } }, '.xlsx'),
      'CardWise_Report_20261201.xlsx'
    );
    assert.equal(
      buildReportFilename({ meta: { startDate: '', endDate: '2026-12-31' } }, 'pdf'),
      'CardWise_Report_to_20261231.pdf'
    );
    assert.equal(
      buildReportFilename({ meta: {} }, 'csv'),
      'CardWise_Report_all.csv'
    );
  });

  it('generates UTF-8 BOM CSV with RFC 4180 escaping, formula-injection neutralization, intact negative amounts, and Thai text', () => {
    const report = buildReportData(
      [
        {
          id: '1',
          date: '10/12/2569',
          dateIso: '2026-12-10',
          card: '=SUM(A1)',
          category: '+cmd|calc',
          note: 'ข้าวผัด, "พิเศษ"\nใส่ไข่',
          amount: 125.5
        },
        {
          id: '2',
          date: '09/12/2569',
          dateIso: '2026-12-09',
          card: '-1+1',
          category: '@foo',
          note: '-refund note',
          amount: -45.25
        }
      ],
      {
        startDate: '2026-12-01',
        endDate: '2026-12-31',
        generatedAt: new Date(2026, 11, 10, 10, 30)
      }
    );

    const csv = generateReportCsv(report);

    // UTF-8 BOM
    assert.ok(csv.startsWith('\uFEFF'));

    const body = csv.slice(1);
    // Thai headers preserved
    assert.ok(body.startsWith('ลำดับ,วันที่ (พ.ศ.),วันที่ (ISO),บัตร,หมวดหมู่,บันทึกช่วยจำ,จำนวนเงิน (บาท)\r\n'));

    // Formula injection neutralized in text columns
    assert.ok(body.includes("'=SUM(A1)"));
    assert.ok(body.includes("'+cmd|calc"));
    assert.ok(body.includes("'-1+1"));
    assert.ok(body.includes("'@foo"));
    assert.ok(body.includes("'-refund note"));

    // Commas, quotes, and newlines properly RFC-4180 escaped
    assert.ok(body.includes('"ข้าวผัด, ""พิเศษ""\nใส่ไข่"'));

    // Negative numeric amounts kept intact without leading quote
    assert.ok(body.includes(",'-refund note,-45.25\r\n"));
    assert.ok(!body.includes("'-45.25"));

    // Summary footer includes Thai labels and totals
    assert.ok(body.includes('สรุปรายงาน'));
    assert.ok(body.includes('01/12/2569 - 31/12/2569'));
    assert.ok(body.includes('80.25')); // netTotal: 125.5 - 45.25
    assert.ok(body.includes('-45.25')); // negativeTotal
  });
});

describe('buildExcelSheetsData & buildPrintableReportHtml', () => {
  const sampleReport = buildReportData(
    [
      {
        id: 'tx-xss',
        date: '12/12/2569',
        dateIso: '2026-12-12',
        card: 'KBank <script>alert(1)</script>',
        category: 'อาหาร & "เครื่องดื่ม"',
        note: '<img src=x onerror="alert(2)"> \'test\'',
        amount: 500
      },
      {
        id: 'tx-neg',
        date: '02/11/2569',
        dateIso: '2026-11-02',
        card: 'SCB',
        category: 'เดินทาง',
        note: 'คืนเงินส่วนลด',
        amount: -120
      }
    ],
    {
      startDate: '2026-11-01',
      endDate: '2026-12-31',
      generatedAt: new Date(2026, 11, 15, 16, 45)
    }
  );

  it('builds Excel summaryRows and transactionRows with headers, totals, and category/card rows', () => {
    const { summaryRows, transactionRows } = buildExcelSheetsData(sampleReport);

    // Summary sheet metadata and KPIs
    assert.equal(summaryRows[0][0], 'รายงานสรุปค่าใช้จ่าย CardWise');
    assert.deepEqual(summaryRows[1], ['ช่วงวันที่ (พ.ศ.)', '01/11/2569 - 31/12/2569']);
    assert.ok(summaryRows.some((row) => row[0] === 'จำนวนรายการทั้งหมด' && row[1] === 2));
    assert.ok(summaryRows.some((row) => row[0] === 'ยอดสุทธิ (บาท)' && row[1] === 380));
    assert.ok(summaryRows.some((row) => row[0] === 'ยอดใช้จ่ายรวม (บาท)' && row[1] === 500));
    assert.ok(summaryRows.some((row) => row[0] === 'ยอดคืนเงิน/ปรับลด (บาท)' && row[1] === -120));

    // Category and card breakdown rows
    assert.ok(summaryRows.some((row) => row[0] === 'สรุปตามหมวดหมู่'));
    assert.ok(summaryRows.some((row) => row[0] === 'อาหาร & "เครื่องดื่ม"' && row[4] === 500));
    assert.ok(summaryRows.some((row) => row[0] === 'เดินทาง' && row[4] === -120));
    assert.ok(summaryRows.some((row) => row[0] === 'สรุปตามบัตร'));
    assert.ok(summaryRows.some((row) => row[0] === 'SCB' && row[4] === -120));

    // Transaction sheet header, rows, and net total row
    assert.deepEqual(transactionRows[0], [
      'ลำดับ',
      'วันที่ (พ.ศ.)',
      'บัตร',
      'หมวดหมู่',
      'บันทึกช่วยจำ',
      'จำนวนเงิน (บาท)'
    ]);
    assert.equal(transactionRows.length, 4); // header + 2 rows + net total
    assert.equal(transactionRows[1][0], 1);
    assert.equal(transactionRows[1][1], '12/12/2569');
    assert.equal(transactionRows[1][5], 500);
    assert.equal(transactionRows[2][5], -120);
    assert.deepEqual(transactionRows[3], ['', '', '', '', 'ยอดรวมสุทธิ', 380]);
  });

  it('handles empty report in buildExcelSheetsData and throws clear Thai error when window.XLSX is missing', () => {
    const emptyReport = buildReportData([]);
    const { summaryRows, transactionRows } = buildExcelSheetsData(emptyReport);
    assert.ok(summaryRows.filter((r) => r[0] === 'ไม่มีข้อมูล').length === 2);
    assert.deepEqual(transactionRows[transactionRows.length - 1], ['', '', '', '', 'ยอดรวมสุทธิ', 0]);

    assert.throws(
      () => downloadReportExcel(emptyReport),
      /ไม่พบไลบรารีสำหรับส่งออก Excel/
    );
  });

  it('builds XSS-safe printable HTML with Thai BE dates, KPI summary, breakdowns, and @media print', () => {
    const html = buildPrintableReportHtml(sampleReport);

    assert.ok(html.startsWith('<!DOCTYPE html>'));
    assert.ok(html.includes('@media print'));
    assert.ok(html.includes('Prompt'));
    assert.ok(html.includes('Plus Jakarta Sans'));

    // Thai BE dates & KPI summary
    assert.ok(html.includes('01/11/2569 - 31/12/2569'));
    assert.ok(html.includes('12/12/2569'));
    assert.ok(html.includes('02/11/2569'));
    assert.ok(html.includes('฿380.00'));
    assert.ok(html.includes('฿500.00'));
    assert.ok(html.includes('-฿120.00'));

    // Category & Card breakdown sections
    assert.ok(html.includes('สรุปตามหมวดหมู่'));
    assert.ok(html.includes('สรุปตามบัตร'));

    // XSS safety: raw script/img tags must NOT appear; escaped entities MUST appear
    assert.ok(!html.includes('<script>alert(1)</script>'));
    assert.ok(!html.includes('<img src=x onerror="alert(2)">'));
    assert.ok(html.includes('KBank &lt;script&gt;alert(1)&lt;/script&gt;'));
    assert.ok(html.includes('อาหาร &amp; &quot;เครื่องดื่ม&quot;'));
    assert.ok(html.includes('&lt;img src=x onerror=&quot;alert(2)&quot;&gt; &#39;test&#39;'));
  });
});

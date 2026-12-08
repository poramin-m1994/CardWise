/**
 * Report exporter module for CardWise (CSV, Excel via SheetJS, Printable HTML / PDF).
 * Zero external runtime dependencies except `window.XLSX` inside `downloadReportExcel`.
 */

const CSV_BOM = '\uFEFF';
const FORMULA_PREFIX_RE = /^[=+\-@]/;

/**
 * Format a numeric amount in Thai Baht format (e.g. `฿1,234.56` or `-฿150.00`).
 * @param {number} amount
 * @returns {string}
 */
function formatThb(amount) {
  const num = Number(amount);
  const safe = Number.isFinite(num) ? num : 0;
  const absFormatted = Math.abs(safe).toLocaleString('th-TH', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2
  });
  return safe < 0 ? `-฿${absFormatted}` : `฿${absFormatted}`;
}

/**
 * Format a percentage value (e.g. `42.50%`).
 * @param {number} value
 * @returns {string}
 */
function formatPercent(value) {
  const num = Number(value);
  const safe = Number.isFinite(num) ? num : 0;
  return `${safe.toFixed(2)}%`;
}

/**
 * Format the report date range in Thai Buddhist Era for display.
 * @param {object} meta
 * @returns {string}
 */
function formatDateRangeBeLabel(meta = {}) {
  const startBe = meta.startDateBe || meta.startDate || '';
  const endBe = meta.endDateBe || meta.endDate || '';
  if (startBe && endBe) return `${startBe} - ${endBe}`;
  if (startBe) return `ตั้งแต่ ${startBe}`;
  if (endBe) return `ถึง ${endBe}`;
  return 'ทั้งหมด';
}

/**
 * Escape HTML special characters to prevent XSS in printable HTML reports.
 * @param {unknown} value
 * @returns {string}
 */
function escapeHtml(value) {
  if (value === null || value === undefined) return '';
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/**
 * Protect spreadsheet text cells against CSV formula injection by prefixing
 * leading `=`, `+`, `-`, or `@` with a single quote `'`.
 * Do NOT apply to numeric amount columns.
 *
 * @param {unknown} value
 * @returns {string}
 */
function sanitizeCsvText(value) {
  if (value === null || value === undefined) return '';
  const str = String(value);
  return FORMULA_PREFIX_RE.test(str) ? `'${str}` : str;
}

/**
 * Escape a single CSV cell per RFC 4180.
 * @param {unknown} value
 * @returns {string}
 */
function escapeCsvCell(value) {
  const str = value === null || value === undefined ? '' : String(value);
  if (/[",\r\n]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

/**
 * Join an array of cell values into a CSV row.
 * @param {Array<unknown>} cells
 * @returns {string}
 */
function toCsvRow(cells) {
  return cells.map(escapeCsvCell).join(',');
}

/**
 * Build a clean report filename such as `CardWise_Report_20261201_20261231.csv`.
 *
 * @param {object} reportData
 * @param {string} [ext='csv']
 * @returns {string}
 */
export function buildReportFilename(reportData, ext = 'csv') {
  const cleanExt = String(ext || 'csv').trim().replace(/^\.+/, '').toLowerCase() || 'csv';
  const start = String(reportData?.meta?.startDate || '').trim().replace(/-/g, '');
  const end = String(reportData?.meta?.endDate || '').trim().replace(/-/g, '');

  if (start && end) {
    return `CardWise_Report_${start}_${end}.${cleanExt}`;
  }
  if (start) {
    return `CardWise_Report_${start}.${cleanExt}`;
  }
  if (end) {
    return `CardWise_Report_to_${end}.${cleanExt}`;
  }
  return `CardWise_Report_all.${cleanExt}`;
}

/**
 * Generate a UTF-8 BOM CSV string with Thai headers, formula-injection protection on text
 * columns, all transactions, and a summary footer.
 *
 * @param {object} reportData
 * @returns {string}
 */
export function generateReportCsv(reportData) {
  const meta = reportData?.meta || {};
  const summary = reportData?.summary || {
    count: 0,
    netTotal: 0,
    positiveTotal: 0,
    negativeTotal: 0,
    positiveCount: 0,
    negativeCount: 0
  };
  const transactions = Array.isArray(reportData?.transactions) ? reportData.transactions : [];

  const rows = [];

  rows.push(
    toCsvRow([
      'ลำดับ',
      'วันที่ (พ.ศ.)',
      'วันที่ (ISO)',
      'บัตร',
      'หมวดหมู่',
      'บันทึกช่วยจำ',
      'จำนวนเงิน (บาท)'
    ])
  );

  transactions.forEach((tx, index) => {
    const amountNum = Number(tx?.amount || 0);
    const amountStr = Number.isFinite(amountNum) ? amountNum.toFixed(2) : '0.00';

    rows.push(
      toCsvRow([
        index + 1,
        sanitizeCsvText(tx?.dateBe || tx?.date || ''),
        sanitizeCsvText(tx?.dateIso || ''),
        sanitizeCsvText(tx?.card || ''),
        sanitizeCsvText(tx?.category || ''),
        sanitizeCsvText(tx?.note || ''),
        amountStr
      ])
    );
  });

  // Summary footer
  rows.push('');
  rows.push(toCsvRow(['สรุปรายงาน', '', '', '', '', '', '']));
  rows.push(
    toCsvRow([
      'ช่วงวันที่ (พ.ศ.)',
      sanitizeCsvText(formatDateRangeBeLabel(meta)),
      '',
      '',
      '',
      'สร้างรายงานเมื่อ',
      sanitizeCsvText(meta.generatedAtText || '')
    ])
  );
  rows.push(
    toCsvRow([
      'หมวดหมู่',
      sanitizeCsvText(meta.categoryLabel || 'ทุกหมวดหมู่'),
      'บัตร',
      sanitizeCsvText(meta.cardLabel || 'ทุกบัตร'),
      '',
      '',
      ''
    ])
  );
  rows.push(
    toCsvRow([
      'จำนวนรายการทั้งหมด',
      Number(summary.count || 0),
      '',
      '',
      '',
      'ยอดสุทธิ (บาท)',
      Number(summary.netTotal || 0).toFixed(2)
    ])
  );
  rows.push(
    toCsvRow([
      'ยอดใช้จ่ายรวม (บาท)',
      Number(summary.positiveTotal || 0).toFixed(2),
      '',
      '',
      '',
      'ยอดคืนเงิน/ปรับลด (บาท)',
      Number(summary.negativeTotal || 0).toFixed(2)
    ])
  );

  return CSV_BOM + rows.join('\r\n');
}

/**
 * Trigger a browser download of the generated CSV report.
 *
 * @param {object} reportData
 */
export function downloadReportCsv(reportData) {
  const csvContent = generateReportCsv(reportData);
  const filename = buildReportFilename(reportData, 'csv');
  const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);

  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.style.display = 'none';
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);

  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/**
 * Build 2D arrays (`summaryRows`, `transactionRows`) ready for `XLSX.utils.aoa_to_sheet`.
 *
 * @param {object} reportData
 * @returns {{ summaryRows: Array<Array<unknown>>, transactionRows: Array<Array<unknown>> }}
 */
export function buildExcelSheetsData(reportData) {
  const meta = reportData?.meta || {};
  const summary = reportData?.summary || {
    count: 0,
    netTotal: 0,
    positiveTotal: 0,
    negativeTotal: 0,
    positiveCount: 0,
    negativeCount: 0
  };
  const byCategory = Array.isArray(reportData?.byCategory) ? reportData.byCategory : [];
  const byCard = Array.isArray(reportData?.byCard) ? reportData.byCard : [];
  const transactions = Array.isArray(reportData?.transactions) ? reportData.transactions : [];

  const summaryRows = [
    ['รายงานสรุปค่าใช้จ่าย CardWise'],
    ['ช่วงวันที่ (พ.ศ.)', formatDateRangeBeLabel(meta)],
    ['ตัวกรองหมวดหมู่', meta.categoryLabel || 'ทุกหมวดหมู่'],
    ['ตัวกรองบัตร', meta.cardLabel || 'ทุกบัตร'],
    ['สร้างรายงานเมื่อ', meta.generatedAtText || ''],
    [],
    ['สรุปภาพรวม (KPI)'],
    ['รายการ', 'ค่า'],
    ['จำนวนรายการทั้งหมด', Number(summary.count || 0)],
    ['ยอดสุทธิ (บาท)', Number(summary.netTotal || 0)],
    ['ยอดใช้จ่ายรวม (บาท)', Number(summary.positiveTotal || 0)],
    ['จำนวนรายการใช้จ่าย', Number(summary.positiveCount || 0)],
    ['ยอดคืนเงิน/ปรับลด (บาท)', Number(summary.negativeTotal || 0)],
    ['จำนวนรายการคืนเงิน/ปรับลด', Number(summary.negativeCount || 0)],
    [],
    ['สรุปตามหมวดหมู่'],
    ['หมวดหมู่', 'จำนวนรายการ', 'ยอดใช้จ่าย (บาท)', 'ยอดคืนเงิน/ปรับลด (บาท)', 'ยอดสุทธิ (บาท)', 'สัดส่วน (%)']
  ];

  if (byCategory.length > 0) {
    for (const row of byCategory) {
      summaryRows.push([
        row.name,
        Number(row.count || 0),
        Number(row.positiveTotal || 0),
        Number(row.negativeTotal || 0),
        Number(row.total || 0),
        Number(row.percent || 0)
      ]);
    }
  } else {
    summaryRows.push(['ไม่มีข้อมูล', 0, 0, 0, 0, 0]);
  }

  summaryRows.push([]);
  summaryRows.push(['สรุปตามบัตร']);
  summaryRows.push([
    'บัตร',
    'จำนวนรายการ',
    'ยอดใช้จ่าย (บาท)',
    'ยอดคืนเงิน/ปรับลด (บาท)',
    'ยอดสุทธิ (บาท)',
    'สัดส่วน (%)'
  ]);

  if (byCard.length > 0) {
    for (const row of byCard) {
      summaryRows.push([
        row.name,
        Number(row.count || 0),
        Number(row.positiveTotal || 0),
        Number(row.negativeTotal || 0),
        Number(row.total || 0),
        Number(row.percent || 0)
      ]);
    }
  } else {
    summaryRows.push(['ไม่มีข้อมูล', 0, 0, 0, 0, 0]);
  }

  const transactionRows = [
    ['ลำดับ', 'วันที่ (พ.ศ.)', 'บัตร', 'หมวดหมู่', 'บันทึกช่วยจำ', 'จำนวนเงิน (บาท)']
  ];

  transactions.forEach((tx, index) => {
    transactionRows.push([
      index + 1,
      tx?.dateBe || tx?.date || '',
      tx?.card || '',
      tx?.category || '',
      tx?.note || '',
      Number(tx?.amount || 0)
    ]);
  });

  transactionRows.push(['', '', '', '', 'ยอดรวมสุทธิ', Number(summary.netTotal || 0)]);

  return { summaryRows, transactionRows };
}

/**
 * Generate and download an Excel (.xlsx) workbook using `window.XLSX` (SheetJS).
 * Throws a clear Thai error if `window.XLSX` is unavailable.
 *
 * @param {object} reportData
 */
export function downloadReportExcel(reportData) {
  const XLSX = typeof window !== 'undefined' ? window.XLSX : null;
  if (!XLSX || !XLSX.utils || typeof XLSX.writeFile !== 'function') {
    throw new Error('ไม่พบไลบรารีสำหรับส่งออก Excel (SheetJS) กรุณารีเฟรชหน้าเว็บแล้วลองใหม่อีกครั้ง');
  }

  const { summaryRows, transactionRows } = buildExcelSheetsData(reportData);
  const workbook = XLSX.utils.book_new();

  const summarySheet = XLSX.utils.aoa_to_sheet(summaryRows);
  summarySheet['!cols'] = [
    { wch: 28 },
    { wch: 22 },
    { wch: 18 },
    { wch: 20 },
    { wch: 18 },
    { wch: 14 }
  ];

  const txSheet = XLSX.utils.aoa_to_sheet(transactionRows);
  txSheet['!cols'] = [
    { wch: 8 },
    { wch: 15 },
    { wch: 20 },
    { wch: 22 },
    { wch: 36 },
    { wch: 18 }
  ];

  XLSX.utils.book_append_sheet(workbook, summarySheet, 'สรุปรายงาน');
  XLSX.utils.book_append_sheet(workbook, txSheet, 'รายการทั้งหมด');

  XLSX.writeFile(workbook, buildReportFilename(reportData, 'xlsx'));
}

/**
 * Render breakdown table rows for printable HTML report.
 * @param {Array<object>} rows
 * @param {string} emptyLabel
 * @returns {string}
 */
function renderBreakdownRowsHtml(rows, emptyLabel) {
  if (!rows || rows.length === 0) {
    return `<tr><td colspan="5" class="empty-cell">${escapeHtml(emptyLabel)}</td></tr>`;
  }

  return rows
    .map((row) => {
      const amountClass = row.total < 0 ? 'amount-neg' : 'amount-pos';
      return `
        <tr>
          <td class="col-name">${escapeHtml(row.name)}</td>
          <td class="num">${Number(row.count || 0).toLocaleString('th-TH')}</td>
          <td class="num">${escapeHtml(formatThb(row.positiveTotal))}</td>
          <td class="num ${amountClass}">${escapeHtml(formatThb(row.total))}</td>
          <td class="num">${escapeHtml(formatPercent(row.percent))}</td>
        </tr>`;
    })
    .join('');
}

/**
 * Build a complete standalone print-ready A4 HTML5 document for the report.
 * All user-controlled fields are HTML-escaped to prevent XSS.
 *
 * @param {object} reportData
 * @returns {string}
 */
export function buildPrintableReportHtml(reportData) {
  const meta = reportData?.meta || {};
  const summary = reportData?.summary || {
    count: 0,
    netTotal: 0,
    positiveTotal: 0,
    negativeTotal: 0,
    positiveCount: 0,
    negativeCount: 0
  };
  const byCategory = Array.isArray(reportData?.byCategory) ? reportData.byCategory : [];
  const byCard = Array.isArray(reportData?.byCard) ? reportData.byCard : [];
  const transactions = Array.isArray(reportData?.transactions) ? reportData.transactions : [];

  const dateRangeBe = formatDateRangeBeLabel(meta);
  const categoryLabel = meta.categoryLabel || 'ทุกหมวดหมู่';
  const cardLabel = meta.cardLabel || 'ทุกบัตร';
  const generatedAtText = meta.generatedAtText || '';
  const docTitle = `รายงานสรุปค่าใช้จ่าย CardWise (${dateRangeBe})`;

  const txRowsHtml = transactions.length > 0
    ? transactions
      .map((tx, idx) => {
        const amountClass = Number(tx?.amount || 0) < 0 ? 'amount-neg' : 'amount-pos';
        return `
          <tr>
            <td class="num">${idx + 1}</td>
            <td class="nowrap">${escapeHtml(tx?.dateBe || tx?.date || '-')}</td>
            <td>${escapeHtml(tx?.card || '-')}</td>
            <td>${escapeHtml(tx?.category || '-')}</td>
            <td class="note-cell">${escapeHtml(tx?.note || '-')}</td>
            <td class="num nowrap ${amountClass}">${escapeHtml(formatThb(tx?.amount || 0))}</td>
          </tr>`;
      })
      .join('')
    : `<tr><td colspan="6" class="empty-cell">ไม่พบรายการในช่วงเวลาที่เลือก</td></tr>`;

  return `<!DOCTYPE html>
<html lang="th">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>${escapeHtml(docTitle)}</title>
  <link rel="preconnect" href="https://fonts.googleapis.com">
  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
  <link href="https://fonts.googleapis.com/css2?family=Plus+Jakarta+Sans:wght@500;600;700&family=Prompt:wght@400;500;600;700&display=swap" rel="stylesheet">
  <style>
    :root {
      --ink: #0f172a;
      --muted: #475569;
      --border: #e2e8f0;
      --surface: #f8fafc;
      --accent: #4f46e5;
      --accent-soft: #eef2ff;
      --positive: #0f172a;
      --negative: #059669;
    }

    * {
      box-sizing: border-box;
    }

    @page {
      size: A4 portrait;
      margin: 14mm;
    }

    body {
      margin: 0;
      padding: 24px;
      background: #f1f5f9;
      color: var(--ink);
      font-family: 'Prompt', 'Plus Jakarta Sans', -apple-system, BlinkMacSystemFont, sans-serif;
      font-size: 13px;
      line-height: 1.5;
      -webkit-print-color-adjust: exact;
      print-color-adjust: exact;
    }

    .toolbar {
      max-width: 210mm;
      margin: 0 auto 16px;
      display: flex;
      justify-content: flex-end;
      gap: 10px;
    }

    .btn {
      appearance: none;
      border: 1px solid var(--border);
      background: #ffffff;
      color: var(--ink);
      font-family: inherit;
      font-size: 13px;
      font-weight: 500;
      padding: 8px 16px;
      border-radius: 8px;
      cursor: pointer;
    }

    .btn-primary {
      background: var(--accent);
      border-color: var(--accent);
      color: #ffffff;
    }

    .report-sheet {
      max-width: 210mm;
      margin: 0 auto;
      background: #ffffff;
      border: 1px solid var(--border);
      border-radius: 12px;
      padding: 28px 32px;
      box-shadow: 0 4px 24px rgba(15, 23, 42, 0.06);
    }

    .report-header {
      display: flex;
      justify-content: space-between;
      align-items: flex-start;
      gap: 16px;
      padding-bottom: 16px;
      border-bottom: 2px solid var(--accent);
      margin-bottom: 20px;
    }

    .brand-title {
      font-family: 'Plus Jakarta Sans', 'Prompt', sans-serif;
      font-size: 22px;
      font-weight: 700;
      color: var(--accent);
      margin: 0 0 4px;
      letter-spacing: -0.02em;
    }

    .report-subtitle {
      margin: 0;
      font-size: 14px;
      font-weight: 500;
      color: var(--ink);
    }

    .meta-list {
      text-align: right;
      font-size: 12px;
      color: var(--muted);
    }

    .meta-list div {
      margin-bottom: 2px;
    }

    .meta-list strong {
      color: var(--ink);
      font-weight: 600;
    }

    .kpi-grid {
      display: grid;
      grid-template-columns: repeat(4, 1fr);
      gap: 12px;
      margin-bottom: 22px;
    }

    .kpi-card {
      background: var(--surface);
      border: 1px solid var(--border);
      border-radius: 10px;
      padding: 12px 14px;
    }

    .kpi-card.highlight {
      background: var(--accent-soft);
      border-color: #c7d2fe;
    }

    .kpi-label {
      font-size: 11px;
      color: var(--muted);
      margin-bottom: 4px;
    }

    .kpi-value {
      font-family: 'Plus Jakarta Sans', 'Prompt', sans-serif;
      font-size: 16px;
      font-weight: 700;
      color: var(--ink);
    }

    .kpi-sub {
      font-size: 11px;
      color: var(--muted);
      margin-top: 2px;
    }

    .section {
      margin-bottom: 22px;
    }

    .section-title {
      font-size: 14px;
      font-weight: 600;
      color: var(--ink);
      margin: 0 0 8px;
      padding-left: 8px;
      border-left: 3px solid var(--accent);
    }

    table {
      width: 100%;
      border-collapse: collapse;
      font-size: 12px;
    }

    thead th {
      background: var(--surface);
      color: var(--muted);
      font-weight: 600;
      text-align: left;
      padding: 8px 10px;
      border-top: 1px solid var(--border);
      border-bottom: 1px solid var(--border);
    }

    tbody td, tfoot td {
      padding: 7px 10px;
      border-bottom: 1px solid var(--border);
      vertical-align: top;
    }

    tfoot td {
      background: var(--surface);
      font-weight: 700;
      border-top: 2px solid var(--border);
    }

    th.num, td.num {
      text-align: right;
      font-family: 'Plus Jakarta Sans', 'Prompt', sans-serif;
      font-variant-numeric: tabular-nums;
    }

    .nowrap {
      white-space: nowrap;
    }

    .note-cell {
      word-break: break-word;
    }

    .amount-pos {
      color: var(--positive);
      font-weight: 500;
    }

    .amount-neg {
      color: var(--negative);
      font-weight: 600;
    }

    .empty-cell {
      text-align: center;
      color: var(--muted);
      padding: 16px;
    }

    .report-footer {
      margin-top: 24px;
      padding-top: 10px;
      border-top: 1px solid var(--border);
      display: flex;
      justify-content: space-between;
      font-size: 11px;
      color: var(--muted);
    }

    @media print {
      body {
        background: #ffffff;
        padding: 0;
      }

      .no-print {
        display: none !important;
      }

      .report-sheet {
        max-width: none;
        border: none;
        border-radius: 0;
        box-shadow: none;
        padding: 0;
      }

      thead {
        display: table-header-group;
      }

      tr, .kpi-card {
        break-inside: avoid;
        page-break-inside: avoid;
      }
    }
  </style>
</head>
<body>
  <div class="toolbar no-print">
    <button type="button" class="btn btn-primary" onclick="window.print()">พิมพ์ / บันทึกเป็น PDF</button>
    <button type="button" class="btn" onclick="window.close()">ปิดหน้าต่าง</button>
  </div>

  <main class="report-sheet">
    <header class="report-header">
      <div>
        <h1 class="brand-title">CardWise</h1>
        <p class="report-subtitle">รายงานสรุปค่าใช้จ่ายบัตรเครดิต</p>
      </div>
      <div class="meta-list">
        <div>ช่วงวันที่ (พ.ศ.): <strong>${escapeHtml(dateRangeBe)}</strong></div>
        <div>หมวดหมู่: <strong>${escapeHtml(categoryLabel)}</strong> | บัตร: <strong>${escapeHtml(cardLabel)}</strong></div>
        <div>สร้างรายงานเมื่อ: <strong>${escapeHtml(generatedAtText || '-')}</strong></div>
      </div>
    </header>

    <section class="kpi-grid" aria-label="สรุปภาพรวม">
      <div class="kpi-card highlight">
        <div class="kpi-label">ยอดสุทธิ</div>
        <div class="kpi-value">${escapeHtml(formatThb(summary.netTotal))}</div>
        <div class="kpi-sub">สุทธิทุกประเภท</div>
      </div>
      <div class="kpi-card">
        <div class="kpi-label">จำนวนรายการทั้งหมด</div>
        <div class="kpi-value">${Number(summary.count || 0).toLocaleString('th-TH')} รายการ</div>
        <div class="kpi-sub">ใช้จ่าย ${Number(summary.positiveCount || 0)} | คืนเงิน ${Number(summary.negativeCount || 0)}</div>
      </div>
      <div class="kpi-card">
        <div class="kpi-label">ยอดใช้จ่ายรวม</div>
        <div class="kpi-value">${escapeHtml(formatThb(summary.positiveTotal))}</div>
        <div class="kpi-sub">${Number(summary.positiveCount || 0).toLocaleString('th-TH')} รายการ</div>
      </div>
      <div class="kpi-card">
        <div class="kpi-label">ยอดคืนเงิน / ปรับลด</div>
        <div class="kpi-value amount-neg">${escapeHtml(formatThb(summary.negativeTotal))}</div>
        <div class="kpi-sub">${Number(summary.negativeCount || 0).toLocaleString('th-TH')} รายการ</div>
      </div>
    </section>

    <section class="section">
      <h2 class="section-title">สรุปตามหมวดหมู่</h2>
      <table>
        <thead>
          <tr>
            <th>หมวดหมู่</th>
            <th class="num">จำนวนรายการ</th>
            <th class="num">ยอดใช้จ่าย</th>
            <th class="num">ยอดสุทธิ</th>
            <th class="num">สัดส่วน</th>
          </tr>
        </thead>
        <tbody>
          ${renderBreakdownRowsHtml(byCategory, 'ไม่มีข้อมูลหมวดหมู่')}
        </tbody>
      </table>
    </section>

    <section class="section">
      <h2 class="section-title">สรุปตามบัตร</h2>
      <table>
        <thead>
          <tr>
            <th>บัตร</th>
            <th class="num">จำนวนรายการ</th>
            <th class="num">ยอดใช้จ่าย</th>
            <th class="num">ยอดสุทธิ</th>
            <th class="num">สัดส่วน</th>
          </tr>
        </thead>
        <tbody>
          ${renderBreakdownRowsHtml(byCard, 'ไม่มีข้อมูลบัตร')}
        </tbody>
      </table>
    </section>

    <section class="section">
      <h2 class="section-title">รายการทั้งหมด (${Number(summary.count || 0).toLocaleString('th-TH')} รายการ)</h2>
      <table>
        <thead>
          <tr>
            <th class="num" style="width: 44px;">#</th>
            <th style="width: 96px;">วันที่ (พ.ศ.)</th>
            <th style="width: 120px;">บัตร</th>
            <th style="width: 120px;">หมวดหมู่</th>
            <th>บันทึกช่วยจำ</th>
            <th class="num" style="width: 112px;">จำนวนเงิน</th>
          </tr>
        </thead>
        <tbody>
          ${txRowsHtml}
        </tbody>
        <tfoot>
          <tr>
            <td colspan="5" class="num">ยอดรวมสุทธิ</td>
            <td class="num nowrap">${escapeHtml(formatThb(summary.netTotal))}</td>
          </tr>
        </tfoot>
      </table>
    </section>

    <footer class="report-footer">
      <span>CardWise Expense Report</span>
      <span>สร้างเมื่อ ${escapeHtml(generatedAtText || '-')}</span>
    </footer>
  </main>
</body>
</html>`;
}

/**
 * Open the printable HTML report in a new browser window/tab.
 * Falls back to a Blob URL link if popups are blocked.
 *
 * @param {object} reportData
 * @returns {Window|null}
 */
export function openPrintableReport(reportData) {
  const html = buildPrintableReportHtml(reportData);
  const printWin = typeof window !== 'undefined' ? window.open('', '_blank') : null;

  if (printWin) {
    printWin.document.open();
    printWin.document.write(html);
    printWin.document.close();
    if (typeof printWin.focus === 'function') {
      printWin.focus();
    }
    return printWin;
  }

  // Fallback when popup is blocked: open via Blob URL or trigger HTML download
  const blob = new Blob([html], { type: 'text/html;charset=utf-8;' });
  const url = URL.createObjectURL(blob);

  const link = document.createElement('a');
  link.href = url;
  link.target = '_blank';
  link.rel = 'noopener noreferrer';
  link.style.display = 'none';
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);

  setTimeout(() => URL.revokeObjectURL(url), 5000);
  return null;
}

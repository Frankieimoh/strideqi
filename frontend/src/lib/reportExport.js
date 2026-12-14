// Turning a report (columns and rows from /api/reports) into Excel, CSV or
// PDF, and printing one plan in the layout of the ECEWS paper CQI tool
// (requirements section 14). The libraries load only when someone downloads.

import { CAUSE_CATEGORIES } from './rootCauses.js';
import { BRAND } from './brand.js';
import { runChartData, runChartSvg, shiftText } from './runChart.js';

const safe = (text) => String(text).replace(/[\\/:*?"<>|]+/g, ' ').replace(/\s+/g, ' ').trim();
const stamp = () => new Date().toISOString().slice(0, 10);
export const reportFileName = (title, ext) => `${safe(title)} ${stamp()}.${ext}`;

function saveBlob(blob, name) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

// ---------------------------------------------------------------- CSV

const csvValue = (v) => {
  const text = v === null || v === undefined ? '' : String(v);
  // Stop spreadsheet programs from treating a cell as a formula.
  const guarded = /^[=+\-@\t\r]/.test(text) ? `'${text}` : text;
  return /[",\n\r]/.test(guarded) ? `"${guarded.replace(/"/g, '""')}"` : guarded;
};

export function reportCsv(report) {
  const lines = [report.columns.map((c) => csvValue(c.label)).join(',')];
  for (const row of report.rows) lines.push(report.columns.map((c) => csvValue(row[c.key])).join(','));
  // A byte-order mark so Excel reads the file as UTF-8.
  return `${String.fromCharCode(0xfeff)}${lines.join('\r\n')}\r\n`;
}

export function downloadCsv(report) {
  saveBlob(new Blob([reportCsv(report)], { type: 'text/csv;charset=utf-8' }), reportFileName(report.title, 'csv'));
}

// ---------------------------------------------------------------- Excel

export async function downloadXlsx(report) {
  const { default: writeExcelFile } = await import('write-excel-file/browser');
  const widthOf = (c) => Math.min(60, Math.max(10, c.label.length + 2,
    ...report.rows.slice(0, 200).map((r) => String(r[c.key] ?? '').length + 1)));
  const columns = report.columns.map((c) => ({
    header: { value: c.label, fontWeight: 'bold' },
    cell: (row) => {
      const v = row[c.key];
      if (typeof v === 'number') return { value: v, type: Number };
      return { value: v === null || v === undefined ? '' : String(v), type: String };
    },
    width: widthOf(c)
  }));
  const blob = await writeExcelFile(report.rows, { columns, sheet: safe(report.title).slice(0, 31), stickyRowsCount: 1 }).toBlob();
  saveBlob(blob, reportFileName(report.title, 'xlsx'));
}

// ---------------------------------------------------------------- PDF

async function loadPdfMake() {
  const [{ default: pdfMake }, fonts] = await Promise.all([
    import('pdfmake/build/pdfmake'),
    import('pdfmake/build/vfs_fonts')
  ]);
  pdfMake.vfs = fonts.pdfMake?.vfs ?? fonts.default?.pdfMake?.vfs ?? fonts.vfs ?? fonts.default?.vfs ?? fonts.default;
  return pdfMake;
}

const muted = '#3d4744';

export async function downloadReportPdf(report, filterText) {
  const pdfMake = await loadPdfMake();
  const many = report.columns.length > 9;
  const fontSize = many ? 6.5 : 7.5;
  const body = [
    report.columns.map((c) => ({ text: c.label, bold: true, fontSize, fillColor: '#eef3f1' })),
    ...report.rows.map((row) => report.columns.map((c) => ({ text: String(row[c.key] ?? ''), fontSize })))
  ];
  const doc = {
    pageSize: 'A4',
    pageOrientation: 'landscape',
    pageMargins: [28, 34, 28, 40],
    defaultStyle: { font: 'Roboto', fontSize, color: '#1a1f1e' },
    footer: (page, pages) => ({
      text: `${BRAND.name} · ${report.title} · ${stamp()} · page ${page} of ${pages}`,
      fontSize: 7, color: muted, alignment: 'center', margin: [0, 14, 0, 0]
    }),
    content: [
      { text: report.title, fontSize: 14, bold: true },
      { text: `${filterText || 'All areas you can see'} · ${report.rows.length} rows`, fontSize: 8.5, color: muted, margin: [0, 2, 0, 10] },
      report.rows.length
        ? {
            // Wide reports share the page width evenly so the table fits.
            table: { headerRows: 1, widths: report.columns.map(() => (many ? '*' : 'auto')), body },
            layout: { hLineColor: () => '#cfdad6', vLineColor: () => '#cfdad6' }
          }
        : { text: 'No rows for these filters.', color: muted }
    ]
  };
  await new Promise((resolve) => pdfMake.createPdf(doc).getBlob((blob) => { saveBlob(blob, reportFileName(report.title, 'pdf')); resolve(); }));
}

// ---------------------------------------------------------------- plan printout

const trim = (n) => {
  if (n == null || !Number.isFinite(Number(n))) return '';
  const v = Math.round(Number(n) * 10) / 10;
  return Number.isInteger(v) ? String(v) : v.toFixed(1);
};
const isPercent = (unit) => /percent|%/i.test(String(unit || ''));
const valueText = (v, unit) => (v == null ? '' : isPercent(unit) ? `${trim(v)}%` : `${trim(v)}${unit ? ` ${unit.toLowerCase()}` : ''}`);
const resultText = (r, unit) => {
  if (!r) return '';
  const count = r.numerator != null && r.denominator != null ? `${trim(r.numerator)}/${trim(r.denominator)} = ` : '';
  const check = r.status === 'verified' ? ' (verified)' : r.status === 'returned' ? ' (returned)' : ' (not verified)';
  return `${count}${valueText(r.value, unit)}${check}`;
};

/** One plan, printed like the ECEWS paper CQI tool, filled in. */
export async function downloadPlanPdf(data) {
  const pdfMake = await loadPdfMake();
  const { plan, causes, objectives, actions, approvals } = data;
  const cell = (text, extra = {}) => ({ text: text == null ? '' : String(text), fontSize: 8.5, ...extra });
  const head = (text) => cell(text, { bold: true, fillColor: '#eef3f1' });

  const byCat = CAUSE_CATEGORIES
    .map((cat) => ({ label: cat.label, items: causes.filter((c) => c.category === cat.value) }))
    .filter((cat) => cat.items.length);
  const causeRows = byCat.map((cat) => [
    cell(cat.label, { bold: true }),
    { stack: cat.items.map((c) => cell(`${c.code}${c.is_priority ? ' (priority)' : ''}  ${c.statement}`, { margin: [0, 1, 0, 1] })) }
  ]);

  const objectiveRows = objectives.map((o, i) => {
    const base = o.results.find((r) => r.kind === 'baseline');
    const end = o.results.find((r) => r.kind === 'endline');
    const months = o.results.filter((r) => r.kind === 'monthly');
    const latest = months[months.length - 1];
    return [
      cell(i + 1), cell(o.statement),
      cell(base ? resultText(base, o.unit) : valueText(o.baseline, o.unit)),
      cell(latest ? `${latest.period_start.slice(0, 7)}: ${resultText(latest, o.unit)}` : ''),
      cell(end ? resultText(end, o.unit) : ''),
      cell(`${valueText(o.target, o.unit)}${o.target_date ? ` by ${o.target_date}` : ''}`)
    ];
  });

  // Board 16: a run chart for each objective with two or more results.
  const charts = objectives.map((o, i) => ({ o, i, data: runChartData(o) })).filter((c) => c.data.points.length >= 2);
  const runCharts = charts.length ? [
    { text: 'Run charts', style: 'h2' },
    { text: 'Solid dots are verified by M&E; hollow dots are waiting. The median uses verified numbers only.', fontSize: 8, color: muted },
    ...charts.flatMap(({ o, i, data }) => [
      { text: `Objective ${i + 1}: ${o.statement}`, fontSize: 9, bold: true, margin: [0, 8, 0, 2] },
      { svg: runChartSvg(data, { width: 640, height: 190 }), width: 500 },
      ...(shiftText(data) ? [{ text: shiftText(data), fontSize: 8.5, color: '#064b3e' }] : [])
    ])
  ] : [];

  const objectiveNo = new Map(objectives.map((o, i) => [String(o.id), i + 1]));
  const actionRows = actions.map((a, i) => [
    cell(a.reference_no || i + 1), cell(a.title), cell(objectiveNo.get(String(a.objective_id)) || ''), cell(a.causes),
    cell(a.expected_output), cell(a.responsible), cell([a.frequency, a.due_date].filter(Boolean).join(' / ')), cell(a.status)
  ]);

  const signature = (who, name, date) => ({
    stack: [
      { text: who, bold: true, fontSize: 9.5, characterSpacing: 1 },
      { text: name || ' ', fontSize: 9.5, margin: [0, 8, 0, 0] },
      { canvas: [{ type: 'line', x1: 0, y1: 0, x2: 220, y2: 0, lineWidth: 0.7 }], margin: [0, 2, 0, 2] },
      { text: 'Name and designation', fontSize: 8, color: muted },
      { text: date ? `Date: ${date}` : 'Date: ____________', fontSize: 8, color: muted, margin: [0, 6, 0, 0] }
    ]
  });
  const lastApproval = approvals[approvals.length - 1];

  const doc = {
    pageSize: 'A4',
    pageMargins: [40, 40, 40, 48],
    defaultStyle: { font: 'Roboto', fontSize: 10, lineHeight: 1.2, color: '#1a1f1e' },
    styles: { h2: { fontSize: 12, bold: true, margin: [0, 14, 0, 4] } },
    footer: (page, pages) => ({
      text: `${BRAND.name} · ${plan.reference_no} · printed ${stamp()} · page ${page} of ${pages}`,
      fontSize: 7.5, color: muted, alignment: 'center', margin: [0, 16, 0, 0]
    }),
    content: [
      { text: 'C Q I   T O O L', bold: true, fontSize: 9, characterSpacing: 1 },
      { text: plan.title, fontSize: 15, bold: true, margin: [0, 4, 0, 2] },
      { text: `${plan.reference_no} · ${plan.approval_status}${plan.completed ? ` · Completed ${plan.completed_at}` : ''}`, fontSize: 9, color: muted },
      {
        table: {
          widths: ['*', '*', '*', '*'],
          body: [
            [head('State'), head('LGA'), head('Facility'), head('Facility type')],
            [cell(plan.state), cell(plan.lga), cell(plan.facility), cell(plan.facility_type)]
          ]
        },
        margin: [0, 10, 0, 0]
      },
      { text: 'Problem (gap identified)', style: 'h2' },
      { text: plan.description || '', fontSize: 9.5 },
      { text: `How the gap was found: ${plan.gap_source || 'not recorded'}${plan.gap_source_note ? ` (${plan.gap_source_note})` : ''}`, fontSize: 8.5, color: muted, margin: [0, 4, 0, 0] },
      { text: 'Root causes (fishbone)', style: 'h2' },
      causeRows.length
        ? { table: { widths: [120, '*'], body: causeRows }, layout: 'lightHorizontalLines' }
        : { text: 'No root causes recorded.', fontSize: 9, color: muted },
      { text: 'SMART objectives and results', style: 'h2' },
      objectiveRows.length
        ? { table: { headerRows: 1, widths: [14, '*', 70, 80, 70, 62], body: [[head('#'), head('Objective'), head('Baseline'), head('Latest month'), head('Endline'), head('Target')], ...objectiveRows] } }
        : { text: 'No objectives recorded.', fontSize: 9, color: muted },
      ...runCharts,
      { text: 'Activities (change ideas)', style: 'h2' },
      actionRows.length
        ? {
            table: {
              headerRows: 1,
              widths: [64, '*', 22, 38, 66, 54, 52, 42],
              body: [[head('Ref'), head('Activity'), head('Obj.'), head('Causes'), head('Expected output'), head('Responsible'), head('How often / due'), head('Status')], ...actionRows]
            }
          }
        : { text: 'No activities recorded.', fontSize: 9, color: muted },
      ...(plan.closing_note ? [
        {
          // After a reopen the note belongs to the earlier completion, so say so.
          text: plan.reopened_at
            ? `Closing note from the earlier completion${plan.previous_completed_at ? ` on ${plan.previous_completed_at}` : ''} (plan reopened: ${plan.reopen_reason || 'no reason given'})`
            : 'Closing note',
          style: 'h2'
        },
        { text: plan.closing_note, fontSize: 9.5 }
      ] : []),
      {
        columns: [
          signature('PREPARED BY', plan.prepared_by ? `${plan.prepared_by}, Facility CQI Focal Person` : '', plan.created_at),
          signature('APPROVED BY', lastApproval ? `${lastApproval.name}${lastApproval.role ? `, ${lastApproval.role}` : ''}` : '', lastApproval?.date)
        ],
        columnGap: 40,
        margin: [0, 26, 0, 0],
        unbreakable: true
      },
      { text: 'Numbers only: this printout holds no client names or other client details.', fontSize: 7.5, color: muted, margin: [0, 18, 0, 0] }
    ]
  };
  await new Promise((resolve) => pdfMake.createPdf(doc).getBlob((blob) => {
    saveBlob(blob, `CQI plan ${safe(plan.reference_no)} ${stamp()}.pdf`);
    resolve();
  }));
}

// Printable CQI template, laid out like the ECEWS paper CQI tool
// (requirements section 10.4). The same layout is built as a PDF (pdfmake)
// and as a Word file (docx). Both libraries load only when someone downloads.
// A blank form holds no patient information.

import { CAUSE_CATEGORIES, FREQUENCY_LABEL, GAP_SOURCES } from './rootCauses.js';
import { BRAND } from './brand.js';

const BLANK_ACTIVITY_ROWS = 3;
const BLANK_CAUSE_LINES = 1;

const fileName = (title, ext) =>
  `CQI template - ${String(title).replace(/[\\/:*?"<>|]+/g, ' ').trim()}.${ext}`;

const SHORT_GAP_SOURCES = {
  self_assessment: 'Facility self-assessment',
  supervisory_visit: 'Supervisory or TA visit',
  recommendation: 'Recommendation from supervisors',
  dqa: 'Data quality assessment (DQA)',
  client_feedback: 'Client feedback or complaint',
  other: 'Other: ____________________'
};

const weeksLabel = (a) => {
  if (!a.week_from && !a.week_to) return '';
  if (!a.week_to || a.week_to === a.week_from) return `Week ${a.week_from || a.week_to}`;
  return `Weeks ${a.week_from || 1}–${a.week_to}`;
};

/** The extra sections a ready-made template has, as [heading, lines] pairs. */
function extraSections(m) {
  const out = [];
  if (m.pdsa.length) {
    out.push(['7. PDSA ideas to try', m.pdsa.map((d, i) => `${i + 1}. ${d.title}. ${[d.plan && `Plan: ${d.plan}`, d.study && `Study: ${d.study}`, d.act && `Act: ${d.act}`].filter(Boolean).join(' ')}`)]);
  }
  const safe = [m.safeguards, m.balancing && `Balancing measures: ${m.balancing}`].filter(Boolean);
  if (safe.length) out.push([`${m.pdsa.length ? 8 : 7}. Safeguards`, safe]);
  return out;
}

/** What goes on the form, worked out once for both file types. */
export function templateModel(template) {
  const content = template.content || {};
  const causes = content.causes || [];
  const ordered = CAUSE_CATEGORIES.flatMap((cat) => causes.filter((c) => c.category === cat.value));
  const codeOf = new Map(ordered.map((c, i) => [c.key, `RC${i + 1}`]));
  const objectiveNo = new Map((content.objectives || []).map((o, i) => [o.key, i + 1]));

  return {
    title: template.title,
    suggestedTitle: content.suggested_title || '',
    summary: content.summary || '',
    problemPrompt: content.problem_prompt || 'What gap did you find, in which group of clients, how big is it, and since when?',
    gapSources: GAP_SOURCES.map((g) => SHORT_GAP_SOURCES[g.value]),
    categories: CAUSE_CATEGORIES.map((cat) => ({
      label: cat.label,
      causes: causes.filter((c) => c.category === cat.value).map((c) => ({ code: codeOf.get(c.key), statement: c.statement }))
    })),
    weeks: content.duration_weeks || null,
    objectives: (content.objectives || []).map((o, i) => ({
      n: i + 1,
      statement: o.statement,
      unit: o.unit || 'Percent',
      measure: [
        o.numerator && o.denominator ? `Counted: ${o.numerator}, out of ${o.denominator.charAt(0).toLowerCase()}${o.denominator.slice(1)}.` : '',
        o.data_source ? `Source: ${o.data_source}.` : '',
        o.measure_frequency ? `Counted ${o.measure_frequency}.` : ''
      ].filter(Boolean).join(' '),
      target: o.target == null ? '________' : `${o.target}${(o.unit || 'Percent') === 'Percent' ? '%' : ''} (suggested)`,
      // Template guidance usually starts "Baseline: …" already.
      guidance: o.guidance ? (/^baseline\b/i.test(o.guidance) ? o.guidance : `Baseline: ${o.guidance}`) : ''
    })),
    activities: (content.activities || []).map((a, i) => ({
      n: String(i + 1),
      title: a.title,
      objective: a.objective_key && objectiveNo.has(a.objective_key) ? `O${objectiveNo.get(a.objective_key)}` : '',
      causes: (a.cause_keys || []).map((key) => codeOf.get(key)).filter(Boolean).join(', '),
      output: a.expected_output || '',
      owner: a.suggested_owner || '',
      often: [a.frequency ? FREQUENCY_LABEL[a.frequency] : '', weeksLabel(a)].filter(Boolean).join(' · ')
    })),
    pdsa: (content.pdsa_ideas || []).filter((d) => d.title),
    balancing: content.balancing_measures || '',
    safeguards: content.safeguards || '',
    firstBlankRow: (content.activities || []).length + 1
  };
}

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

// ---------------------------------------------------------------- PDF

export async function downloadTemplatePdf(template) {
  const [{ default: pdfMake }, fonts] = await Promise.all([
    import('pdfmake/build/pdfmake'),
    import('pdfmake/build/vfs_fonts')
  ]);
  const vfs = fonts.pdfMake?.vfs ?? fonts.default?.pdfMake?.vfs ?? fonts.vfs ?? fonts.default?.vfs ?? fonts.default;
  pdfMake.vfs = vfs;

  const m = templateModel(template);
  const muted = '#3d4744';
  // A new object each time: pdfmake changes the nodes it lays out, so one shared node prints once.
  const line = () => ({ canvas: [{ type: 'line', x1: 0, y1: 0, x2: 515, y2: 0, lineWidth: 0.8, lineColor: '#4d5754' }], margin: [0, 20, 0, 0] });
  const heading = (text) => ({ text, style: 'h2' });
  const box = '[   ]';

  const categoryCell = (cat) => ({
    stack: [
      { text: cat.label, bold: true, fontSize: 9.5, margin: [0, 0, 0, 3] },
      ...cat.causes.map((c) => ({ text: `${box} P   ${c.code}  ${c.statement}`, fontSize: 8.5, margin: [0, 1, 0, 1] })),
      ...Array.from({ length: BLANK_CAUSE_LINES }, () => ({ text: `${box} P   RC__  ______________________________`, fontSize: 8.5, margin: [0, 3, 0, 0] }))
    ]
  });
  const cats = m.categories.map(categoryCell);
  const catRows = [];
  for (let i = 0; i < cats.length; i += 2) catRows.push([cats[i], cats[i + 1] || { text: '' }]);

  const activityHeader = ['#', 'Activity (change idea)', 'Obj.', 'Fixes causes', 'Expected output', 'Responsible', 'How often / due', 'Status']
    .map((text) => ({ text, bold: true, fontSize: 8.5, fillColor: '#eef3f1' }));
  const activityRows = [
    ...m.activities.map((a) => [a.n, a.title, a.objective, a.causes, a.output, a.owner, a.often, ''].map((text) => ({ text, fontSize: 8.5 }))),
    ...Array.from({ length: BLANK_ACTIVITY_ROWS }, (_, i) => [
      { text: String(m.firstBlankRow + i), fontSize: 8.5 }, { text: '\n\n' }, '', '', '', '', '', ''
    ])
  ];

  const signature = (who) => ({
    stack: [
      { text: who, bold: true, fontSize: 9.5, characterSpacing: 1 },
      { canvas: [{ type: 'line', x1: 0, y1: 0, x2: 220, y2: 0, lineWidth: 0.7 }], margin: [0, 26, 0, 2] },
      { text: 'Name and designation', fontSize: 8, color: muted },
      {
        columns: [
          { width: 130, stack: [{ canvas: [{ type: 'line', x1: 0, y1: 0, x2: 130, y2: 0, lineWidth: 0.7 }], margin: [0, 22, 0, 2] }, { text: 'Signature', fontSize: 8, color: muted }] },
          { width: 74, stack: [{ canvas: [{ type: 'line', x1: 0, y1: 0, x2: 74, y2: 0, lineWidth: 0.7 }], margin: [0, 22, 0, 2] }, { text: 'Date', fontSize: 8, color: muted }] }
        ],
        columnGap: 16
      }
    ]
  });

  const doc = {
    pageSize: 'A4',
    pageMargins: [40, 40, 40, 48],
    defaultStyle: { font: 'Roboto', fontSize: 10, lineHeight: 1.2, color: '#1a1f1e' },
    styles: {
      h2: { fontSize: 12, bold: true, margin: [0, 14, 0, 4] },
      note: { fontSize: 8.5, color: muted }
    },
    footer: (page, pages) => ({
      text: `${BRAND.name} · ${m.title} · page ${page} of ${pages}`,
      fontSize: 7.5, color: muted, alignment: 'center', margin: [0, 16, 0, 0]
    }),
    content: [
      {
        columns: [
          {
            stack: [
              { text: 'C Q I   T O O L', bold: true, fontSize: 9, characterSpacing: 1 },
              { text: 'Continuous Quality Improvement Plan', bold: true, fontSize: 16, margin: [0, 2, 0, 0] },
              { text: `Template: ${m.title}`, fontSize: 9.5, color: muted }
            ]
          },
          { text: 'Plan reference:\n________________', fontSize: 9, alignment: 'right', width: 130, color: muted }
        ]
      },
      { canvas: [{ type: 'line', x1: 0, y1: 0, x2: 515, y2: 0, lineWidth: 1.5 }], margin: [0, 6, 0, 8] },
      {
        columns: [
          { text: [{ text: 'State: ', bold: true }, '__________________'] },
          { text: [{ text: 'LGA: ', bold: true }, '__________________'] },
          { text: [{ text: 'Month / Year: ', bold: true }, '__________'] }
        ],
        fontSize: 9.5
      },
      { text: [{ text: 'Facility name: ', bold: true }, '_______________________________________________________________'], fontSize: 9.5, margin: [0, 8, 0, 0] },
      m.weeks ? { text: [{ text: 'Plan length: ', bold: true }, `${m.weeks} weeks   `, { text: 'Start date: ', bold: true }, '______________'], fontSize: 9.5, margin: [0, 8, 0, 0] } : '',

      heading('1. Plan title / aim'),
      m.suggestedTitle ? { text: `Suggested: ${m.suggestedTitle}`, style: 'note' } : '',
      line(), line(),

      heading('2. How was the gap found? (tick one)'),
      { columns: [0, 1, 2].map((col) => ({ stack: m.gapSources.filter((_, i) => i % 3 === col).map((g) => ({ text: `${box} ${g}`, fontSize: 9, margin: [0, 1, 0, 1] })) })) },

      heading('3. Problem statement'),
      { text: m.problemPrompt, style: 'note' },
      line(), line(), line(),

      heading('4. Root causes (fishbone)'),
      {
        text: 'Ask "why does the gap happen here?" under each category. Keep, cross out or add causes. Tick P for the priority causes your team will work on: big effect, and the facility can act on them.',
        style: 'note',
        margin: [0, 0, 0, 6]
      },
      {
        table: { widths: ['*', '*'], body: catRows },
        layout: { hLineColor: () => '#6b7673', vLineColor: () => '#6b7673', paddingLeft: () => 6, paddingRight: () => 6, paddingTop: () => 5, paddingBottom: () => 5 }
      },

      heading('5. SMART objectives'),
      ...m.objectives.flatMap((o) => [
        { text: `O${o.n}. ${o.statement}`, bold: true, fontSize: 9.5, margin: [0, 4, 0, 2] },
        {
          text: `From baseline ______ of ______ (${o.unit === 'Percent' ? '_____ %' : `_____ ${o.unit.toLowerCase()}`})   to target ${o.target}   by date ______________`,
          fontSize: 9.5
        },
        o.measure ? { text: o.measure, style: 'note', margin: [0, 2, 0, 0] } : '',
        o.guidance ? { text: o.guidance, style: 'note', margin: [0, 2, 0, 0] } : ''
      ]),
      { text: 'Data source: ___________________________________   Who benefits: ________________________', fontSize: 9.5, margin: [0, 8, 0, 0] },

      heading('6. Activities (change ideas)'),
      {
        table: { headerRows: 1, widths: [14, '*', 22, 44, 80, 58, 52, 38], body: [activityHeader, ...activityRows] },
        layout: { hLineColor: () => '#1a1f1e', vLineColor: () => '#1a1f1e', paddingTop: () => 3, paddingBottom: () => 3 }
      },
      { text: 'Every priority cause needs at least one activity. One activity can fix more than one cause. Write the real person in charge next to any suggested one.', style: 'note', margin: [0, 4, 0, 0] },
      ...extraSections(m).flatMap(([title, lines]) => [heading(title), ...lines.map((t) => ({ text: t, fontSize: 9, margin: [0, 1, 0, 3] }))]),

      { columns: [signature('PREPARED BY'), signature('APPROVED BY')], columnGap: 30, margin: [0, 24, 0, 0], unbreakable: true },
      {
        text: `Printed from ${BRAND.name}. Fill in by hand with your CQI team, then enter the plan in the system so it can be reviewed. This blank form holds no patient information.`,
        style: 'note',
        margin: [0, 18, 0, 0]
      }
    ]
  };

  const blob = await new Promise((resolve) => pdfMake.createPdf(doc).getBlob(resolve));
  saveBlob(blob, fileName(m.title, 'pdf'));
}

// ---------------------------------------------------------------- Word

export async function downloadTemplateDocx(template) {
  const d = await import('docx');
  const {
    AlignmentType, BorderStyle, Document, Packer, Paragraph, ShadingType, Table, TableCell, TableRow, TextRun, WidthType
  } = d;
  const m = templateModel(template);
  const muted = '3D4744';
  const box = '☐';

  const p = (text, opts = {}) => new Paragraph({
    spacing: { after: opts.after ?? 60, before: opts.before ?? 0 },
    alignment: opts.align,
    children: [new TextRun({ text, bold: opts.bold, size: opts.size ?? 20, color: opts.color, italics: opts.italics })]
  });
  const heading = (text) => p(text, { bold: true, size: 24, before: 240, after: 80 });
  const note = (text) => p(text, { size: 17, color: muted });
  // Separate writing lines (paragraph borders on neighbouring lines merge into one in Word).
  const line = (chars = 92) => new Paragraph({
    spacing: { before: 200, after: 0 },
    children: [new TextRun({ text: '_'.repeat(chars), color: '6B7673', size: 20 })]
  });
  const cell = (children, opts = {}) => new TableCell({
    children: Array.isArray(children) ? children : [p(children, { size: 17, bold: opts.bold })],
    shading: opts.fill ? { type: ShadingType.CLEAR, color: 'auto', fill: opts.fill } : undefined,
    width: opts.width ? { size: opts.width, type: WidthType.PERCENTAGE } : undefined,
    margins: { top: 60, bottom: 60, left: 80, right: 80 }
  });

  const catCells = m.categories.map((cat) => cell([
    p(cat.label, { bold: true, size: 18 }),
    ...cat.causes.map((c) => p(`${box} P   ${c.code}  ${c.statement}`, { size: 16 })),
    ...Array.from({ length: BLANK_CAUSE_LINES }, () => p(`${box} P   RC__  ______________________________`, { size: 16 }))
  ], { width: 50 }));
  const catRows = [];
  for (let i = 0; i < catCells.length; i += 2) {
    catRows.push(new TableRow({ children: [catCells[i], catCells[i + 1] || cell('', { width: 50 })] }));
  }

  const headers = ['#', 'Activity (change idea)', 'Obj.', 'Fixes causes', 'Expected output', 'Responsible', 'How often / due', 'Status'];
  const widths = [4, 28, 5, 9, 18, 13, 13, 10];
  const activityTable = new Table({
    width: { size: 100, type: WidthType.PERCENTAGE },
    rows: [
      new TableRow({ tableHeader: true, children: headers.map((h, i) => cell(h, { bold: true, fill: 'EEF3F1', width: widths[i] })) }),
      ...m.activities.map((a) => new TableRow({
        children: [a.n, a.title, a.objective, a.causes, a.output, a.owner, a.often, ''].map((text, i) => cell(text, { width: widths[i] }))
      })),
      ...Array.from({ length: BLANK_ACTIVITY_ROWS }, (_, r) => new TableRow({
        height: { value: 520, rule: 'atLeast' },
        children: headers.map((_, i) => cell(i === 0 ? String(m.firstBlankRow + r) : '', { width: widths[i] }))
      }))
    ]
  });

  const signature = (who) => [
    p(who, { bold: true, size: 18 }),
    line(40),
    note('Name and designation'),
    line(40),
    note('Signature                                         Date')
  ];

  const doc = new Document({
    creator: BRAND.name,
    title: `CQI template: ${m.title}`,
    styles: { default: { document: { run: { font: 'Calibri', size: 20 } } } },
    sections: [{
      properties: { page: { size: { width: 11906, height: 16838 }, margin: { top: 900, bottom: 900, left: 900, right: 900 } } },
      children: [
        p('C Q I   T O O L', { bold: true, size: 18 }),
        p('Continuous Quality Improvement Plan', { bold: true, size: 32, after: 20 }),
        note(`Template: ${m.title}`),
        new Paragraph({
          spacing: { after: 160 },
          border: { bottom: { style: BorderStyle.SINGLE, size: 12, color: '1A1F1E', space: 4 } },
          children: [new TextRun({ text: 'Plan reference: ________________', size: 17, color: muted })]
        }),
        p('State: __________________     LGA: __________________     Month / Year: __________', { size: 19 }),
        p('Facility name: ______________________________________________________________', { size: 19 }),
        ...(m.weeks ? [p(`Plan length: ${m.weeks} weeks     Start date: ______________`, { size: 19 })] : []),

        heading('1. Plan title / aim'),
        ...(m.suggestedTitle ? [note(`Suggested: ${m.suggestedTitle}`)] : []),
        line(), line(),

        heading('2. How was the gap found? (tick one)'),
        ...m.gapSources.map((g) => p(`${box} ${g}`, { size: 18, after: 20 })),

        heading('3. Problem statement'),
        note(m.problemPrompt),
        line(), line(), line(),

        heading('4. Root causes (fishbone)'),
        note('Ask "why does the gap happen here?" under each category. Keep, cross out or add causes. Tick P for the priority causes your team will work on: big effect, and the facility can act on them.'),
        new Table({ width: { size: 100, type: WidthType.PERCENTAGE }, rows: catRows }),

        heading('5. SMART objectives'),
        ...m.objectives.flatMap((o) => [
          p(`O${o.n}. ${o.statement}`, { bold: true, size: 19, before: 80 }),
          p(`From baseline ______ of ______ (${o.unit === 'Percent' ? '_____ %' : `_____ ${o.unit.toLowerCase()}`})   to target ${o.target}   by date ______________`, { size: 19 }),
          ...(o.measure ? [note(o.measure)] : []),
          ...(o.guidance ? [note(o.guidance)] : [])
        ]),
        p('Data source: ___________________________________   Who benefits: ________________________', { size: 19, before: 120 }),

        heading('6. Activities (change ideas)'),
        activityTable,
        note('Every priority cause needs at least one activity. One activity can fix more than one cause. Write the real person in charge next to any suggested one.'),
        ...extraSections(m).flatMap(([title, lines]) => [heading(title), ...lines.map((t) => p(t, { size: 18 }))]),

        new Table({
          width: { size: 100, type: WidthType.PERCENTAGE },
          borders: {
            top: { style: BorderStyle.NONE }, bottom: { style: BorderStyle.NONE }, left: { style: BorderStyle.NONE },
            right: { style: BorderStyle.NONE }, insideHorizontal: { style: BorderStyle.NONE }, insideVertical: { style: BorderStyle.NONE }
          },
          rows: [new TableRow({
            children: [
              new TableCell({ children: signature('PREPARED BY'), width: { size: 50, type: WidthType.PERCENTAGE }, margins: { top: 300, right: 300 } }),
              new TableCell({ children: signature('APPROVED BY'), width: { size: 50, type: WidthType.PERCENTAGE }, margins: { top: 300, left: 300 } })
            ]
          })]
        }),
        new Paragraph({
          spacing: { before: 300 },
          alignment: AlignmentType.LEFT,
          children: [new TextRun({
            text: `Printed from ${BRAND.name}. Fill in by hand with your CQI team, then enter the plan in the system so it can be reviewed. This blank form holds no patient information.`,
            size: 16,
            color: muted
          })]
        })
      ]
    }]
  });

  saveBlob(await Packer.toBlob(doc), fileName(m.title, 'docx'));
}

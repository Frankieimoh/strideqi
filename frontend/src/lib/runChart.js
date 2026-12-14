// Run chart for one SMART objective (board 16): the baseline, each monthly
// result and the endline in time order, with the target, the baseline and the
// median as lines. Verified numbers are solid dots, numbers still waiting for
// M&E are hollow. The median and the shift rule use verified numbers only, so
// the evidence is what M&E has checked.
import { KIND_LABEL, monthName, valueText } from './results.js';

export const SHIFT_RUN = 6; // points in a row on one side of the median

export function median(values) {
  if (!values.length) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

/**
 * The longest run of points on one side of the median, ignoring points that sit
 * on it (the usual run chart rule). Returns { direction: 'above'|'below', count, from, to }
 * when the run is SHIFT_RUN or longer, otherwise null.
 */
export function findShift(points, mid) {
  if (mid == null) return null;
  let best = null;
  let run = null;
  for (const p of points) {
    if (p.value === mid) continue;
    const side = p.value > mid ? 'above' : 'below';
    if (run && run.direction === side) {
      run.count += 1;
      run.to = p.label;
    } else {
      run = { direction: side, count: 1, from: p.label, to: p.label };
    }
    if (!best || run.count >= best.count) best = { ...run }; // an equal later run wins: it is the latest news
  }
  return best && best.count >= SHIFT_RUN ? best : null;
}

const ORDER = { baseline: 0, monthly: 1, endline: 2 };

export function runChartData(objective) {
  const results = [...(objective.results || [])].sort((a, b) =>
    (ORDER[a.kind] - ORDER[b.kind]) || String(a.period_start).localeCompare(String(b.period_start)));
  const points = results.map((r) => ({
    label: r.kind === 'monthly' ? monthName(String(r.period_start).slice(0, 7)) : KIND_LABEL[r.kind],
    value: Number(r.value),
    verified: r.status === 'verified'
  })).filter((p) => Number.isFinite(p.value));
  const verified = points.filter((p) => p.verified);
  const mid = verified.length >= 3 ? median(verified.map((p) => p.value)) : null;
  const baselineResult = results.find((r) => r.kind === 'baseline');
  const baseline = baselineResult ? Number(baselineResult.value) : objective.baseline == null ? null : Number(objective.baseline);
  return {
    points,
    target: objective.target == null ? null : Number(objective.target),
    baseline: Number.isFinite(baseline) ? baseline : null,
    median: mid,
    shift: findShift(verified, mid),
    verifiedCount: verified.length,
    unit: objective.unit
  };
}

/** One sentence that says what the chart shows, for screen readers and the printout. */
export function runChartSummary(data) {
  const { points, target, median: mid, unit } = data;
  const parts = [points.map((p) => `${p.label} ${valueText(p.value, unit)}${p.verified ? '' : ' (not verified yet)'}`).join(', ')];
  if (target != null) parts.push(`target ${valueText(target, unit)}`);
  if (mid != null) parts.push(`median of verified numbers ${valueText(mid, unit)}`);
  return parts.join('; ');
}

export function shiftText(data) {
  if (!data.shift) return null;
  const { direction, count, from, to } = data.shift;
  return `${count} verified points in a row ${direction} the median (${from} to ${to}). That is a shift: a sign of real change, not chance.`;
}

const esc = (text) => String(text).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

/**
 * The chart as an SVG string. The Results tab and the plan Overview show it on
 * screen and the printed plan puts the same picture in the PDF.
 */
export function runChartSvg(data, { width = 640, height = 190 } = {}) {
  const { points, target, baseline, median: mid, unit } = data;
  const W = width;
  const H = height;
  const left = 16;
  const right = 96;
  const top = 18;
  const bottom = 30;
  const values = [...points.map((p) => p.value), ...[target, baseline, mid].filter((v) => v != null)];
  let lo = Math.min(...values);
  let hi = Math.max(...values);
  const pad = Math.max((hi - lo) * 0.15, 1);
  lo -= pad;
  hi += pad;
  const x = (i) => left + 14 + (points.length === 1 ? 0 : (i * (W - left - right - 28)) / (points.length - 1));
  const y = (v) => top + ((hi - v) * (H - top - bottom)) / (hi - lo);
  const line = (v, colour, dash, label) => `
    <line x1="${left}" x2="${W - right}" y1="${y(v).toFixed(1)}" y2="${y(v).toFixed(1)}" stroke="${colour}" stroke-width="1.5"${dash ? ` stroke-dasharray="${dash}"` : ''}/>
    <text x="${W - right + 6}" y="${(y(v) + 4).toFixed(1)}" font-size="11" fill="${colour}" font-family="Helvetica, Arial, sans-serif">${esc(label)}</text>`;
  // Many months: "Oct '25" so the labels do not run into each other.
  const short = (label) => (points.length > 7 ? label.replace(/ \d{2}(\d{2})$/, " '$1") : label);
  const path = points.map((p, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)},${y(p.value).toFixed(1)}`).join(' ');
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}">
    <line x1="${left}" x2="${W - right}" y1="${H - bottom}" y2="${H - bottom}" stroke="#dfe7e4"/>
    ${target != null ? line(target, '#087f73', '6 4', `Target ${valueText(target, unit)}`) : ''}
    ${baseline != null ? line(baseline, '#7a8f8a', '2 3', `Baseline ${valueText(baseline, unit)}`) : ''}
    ${mid != null ? line(mid, '#c2701a', '', `Median ${valueText(mid, unit)}`) : ''}
    <path d="${path}" fill="none" stroke="#2e6b60" stroke-width="2"/>
    ${points.map((p, i) => `
      <circle cx="${x(i).toFixed(1)}" cy="${y(p.value).toFixed(1)}" r="5" fill="${p.verified ? '#064b3e' : '#ffffff'}" stroke="#064b3e" stroke-width="2"/>
      <text x="${x(i).toFixed(1)}" y="${(y(p.value) - 9).toFixed(1)}" text-anchor="middle" font-size="11" fill="#17322d" font-family="Helvetica, Arial, sans-serif">${esc(valueText(p.value, unit))}</text>
      <text x="${x(i).toFixed(1)}" y="${H - 10}" text-anchor="middle" font-size="10.5" fill="#4d6660" font-family="Helvetica, Arial, sans-serif">${esc(short(p.label))}</text>`).join('')}
  </svg>`;
}

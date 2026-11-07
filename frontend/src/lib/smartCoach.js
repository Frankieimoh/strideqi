// SMART coach: rule-based advice on one objective. It runs in the browser,
// needs no internet and no AI service, and gives the same kind of answer the
// optional AI check gives, so both can share one panel. Advice only: the
// server's SMART rules (backend/src/modules/cqi/smart.js) decide what blocks
// a submission, not this file.

import { smartCheck } from './smart.js';

const MONTHS = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december'];
const MONTH_RE = new RegExp(`\\b(${MONTHS.map((m) => `${m}|${m.slice(0, 3)}`).join('|')})\\.?\\s*,?\\s*(20\\d\\d)\\b`, 'i');
const UP_WORDS = /\b(increase|increasing|raise|grow|expand|scale up|improve the (rate|proportion|percentage|number)|achieve|attain|reach)\b/i;
const DOWN_WORDS = /\b(reduce|reducing|decrease|decreasing|lower|cut|minimi[sz]e|fewer|less|drop)\b/i;
const ACTION_WORDS = /\b(increase|raise|grow|expand|scale|improve|achieve|attain|reach|reduce|decrease|lower|cut|minimi[sz]e|maintain|sustain|ensure)\b/i;
const VAGUE_WORDS = /\b(improve|enhance|strengthen|better|optimi[sz]e|ensure|promote|boost)\b/i;
const WHO_WORDS = /\b(clients?|patients?|adults?|children|child|adolescents?|youths?|infants?|babies|women|men|mothers?|pregnant|breastfeeding|plhiv|people|persons?|individuals?|recipients?|attendees|households?|staff|population|cases?|exposed|under\s*\d+|aged|years? old|on art|newly)\b/i;
const PLACEHOLDER = /^(n\/?a|nil|none|no|yes|ok|okay|tbd|tba|-+|\.+|x+|test|nothing)$/i;
const STOP = new Set(['the', 'and', 'for', 'with', 'from', 'into', 'among', 'that', 'this', 'their', 'improve', 'improving', 'increase', 'increasing', 'reduce', 'reducing', 'project', 'plan', 'facility', 'quality', 'rate', 'rates']);

const pretty = (n) => String(Number(n));
const isPercent = (unit) => ['percent', '%'].includes(String(unit || '').toLowerCase());
const hasValue = (v) => v !== '' && v !== null && v !== undefined && Number.isFinite(Number(v));

/** Text that doesn't read as words, e.g. "hdfhjfdhjfdh". */
export function looksLikeGibberish(text) {
  const letters = String(text || '').toLowerCase().replace(/[^a-z\s]/g, ' ').split(/\s+/).filter(Boolean);
  if (!letters.length) return false;
  const bad = letters.filter((word) => /[^aeiouy\s]{6,}/.test(word) || (word.length >= 8 && !/[aeiou]/.test(word)));
  const badChars = bad.join('').length;
  return badChars >= 8 && badChars / letters.join('').length > 0.4;
}

function weakText(text) {
  const t = String(text || '').trim();
  if (!t) return 'missing';
  if (PLACEHOLDER.test(t)) return 'placeholder';
  if (looksLikeGibberish(t)) return 'gibberish';
  if (t.length < 20) return 'short';
  return null;
}

/** Numbers written in the statement, without years and day-of-month numbers. */
function statementNumbers(statement) {
  const percents = [...statement.matchAll(/(\d+(?:\.\d+)?)\s*(?:%|percent\b|per cent\b)/gi)].map((m) => Number(m[1]));
  const withoutDates = statement
    .replace(/\b\d{1,2}(st|nd|rd|th)?\s+(?=(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec))/gi, ' ')
    .replace(/\b\d{1,2}[/-]\d{1,2}[/-]\d{2,4}\b/g, ' ')
    .replace(/\b(19|20)\d\d\b/g, ' ');
  const all = [...withoutDates.matchAll(/\b\d+(?:\.\d+)?\b/g)].map((m) => Number(m[0]));
  return { percents, all };
}

function monthsBetween(from, to) {
  return (to.getTime() - from.getTime()) / (1000 * 60 * 60 * 24 * 30.44);
}

const longDate = (iso) => {
  const [y, m, d] = iso.split('-').map(Number);
  return `${d} ${MONTHS[m - 1][0].toUpperCase()}${MONTHS[m - 1].slice(1)} ${y}`;
};

/** Builds a corrected sentence from the user's own words and fields, or null. */
function suggestStatement(o, needsPopulation) {
  if (!hasValue(o.baseline) || !hasValue(o.target) || !o.target_date || Number(o.baseline) === Number(o.target)) return null;
  let core = o.statement.trim().replace(/[.\s]+$/, '');
  core = core.split(/\s+from\s+\d/i)[0];
  core = core.replace(/\s+(by|before|within|in)\s+(the\s+end\s+of\s+)?(\d|jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec|q[1-4]|20\d\d).*$/i, '');
  core = core.replace(/\s+(to|up to|down to)\s+\d.*$/i, '');
  core = core.replace(/^\s*(to\s+)?(increase|raise|grow|expand|improve|enhance|strengthen|achieve|reduce|decrease|lower|cut|minimi[sz]e|boost|ensure)\s+/i, '');
  if (core.split(/\s+/).filter(Boolean).length < 2) return null;
  const verb = Number(o.target) > Number(o.baseline) ? 'Increase' : 'Reduce';
  const unit = isPercent(o.unit) ? '%' : o.unit ? ` ${String(o.unit).toLowerCase()}` : '';
  const who = needsPopulation && !WHO_WORDS.test(core) ? ' among [which clients]' : '';
  const lead = /^[A-Z][a-z]/.test(core) ? core.charAt(0).toLowerCase() + core.slice(1) : core; // keep ART, PMTCT, VL
  return `${verb} ${lead}${who} from ${pretty(o.baseline)}${unit} to ${pretty(o.target)}${unit} by ${longDate(String(o.target_date).slice(0, 10))}.`;
}

export function coachObjective(o, { planTitle = '', today = new Date() } = {}) {
  const statement = String(o.statement || '').trim();
  const rules = smartCheck(o).checks;
  const notes = { specific: [], measurable: [], achievable: [], relevant: [], time_bound: [] };
  const problem = (key, text) => notes[key].push({ level: 'problem', text });
  const tip = (key, text) => notes[key].push({ level: 'tip', text });
  const baseline = hasValue(o.baseline) ? Number(o.baseline) : null;
  const target = hasValue(o.target) ? Number(o.target) : null;
  const percent = isPercent(o.unit);
  let fixableWording = false;

  // Specific
  if (statement.length < 25) problem('specific', 'The statement is too short. Say what will change, for whom, and by how much.');
  if (statement && !ACTION_WORDS.test(statement)) tip('specific', 'Start with what will change, e.g. "Increase…" or "Reduce…".');
  if (statement && VAGUE_WORDS.test(statement) && !/\d/.test(statement)) {
    tip('specific', 'Words like "improve" or "strengthen" need a number. Say from what level to what level.');
  }
  const needsPopulation = Boolean(statement) && !WHO_WORDS.test(statement);
  if (needsPopulation) tip('specific', 'Say who benefits, e.g. "adults on ART", "pregnant women" or "children under 15".');

  // Measurable
  if (baseline === null) problem('measurable', 'Add the baseline: the current level, from your records.');
  if (target === null) problem('measurable', 'Add the target you want to reach.');
  if (!o.unit) problem('measurable', 'Choose a unit.');
  if (baseline !== null && target !== null) {
    if (baseline === target) problem('measurable', 'The target is the same as the baseline, so there is nothing to improve.');
    if (percent && (baseline < 0 || baseline > 100 || target < 0 || target > 100)) problem('measurable', 'A percentage must be between 0 and 100.');
    if (DOWN_WORDS.test(statement) && target > baseline) {
      problem('measurable', `The statement says reduce, but the target (${pretty(target)}) is higher than the baseline (${pretty(baseline)}).`);
      fixableWording = true;
    } else if (UP_WORDS.test(statement) && !DOWN_WORDS.test(statement) && target < baseline) {
      problem('measurable', `The statement says increase, but the target (${pretty(target)}) is lower than the baseline (${pretty(baseline)}).`);
      fixableWording = true;
    }
    const { percents, all } = statementNumbers(statement);
    const written = percent ? percents : all;
    if (!written.length) {
      tip('measurable', `Put the numbers in the statement too, e.g. "from ${pretty(baseline)}${percent ? '%' : ''} to ${pretty(target)}${percent ? '%' : ''}".`);
      fixableWording = true;
    } else {
      if (!written.includes(baseline)) {
        problem('measurable', `The statement says ${written.map((n) => `${pretty(n)}${percent ? '%' : ''}`).join(' and ')}, but the baseline field is ${pretty(baseline)}${percent ? '%' : ''}.`);
        fixableWording = true;
      }
      if (!written.includes(target)) {
        problem('measurable', `The target field is ${pretty(target)}${percent ? '%' : ''}, but the statement doesn't say ${pretty(target)}${percent ? '%' : ''}.`);
        fixableWording = true;
      }
    }
  }

  // Achievable
  const feasibility = weakText(o.feasibility_evidence);
  if (feasibility === 'missing') problem('achievable', 'Explain why this target is realistic: staff, tools, funding or past results.');
  else if (feasibility === 'gibberish') problem('achievable', 'The "why it is achievable" note doesn\'t read as real words. Please explain in a sentence.');
  else if (feasibility) tip('achievable', 'The "why it is achievable" note is very short. A reviewer will want to see what makes the target realistic.');
  const due = /^\d{4}-\d{2}-\d{2}$/.test(String(o.target_date || '').slice(0, 10))
    ? new Date(`${String(o.target_date).slice(0, 10)}T00:00:00`)
    : null;
  const months = due ? monthsBetween(today, due) : null;
  if (percent && baseline !== null && target !== null && months && months > 0) {
    const change = Math.abs(target - baseline);
    const perMonth = change / months;
    if (change >= 15 && perMonth > 10) {
      tip('achievable', `That is a change of ${pretty(change)} points in about ${Math.max(1, Math.round(months))} month${Math.round(months) === 1 ? '' : 's'}. That is fast; show what makes it realistic, or lower the target.`);
    }
    if (target === 100 && baseline < 100) tip('achievable', '100% is rarely reached and leaves no room for transfers or deaths. Many programmes aim for 95%.');
  }

  // Relevant
  const relevance = weakText(o.relevance_rationale);
  if (relevance === 'missing') problem('relevant', 'Explain why this matters for your clients or programme.');
  else if (relevance === 'gibberish') problem('relevant', 'The "why it matters" note doesn\'t read as real words. Please explain in a sentence.');
  else if (relevance) tip('relevant', 'The "why it matters" note is very short. Say how clients or the programme will benefit.');
  const titleWords = String(planTitle).toLowerCase().match(/[a-z]{3,}/g)?.filter((w) => !STOP.has(w)) || [];
  const statementText = statement.toLowerCase();
  if (titleWords.length && statement.length >= 25 && !titleWords.some((w) => statementText.includes(w.slice(0, 5)))) {
    tip('relevant', `This objective shares no key words with the plan title "${planTitle}". Check that it belongs to this plan.`);
  }

  // Time-bound
  if (!due) problem('time_bound', 'Set a target date.');
  else if (months <= 0) problem('time_bound', 'The target date has passed. Choose a date in the future.');
  else {
    if (months > 24) tip('time_bound', 'That is more than two years away. CQI cycles usually run 3 to 12 months.');
    const written = statement.match(MONTH_RE);
    if (!written && !/\b\d{1,2}[/-]\d{1,2}[/-]\d{2,4}\b/.test(statement)) {
      tip('time_bound', `Put the date in the statement too, e.g. "by ${longDate(String(o.target_date).slice(0, 10))}".`);
      fixableWording = true;
    } else if (written) {
      const month = MONTHS.findIndex((m) => m.startsWith(written[1].toLowerCase().slice(0, 3)));
      if (month !== due.getMonth() || Number(written[2]) !== due.getFullYear()) {
        problem('time_bound', `The statement says ${written[0]}, but the target date is ${longDate(String(o.target_date).slice(0, 10))}.`);
        fixableWording = true;
      }
    }
  }

  const criteria = Object.fromEntries(Object.entries(notes).map(([key, list]) => [key, {
    ok: rules[key] && !list.some((n) => n.level === 'problem'),
    comment: list.map((n) => n.text).join(' ') || 'Looks good.',
    notes: list
  }]));
  const problems = Object.values(notes).flat().filter((n) => n.level === 'problem').length;
  const tips = Object.values(notes).flat().length - problems;
  const summary = problems
    ? `${problems} thing${problems === 1 ? '' : 's'} to fix${tips ? ` and ${tips} suggestion${tips === 1 ? '' : 's'}` : ''}.`
    : tips
      ? `No problems found. ${tips} suggestion${tips === 1 ? '' : 's'} to make it stronger.`
      : 'No problems found. This objective reads as SMART.';

  return {
    criteria,
    summary,
    problems,
    tips,
    suggested_statement: fixableWording || needsPopulation ? suggestStatement(o, needsPopulation) : null,
    score: Object.values(criteria).filter((c) => c.ok).length
  };
}

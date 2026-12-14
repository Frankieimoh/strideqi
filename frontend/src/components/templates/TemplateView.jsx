import { useEffect, useMemo, useState } from 'react';
import { CAUSE_CATEGORIES, FREQUENCIES } from '../../lib/rootCauses.js';
import { reviewStep } from '../../lib/planGuide.js';
import { CloseButton } from '../layout/PopUp.jsx';

// Everything in one CQI template, shown in a pop-up with its sections down
// the side (mockup board 10, agreed 11 December 2026). The footer holds the
// downloads and what the reader may do: Edit for the Super Administrator,
// Start a plan for a Focal Person.

const EMPTY = [];
const NONE = {};
const FREQUENCY_LABEL = Object.fromEntries(FREQUENCIES.map((f) => [f.value, f.label]));
const COUNTED = { weekly: 'Weekly', monthly: 'Monthly', quarterly: 'Quarterly' };
const weeksText = (a) => {
  if (!a.week_from && !a.week_to) return 'Any time';
  if (!a.week_to || a.week_to === a.week_from) return `Week ${a.week_from || a.week_to}`;
  return `Weeks ${a.week_from || 1}–${a.week_to}`;
};
const targetText = (o, weeks) => {
  if (o.target == null) return 'The facility sets it';
  const value = o.unit === 'Percent' ? `${o.target}%` : `${o.target} ${String(o.unit || '').toLowerCase()}`;
  return weeks ? `${value} within ${weeks} weeks` : value;
};

function Row({ name, children }) {
  if (!children) return null;
  return (
    <div className="grid gap-1 py-1 sm:grid-cols-[150px_minmax(0,1fr)]">
      <dt className="text-xs font-semibold text-[#4a6660]">{name}</dt>
      <dd className="text-sm text-[#17322d]">{children}</dd>
    </div>
  );
}

export default function TemplateView({ api, template, onClose, footer }) {
  const c = template.content || NONE;
  const causes = c.causes || EMPTY;
  const objectives = c.objectives || EMPTY;
  const activities = c.activities || EMPTY;
  const pdsa = c.pdsa_ideas || EMPTY;
  const weeks = c.duration_weeks;
  const [section, setSection] = useState('when');
  const [mine, setMine] = useState(null);

  useEffect(() => {
    let active = true;
    api('/approval-chains/mine').then((d) => { if (active) setMine(d); }).catch(() => {});
    return () => { active = false; };
  }, [api]);
  const review = reviewStep(mine);

  const objectiveName = useMemo(() => Object.fromEntries(objectives.map((o, i) => [o.key, `O${i + 1}`])), [objectives]);
  const causeName = useMemo(() => Object.fromEntries(causes.map((x, i) => [x.key, `C${i + 1}`])), [causes]);
  // Activities in time order, grouped by the weeks they run.
  const timeline = useMemo(() => {
    const sorted = [...activities].sort((a, b) => (a.week_from || 99) - (b.week_from || 99) || (a.week_to || 99) - (b.week_to || 99));
    const groups = [];
    for (const a of sorted) {
      const label = weeksText(a);
      const last = groups.at(-1);
      if (last && last.label === label) last.items.push(a);
      else groups.push({ label, items: [a] });
    }
    return groups;
  }, [activities]);

  const sections = [
    ['when', 'When to use it'],
    ['problem', 'Problem statement guide'],
    ['causes', `Root causes (${causes.length})`],
    ['objectives', `Objectives and measures (${objectives.length})`],
    ['activities', `Activities and timeline (${activities.length})`],
    ...(pdsa.length ? [['pdsa', `PDSA ideas (${pdsa.length})`]] : []),
    ...(c.safeguards || c.balancing_measures || c.evidence === 'numbers_and_photos' ? [['safeguards', c.evidence === 'numbers_and_photos' ? 'Evidence and safeguards' : 'Safeguards']] : [])
  ];

  return (
    <div className="flex max-h-[92vh] flex-col">
      <div className="flex items-start justify-between gap-3 border-b border-[#e3ece9] px-5 py-4">
        <div>
          <h2 id="template-view-title" className="text-lg font-semibold text-[#17322d]">{template.title}</h2>
          <p className="text-sm text-[#4a6660]">
            Version {template.version_no}{weeks ? ` · ${weeks}-week plan` : ''}
            {template.draft ? ' · draft, not published yet' : ''}
          </p>
        </div>
        <CloseButton onClick={onClose} />
      </div>

      <div className="flex min-h-0 flex-1 flex-col sm:flex-row">
        <nav aria-label="Template sections" className="shrink-0 border-b border-[#e3ece9] p-3 sm:w-56 sm:border-b-0 sm:border-r">
          <ul className="flex flex-wrap gap-1 sm:flex-col">
            {sections.map(([id, text]) => (
              <li key={id}>
                <button type="button" aria-current={section === id ? 'true' : undefined} onClick={() => setSection(id)}
                  className={`w-full rounded-lg px-3 py-2 text-left text-sm ${section === id ? 'bg-[#e6f4f0] font-semibold text-[#064b3e]' : 'text-[#2e4a44] hover:bg-[#f3f8f6]'}`}>
                  {text}
                </button>
              </li>
            ))}
          </ul>
          <div className="mt-3 hidden rounded-lg bg-[#e3edfb] p-3 text-xs text-[#1d4f91] sm:block">
            <p className="font-semibold">Review: {review.who}</p>
            <p className="mt-1">{review.text}</p>
          </div>
        </nav>

        <div className="min-h-0 flex-1 overflow-y-auto p-5 text-sm text-[#2e4a44]">
          {section === 'when' && (
            <div className="space-y-3">
              <p>{c.summary || 'No summary yet.'}</p>
              {c.suggested_title && <p><span className="font-semibold text-[#17322d]">Suggested plan title:</span> {c.suggested_title}</p>}
              {weeks && <p><span className="font-semibold text-[#17322d]">Length:</span> {weeks} weeks. Due dates and target dates are worked out from the plan&apos;s start date.</p>}
              <p className="rounded-lg bg-[#f0faf7] p-3 text-[#064b3e]">
                The Focal Person adds the problem statement with the facility&apos;s own numbers, ticks the priority causes, enters the baselines and picks a real person for each activity. Everything else comes ready and can be changed before submitting.
              </p>
            </div>
          )}

          {section === 'problem' && (
            <div className="space-y-2">
              <p className="font-semibold text-[#17322d]">Questions to answer in the problem statement</p>
              <p>{c.problem_prompt || 'What gap did you find, in which group of clients, how big is it, and since when?'}</p>
            </div>
          )}

          {section === 'causes' && (
            <div className="space-y-4">
              {CAUSE_CATEGORIES.filter((cat) => causes.some((x) => x.category === cat.value)).map((cat) => (
                <div key={cat.value}>
                  <p className="text-xs font-semibold uppercase tracking-wide text-[#4a6660]">{cat.label}</p>
                  <ul className="mt-1 space-y-2">
                    {causes.filter((x) => x.category === cat.value).map((x) => (
                      <li key={x.key}>
                        <span className="text-xs font-semibold text-[#4d6660]">{causeName[x.key]}</span> {x.statement}
                        {x.how_to_check && <span className="block text-xs text-[#4a6660]">How to check: {x.how_to_check}</span>}
                      </li>
                    ))}
                  </ul>
                </div>
              ))}
              {!causes.length && <p>No suggested causes.</p>}
            </div>
          )}

          {section === 'objectives' && (
            <div className="space-y-3">
              {objectives.map((o, i) => (
                <article key={o.key} className="rounded-xl border border-[#d6e2df] p-4">
                  <p className="text-xs font-semibold text-[#4a6660]">O{i + 1}</p>
                  <p className="mb-2 font-semibold text-[#17322d]">{o.statement}</p>
                  <dl>
                    <Row name="Numerator">{o.numerator}</Row>
                    <Row name="Denominator">{o.denominator}</Row>
                    <Row name="Data source">{o.data_source}</Row>
                    <Row name="Counted">{COUNTED[o.measure_frequency]}</Row>
                    <Row name="Suggested target">{targetText(o, weeks)}</Row>
                    <Row name="Baseline">The facility&apos;s own number</Row>
                    <Row name="Why it matters">{o.relevance_rationale}</Row>
                    <Row name="Guidance">{o.guidance}</Row>
                  </dl>
                </article>
              ))}
              {c.balancing_measures && <p className="text-xs text-[#4a6660]">Balancing measures: {c.balancing_measures}</p>}
            </div>
          )}

          {section === 'activities' && (
            <div className="space-y-4">
              {timeline.map((g) => (
                <div key={g.label}>
                  <p className="text-xs font-bold uppercase tracking-wide text-[#087f73]">{g.label}</p>
                  <ul className="mt-1 space-y-2">
                    {g.items.map((a) => (
                      <li key={a.title} className="rounded-lg border border-[#e3ebe9] p-3">
                        <p className="font-semibold text-[#17322d]">{a.title}</p>
                        <p className="mt-1 text-xs text-[#4a6660]">
                          {[
                            a.suggested_owner && `In charge: ${a.suggested_owner}`,
                            a.objective_key && `For ${objectiveName[a.objective_key]}`,
                            a.cause_keys?.length && `Fixes ${a.cause_keys.map((k) => causeName[k]).filter(Boolean).join(', ')}`,
                            a.frequency && FREQUENCY_LABEL[a.frequency],
                            a.expected_output && `Output: ${a.expected_output}`
                          ].filter(Boolean).join(' · ')}
                        </p>
                        {a.description && <p className="mt-1 text-xs text-[#4a6660]">{a.description}</p>}
                      </li>
                    ))}
                  </ul>
                </div>
              ))}
            </div>
          )}

          {section === 'pdsa' && (
            <ol className="space-y-3">
              {pdsa.map((d) => (
                <li key={d.title} className="rounded-lg bg-[#f3f8f6] p-3">
                  <p className="font-semibold text-[#17322d]">{d.title}</p>
                  {d.plan && <p className="mt-1"><span className="font-semibold">Plan:</span> {d.plan}</p>}
                  {d.study && <p><span className="font-semibold">Study:</span> {d.study}</p>}
                  {d.act && <p><span className="font-semibold">Act:</span> {d.act}</p>}
                </li>
              ))}
            </ol>
          )}

          {section === 'safeguards' && (
            <div className="space-y-3">
              {c.safeguards && <p className="rounded-lg border border-[#f1d9ad] bg-[#fff8ec] p-3 text-[#3d2a00]">{c.safeguards}</p>}
              {c.balancing_measures && <p><span className="font-semibold text-[#17322d]">Balancing measures:</span> {c.balancing_measures}</p>}
              {c.evidence === 'numbers_and_photos' && (
                <div>
                  <p className="font-semibold text-[#17322d]">Evidence: numbers and before and after photos of</p>
                  <ul className="mt-1 list-disc pl-5">{(c.photo_spots || []).map((s) => <li key={s.key}>{s.label}</li>)}</ul>
                </div>
              )}
            </div>
          )}
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[#e3ece9] bg-[#fafcfb] px-5 py-3">{footer}</div>
    </div>
  );
}

import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { Check, FilePlus2, LayoutTemplate, Lightbulb } from 'lucide-react';
import { useApi } from '../lib/api.js';
import { CAUSE_CATEGORIES, GAP_SOURCES } from '../lib/rootCauses.js';

const field = 'mt-1 w-full rounded-lg border border-[#b4c9c3] bg-white px-3 py-2 text-sm text-[#17322d] focus:border-[#087f73] focus:outline-none focus:ring-2 focus:ring-[#087f73]/15';
const label = 'block text-sm font-semibold text-[#2e4a44]';

const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;
const todayIso = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

function focalFacilityIds(roles) {
  return new Set(roles
    .filter((r) => (r.roleCode ?? r.code ?? r.role_code) === 'facility_focal' && (r.scopeType ?? r.scope_type) === 'facility')
    .map((r) => String(r.facilityId ?? r.facility_id)));
}

function ChoiceCard({ selected, onSelect, eyebrow, title, text, icon: Icon }) {
  return (
    <button
      type="button"
      role="radio"
      aria-checked={selected}
      onClick={onSelect}
      className={`relative flex h-full flex-col rounded-xl border-2 p-4 text-left transition-colors ${
        selected ? 'border-[#087f73] bg-[#f0f8f6]' : 'border-[#cddcd7] bg-white hover:border-[#9fd0c5]'
      }`}
    >
      <span className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-[#4a6660]">
        <Icon aria-hidden="true" className="h-3.5 w-3.5" /> {eyebrow}
      </span>
      <span className="mt-2 font-semibold text-[#17322d]">{title}</span>
      <span className="mt-1 text-sm text-[#4d6660]">{text}</span>
      {selected && (
        <span className="absolute right-3 top-3 flex items-center gap-1 rounded-full bg-[#087f73] px-2 py-0.5 text-xs font-semibold text-white">
          <Check aria-hidden="true" className="h-3 w-3" /> Selected
        </span>
      )}
    </button>
  );
}

function TemplatePreview({ template }) {
  const { causes = [], objectives = [], activities = [] } = template.content || {};
  return (
    <details open className="rounded-xl border border-[#cddcd7] bg-white p-4 text-sm">
      <summary className="cursor-pointer font-semibold text-[#087f73]">
        What the template adds to your plan: {causes.length ? `${plural(causes.length, 'suggested cause', 'suggested causes')}, ` : ''}
        {plural(objectives.length, 'objective', 'objectives')} and {plural(activities.length, 'activity', 'activities')}
      </summary>
      {causes.length > 0 && (
        <div className="mt-3">
          <p className="font-semibold text-[#17322d]">Suggested root causes</p>
          <ul className="mt-1 grid gap-x-6 gap-y-1 text-[#2e4a44] sm:grid-cols-2">
            {CAUSE_CATEGORIES.flatMap((cat) => causes.filter((c) => c.category === cat.value).map((c) => (
              <li key={c.key}><span className="text-xs text-[#4a6660]">{cat.label}:</span> {c.statement}</li>
            )))}
          </ul>
          <p className="mt-1 text-xs text-[#4a6660]">Keep, change or delete them with your team, then tick the priority ones.</p>
        </div>
      )}
      <ol className="mt-3 space-y-3">
        {objectives.map((o, i) => (
          <li key={o.key}>
            <p className="font-semibold text-[#17322d]">Objective {i + 1}: {o.statement}</p>
            {o.guidance && <p className="text-xs text-[#4a6660]">{o.guidance}</p>}
            <ul className="mt-1 list-disc pl-5 text-[#2e4a44]">
              {activities.filter((a) => a.objective_key === o.key).map((a) => <li key={a.title}>{a.title}</li>)}
            </ul>
          </li>
        ))}
      </ol>
      {template.content?.evidence === 'numbers_and_photos' && (
        <p className="mt-3 rounded-lg bg-[#f2f7fd] p-3 text-[#1d4f91]">
          This template asks for before and after photos of: {(template.content.photo_spots || []).map((sp) => sp.label).join('; ')}.
          Take the before photos before you submit the plan.
        </p>
      )}
      <p className="mt-3 text-xs text-[#4a6660]">
        {template.content?.duration_weeks
          ? `When you press Create draft plan, all of this is copied into your plan, where you can change or delete any of it. Suggested targets and due dates over ${template.content.duration_weeks} weeks come ready; you add the baselines from your own records and pick the real person for each activity.`
          : 'When you press Create draft plan, all of this is copied into your plan, where you can change or delete any of it. You add the baselines, targets, dates and owners from your own records.'}
      </p>
    </details>
  );
}

export default function NewPlan({ token, roles = [], onSessionExpired }) {
  const api = useApi(token, onSessionExpired);
  const navigate = useNavigate();
  const [facilities, setFacilities] = useState(null);
  const [templates, setTemplates] = useState(null);
  const [loadError, setLoadError] = useState('');
  const [choice, setChoice] = useState(null); // template version id, or 'custom'
  const [form, setForm] = useState({ facility_id: '', title: '', description: '', gap_source: '', gap_source_note: '', start_date: todayIso() });
  const [titleTouched, setTitleTouched] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  // Started from a recommendation that asks for a CQI project (?recommendation=<id>).
  const [params] = useSearchParams();
  const recommendationId = params.get('recommendation');
  // Opened from a template on the CQI Templates page (?template=<template id>).
  const templateParam = params.get('template');
  const [recommendation, setRecommendation] = useState(null);
  const [recommendationError, setRecommendationError] = useState('');

  const mine = useMemo(() => focalFacilityIds(roles), [roles]);

  useEffect(() => {
    if (!recommendationId) return undefined;
    let active = true;
    api(`/recommendations/${encodeURIComponent(recommendationId)}`)
      .then((rec) => {
        if (!active) return;
        if (!rec.can_start_plan) {
          setRecommendationError('This recommendation cannot be used to start a plan. It may already be addressed or withdrawn, or it is for another facility.');
          return;
        }
        setRecommendation(rec);
        setTitleTouched(true);
        setForm((prev) => ({
          ...prev,
          facility_id: rec.facility_id,
          title: prev.title || rec.title,
          description: prev.description || rec.body,
          gap_source: 'recommendation'
        }));
      })
      .catch((err) => { if (active) setRecommendationError(err.message); });
    return () => { active = false; };
  }, [api, recommendationId]);

  useEffect(() => {
    let active = true;
    Promise.all([api('/geography/facilities'), api('/cqi/templates')])
      .then(([facilityData, templateData]) => {
        if (!active) return;
        const own = (facilityData || []).filter((f) => mine.has(String(f.id)));
        setFacilities(own);
        setTemplates(templateData || []);
        if (own.length === 1) setForm((prev) => ({ ...prev, facility_id: prev.facility_id || own[0].id }));
        if (!(templateData || []).length) setChoice('custom');
        const asked = templateParam && (templateData || []).find((t) => String(t.id) === templateParam || String(t.version_id) === templateParam);
        if (asked) {
          setChoice(asked.version_id);
          setForm((prev) => ({ ...prev, title: prev.title || asked.content?.suggested_title || '' }));
        }
      })
      .catch((err) => { if (active) setLoadError(err.message); });
    return () => { active = false; };
  }, [api, mine, templateParam]);

  const template = templates?.find((t) => t.version_id === choice) || null;

  function choose(next) {
    setChoice(next);
    const picked = templates?.find((t) => t.version_id === next);
    if (!titleTouched) setForm((prev) => ({ ...prev, title: picked?.content?.suggested_title || '' }));
  }

  async function create(event) {
    event.preventDefault();
    setBusy(true);
    setError('');
    try {
      const created = await api('/cqi/plans', {
        method: 'POST',
        body: JSON.stringify({
          facility_id: form.facility_id,
          template_version_id: template ? template.version_id : null,
          start_date: template?.content?.duration_weeks ? form.start_date || null : null,
          title: form.title.trim(),
          description: form.description.trim() || null,
          gap_source: form.gap_source || null,
          gap_source_note: form.gap_source === 'other' ? form.gap_source_note.trim() || null : null,
          ...(recommendation ? { recommendation_id: recommendation.id } : {})
        })
      });
      navigate(`/plans/${encodeURIComponent(created.reference_no)}/overview`, { replace: true });
    } catch (err) {
      setError(err.message);
      setBusy(false);
    }
  }

  if (!mine.size) {
    return (
      <div className="space-y-4">
        <Link to="/plans" className="text-sm font-semibold text-[#087f73] hover:underline">← All CQI plans</Link>
        <p role="alert" className="rounded-xl bg-[#fff8ec] p-4 text-sm text-[#8a4b08]">
          Only a Facility CQI Focal Person can create a CQI plan.
        </p>
      </div>
    );
  }

  const ready = choice && form.facility_id && form.title.trim().length >= 3;

  const templateCard = (t) => (
    <ChoiceCard
      key={t.version_id}
      icon={LayoutTemplate}
      selected={choice === t.version_id}
      onSelect={() => choose(t.version_id)}
      eyebrow={`Standard template · v${t.version_no}`}
      title={t.title}
      text={t.content?.summary || `${plural(t.counts?.objectives ?? 0, 'suggested objective', 'suggested objectives')} · ${plural(t.counts?.activities ?? 0, 'suggested activity', 'suggested activities')}`}
    />
  );
  const customCard = (
    <ChoiceCard
      icon={FilePlus2}
      selected={choice === 'custom'}
      onSelect={() => choose('custom')}
      eyebrow="Custom plan"
      title="Start from a blank plan"
      text="For a problem no template covers. You write the problem statement, objectives and activities yourself."
    />
  );

  return (
    <form onSubmit={create} className="space-y-6">
      <div className="space-y-1">
        <Link to="/plans" className="text-sm font-semibold text-[#087f73] hover:underline">← All CQI plans</Link>
        <h2 className="text-2xl font-bold text-[#17322d]">New CQI Plan</h2>
      </div>

      {loadError && <p role="alert" className="rounded-lg bg-red-50 p-3 text-sm text-red-700">{loadError}</p>}
      {recommendationError && <p role="alert" className="rounded-lg bg-[#fff8ec] p-3 text-sm text-[#8a4b08]">{recommendationError}</p>}
      {recommendation && (
        <div role="note" className="flex items-start gap-3 rounded-xl border border-[#9fd0c5] bg-[#e6f4f0] p-4 text-sm text-[#064b3e]">
          <Lightbulb aria-hidden="true" className="mt-0.5 h-5 w-5 shrink-0" />
          <div>
            <p className="font-semibold">Starting from a recommendation: {recommendation.title}</p>
            <p className="mt-0.5">
              From {recommendation.author_name}. Its details are copied into the problem statement below, so edit them into your own words
              and numbers. When you save, the plan is linked to the recommendation and {recommendation.author_name} is told.{' '}
              <Link to={`/recommendations?open=${recommendation.id}`} className="font-semibold underline">Read the recommendation</Link>
            </p>
          </div>
        </div>
      )}

      <section aria-labelledby="start-title" className="space-y-3">
        <div>
          <p className="text-xs font-semibold uppercase tracking-wide text-[#087f73]">Step 1 of 2</p>
          <h3 id="start-title" className="text-lg font-semibold text-[#17322d]">How do you want to start?</h3>
          <p className="text-sm text-[#4a6660]">
            A standard template fills in the problem area, suggested root causes, SMART objectives and common activities. You can change all of it
            before you submit. A custom plan starts empty.
          </p>
        </div>
        {templates === null && !loadError && <p role="status" className="text-sm text-[#4a6660]">Loading templates…</p>}
        {templates?.length === 0 && (
          <p role="note" className="rounded-xl border border-[#c8daf3] bg-[#f2f7fd] p-3 text-sm text-[#1d4f91]">
            No standard templates are published yet, so this plan starts as a custom plan. The Super Administrator publishes templates on the Templates page.
          </p>
        )}
        {templates !== null && choice && (
          <div role="radiogroup" aria-label="How to start" className="space-y-2">
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {template ? templateCard(template) : customCard}
            </div>
            {templates.length > 0 && !recommendation && (
              <button type="button" onClick={() => setChoice(null)} className="text-sm font-semibold text-[#087f73] hover:underline">
                Change how to start
              </button>
            )}
          </div>
        )}
        {templates !== null && !choice && (
          <div role="radiogroup" aria-label="How to start" className="space-y-4">
            {templates.length > 0 && (
              <div>
                <p className="flex flex-wrap items-center gap-2 text-sm font-semibold text-[#17322d]">
                  Ready-made templates
                  <span className="rounded-full bg-[#087f73] px-2 py-0.5 text-xs font-semibold text-white">Recommended</span>
                </p>
                <p className="mt-0.5 text-xs text-[#4a6660]">
                  Most of the plan comes filled in. You add your baselines from your own records and choose the people.
                </p>
              </div>
            )}
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {templates.map(templateCard)}
            </div>
            {templates.length > 0 && <p className="text-sm font-semibold text-[#17322d]">No template fits your problem?</p>}
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {customCard}
            </div>
          </div>
        )}
        {template && <TemplatePreview key={template.version_id} template={template} />}
      </section>

      {choice && (
        <section aria-labelledby="details-title" className="space-y-4 rounded-xl border border-[#cddcd7] bg-white p-5">
          <div>
            <p className="text-xs font-semibold uppercase tracking-wide text-[#087f73]">Step 2 of 2</p>
            <h3 id="details-title" className="text-lg font-semibold text-[#17322d]">Plan details</h3>
          </div>
          <label className={label}>
            Facility
            <select required disabled={Boolean(recommendation)} value={form.facility_id} onChange={(e) => setForm((p) => ({ ...p, facility_id: e.target.value }))} className={field}>
              <option value="">Select your facility</option>
              {(facilities || []).map((f) => (
                <option key={f.id} value={f.id}>{f.name}{f.lga_name ? ` (${f.lga_name})` : ''}</option>
              ))}
            </select>
            <span className="mt-1 block text-xs font-normal text-[#4a6660]">
              {recommendation ? 'Set by the recommendation.' : 'Only facilities where you are the Focal Person are listed.'}
            </span>
          </label>
          <label className={label}>
            Plan title
            <input
              required
              minLength={3}
              maxLength={250}
              value={form.title}
              onChange={(e) => { setTitleTouched(true); setForm((p) => ({ ...p, title: e.target.value })); }}
              className={field}
              placeholder="e.g. Improve ART appointment keeping"
            />
          </label>
          {template?.content?.duration_weeks ? (
            <label className={label}>
              Plan start date
              <input type="date" required value={form.start_date} onChange={(e) => setForm((p) => ({ ...p, start_date: e.target.value }))} className={`${field} max-w-[220px]`} />
              <span className="mt-1 block text-xs font-normal text-[#4a6660]">
                This template runs for {template.content.duration_weeks} weeks. Due dates and target dates are worked out from this date; you can change any of them later.
              </span>
            </label>
          ) : null}
          <label className={label}>
            Problem statement
            <span className="block text-xs font-normal text-[#4a6660]">
              {template?.content?.problem_prompt || 'What gap did you find, in which group of clients, how big is it, and since when?'}
            </span>
            <textarea rows={4} value={form.description} onChange={(e) => setForm((p) => ({ ...p, description: e.target.value }))} className={field} />
          </label>
          <div className="grid gap-4 sm:grid-cols-2">
            <label className={label}>
              How was this gap found?
              <select value={form.gap_source} onChange={(e) => setForm((p) => ({ ...p, gap_source: e.target.value }))} className={field}>
                <option value="">Choose one (you can also do this later)</option>
                {GAP_SOURCES.map((g) => <option key={g.value} value={g.value}>{g.label}</option>)}
              </select>
            </label>
            {form.gap_source === 'other' && (
              <label className={label}>
                Say how
                <input maxLength={300} value={form.gap_source_note} onChange={(e) => setForm((p) => ({ ...p, gap_source_note: e.target.value }))} className={field} />
              </label>
            )}
          </div>
          <p className="rounded-lg bg-[#f7faf9] p-3 text-xs text-[#4d6660]">
            A reference such as CQI-AK-2026-00012 is given when you save. It never changes, even when the plan is revised.
          </p>
          {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
          <div className="flex gap-2">
            <button type="submit" disabled={!ready || busy} className="rounded-lg bg-[#087f73] px-4 py-2 text-sm font-semibold text-white hover:bg-[#066a60] disabled:cursor-not-allowed disabled:bg-[#b9cec9]">
              {busy ? 'Creating…' : 'Create draft plan'}
            </button>
            <Link to="/plans" className="rounded-lg border border-[#b4c9c3] bg-white px-4 py-2 text-sm font-semibold text-[#2e4a44] hover:bg-[#f3f8f6]">Cancel</Link>
          </div>
        </section>
      )}
    </form>
  );
}

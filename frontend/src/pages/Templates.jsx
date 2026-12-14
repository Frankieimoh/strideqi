import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Download, Plus, Trash2 } from 'lucide-react';
import { useApi } from '../lib/api.js';
import { CAUSE_CATEGORIES, FREQUENCIES } from '../lib/rootCauses.js';
import PopUp, { CloseButton } from '../components/layout/PopUp.jsx';
import TemplateView from '../components/templates/TemplateView.jsx';

// CQI templates. Everyone can read the published templates and download them
// as a printable PDF or Word form (requirements section 10.4). The Super
// Administrator also reviews, edits, publishes and switches off templates.
// Editing a published template starts a new draft version; plans keep the
// version they were created from.

const UNITS = ['Percent', 'Number', 'Minutes', 'Hours', 'Days', 'Weeks', 'Months'];
const field = 'mt-1 w-full rounded-lg border border-[#b4c9c3] bg-white px-3 py-2 text-sm text-[#17322d] focus:border-[#087f73] focus:outline-none focus:ring-2 focus:ring-[#087f73]/15';
const label = 'block text-sm font-semibold text-[#2e4a44]';
const primaryButton = 'rounded-lg bg-[#087f73] px-4 py-2 text-sm font-semibold text-white hover:bg-[#066a60] disabled:cursor-not-allowed disabled:bg-[#b9cec9]';
const secondaryButton = 'rounded-lg border border-[#b4c9c3] bg-white px-4 py-2 text-sm font-semibold text-[#2e4a44] hover:bg-[#f3f8f6] disabled:opacity-60';

const formatDate = (value) => (value ? new Date(value).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }) : '');

const emptyContent = () => ({
  summary: '',
  suggested_title: '',
  problem_prompt: '',
  causes: [],
  objectives: [{ key: 'o1', statement: '', unit: 'Percent', relevance_rationale: '', guidance: '' }],
  activities: [],
  duration_weeks: null,
  pdsa_ideas: [],
  balancing_measures: '',
  safeguards: '',
  evidence: 'numbers',
  photo_spots: []
});

// A photo spot's key from its words: "Waste bins at OPD" -> "waste_bins_at_opd".
const spotKey = (label, taken) => {
  const base = label.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 50) || 'spot';
  let key = base;
  for (let n = 2; taken.includes(key); n += 1) key = `${base}_${n}`;
  return key;
};

// Number boxes: empty means "not set" (null).
const numberOrNull = (value) => (value === '' ? null : Number(value));
const MEASURE_FREQUENCIES = [['weekly', 'Weekly'], ['monthly', 'Monthly'], ['quarterly', 'Quarterly']];

function nextCauseKey(causes) {
  let n = causes.length + 1;
  const used = new Set(causes.map((c) => c.key));
  while (used.has(`c${n}`)) n += 1;
  return `c${n}`;
}

function DownloadButtons({ template }) {
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');

  async function download(kind) {
    setBusy(kind);
    setError('');
    try {
      const lib = await import('../lib/templateDownload.js');
      await (kind === 'pdf' ? lib.downloadTemplatePdf(template) : lib.downloadTemplateDocx(template));
    } catch (err) {
      setError(`The ${kind === 'pdf' ? 'PDF' : 'Word file'} could not be made: ${err.message}`);
    } finally {
      setBusy('');
    }
  }

  return (
    <div className="flex flex-wrap items-center gap-2">
      {['pdf', 'docx'].map((kind) => (
        <button
          key={kind}
          type="button"
          disabled={Boolean(busy)}
          onClick={() => download(kind)}
          aria-label={`Download ${template.title} as ${kind === 'pdf' ? 'PDF' : 'Word'}`}
          className={`${secondaryButton} inline-flex items-center gap-1.5`}
        >
          <Download aria-hidden="true" className="h-4 w-4" />
          {busy === kind ? 'Preparing…' : kind === 'pdf' ? 'PDF' : 'Word'}
        </button>
      ))}
      {error && <p role="alert" className="basis-full text-sm text-red-700">{error}</p>}
    </div>
  );
}

const reviewBadge = 'rounded-full bg-[#e8f0fb] px-2 py-0.5 text-xs font-semibold text-[#1d4f91]';

function nextKey(objectives) {
  let n = objectives.length + 1;
  const used = new Set(objectives.map((o) => o.key));
  while (used.has(`o${n}`)) n += 1;
  return `o${n}`;
}

function statusOf(t) {
  if (!t.is_active) return { text: 'Switched off', className: 'bg-[#edf2f0] text-[#4a6660]' };
  if (t.draft && t.published_version_no) return { text: `v${t.published_version_no} live · v${t.version_no} draft`, className: 'bg-[#fff1d9] text-[#8a4b08]' };
  if (t.draft) return { text: 'Draft, not published', className: 'bg-[#fff1d9] text-[#8a4b08]' };
  return { text: `Published v${t.version_no}`, className: 'bg-[#d9efe9] text-[#064b3e]' };
}

function Editor({ api, template, onSaved, onCancel }) {
  const [title, setTitle] = useState(template?.title || '');
  const [content, setContent] = useState(() => (template?.content ? structuredClone(template.content) : emptyContent()));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const set = (key, value) => setContent((prev) => ({ ...prev, [key]: value }));
  const setObjective = (index, key, value) =>
    set('objectives', content.objectives.map((o, i) => (i === index ? { ...o, [key]: value } : o)));
  const setActivity = (index, key, value) =>
    set('activities', content.activities.map((a, i) => (i === index ? { ...a, [key]: value } : a)));
  const causes = content.causes || [];
  const setCause = (index, key, value) =>
    set('causes', causes.map((c, i) => (i === index ? { ...c, [key]: value } : c)));
  const removeCause = (index) => {
    const key = causes[index].key;
    setContent((prev) => ({
      ...prev,
      causes: (prev.causes || []).filter((_, i) => i !== index),
      activities: prev.activities.map((a) => ({ ...a, cause_keys: (a.cause_keys || []).filter((k) => k !== key) }))
    }));
  };
  const toggleActivityCause = (index, key) => {
    const current = content.activities[index].cause_keys || [];
    setActivity(index, 'cause_keys', current.includes(key) ? current.filter((k) => k !== key) : [...current, key]);
  };
  const removeObjective = (index) => {
    const key = content.objectives[index].key;
    setContent((prev) => ({
      ...prev,
      objectives: prev.objectives.filter((_, i) => i !== index),
      activities: prev.activities.map((a) => (a.objective_key === key ? { ...a, objective_key: null } : a))
    }));
  };

  async function save(event) {
    event.preventDefault();
    setBusy(true);
    setError('');
    try {
      await api(template ? `/cqi/templates/${template.id}` : '/cqi/templates', {
        method: template ? 'PUT' : 'POST',
        body: JSON.stringify({ title: title.trim(), content })
      });
      onSaved(template?.published_version_no && !template.draft
        ? 'Saved as a new draft version. The published version stays in use until you publish this one.'
        : 'Template saved as a draft.');
    } catch (err) {
      setError(err.message);
      setBusy(false);
    }
  }

  return (
    <form onSubmit={save} aria-label={template ? `Edit template ${template.title}` : 'New template'} className="space-y-5 p-5">
      <div className="flex items-start justify-between gap-3">
        <h3 id="template-editor-title" className="text-lg font-semibold text-[#17322d]">{template ? `Edit: ${template.title}` : 'New template'}</h3>
        <CloseButton onClick={onCancel} />
      </div>
      {template && !template.draft && (
        <p className="rounded-lg bg-[#f2f7fd] p-3 text-sm text-[#1d4f91]">
          This template is published. Saving creates version {template.version_no + 1} as a draft; plans already created keep version {template.version_no}.
        </p>
      )}
      <div className="grid gap-4 sm:grid-cols-2">
        <label className={label}>Template name
          <input required minLength={3} maxLength={220} value={title} onChange={(e) => setTitle(e.target.value)} className={field} />
        </label>
        <label className={label}>Suggested plan title
          <input maxLength={250} value={content.suggested_title} onChange={(e) => set('suggested_title', e.target.value)} className={field} />
        </label>
      </div>
      <label className={label}>Summary <span className="font-normal text-[#4a6660]">(when should a facility use this template?)</span>
        <textarea rows={2} maxLength={600} value={content.summary} onChange={(e) => set('summary', e.target.value)} className={field} />
      </label>
      <label className={label}>Problem statement prompt <span className="font-normal text-[#4a6660]">(questions shown above the problem statement box)</span>
        <textarea rows={2} maxLength={1000} value={content.problem_prompt} onChange={(e) => set('problem_prompt', e.target.value)} className={field} />
      </label>
      <label className={label}>Plan length in weeks <span className="font-normal text-[#4a6660]">(due dates and target dates are worked out from the plan's start date)</span>
        <input type="number" min={1} max={52} value={content.duration_weeks ?? ''} onChange={(e) => set('duration_weeks', numberOrNull(e.target.value))} className={`${field} max-w-[140px]`} />
      </label>

      <fieldset className="space-y-3">
        <legend className="text-sm font-semibold text-[#17322d]">Suggested root causes</legend>
        <p className="text-xs text-[#4a6660]">
          Common reasons for this problem. Facilities keep, change or delete them; none are marked priority for them.
        </p>
        {causes.map((c, i) => (
          <div key={c.key} className="grid gap-3 rounded-lg border border-[#cddcd7] bg-[#f7faf9] p-4 sm:grid-cols-[220px_minmax(0,1fr)_auto] sm:items-end">
            <label className={label}>Category
              <select value={c.category} onChange={(e) => setCause(i, 'category', e.target.value)} className={field}>
                {CAUSE_CATEGORIES.map((cat) => <option key={cat.value} value={cat.value}>{cat.label}</option>)}
              </select>
            </label>
            <label className={label}>Cause {i + 1}
              <input maxLength={500} value={c.statement} onChange={(e) => setCause(i, 'statement', e.target.value)} className={field} />
            </label>
            <button type="button" onClick={() => removeCause(i)} aria-label={`Remove cause ${i + 1}`} className="inline-flex items-center gap-1 pb-2 text-xs font-semibold text-[#8f2b1c] hover:underline">
              <Trash2 aria-hidden="true" className="h-3.5 w-3.5" /> Remove
            </button>
            <label className={`${label} sm:col-span-3`}>How to check it <span className="font-normal text-[#4a6660]">(optional)</span>
              <input maxLength={300} value={c.how_to_check || ''} onChange={(e) => setCause(i, 'how_to_check', e.target.value)} className={field} placeholder="e.g. Compare test dates in the HTS register with ART start dates" />
            </label>
          </div>
        ))}
        <button type="button" onClick={() => set('causes', [...causes, { key: nextCauseKey(causes), category: 'processes', statement: '' }])} className={`${secondaryButton} inline-flex items-center gap-1.5`}>
          <Plus aria-hidden="true" className="h-4 w-4" /> Add cause
        </button>
      </fieldset>

      <fieldset className="space-y-3">
        <legend className="text-sm font-semibold text-[#17322d]">Suggested objectives</legend>
        <p className="text-xs text-[#4a6660]">Facilities add their own baseline. A suggested target is filled in for them, with the end of the plan as its date.</p>
        {content.objectives.map((o, i) => (
          <div key={o.key} className="space-y-3 rounded-lg border border-[#cddcd7] bg-[#f7faf9] p-4">
            <div className="flex items-center justify-between">
              <p className="text-xs font-semibold uppercase tracking-wide text-[#4a6660]">Objective {i + 1}</p>
              <button type="button" onClick={() => removeObjective(i)} aria-label={`Remove objective ${i + 1}`} className="inline-flex items-center gap-1 text-xs font-semibold text-[#8f2b1c] hover:underline">
                <Trash2 aria-hidden="true" className="h-3.5 w-3.5" /> Remove
              </button>
            </div>
            <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_160px]">
              <label className={label}>Statement
                <textarea rows={2} maxLength={500} value={o.statement} onChange={(e) => setObjective(i, 'statement', e.target.value)} className={field} />
              </label>
              <label className={label}>Unit
                <select value={o.unit} onChange={(e) => setObjective(i, 'unit', e.target.value)} className={field}>
                  {UNITS.map((u) => <option key={u} value={u}>{u}</option>)}
                </select>
              </label>
            </div>
            <div className="grid gap-3 sm:grid-cols-3">
              <label className={label}>Numerator (what is measured)
                <input maxLength={300} value={o.numerator || ''} onChange={(e) => setObjective(i, 'numerator', e.target.value)} className={field} />
              </label>
              <label className={label}>Denominator (the whole group)
                <input maxLength={300} value={o.denominator || ''} onChange={(e) => setObjective(i, 'denominator', e.target.value)} className={field} />
              </label>
              <label className={label}>Data source
                <input maxLength={300} value={o.data_source || ''} onChange={(e) => setObjective(i, 'data_source', e.target.value)} className={field} />
              </label>
              <label className={label}>Counted how often
                <select value={o.measure_frequency || ''} onChange={(e) => setObjective(i, 'measure_frequency', e.target.value || null)} className={field}>
                  <option value="">Not set</option>
                  {MEASURE_FREQUENCIES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
                </select>
              </label>
              <label className={label}>Suggested target <span className="font-normal text-[#4a6660]">(empty = the facility sets it)</span>
                <input type="number" min={0} step="any" value={o.target ?? ''} onChange={(e) => setObjective(i, 'target', numberOrNull(e.target.value))} className={field} />
              </label>
            </div>
            <label className={label}>Why it matters
              <textarea rows={2} maxLength={1000} value={o.relevance_rationale} onChange={(e) => setObjective(i, 'relevance_rationale', e.target.value)} className={field} />
            </label>
            <label className={label}>Guidance for the facility <span className="font-normal text-[#4a6660]">(baseline, what not to count, cautions)</span>
              <textarea rows={2} maxLength={1000} value={o.guidance} onChange={(e) => setObjective(i, 'guidance', e.target.value)} className={field} />
            </label>
          </div>
        ))}
        <button type="button" onClick={() => set('objectives', [...content.objectives, { key: nextKey(content.objectives), statement: '', unit: 'Percent', relevance_rationale: '', guidance: '' }])} className={`${secondaryButton} inline-flex items-center gap-1.5`}>
          <Plus aria-hidden="true" className="h-4 w-4" /> Add objective
        </button>
      </fieldset>

      <fieldset className="space-y-3">
        <legend className="text-sm font-semibold text-[#17322d]">Suggested activities</legend>
        {content.activities.map((a, i) => (
          <div key={i} className="space-y-3 rounded-lg border border-[#cddcd7] bg-[#f7faf9] p-4">
            <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_200px_auto] sm:items-end">
              <label className={label}>Activity {i + 1}
                <input maxLength={250} value={a.title} onChange={(e) => setActivity(i, 'title', e.target.value)} className={field} />
              </label>
              <label className={label}>For objective
                <select value={a.objective_key || ''} onChange={(e) => setActivity(i, 'objective_key', e.target.value || null)} className={field}>
                  <option value="">Not linked</option>
                  {content.objectives.map((o, oi) => <option key={o.key} value={o.key}>Objective {oi + 1}</option>)}
                </select>
              </label>
              <button type="button" onClick={() => set('activities', content.activities.filter((_, ai) => ai !== i))} aria-label={`Remove activity ${i + 1}`} className="inline-flex items-center gap-1 pb-2 text-xs font-semibold text-[#8f2b1c] hover:underline">
                <Trash2 aria-hidden="true" className="h-3.5 w-3.5" /> Remove
              </button>
            </div>
            <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_200px]">
              <label className={label}>Expected output
                <input maxLength={500} value={a.expected_output || ''} onChange={(e) => setActivity(i, 'expected_output', e.target.value)} className={field} />
              </label>
              <label className={label}>How often
                <select value={a.frequency || ''} onChange={(e) => setActivity(i, 'frequency', e.target.value || null)} className={field}>
                  <option value="">Not set</option>
                  {FREQUENCIES.map((f) => <option key={f.value} value={f.value}>{f.label}</option>)}
                </select>
              </label>
            </div>
            <div className="grid gap-3 sm:grid-cols-[120px_120px_minmax(0,1fr)]">
              <label className={label}>From week
                <input type="number" min={1} max={52} value={a.week_from ?? ''} onChange={(e) => setActivity(i, 'week_from', numberOrNull(e.target.value))} className={field} />
              </label>
              <label className={label}>To week
                <input type="number" min={1} max={52} value={a.week_to ?? ''} onChange={(e) => setActivity(i, 'week_to', numberOrNull(e.target.value))} className={field} />
              </label>
              <label className={label}>Suggested person in charge
                <input maxLength={120} value={a.suggested_owner || ''} onChange={(e) => setActivity(i, 'suggested_owner', e.target.value)} className={field} placeholder="e.g. Linkage focal person" />
              </label>
            </div>
            {causes.length > 0 && (
              <fieldset>
                <legend className="text-xs font-semibold text-[#2e4a44]">Causes it fixes</legend>
                <div className="mt-1 flex flex-wrap gap-2">
                  {causes.map((c, ci) => (
                    <label key={c.key} className="flex items-center gap-1.5 rounded-md border border-[#cddcd7] bg-white px-2 py-1 text-xs">
                      <input type="checkbox" checked={(a.cause_keys || []).includes(c.key)} onChange={() => toggleActivityCause(i, c.key)} className="accent-[#087f73]" />
                      {ci + 1}. {c.statement.length > 50 ? `${c.statement.slice(0, 50)}…` : c.statement || '(empty)'}
                    </label>
                  ))}
                </div>
              </fieldset>
            )}
          </div>
        ))}
        <button type="button" onClick={() => set('activities', [...content.activities, { title: '', description: '', objective_key: content.objectives[0]?.key || null, cause_keys: [], expected_output: '', frequency: null }])} className={`${secondaryButton} inline-flex items-center gap-1.5`}>
          <Plus aria-hidden="true" className="h-4 w-4" /> Add activity
        </button>
      </fieldset>

      <fieldset className="space-y-3">
        <legend className="text-sm font-semibold text-[#17322d]">PDSA ideas</legend>
        <p className="text-xs text-[#4a6660]">Small tests of change the team can try. They show in the template and on the printed form.</p>
        {(content.pdsa_ideas || []).map((d, i) => (
          <div key={i} className="space-y-3 rounded-lg border border-[#cddcd7] bg-[#f7faf9] p-4">
            <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-end">
              <label className={label}>Idea {i + 1}
                <input maxLength={120} value={d.title} onChange={(e) => set('pdsa_ideas', content.pdsa_ideas.map((x, xi) => (xi === i ? { ...x, title: e.target.value } : x)))} className={field} />
              </label>
              <button type="button" onClick={() => set('pdsa_ideas', content.pdsa_ideas.filter((_, xi) => xi !== i))} aria-label={`Remove PDSA idea ${i + 1}`} className="inline-flex items-center gap-1 pb-2 text-xs font-semibold text-[#8f2b1c] hover:underline">
                <Trash2 aria-hidden="true" className="h-3.5 w-3.5" /> Remove
              </button>
            </div>
            <div className="grid gap-3 sm:grid-cols-3">
              {[['plan', 'Plan: what to try'], ['study', 'Study: what to count'], ['act', 'Act: what to decide']].map(([k, l]) => (
                <label key={k} className={label}>{l}
                  <textarea rows={2} maxLength={600} value={d[k] || ''} onChange={(e) => set('pdsa_ideas', content.pdsa_ideas.map((x, xi) => (xi === i ? { ...x, [k]: e.target.value } : x)))} className={field} />
                </label>
              ))}
            </div>
          </div>
        ))}
        <button type="button" onClick={() => set('pdsa_ideas', [...(content.pdsa_ideas || []), { title: '', plan: '', study: '', act: '' }])} className={`${secondaryButton} inline-flex items-center gap-1.5`}>
          <Plus aria-hidden="true" className="h-4 w-4" /> Add PDSA idea
        </button>
      </fieldset>

      <label className={label}>Balancing measures <span className="font-normal text-[#4a6660]">(what to watch so the change does no harm elsewhere)</span>
        <textarea rows={2} maxLength={1000} value={content.balancing_measures || ''} onChange={(e) => set('balancing_measures', e.target.value)} className={field} />
      </label>
      <label className={label}>Safeguards
        <textarea rows={3} maxLength={2000} value={content.safeguards || ''} onChange={(e) => set('safeguards', e.target.value)} className={field} />
      </label>

      <fieldset className="space-y-2 rounded-xl border border-[#cddcd7] p-4">
        <legend className="px-1 text-sm font-semibold text-[#2e4a44]">Evidence</legend>
        <div role="radiogroup" aria-label="Evidence" className="flex flex-wrap gap-2">
          {[['numbers', 'Numbers only'], ['numbers_and_photos', 'Numbers and photos']].map(([value, text]) => (
            <label key={value} className={`flex cursor-pointer items-center gap-1.5 rounded-full border px-3 py-1 text-sm ${(content.evidence || 'numbers') === value ? 'border-[#087f73] bg-[#e6f4f0] font-semibold text-[#064b3e]' : 'border-[#cddcd7] text-[#2e4a44]'}`}>
              <input type="radio" name="template-evidence" checked={(content.evidence || 'numbers') === value}
                onChange={() => set('evidence', value)} className="accent-[#087f73]" />
              {text}
            </label>
          ))}
        </div>
        {content.evidence === 'numbers_and_photos' && (
          <div className="space-y-2">
            <p className="text-xs text-[#4a6660]">
              Name each place to photograph. Plans from this template need a before photo of each to be submitted, and an after photo of
              each to be completed. For example waste bins at the clinic, or the hand-washing point.
            </p>
            {(content.photo_spots || []).map((spot, i) => (
              <div key={spot.key} className="flex gap-2">
                <input value={spot.label} maxLength={120} aria-label={`Photo spot ${i + 1}`}
                  onChange={(e) => set('photo_spots', content.photo_spots.map((x, xi) => (xi === i ? { ...x, label: e.target.value } : x)))}
                  className={field} />
                <button type="button" onClick={() => set('photo_spots', content.photo_spots.filter((_, xi) => xi !== i))}
                  aria-label={`Remove photo spot ${i + 1}`} className={secondaryButton}>Remove</button>
              </div>
            ))}
            {(content.photo_spots || []).length < 8 && (
              <button type="button" onClick={() => {
                const spots = content.photo_spots || [];
                const label = `Place ${spots.length + 1}`;
                set('photo_spots', [...spots, { key: spotKey(label, spots.map((x) => x.key)), label }]);
              }} className={`${secondaryButton} inline-flex items-center gap-1.5`}>
                <Plus aria-hidden="true" className="h-4 w-4" /> Add a place to photograph
              </button>
            )}
          </div>
        )}
      </fieldset>

      {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
      <div className="flex gap-2">
        <button type="submit" disabled={busy || title.trim().length < 3} className={primaryButton}>{busy ? 'Saving…' : 'Save draft'}</button>
        <button type="button" onClick={onCancel} disabled={busy} className={secondaryButton}>Cancel</button>
      </div>
    </form>
  );
}

function TemplateRow({ api, template, onOpen, onEdit, onChanged, disabled }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const status = statusOf(template);

  async function run(path, method, body, success) {
    setBusy(true);
    setError('');
    try {
      const result = await api(path, { method, body: body ? JSON.stringify(body) : undefined });
      onChanged(result?.message || success);
    } catch (err) {
      setError(err.data?.problems?.length ? `${err.message} ${err.data.problems.join(' ')}` : err.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <li className="rounded-xl border border-[#cddcd7] bg-white p-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <p className="font-semibold text-[#17322d]">{template.title}</p>
            <span className={`rounded-full px-2 py-0.5 text-xs font-semibold ${status.className}`}>{status.text}</span>
            {template.needs_review && <span className={reviewBadge}>Needs CQI Coordinator review</span>}
          </div>
          {template.content?.summary && <p className="mt-1 text-sm text-[#4d6660]">{template.content.summary}</p>}
          <p className="mt-1 text-xs text-[#4a6660]">
            {template.counts.causes} suggested cause{template.counts.causes === 1 ? '' : 's'} · {template.counts.objectives} objective{template.counts.objectives === 1 ? '' : 's'} · {template.counts.activities} activit{template.counts.activities === 1 ? 'y' : 'ies'} · used by {template.plans_count} plan{template.plans_count === 1 ? '' : 's'}
            {template.last_published_at ? ` · last published ${formatDate(template.last_published_at)}` : ''}
          </p>
          {template.draft && template.is_active && template.publish_problems.length > 0 && (
            <ul className="mt-2 list-disc pl-5 text-xs text-[#8a4b08]">
              {template.publish_problems.map((p) => <li key={p}>{p}</li>)}
            </ul>
          )}
        </div>
        <div className="flex flex-wrap gap-2">
          <button type="button" disabled={disabled || busy} onClick={onOpen} className={primaryButton} aria-label={`Open ${template.title}`}>Open</button>
          <button type="button" disabled={disabled || busy} onClick={onEdit} className={secondaryButton}>Edit</button>
          {template.draft && template.is_active && (
            <button
              type="button"
              disabled={disabled || busy || template.publish_problems.length > 0}
              onClick={() => run(`/cqi/templates/${template.id}/publish`, 'POST', null, 'Published.')}
              className={primaryButton}
            >
              Publish v{template.version_no}
            </button>
          )}
          <button
            type="button"
            disabled={disabled || busy}
            onClick={() => run(`/cqi/templates/${template.id}`, 'PATCH', { is_active: !template.is_active }, template.is_active ? 'Template switched off. It no longer appears on the New Plan page.' : 'Template switched on.')}
            className={secondaryButton}
          >
            {template.is_active ? 'Switch off' : 'Switch on'}
          </button>
          <button
            type="button"
            disabled={disabled || busy}
            onClick={() => run(`/cqi/templates/${template.id}`, 'PATCH', { needs_review: !template.needs_review }, template.needs_review ? 'Marked as checked by the CQI Coordinator.' : 'Marked as needing the CQI Coordinator\'s review.')}
            className={secondaryButton}
          >
            {template.needs_review ? 'Mark as reviewed' : 'Ask for review'}
          </button>
        </div>
      </div>
      <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-[#e0e9e6] pt-3">
        <span className="text-xs font-semibold text-[#4a6660]">Printable form{template.draft ? ' (this draft)' : ''}:</span>
        <DownloadButtons template={template} />
      </div>
      {error && <p role="alert" className="mt-2 text-sm text-red-700">{error}</p>}
    </li>
  );
}

// Everyone else: the published templates, read-only, to print and use on visits.
function TemplateLibrary({ api, canStart }) {
  const navigate = useNavigate();
  const [templates, setTemplates] = useState(null);
  const [error, setError] = useState('');
  const [open, setOpen] = useState(null);

  useEffect(() => {
    let active = true;
    api('/cqi/templates')
      .then((data) => { if (active) setTemplates(data); })
      .catch((err) => { if (active) setError(err.message); });
    return () => { active = false; };
  }, [api]);

  return (
    <div className="space-y-5">
      <div>
        <h2 className="text-2xl font-bold text-[#17322d]">CQI Templates</h2>
        <p className="text-sm text-[#4a6660]">
          Ready-made CQI plans. Open one to see everything in it{canStart ? ', start a plan from it' : ''}, or download it as a printable form to fill in with the facility team, for example
          on a supervisory visit.
        </p>
      </div>
      {error && <p role="alert" className="rounded-lg bg-red-50 p-3 text-sm text-red-700">{error}</p>}
      {templates === null && !error && <p role="status" className="text-sm text-[#4a6660]">Loading templates…</p>}
      {templates?.length === 0 && <p className="text-sm text-[#4a6660]">No templates are published yet.</p>}
      <ul className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
        {(templates || []).map((t) => (
          <li key={t.id}>
            <button type="button" onClick={() => setOpen(t)} aria-label={`Open ${t.title}`}
              className="flex h-full w-full flex-col rounded-xl border border-[#cddcd7] bg-white p-4 text-left hover:border-[#087f73] focus:outline-none focus:ring-2 focus:ring-[#087f73]/30">
              <span className="font-semibold text-[#17322d]">{t.title}</span>
              {t.needs_review && <span className={`${reviewBadge} mt-1 self-start`}>Suggested causes not yet reviewed</span>}
              {t.content?.summary && <span className="mt-1 text-sm text-[#4d6660]">{t.content.summary}</span>}
              <span className="mt-auto pt-2 text-xs text-[#4a6660]">
                {t.counts.causes} causes · {t.counts.objectives} objectives · {t.counts.activities} activities
                {t.content?.duration_weeks ? ` · ${t.content.duration_weeks} weeks` : ''} · version {t.version_no}
              </span>
            </button>
          </li>
        ))}
      </ul>
      {open && (
        <PopUp key={open.id} labelledBy="template-view-title" className="w-[min(1000px,96vw)]" onClose={() => setOpen(null)}>
          <TemplateView api={api} template={open} onClose={() => setOpen(null)} footer={(
            <>
              <DownloadButtons template={open} />
              {canStart && (
                <button type="button" onClick={() => navigate(`/plans/new?template=${encodeURIComponent(open.id)}`)} className={primaryButton}>
                  Start a plan from this template
                </button>
              )}
            </>
          )} />
        </PopUp>
      )}
    </div>
  );
}

export default function Templates({ token, onSessionExpired, isSuperAdmin = true, roles = [] }) {
  const api = useApi(token, onSessionExpired);
  const isFocal = roles.some((r) => (r.roleCode ?? r.code ?? r.role_code) === 'facility_focal');
  if (!isSuperAdmin) return <TemplateLibrary api={api} canStart={isFocal} />;
  return <ManageTemplates api={api} />;
}

function ManageTemplates({ api }) {
  const [templates, setTemplates] = useState(null);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [editing, setEditing] = useState(null); // null, 'new' or a template id
  const [viewing, setViewing] = useState(null); // a template id
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    let active = true;
    api('/cqi/templates/manage')
      .then((data) => { if (active) { setTemplates(data); setError(''); } })
      .catch((err) => { if (active) setError(err.message); });
    return () => { active = false; };
  }, [api, reloadKey]);

  const done = (text) => {
    setEditing(null);
    setMessage(text);
    setReloadKey((k) => k + 1);
  };

  const current = templates?.find((t) => t.id === editing);
  const shown = templates?.find((t) => t.id === viewing);

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="text-2xl font-bold text-[#17322d]">CQI Templates</h2>
          <p className="text-sm text-[#4a6660]">
            Ready-made CQI plans. Focal persons see a template on the New Plan page once it is published and switched on.
          </p>
        </div>
        {editing === null && (
          <button type="button" onClick={() => { setMessage(''); setEditing('new'); }} className={`${primaryButton} inline-flex items-center gap-1.5`}>
            <Plus aria-hidden="true" className="h-4 w-4" /> New template
          </button>
        )}
      </div>
      {message && <p role="status" className="rounded-lg bg-[#e6f4f0] p-3 text-sm text-[#064b3e]">{message}</p>}
      {error && <p role="alert" className="rounded-lg bg-red-50 p-3 text-sm text-red-700">{error}</p>}
      {editing !== null && (
        <PopUp key={editing} labelledBy="template-editor-title" className="w-[min(1100px,96vw)]" onClose={() => setEditing(null)}>
          {editing === 'new'
            ? <Editor api={api} onSaved={done} onCancel={() => setEditing(null)} />
            : current && <Editor api={api} template={current} onSaved={done} onCancel={() => setEditing(null)} />}
        </PopUp>
      )}
      {shown && (
        <PopUp key={shown.id} labelledBy="template-view-title" className="w-[min(1000px,96vw)]" onClose={() => setViewing(null)}>
          <TemplateView api={api} template={shown} onClose={() => setViewing(null)} footer={(
            <>
              <DownloadButtons template={shown} />
              <button type="button" onClick={() => { setViewing(null); setMessage(''); setEditing(shown.id); }} className={secondaryButton}>Edit</button>
            </>
          )} />
        </PopUp>
      )}
      {templates === null && !error && <p role="status" className="text-sm text-[#4a6660]">Loading templates…</p>}
      {templates?.length === 0 && <p className="text-sm text-[#4a6660]">No templates yet.</p>}
      <ul className="space-y-3">
        {(templates || []).map((t) => (
          <TemplateRow
            key={t.id}
            api={api}
            template={t}
            disabled={editing !== null}
            onOpen={() => setViewing(t.id)}
            onEdit={() => { setMessage(''); setEditing(t.id); }}
            onChanged={done}
          />
        ))}
      </ul>
    </div>
  );
}

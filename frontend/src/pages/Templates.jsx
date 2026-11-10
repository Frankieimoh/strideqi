import { useEffect, useState } from 'react';
import { Download, Plus, Trash2 } from 'lucide-react';
import { useApi } from '../lib/api.js';
import { CAUSE_CATEGORIES, FREQUENCIES } from '../lib/rootCauses.js';
import { templateModel } from '../lib/templateDownload.js';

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
  activities: []
});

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

// What a template holds, numbered the way the printed form numbers it.
function TemplateDetails({ template }) {
  const m = templateModel(template);
  return (
    <details className="mt-2 text-sm">
      <summary className="cursor-pointer font-semibold text-[#087f73]">Show what is in it</summary>
      <div className="mt-3 space-y-4">
        {m.categories.some((c) => c.causes.length) && (
          <div>
            <p className="font-semibold text-[#17322d]">Suggested root causes</p>
            <div className="mt-1 grid gap-x-6 gap-y-2 sm:grid-cols-2">
              {m.categories.filter((c) => c.causes.length).map((cat) => (
                <div key={cat.label}>
                  <p className="text-xs font-semibold text-[#4a6660]">{cat.label}</p>
                  <ul className="text-[#2e4a44]">
                    {cat.causes.map((c) => <li key={c.code}><span className="text-xs font-semibold text-[#4d6660]">{c.code}</span> {c.statement}</li>)}
                  </ul>
                </div>
              ))}
            </div>
          </div>
        )}
        <div>
          <p className="font-semibold text-[#17322d]">Suggested objectives</p>
          <ul className="mt-1 space-y-1 text-[#2e4a44]">
            {m.objectives.map((o) => <li key={o.n}><span className="text-xs font-semibold text-[#4d6660]">O{o.n}</span> {o.statement}</li>)}
          </ul>
        </div>
        <div>
          <p className="font-semibold text-[#17322d]">Suggested activities</p>
          <ul className="mt-1 space-y-1.5 text-[#2e4a44]">
            {m.activities.map((a) => (
              <li key={a.n}>
                {a.title}
                <span className="block text-xs text-[#4a6660]">
                  {[a.objective && `For ${a.objective}`, a.causes && `Fixes ${a.causes}`, a.output && `Output: ${a.output}`, a.often].filter(Boolean).join(' · ')}
                </span>
              </li>
            ))}
          </ul>
        </div>
      </div>
    </details>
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
    <form onSubmit={save} aria-label={template ? `Edit template ${template.title}` : 'New template'} className="space-y-5 rounded-xl border-2 border-[#087f73] bg-white p-5">
      <h3 className="text-lg font-semibold text-[#17322d]">{template ? `Edit: ${template.title}` : 'New template'}</h3>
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
          </div>
        ))}
        <button type="button" onClick={() => set('causes', [...causes, { key: nextCauseKey(causes), category: 'processes', statement: '' }])} className={`${secondaryButton} inline-flex items-center gap-1.5`}>
          <Plus aria-hidden="true" className="h-4 w-4" /> Add cause
        </button>
      </fieldset>

      <fieldset className="space-y-3">
        <legend className="text-sm font-semibold text-[#17322d]">Suggested objectives</legend>
        <p className="text-xs text-[#4a6660]">Wording only. Facilities add their own baseline, target and date.</p>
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
            <label className={label}>Why it matters
              <textarea rows={2} maxLength={1000} value={o.relevance_rationale} onChange={(e) => setObjective(i, 'relevance_rationale', e.target.value)} className={field} />
            </label>
            <label className={label}>How to find the baseline <span className="font-normal text-[#4a6660]">(guidance for the facility)</span>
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

      {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
      <div className="flex gap-2">
        <button type="submit" disabled={busy || title.trim().length < 3} className={primaryButton}>{busy ? 'Saving…' : 'Save draft'}</button>
        <button type="button" onClick={onCancel} disabled={busy} className={secondaryButton}>Cancel</button>
      </div>
    </form>
  );
}

function TemplateRow({ api, template, onEdit, onChanged, disabled }) {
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
          <TemplateDetails template={template} />
        </div>
        <div className="flex flex-wrap gap-2">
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
function TemplateLibrary({ api }) {
  const [templates, setTemplates] = useState(null);
  const [error, setError] = useState('');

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
          Standard starting points for CQI plans. Download a template as a printable form to fill in with the facility team, for example
          on a supervisory visit, then enter the plan in the system.
        </p>
      </div>
      {error && <p role="alert" className="rounded-lg bg-red-50 p-3 text-sm text-red-700">{error}</p>}
      {templates === null && !error && <p role="status" className="text-sm text-[#4a6660]">Loading templates…</p>}
      {templates?.length === 0 && <p className="text-sm text-[#4a6660]">No templates are published yet.</p>}
      <ul className="space-y-3">
        {(templates || []).map((t) => (
          <li key={t.id} className="rounded-xl border border-[#cddcd7] bg-white p-4">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <p className="font-semibold text-[#17322d]">{t.title}</p>
                  {t.needs_review && <span className={reviewBadge}>Suggested causes not yet reviewed</span>}
                </div>
                {t.content?.summary && <p className="mt-1 text-sm text-[#4d6660]">{t.content.summary}</p>}
                <p className="mt-1 text-xs text-[#4a6660]">
                  {t.counts.causes} suggested causes · {t.counts.objectives} objectives · {t.counts.activities} activities · version {t.version_no}
                </p>
                <TemplateDetails template={t} />
              </div>
              <DownloadButtons template={t} />
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}

export default function Templates({ token, onSessionExpired, isSuperAdmin = true }) {
  const api = useApi(token, onSessionExpired);
  if (!isSuperAdmin) return <TemplateLibrary api={api} />;
  return <ManageTemplates api={api} />;
}

function ManageTemplates({ api }) {
  const [templates, setTemplates] = useState(null);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [editing, setEditing] = useState(null); // null, 'new' or a template id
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

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="text-2xl font-bold text-[#17322d]">CQI Templates</h2>
          <p className="text-sm text-[#4a6660]">
            Standard starting points for CQI plans. Focal persons see a template on the New Plan page once it is published and switched on.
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
      {editing === 'new' && <Editor api={api} onSaved={done} onCancel={() => setEditing(null)} />}
      {current && <Editor key={current.id} api={api} template={current} onSaved={done} onCancel={() => setEditing(null)} />}
      {templates === null && !error && <p role="status" className="text-sm text-[#4a6660]">Loading templates…</p>}
      {templates?.length === 0 && <p className="text-sm text-[#4a6660]">No templates yet.</p>}
      <ul className="space-y-3">
        {(templates || []).map((t) => (
          <TemplateRow
            key={t.id}
            api={api}
            template={t}
            disabled={editing !== null}
            onEdit={() => { setMessage(''); setEditing(t.id); }}
            onChanged={done}
          />
        ))}
      </ul>
    </div>
  );
}

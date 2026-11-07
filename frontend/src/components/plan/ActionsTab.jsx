import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Pencil, Plus, Trash2 } from 'lucide-react';

const STATUSES = [
  ['pending', 'Not started'],
  ['in_progress', 'In progress'],
  ['completed', 'Completed'],
  ['blocked', 'Blocked'],
  ['cancelled', 'Cancelled']
];
const STATUS_LABEL = Object.fromEntries(STATUSES);
const STATUS_STYLE = {
  pending: 'bg-[#edf2f0] text-[#4d6660]',
  in_progress: 'bg-[#e3edfb] text-[#1d4f91]',
  completed: 'bg-[#d9efe9] text-[#064b3e]',
  blocked: 'bg-[#fde8e4] text-[#8f2b1c]',
  cancelled: 'bg-[#edf2f0] text-[#8aa39d] line-through'
};

const field = 'mt-1 w-full rounded-lg border border-[#c9d8d4] bg-white px-3 py-2 text-sm text-[#17322d] focus:border-[#087f73] focus:outline-none focus:ring-2 focus:ring-[#087f73]/15';
const label = 'block text-sm font-semibold text-[#2e4a44]';
const primaryButton = 'rounded-lg bg-[#087f73] px-4 py-2 text-sm font-semibold text-white hover:bg-[#066a60] disabled:cursor-not-allowed disabled:bg-[#b9cec9]';
const secondaryButton = 'rounded-lg border border-[#c9d8d4] bg-white px-4 py-2 text-sm font-semibold text-[#2e4a44] hover:bg-[#f3f8f6] disabled:opacity-60';
const smallButton = 'inline-flex items-center gap-1.5 rounded-lg border border-[#dde7e4] px-3 py-1.5 text-sm font-semibold hover:bg-[#f3f8f6]';

const formatDate = (value) =>
  value ? new Date(`${String(value).slice(0, 10)}T00:00:00`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }) : null;

function Editor({ api, plan, item, objectives, defaultObjectiveId, assignees, assigneesError, onCancel, onSaved }) {
  const [form, setForm] = useState({
    title: item?.title || '',
    objective_id: item ? item.objective_id || '' : defaultObjectiveId || '',
    description: item?.description || '',
    assigned_to: item?.assigned_to || '',
    due_date: item?.due_date ? String(item.due_date).slice(0, 10) : '',
    status: item?.status || 'pending'
  });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const set = (key) => (event) => setForm((prev) => ({ ...prev, [key]: event.target.value }));

  async function save(event) {
    event.preventDefault();
    setBusy(true);
    setError('');
    try {
      await api(item ? `/cqi/actions/${item.id}` : `/cqi/plans/${plan.id}/actions`, {
        method: item ? 'PUT' : 'POST',
        body: JSON.stringify({
          title: form.title.trim(),
          description: form.description.trim() || null,
          objective_id: form.objective_id || null,
          assigned_to: form.assigned_to || null,
          due_date: form.due_date || null,
          status: form.status
        })
      });
      onSaved(item ? 'Activity updated.' : 'Activity added.');
    } catch (err) {
      setError(err.message);
      setBusy(false);
    }
  }

  return (
    <form onSubmit={save} aria-label={item ? 'Edit activity' : 'New activity'} className="rounded-xl border-2 border-[#087f73] bg-white p-5">
      <h4 className="font-semibold text-[#17322d]">{item ? `Edit ${item.reference_no}` : 'New activity'}</h4>
      <div className="mt-4 space-y-4">
        <label className={label}>
          Activity
          <input required minLength={3} maxLength={250} value={form.title} onChange={set('title')} className={field}
            placeholder="e.g. Phone reminders two days before each refill appointment" />
        </label>
        <label className={label}>
          SMART objective it serves
          <select value={form.objective_id} onChange={set('objective_id')} className={field}>
            <option value="">Not linked to an objective</option>
            {objectives.map((o, i) => (
              <option key={o.id} value={o.id}>Objective {i + 1}: {o.statement.length > 90 ? `${o.statement.slice(0, 90)}…` : o.statement}</option>
            ))}
          </select>
        </label>
        <label className={label}>
          Details <span className="font-normal text-[#65857e]">(optional)</span>
          <textarea rows={2} value={form.description} onChange={set('description')} className={field} />
        </label>
        <div className="grid gap-4 sm:grid-cols-3">
          <label className={label}>
            Owner
            <select value={form.assigned_to} onChange={set('assigned_to')} className={field}>
              <option value="">Not assigned yet</option>
              {assignees.map((user) => <option key={user.id} value={user.id}>{user.full_name}</option>)}
            </select>
            {assigneesError && <span className="mt-1 block text-xs font-normal text-red-700">{assigneesError}</span>}
            {!assigneesError && !assignees.length && (
              <span className="mt-1 block text-xs font-normal text-[#65857e]">No one is assigned to this facility yet.</span>
            )}
          </label>
          <label className={label}>
            Due date
            <input type="date" value={form.due_date} onChange={set('due_date')} className={field} />
          </label>
          <label className={label}>
            Status
            <select value={form.status} onChange={set('status')} className={field}>
              {STATUSES.map(([value, text]) => <option key={value} value={value}>{text}</option>)}
            </select>
          </label>
        </div>
        {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
        <div className="flex gap-2">
          <button type="submit" disabled={busy || form.title.trim().length < 3} className={primaryButton}>
            {busy ? 'Saving…' : item ? 'Save changes' : 'Add activity'}
          </button>
          <button type="button" onClick={onCancel} disabled={busy} className={secondaryButton}>Cancel</button>
        </div>
      </div>
    </form>
  );
}

function ActivityCard({ api, item, canEdit, showProgress, onEdit, onDeleted }) {
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function remove() {
    setBusy(true);
    setError('');
    try {
      await api(`/cqi/actions/${item.id}`, { method: 'DELETE' });
      onDeleted(`Deleted ${item.reference_no}.`);
    } catch (err) {
      setError(err.message);
      setBusy(false);
      setConfirming(false);
    }
  }

  return (
    <article className="rounded-xl border border-[#dde7e4] bg-white p-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 flex-1">
          <p className="flex flex-wrap items-center gap-2 text-xs text-[#65857e]">
            <span className="font-mono">{item.reference_no}</span>
            <span className={`rounded-full px-2 py-0.5 font-semibold ${STATUS_STYLE[item.status] || ''}`}>{STATUS_LABEL[item.status] || item.status}</span>
          </p>
          <p className="mt-1 font-semibold text-[#17322d]">{item.title}</p>
          {item.description && <p className="mt-0.5 whitespace-pre-wrap text-sm text-[#4d6660]">{item.description}</p>}
          <p className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-sm">
            {item.assigned_to
              ? <span className="text-[#2e4a44]"><span className="text-[#65857e]">Owner</span> {item.assigned_to_name || 'Assigned'}</span>
              : <span className="font-semibold text-[#8a4b08]">No owner yet</span>}
            {item.due_date
              ? <span className="text-[#2e4a44]"><span className="text-[#65857e]">Due</span> {formatDate(item.due_date)}</span>
              : <span className="font-semibold text-[#8a4b08]">No due date yet</span>}
            {showProgress && (
              <span className="text-[#2e4a44]">
                <span className="text-[#65857e]">Progress</span> {item.validated_progress_percent == null ? 'none yet' : `${item.validated_progress_percent}%`}
              </span>
            )}
          </p>
        </div>
        {canEdit && !confirming && (
          <div className="flex gap-2">
            <button type="button" onClick={onEdit} aria-label={`Edit ${item.title}`} className={`${smallButton} text-[#087f73]`}>
              <Pencil aria-hidden="true" className="h-3.5 w-3.5" /> Edit
            </button>
            <button type="button" onClick={() => setConfirming(true)} aria-label={`Delete ${item.title}`} className={`${smallButton} text-[#8f2b1c]`}>
              <Trash2 aria-hidden="true" className="h-3.5 w-3.5" /> Delete
            </button>
          </div>
        )}
      </div>
      {confirming && (
        <div role="alertdialog" aria-label={`Delete ${item.title}?`} className="mt-3 flex flex-wrap items-center gap-2 rounded-lg bg-[#fdf3f1] p-3 text-sm">
          <span className="text-[#8f2b1c]">Delete this activity? This cannot be undone.</span>
          <button type="button" disabled={busy} onClick={remove} className="rounded-lg bg-[#a33a28] px-3 py-1.5 font-semibold text-white disabled:opacity-60">
            {busy ? 'Deleting…' : 'Yes, delete'}
          </button>
          <button type="button" disabled={busy} onClick={() => setConfirming(false)} className={secondaryButton}>Cancel</button>
        </div>
      )}
      {error && <p role="alert" className="mt-2 text-sm text-red-700">{error}</p>}
    </article>
  );
}

export default function ActionsTab({
  api, plan, actions, loading, error, objectives, assignees, assigneesError, canEdit, objectivesPath, onChanged
}) {
  // null = closed; { id } = editing that activity; { objectiveId } = adding under that objective ('' = unlinked).
  const [editing, setEditing] = useState(null);
  const [message, setMessage] = useState('');
  const showProgress = plan.approval_status === 'approved';

  const done = (text) => {
    setEditing(null);
    setMessage(text);
    onChanged();
  };
  const open = (target) => {
    setMessage('');
    setEditing(target);
  };

  const groups = [
    ...objectives.map((o, i) => ({
      key: String(o.id),
      title: `Objective ${i + 1}`,
      statement: o.statement,
      objectiveId: o.id,
      items: actions.filter((a) => String(a.objective_id) === String(o.id))
    })),
    {
      key: 'unlinked',
      title: 'Not linked to an objective',
      statement: null,
      objectiveId: '',
      items: actions.filter((a) => !a.objective_id || !objectives.some((o) => String(o.id) === String(a.objective_id)))
    }
  ].filter((g) => g.key !== 'unlinked' || g.items.length || editing?.objectiveId === '');

  const editorProps = { api, plan, objectives, assignees, assigneesError, onCancel: () => setEditing(null), onSaved: done };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h3 className="text-lg font-semibold text-[#17322d]">Action Plans</h3>
          <p className="text-sm text-[#65857e]">
            The activities that will reach each SMART objective. Every activity needs an owner and a due date before the plan is submitted.
          </p>
        </div>
        {canEdit && editing === null && (
          <button type="button" onClick={() => open({ objectiveId: objectives[0]?.id ?? '' })} className={`${primaryButton} inline-flex items-center gap-1.5`}>
            <Plus aria-hidden="true" className="h-4 w-4" /> Add activity
          </button>
        )}
      </div>

      {message && <p role="status" className="rounded-lg bg-[#e6f4f0] p-3 text-sm text-[#064b3e]">{message}</p>}
      {error && <p role="alert" className="rounded-lg bg-red-50 p-3 text-sm text-red-700">{error}</p>}
      {loading && <p role="status" className="text-sm text-[#65857e]">Loading activities…</p>}

      {!objectives.length && (
        <p role="note" className="rounded-xl border border-[#c8daf3] bg-[#f2f7fd] p-4 text-sm text-[#1d4f91]">
          Activities are linked to SMART objectives. <Link to={objectivesPath} className="font-semibold underline">Add an objective first</Link>.
        </p>
      )}

      {groups.map((group) => {
        const addingHere = editing && !editing.id && String(editing.objectiveId) === String(group.objectiveId);
        return (
          <section key={group.key} aria-label={group.title} className="space-y-3">
            <div className="flex flex-wrap items-start justify-between gap-2 border-b border-[#edf2f0] pb-2">
              <div className="min-w-0">
                <p className={`text-xs font-semibold uppercase tracking-wide ${group.key === 'unlinked' ? 'text-[#8a4b08]' : 'text-[#65857e]'}`}>
                  {group.title} · {group.items.length} {group.items.length === 1 ? 'activity' : 'activities'}
                </p>
                {group.statement && <p className="mt-0.5 text-sm font-semibold text-[#17322d]">{group.statement}</p>}
                {group.key === 'unlinked' && (
                  <p className="mt-0.5 text-xs text-[#8a4b08]">Link these to an objective so reviewers can see what each one is for.</p>
                )}
              </div>
              {canEdit && editing === null && group.key !== 'unlinked' && (
                <button type="button" onClick={() => open({ objectiveId: group.objectiveId })} className={`${smallButton} text-[#087f73]`}>
                  <Plus aria-hidden="true" className="h-3.5 w-3.5" /> Add activity here
                </button>
              )}
            </div>
            {addingHere && <Editor {...editorProps} defaultObjectiveId={group.objectiveId} />}
            {!group.items.length && !addingHere && (
              <p className="rounded-lg border border-dashed border-[#f1d6a4] bg-[#fffaf1] p-3 text-sm text-[#8a4b08]">
                No activities for this objective yet. The plan cannot be submitted until each objective has at least one.
              </p>
            )}
            {group.items.map((item) => (editing?.id === item.id ? (
              <Editor key={item.id} {...editorProps} item={item} />
            ) : (
              <ActivityCard
                key={item.id}
                api={api}
                item={item}
                canEdit={canEdit && editing === null}
                showProgress={showProgress}
                onEdit={() => open({ id: item.id })}
                onDeleted={done}
              />
            )))}
          </section>
        );
      })}
    </div>
  );
}

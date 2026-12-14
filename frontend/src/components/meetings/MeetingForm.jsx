import { useState } from 'react';
import { Plus, X } from 'lucide-react';
import PopUp, { CloseButton } from '../layout/PopUp.jsx';
import { sheetToDataUrl } from '../../lib/photos.js';
import { ROLES_PRESENT } from '../../lib/meetings.js';

// Recording a CQI meeting with typed minutes (board 16).


const field = 'mt-1 w-full rounded-lg border border-[#b4c9c3] bg-white px-3 py-2 text-sm text-[#17322d] focus:border-[#087f73] focus:outline-none focus:ring-2 focus:ring-[#087f73]/15';
const label = 'block text-sm font-semibold text-[#2e4a44]';
const primaryButton = 'rounded-lg bg-[#087f73] px-4 py-2 text-sm font-semibold text-white hover:bg-[#066a60] disabled:cursor-not-allowed disabled:bg-[#b9cec9]';
const secondaryButton = 'rounded-lg border border-[#b4c9c3] bg-white px-4 py-2 text-sm font-semibold text-[#2e4a44] hover:bg-[#f3f8f6] disabled:opacity-60';
const EDITABLE = ['draft', 'revision_required'];

const today = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

export default function MeetingForm({ api, facilityId, frequency, plans, meeting, onCancel, onSaved }) {
  const [form, setForm] = useState(() => ({
    meeting_date: meeting?.meeting_date || today(),
    meeting_type: meeting?.meeting_type || frequency || 'quarterly',
    attended_count: meeting?.attended_count == null ? '' : String(meeting.attended_count),
    roles_present: meeting?.roles_present || [],
    decisions: meeting?.decisions || '',
    reviewed: Object.fromEntries((meeting?.plans || []).map((p) => [p.plan_id, p.reviewed])),
    action_points: (meeting?.action_points || []).map((a) => ({
      text: a.text, person: a.person || '', due_date: a.due_date || '', plan_id: a.plan_id || '', make_activity: Boolean(a.action_plan_id), made: Boolean(a.action_plan_id)
    }))
  }));
  const [otherRole, setOtherRole] = useState('');
  const [sheet, setSheet] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const set = (key) => (e) => setForm((f) => ({ ...f, [key]: e.target.value }));
  const extraRoles = form.roles_present.filter((r) => !ROLES_PRESENT.includes(r));

  const toggleRole = (role) => setForm((f) => ({
    ...f,
    roles_present: f.roles_present.includes(role) ? f.roles_present.filter((r) => r !== role) : [...f.roles_present, role]
  }));
  const togglePlan = (id) => setForm((f) => {
    const reviewed = { ...f.reviewed };
    if (id in reviewed) delete reviewed[id]; else reviewed[id] = '';
    return { ...f, reviewed };
  });
  const setPoint = (i, key, value) => setForm((f) => ({
    ...f,
    action_points: f.action_points.map((a, j) => (j === i ? { ...a, [key]: value, ...(key === 'plan_id' ? { make_activity: false } : {}) } : a))
  }));
  const addPoint = () => setForm((f) => ({ ...f, action_points: [...f.action_points, { text: '', person: '', due_date: '', plan_id: '', make_activity: false }] }));
  const dropPoint = (i) => setForm((f) => ({ ...f, action_points: f.action_points.filter((_, j) => j !== i) }));
  const planById = new Map(plans.map((p) => [p.id, p]));

  async function save(event) {
    event.preventDefault();
    setBusy(true);
    setError('');
    try {
      const roles = [...form.roles_present];
      if (otherRole.trim() && !roles.includes(otherRole.trim())) roles.push(otherRole.trim());
      const body = {
        facility_id: facilityId,
        meeting_date: form.meeting_date,
        meeting_type: form.meeting_type,
        attended_count: form.attended_count === '' ? null : Number(form.attended_count),
        roles_present: roles,
        decisions: form.decisions.trim() || null,
        plans: Object.entries(form.reviewed).map(([plan_id, reviewed]) => ({ plan_id, reviewed: reviewed.trim() })),
        action_points: form.action_points.filter((a) => a.text.trim()).map((a) => ({
          text: a.text.trim(), person: a.person.trim() || null, due_date: a.due_date || null,
          plan_id: a.plan_id || null, make_activity: Boolean(a.make_activity)
        }))
      };
      const saved = meeting
        ? await api(`/meetings/${meeting.id}`, { method: 'PUT', body })
        : await api('/meetings', { method: 'POST', body });
      let message = saved.message;
      if (sheet) {
        try {
          const dataUrl = await sheetToDataUrl(sheet);
          await api(`/evidence/meetings/${saved.id}/attendance`, { method: 'POST', body: { data_url: dataUrl } });
          message = `${message} Attendance sheet added.`;
        } catch (err) {
          message = `${message} The attendance sheet was not added: ${err.message}`;
        }
      }
      onSaved(message);
    } catch (err) {
      setError(err.message);
      setBusy(false);
    }
  }

  return (
    <PopUp onClose={onCancel} labelledBy="meeting-form-title" className="w-[min(920px,96vw)]">
      <div className="flex items-start justify-between gap-3 border-b border-[#e0e9e6] px-5 py-4">
        <div>
          <h4 id="meeting-form-title" className="text-lg font-semibold text-[#17322d]">{meeting ? 'Change the meeting record' : 'Record a CQI meeting'}</h4>
          <p className="text-sm text-[#4a6660]">The meeting counts once the number who attended, what was reviewed and the decisions are filled in.</p>
        </div>
        <CloseButton onClick={onCancel} />
      </div>
      <form onSubmit={save} aria-label="CQI meeting" className="space-y-5 px-5 py-4">
        <div className="grid gap-4 sm:grid-cols-3">
          <label className={label}>
            Date
            <input type="date" required max={today()} value={form.meeting_date} onChange={set('meeting_date')} className={field} />
          </label>
          <label className={label}>
            Type
            <select value={form.meeting_type} onChange={set('meeting_type')} className={field}>
              <option value="monthly">Monthly CQI meeting</option>
              <option value="quarterly">Quarterly CQI meeting</option>
              <option value="extra">Extra meeting</option>
            </select>
          </label>
          <label className={label}>
            Number who attended
            <input type="number" min="0" max="500" inputMode="numeric" value={form.attended_count} onChange={set('attended_count')} className={field} />
          </label>
        </div>

        <fieldset>
          <legend className={label}>Who was there <span className="font-normal text-[#4a6660]">(tick the roles)</span></legend>
          <div className="mt-1.5 flex flex-wrap gap-2">
            {[...ROLES_PRESENT, ...extraRoles].map((role) => (
              <label key={role} className={`flex cursor-pointer items-center gap-1.5 rounded-full border px-3 py-1 text-sm ${form.roles_present.includes(role) ? 'border-[#087f73] bg-[#e6f4f0] text-[#064b3e]' : 'border-[#cddcd7] bg-white text-[#2e4a44]'}`}>
                <input type="checkbox" checked={form.roles_present.includes(role)} onChange={() => toggleRole(role)} className="h-3.5 w-3.5 accent-[#087f73]" />
                {role}
              </label>
            ))}
          </div>
          <input value={otherRole} onChange={(e) => setOtherRole(e.target.value)} maxLength={80} placeholder="Another role (optional)"
            aria-label="Another role" className={`${field} max-w-xs`} />
        </fieldset>

        <fieldset>
          <legend className={label}>What was reviewed for each plan</legend>
          {!plans.length && <p className="mt-1 text-sm text-[#8a4b08]">This facility has no CQI plan yet.</p>}
          <div className="mt-1.5 space-y-2">
            {plans.map((p) => {
              const on = p.id in form.reviewed;
              return (
                <div key={p.id} className={`rounded-lg border p-3 ${on ? 'border-[#087f73] bg-[#f6fbf9]' : 'border-[#cddcd7]'}`}>
                  <label className="flex cursor-pointer items-start gap-2 text-sm">
                    <input type="checkbox" checked={on} onChange={() => togglePlan(p.id)} className="mt-0.5 h-4 w-4 accent-[#087f73]" />
                    <span><strong>{p.reference_no}</strong> {p.title}</span>
                  </label>
                  {on && (
                    <textarea rows={2} value={form.reviewed[p.id]} aria-label={`What was reviewed: ${p.reference_no}`}
                      onChange={(e) => setForm((f) => ({ ...f, reviewed: { ...f.reviewed, [p.id]: e.target.value } }))}
                      placeholder="For example: VL coverage went from 62% to 74%; phone reminders are working, the sample book is late."
                      className={field} />
                  )}
                </div>
              );
            })}
          </div>
        </fieldset>

        <label className={label}>
          Decisions
          <textarea rows={3} value={form.decisions} onChange={set('decisions')} maxLength={3000} className={field}
            placeholder="What the team agreed. For example: keep the reminders, start a second clinic day for sample collection." />
        </label>

        <fieldset>
          <legend className={label}>Action points <span className="font-normal text-[#4a6660]">(optional)</span></legend>
          <div className="mt-1.5 space-y-2">
            {form.action_points.map((a, i) => {
              const plan = planById.get(a.plan_id);
              const canMake = plan && EDITABLE.includes(plan.approval_status);
              return (
                <div key={i} className="grid gap-2 rounded-lg border border-[#cddcd7] p-3 sm:grid-cols-[2fr_1fr_9rem_1fr_auto]">
                  <input value={a.text} onChange={(e) => setPoint(i, 'text', e.target.value)} maxLength={500} aria-label={`Action point ${i + 1}`}
                    placeholder="What will be done" className={field} disabled={a.made} />
                  <input value={a.person} onChange={(e) => setPoint(i, 'person', e.target.value)} maxLength={200} aria-label={`Person for action point ${i + 1}`}
                    placeholder="Who" className={field} />
                  <input type="date" value={a.due_date} onChange={(e) => setPoint(i, 'due_date', e.target.value)} aria-label={`Date for action point ${i + 1}`} className={field} />
                  <select value={a.plan_id} onChange={(e) => setPoint(i, 'plan_id', e.target.value)} aria-label={`Plan for action point ${i + 1}`} className={field} disabled={a.made}>
                    <option value="">No plan</option>
                    {plans.map((p) => <option key={p.id} value={p.id}>{p.reference_no}</option>)}
                  </select>
                  <button type="button" onClick={() => dropPoint(i)} aria-label={`Remove action point ${i + 1}`} disabled={a.made}
                    className="self-center rounded-lg p-2 text-[#8f2b1c] hover:bg-[#fdf3f1] disabled:opacity-40"><X aria-hidden="true" className="h-4 w-4" /></button>
                  {a.made ? (
                    <p className="text-xs font-semibold text-[#064b3e] sm:col-span-5">Already an activity of {plan?.reference_no}.</p>
                  ) : canMake ? (
                    <label className="flex items-center gap-2 text-sm text-[#2e4a44] sm:col-span-5">
                      <input type="checkbox" checked={a.make_activity} onChange={(e) => setPoint(i, 'make_activity', e.target.checked)} className="h-4 w-4 accent-[#087f73]" />
                      Make it a plan activity of {plan.reference_no}
                    </label>
                  ) : plan ? (
                    <p className="text-xs text-[#4a6660] sm:col-span-5">{plan.reference_no} is not a draft, so this stays an action point.</p>
                  ) : null}
                </div>
              );
            })}
          </div>
          <button type="button" onClick={addPoint} className="mt-2 inline-flex items-center gap-1 text-sm font-semibold text-[#087f73] hover:underline">
            <Plus aria-hidden="true" className="h-4 w-4" /> Add an action point
          </button>
        </fieldset>

        <label className={label}>
          Attendance sheet <span className="font-normal text-[#4a6660]">(optional photo or PDF{meeting?.attendance_files?.length ? `; ${meeting.attendance_files.length} already added` : ''})</span>
          <input type="file" accept="image/*,application/pdf" onChange={(e) => setSheet(e.target.files?.[0] || null)}
            className="mt-1 block w-full text-sm text-[#2e4a44] file:mr-3 file:rounded-lg file:border file:border-[#b4c9c3] file:bg-white file:px-3 file:py-1.5 file:text-sm file:font-semibold" />
          <span className="mt-1 block text-xs font-normal text-[#4a6660]">Photos are made smaller and the place they were taken is removed before sending.</span>
        </label>

        {error && <p role="alert" className="rounded-lg bg-red-50 p-3 text-sm text-red-700">{error}</p>}
        <div className="flex flex-wrap justify-end gap-2">
          <button type="button" onClick={onCancel} disabled={busy} className={secondaryButton}>Cancel</button>
          <button type="submit" disabled={busy} className={primaryButton}>{busy ? 'Saving…' : meeting ? 'Save changes' : 'Save meeting'}</button>
        </div>
      </form>
    </PopUp>
  );
}

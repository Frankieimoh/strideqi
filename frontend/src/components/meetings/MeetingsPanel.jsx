import { useCallback, useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { CalendarCheck2, CalendarX2, FileText, Pencil, Plus, Trash2, Users } from 'lucide-react';
import { placePath } from '../../lib/place.js';
import { fileUrl } from '../../lib/photos.js';
import MeetingForm from './MeetingForm.jsx';
import { TYPE_LABEL, shortDate } from '../../lib/meetings.js';

// CQI meetings of each facility (board 16). The Focal Person records them with
// typed minutes; supervisors see which facilities have met this period.

const secondaryButton = 'rounded-lg border border-[#b4c9c3] bg-white px-3 py-1.5 text-sm font-semibold text-[#2e4a44] hover:bg-[#f3f8f6] disabled:opacity-60';

function StatusPill({ facility }) {
  if (facility.met_this_period) {
    return <span className="inline-flex items-center gap-1 rounded-full bg-[#d9efe9] px-2 py-0.5 text-xs font-semibold text-[#064b3e]"><CalendarCheck2 aria-hidden="true" className="h-3.5 w-3.5" /> Met</span>;
  }
  if (facility.incomplete_this_period) {
    return <span className="rounded-full bg-[#fff1d6] px-2 py-0.5 text-xs font-semibold text-[#8a4b08]">Minutes not complete</span>;
  }
  return <span className="inline-flex items-center gap-1 rounded-full bg-[#fde8e4] px-2 py-0.5 text-xs font-semibold text-[#8f2b1c]"><CalendarX2 aria-hidden="true" className="h-3.5 w-3.5" /> No meeting yet</span>;
}

// Opens a stored file in a new tab. Returns an error message, or ''.
async function openFile(api, id) {
  const tab = window.open('', '_blank');
  try {
    const url = await fileUrl(api, id);
    if (tab) tab.location.href = url;
    else window.location.href = url;
    return '';
  } catch (err) {
    tab?.close();
    return err.message;
  }
}

export function MeetingCard({ api, meeting, canEdit, onEdit, onRemoved, highlightPlanId = null }) {
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  async function remove() {
    setBusy(true);
    try {
      await api(`/meetings/${meeting.id}`, { method: 'DELETE' });
      onRemoved?.('Meeting removed.');
    } catch (err) {
      setError(err.message);
      setBusy(false);
    }
  }
  const plans = highlightPlanId ? meeting.plans.filter((p) => p.plan_id === highlightPlanId) : meeting.plans;
  return (
    <article aria-label={`Meeting of ${shortDate(meeting.meeting_date)}`} className="rounded-xl border border-[#cddcd7] bg-white p-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="font-semibold text-[#17322d]">{shortDate(meeting.meeting_date)} · {TYPE_LABEL[meeting.meeting_type]}</p>
          <p className="mt-0.5 flex flex-wrap items-center gap-x-3 text-sm text-[#4d6660]">
            <span className="inline-flex items-center gap-1"><Users aria-hidden="true" className="h-4 w-4" /> {meeting.attended_count ?? 0} attended</span>
            {meeting.roles_present?.length > 0 && <span>{meeting.roles_present.join(', ')}</span>}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {meeting.counts
            ? <span className="rounded-full bg-[#d9efe9] px-2 py-0.5 text-xs font-semibold text-[#064b3e]">Counts as a CQI meeting</span>
            : <span className="rounded-full bg-[#fff1d6] px-2 py-0.5 text-xs font-semibold text-[#8a4b08]">To count, add {meeting.missing.join(', ')}</span>}
          {canEdit && !confirming && (
            <>
              <button type="button" onClick={onEdit} className={`${secondaryButton} inline-flex items-center gap-1`}><Pencil aria-hidden="true" className="h-3.5 w-3.5" /> Edit</button>
              <button type="button" onClick={() => setConfirming(true)} className={`${secondaryButton} inline-flex items-center gap-1 text-[#8f2b1c]`}><Trash2 aria-hidden="true" className="h-3.5 w-3.5" /> Remove</button>
            </>
          )}
        </div>
      </div>
      {confirming && (
        <div role="alertdialog" aria-label="Remove this meeting?" className="mt-3 flex flex-wrap items-center gap-2 rounded-lg bg-[#fdf3f1] p-3 text-sm">
          <span className="text-[#8f2b1c]">Remove this meeting and its minutes? This cannot be undone.</span>
          <button type="button" disabled={busy} onClick={remove} className="rounded-lg bg-[#a33a28] px-3 py-1.5 font-semibold text-white disabled:opacity-60">{busy ? 'Removing…' : 'Yes, remove'}</button>
          <button type="button" disabled={busy} onClick={() => setConfirming(false)} className={secondaryButton}>Cancel</button>
        </div>
      )}
      {error && <p role="alert" className="mt-2 text-sm text-red-700">{error}</p>}

      <div className="mt-3 grid gap-3 text-sm lg:grid-cols-2">
        <div>
          <p className="text-xs font-semibold uppercase tracking-wide text-[#4a6660]">What was reviewed</p>
          {plans.length ? (
            <ul className="mt-1 space-y-1.5">
              {plans.map((p) => (
                <li key={p.plan_id}>
                  <Link to={`/plans/${encodeURIComponent(p.reference_no)}/overview`} className="font-semibold text-[#087f73] hover:underline">{p.reference_no}</Link>{' '}
                  <span className="text-[#2e4a44]">{p.reviewed}</span>
                </li>
              ))}
            </ul>
          ) : <p className="mt-1 text-[#8a4b08]">No plan reviewed yet.</p>}
        </div>
        <div>
          <p className="text-xs font-semibold uppercase tracking-wide text-[#4a6660]">Decisions</p>
          <p className="mt-1 whitespace-pre-wrap text-[#2e4a44]">{meeting.decisions || <span className="text-[#8a4b08]">None written yet.</span>}</p>
        </div>
      </div>
      {meeting.action_points?.length > 0 && (
        <div className="mt-3 text-sm">
          <p className="text-xs font-semibold uppercase tracking-wide text-[#4a6660]">Action points</p>
          <ul className="mt-1 space-y-1">
            {meeting.action_points.map((a) => (
              <li key={a.id} className="text-[#2e4a44]">
                {a.text}
                {a.person && <span className="text-[#4a6660]"> · {a.person}</span>}
                {a.due_date && <span className="text-[#4a6660]"> · by {shortDate(a.due_date)}</span>}
                {a.activity_ref && <span className="ml-1 rounded bg-[#e6f4f0] px-1.5 py-0.5 text-xs font-semibold text-[#064b3e]">Activity {a.activity_ref}</span>}
              </li>
            ))}
          </ul>
        </div>
      )}
      {meeting.attendance_files?.length > 0 && (
        <div className="mt-3 flex flex-wrap gap-2">
          {meeting.attendance_files.map((f, i) => (
            <button key={f.id} type="button" onClick={async () => setError(await openFile(api, f.id))} className={`${secondaryButton} inline-flex items-center gap-1`}>
              <FileText aria-hidden="true" className="h-4 w-4" /> Attendance sheet{meeting.attendance_files.length > 1 ? ` ${i + 1}` : ''} ({f.mime_type === 'application/pdf' ? 'PDF' : 'photo'})
            </button>
          ))}
        </div>
      )}
    </article>
  );
}

function FacilityMeetings({ api, facilityId, onBack, onChanged }) {
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [editing, setEditing] = useState(null); // 'new' or a meeting
  const [message, setMessage] = useState('');
  const [reload, setReload] = useState(0);

  useEffect(() => {
    let active = true;
    api(`/meetings?facility_id=${encodeURIComponent(facilityId)}`)
      .then((body) => { if (active) { setData(body); setError(''); } })
      .catch((err) => { if (active) setError(err.message); });
    return () => { active = false; };
  }, [api, facilityId, reload]);

  const done = (text) => {
    setEditing(null);
    setMessage(text);
    setReload((n) => n + 1);
    onChanged?.();
  };

  if (error) return <p role="alert" className="rounded-lg bg-red-50 p-3 text-sm text-red-700">{error}</p>;
  if (!data) return <p role="status" className="text-sm text-[#4a6660]">Loading meetings…</p>;
  const thisPeriod = data.meetings.filter((m) => m.meeting_date >= data.period.start && m.meeting_date <= data.period.end);
  const counted = thisPeriod.some((m) => m.counts);

  return (
    <section aria-labelledby="facility-meetings-title" className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          {onBack && <button type="button" onClick={onBack} className="text-sm font-semibold text-[#087f73] hover:underline">← All facilities</button>}
          <h3 id="facility-meetings-title" className="text-lg font-semibold text-[#17322d]">{data.meetings[0]?.facility_name || 'CQI meetings'}</h3>
          <p className="text-sm text-[#4a6660]">
            This state meets {data.frequency === 'monthly' ? 'every month' : 'every quarter'}. {data.period.label}:{' '}
            {counted ? <strong className="text-[#064b3e]">a meeting is recorded.</strong> : <strong className="text-[#8f2b1c]">no meeting that counts yet.</strong>}
          </p>
        </div>
        {data.can_record && (
          <button type="button" onClick={() => { setMessage(''); setEditing('new'); }}
            className="inline-flex items-center gap-1.5 rounded-lg bg-[#087f73] px-4 py-2 text-sm font-semibold text-white hover:bg-[#066a60]">
            <Plus aria-hidden="true" className="h-4 w-4" /> Record a meeting
          </button>
        )}
      </div>
      <p className="max-w-4xl text-sm text-[#4d6660]">
        The typed minutes are the evidence: how many attended, what was reviewed for each plan, and the decisions. A photo or PDF of the
        attendance sheet can be added too. Do not write client names or other client details.
      </p>
      {message && <p role="status" className="rounded-lg bg-[#e6f4f0] p-3 text-sm text-[#064b3e]">{message}</p>}
      {!data.meetings.length && (
        <p className="rounded-xl border border-dashed border-[#b4c9c3] bg-white p-6 text-center text-sm text-[#4a6660]">No CQI meeting recorded yet.</p>
      )}
      <div className="space-y-3">
        {data.meetings.map((m) => (
          <MeetingCard key={m.id} api={api} meeting={m} canEdit={data.can_record} onEdit={() => { setMessage(''); setEditing(m); }} onRemoved={done} />
        ))}
      </div>
      {editing && (
        <MeetingForm
          api={api}
          facilityId={facilityId}
          frequency={data.frequency}
          plans={data.plans}
          meeting={editing === 'new' ? null : editing}
          onCancel={() => setEditing(null)}
          onSaved={done}
        />
      )}
    </section>
  );
}

export default function MeetingsPanel({ api, roles }) {
  const [params, setParams] = useSearchParams();
  const [facilities, setFacilities] = useState(null);
  const [error, setError] = useState('');
  const [reload, setReload] = useState(0);
  const chosen = params.get('facility');

  useEffect(() => {
    let active = true;
    api('/meetings/facilities')
      .then((rows) => { if (active) setFacilities(Array.isArray(rows) ? rows : []); })
      .catch((err) => { if (active) setError(err.message); });
    return () => { active = false; };
  }, [api, reload]);

  const pick = useCallback((id) => {
    setParams((prev) => {
      const next = new URLSearchParams(prev);
      if (id) next.set('facility', id); else next.delete('facility');
      return next;
    });
  }, [setParams]);

  // A Focal Person or team member of one facility goes straight to it.
  const own = roles.filter((r) => (r.scopeType ?? r.scope_type) === 'facility').map((r) => String(r.facilityId ?? r.facility_id));
  const onlyOwn = own.length > 0 && roles.every((r) => (r.scopeType ?? r.scope_type) === 'facility') && new Set(own).size === 1;
  const facilityId = chosen || (onlyOwn ? own[0] : null);

  if (error) return <p role="alert" className="rounded-lg bg-red-50 p-3 text-sm text-red-700">{error}</p>;
  if (facilityId) {
    return <FacilityMeetings api={api} facilityId={facilityId} onBack={onlyOwn && !chosen ? null : () => pick(null)} onChanged={() => setReload((n) => n + 1)} />;
  }
  if (!facilities) return <p role="status" className="text-sm text-[#4a6660]">Loading facilities…</p>;
  const missing = facilities.filter((f) => !f.met_this_period).length;

  return (
    <section aria-labelledby="meetings-title" className="space-y-4">
      <div>
        <h3 id="meetings-title" className="text-lg font-semibold text-[#17322d]">CQI meetings</h3>
        <p className="text-sm text-[#4a6660]">
          Each facility&apos;s CQI team meets every month or every quarter, as its state chose. {facilities.length
            ? `${missing} of ${facilities.length} ${facilities.length === 1 ? 'facility has' : 'facilities have'} no meeting that counts this period.`
            : 'No facilities in your area yet.'}
        </p>
      </div>
      {facilities.length > 0 && (
        <div className="overflow-x-auto rounded-xl border border-[#cddcd7] bg-white">
          <table className="w-full min-w-[640px] text-sm">
            <thead>
              <tr className="bg-[#f4f8f7] text-left text-xs text-[#4d6660]">
                <th scope="col" className="px-3 py-2 font-semibold">Facility</th>
                <th scope="col" className="px-3 py-2 font-semibold">Period</th>
                <th scope="col" className="px-3 py-2 font-semibold">This period</th>
                <th scope="col" className="px-3 py-2 font-semibold">Last meeting</th>
              </tr>
            </thead>
            <tbody>
              {facilities.map((f) => (
                <tr key={f.id} className="border-t border-[#eaf0ee]">
                  <td className="px-3 py-2.5">
                    <button type="button" onClick={() => pick(f.id)} className="font-semibold text-[#087f73] hover:underline">{f.name}</button>
                    <span className="block text-xs text-[#4a6660]">{placePath({ state_name: f.state_name, lga_name: f.lga_name })}</span>
                  </td>
                  <td className="px-3 py-2.5 text-[#2e4a44]">{f.period.label} <span className="text-xs text-[#4a6660]">({f.meeting_frequency})</span></td>
                  <td className="px-3 py-2.5"><StatusPill facility={f} /></td>
                  <td className="px-3 py-2.5 text-[#2e4a44]">{f.last_meeting_date ? shortDate(f.last_meeting_date) : 'None yet'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

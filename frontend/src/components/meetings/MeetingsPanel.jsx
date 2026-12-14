import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { CalendarCheck2, CalendarX2, ChevronDown, ChevronRight, FileText, Pencil, Plus, Search, Trash2, Users } from 'lucide-react';
import { placePath } from '../../lib/place.js';
import { fileUrl } from '../../lib/photos.js';
import MeetingForm from './MeetingForm.jsx';
import { COUNTS_WHEN, TYPE_LABEL, daysAgo, daysLeft, meetingStatus, shortDate } from '../../lib/meetings.js';

// CQI meetings of each facility (board 16). The Focal Person records them with
// typed minutes; supervisors see which facilities have met this period.

const secondaryButton = 'rounded-lg border border-[#b4c9c3] bg-white px-3 py-1.5 text-sm font-semibold text-[#2e4a44] hover:bg-[#f3f8f6] disabled:opacity-60';

function StatusPill({ facility }) {
  if (!facility.expected && !facility.met_this_period && !facility.incomplete_this_period) {
    return <span className="rounded-full bg-[#eef2f1] px-2 py-0.5 text-xs font-semibold text-[#4a6660]">Not expected · no active plan</span>;
  }
  if (facility.met_this_period) {
    return <span className="inline-flex items-center gap-1 rounded-full bg-[#d9efe9] px-2 py-0.5 text-xs font-semibold text-[#064b3e]"><CalendarCheck2 aria-hidden="true" className="h-3.5 w-3.5" /> Met</span>;
  }
  if (facility.incomplete_this_period) {
    return (
      <span>
        <span className="rounded-full bg-[#fff1d6] px-2 py-0.5 text-xs font-semibold text-[#8a4b08]">Not counted yet</span>
        {facility.missing?.length > 0 && <span className="mt-0.5 block text-xs text-[#8a4b08]">Missing: {facility.missing.join(', ')}</span>}
      </span>
    );
  }
  return <span className="inline-flex items-center gap-1 rounded-full bg-[#fde8e4] px-2 py-0.5 text-xs font-semibold text-[#8f2b1c]"><CalendarX2 aria-hidden="true" className="h-3.5 w-3.5" /> No meeting</span>;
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
      {!counted && (
        <div role="note" className="rounded-xl border border-[#e8c97a] bg-[#fffaf0] p-4 text-sm text-[#5c3d06]">
          <p className="font-semibold">
            {data.period.label}: {daysLeft(data.period.end) === 0 ? 'last day of the period' : `${daysLeft(data.period.end)} days left`} to hold a meeting that counts.
          </p>
          <p className="mt-1">A meeting counts when it has all three:</p>
          <ul className="mt-1 list-disc pl-5">
            {COUNTS_WHEN.map((line) => <li key={line}>{line}</li>)}
          </ul>
        </div>
      )}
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

const STATUS_FILTERS = [
  { value: 'met', label: 'Met' },
  { value: 'incomplete', label: 'Not counted yet' },
  { value: 'none', label: 'No meeting' }
];

const control = 'rounded-lg border border-[#b4c9c3] bg-white px-3 py-2 text-sm text-[#17322d] focus:border-[#087f73] focus:outline-none focus:ring-2 focus:ring-[#087f73]/15';

function CountTile({ label, note, count, tone, active, onClick }) {
  const tones = {
    met: 'border-[#9fd0c5] text-[#05594f]',
    incomplete: 'border-[#e8c97a] text-[#8a4b08]',
    none: 'border-[#f0bdb3] text-[#8f2b1c]'
  };
  return (
    <button type="button" onClick={onClick} aria-pressed={active}
      className={`rounded-xl border-2 bg-white px-3 py-2 text-left ${tones[tone]} ${active ? 'ring-2 ring-[#087f73]/30' : ''}`}>
      <span className="block text-xs font-semibold text-[#4a6660]">{label}</span>
      <span className="block text-2xl font-bold">{count}</span>
      <span className="block text-xs text-[#4a6660]">{note}</span>
    </button>
  );
}

function FacilityRow({ f, onPick, showPlace }) {
  return (
    <tr className="border-t border-[#eaf0ee]">
      <td className="px-3 py-2.5">
        <button type="button" onClick={() => onPick(f.id)} className="text-left font-semibold text-[#087f73] hover:underline">{f.name}</button>
        {showPlace && <span className="block text-xs text-[#4a6660]">{placePath({ state_name: f.state_name, lga_name: f.lga_name })}</span>}
      </td>
      <td className="px-3 py-2.5 text-[#2e4a44]">{f.active_plans}</td>
      <td className="px-3 py-2.5"><StatusPill facility={f} /></td>
      <td className="px-3 py-2.5 text-[#2e4a44]">
        {f.last_meeting_date ? <>{shortDate(f.last_meeting_date)}<span className="block text-xs text-[#4a6660]">{daysAgo(f.last_meeting_date)}</span></> : 'None yet'}
      </td>
    </tr>
  );
}

// Board 17: supervisors and coordinators see the facilities of their area that
// are expected to meet (those with an active CQI plan), grouped by LGA.
export default function MeetingsPanel({ api, roles }) {
  const [params, setParams] = useSearchParams();
  const [facilities, setFacilities] = useState(null);
  const [error, setError] = useState('');
  const [reload, setReload] = useState(0);
  const [search, setSearch] = useState('');
  const [stateName, setStateName] = useState('');
  const [lga, setLga] = useState('');
  const [status, setStatus] = useState('');
  const [all, setAll] = useState(false);
  const [closed, setClosed] = useState(() => new Set());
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

  const view = useMemo(() => {
    const rows = facilities || [];
    const inScope = all ? rows : rows.filter((f) => f.expected);
    const lgaKey = (f) => `${f.state_name} › ${f.lga_name}`;
    const stateList = [...new Set(rows.map((f) => f.state_name))].sort();
    // With more than one state, the state is chosen first; the LGA list and
    // the counts follow it.
    const inState = stateName ? inScope.filter((f) => f.state_name === stateName) : inScope;
    const states = new Set(inState.map((f) => f.state_name));
    const lgas = [...new Set(rows.filter((f) => !stateName || f.state_name === stateName).map(lgaKey))];
    const counts = { met: 0, incomplete: 0, none: 0 };
    // The tiles and "1 of 3 met" count only the facilities expected to meet.
    inState.filter((f) => f.expected).forEach((f) => { counts[meetingStatus(f)] += 1; });
    const text = search.trim().toLowerCase();
    const shown = inState.filter((f) => (!lga || lgaKey(f) === lga)
      && (!status || (meetingStatus(f) === status && (f.expected || status !== 'none')))
      && (!text || f.name.toLowerCase().includes(text)));
    const groups = [];
    shown.forEach((f) => {
      const key = lgaKey(f);
      let g = groups.find((x) => x.key === key);
      if (!g) { g = { key, label: states.size > 1 ? key : f.lga_name, rows: [] }; groups.push(g); }
      g.rows.push(f);
    });
    // "1 of 3 met" counts every expected facility of the LGA, whatever the filters.
    groups.forEach((g) => {
      const mine = inState.filter((f) => f.expected && lgaKey(f) === g.key);
      g.met = mine.filter((f) => f.met_this_period).length;
      g.total = mine.length;
    });
    const periods = [...new Set(inState.map((f) => `${f.period.label}|${f.meeting_frequency}|${f.period.end}`))];
    const placeRows = rows.filter((f) => !stateName || f.state_name === stateName);
    return {
      inScope: inState, counts, shown, groups, lgas, states, stateList, periods,
      expected: placeRows.filter((f) => f.expected).length, total: placeRows.length
    };
  }, [facilities, all, search, stateName, lga, status]);

  // A Focal Person or team member of one facility goes straight to it.
  const own = roles.filter((r) => (r.scopeType ?? r.scope_type) === 'facility').map((r) => String(r.facilityId ?? r.facility_id));
  const onlyOwn = own.length > 0 && roles.every((r) => (r.scopeType ?? r.scope_type) === 'facility') && new Set(own).size === 1;
  const facilityId = chosen || (onlyOwn ? own[0] : null);

  if (error) return <p role="alert" className="rounded-lg bg-red-50 p-3 text-sm text-red-700">{error}</p>;
  if (facilityId) {
    return <FacilityMeetings api={api} facilityId={facilityId} onBack={onlyOwn && !chosen ? null : () => pick(null)} onChanged={() => setReload((n) => n + 1)} />;
  }
  if (!facilities) return <p role="status" className="text-sm text-[#4a6660]">Loading facilities…</p>;

  const grouped = view.lgas.length > 1;
  const toggle = (key) => setClosed((prev) => {
    const next = new Set(prev);
    if (next.has(key)) next.delete(key); else next.add(key);
    return next;
  });
  const [onePeriod] = view.periods.length === 1 ? view.periods : [null];
  const [periodLabel, frequency, periodEnd] = onePeriod ? onePeriod.split('|') : [];
  const left = periodEnd ? daysLeft(periodEnd) : null;

  return (
    <section aria-labelledby="meetings-title" className="space-y-4">
      <div>
        <h3 id="meetings-title" className="text-lg font-semibold text-[#17322d]">CQI meetings</h3>
        <p className="text-sm text-[#4a6660]">
          A facility&apos;s CQI team is expected to meet every month or every quarter, as its state chose, once the facility has an active CQI plan.
        </p>
      </div>

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-[1.6fr_1fr_1fr_1fr]">
        <div className="rounded-xl border border-[#cddcd7] bg-white px-3 py-2">
          <span className="block text-xs font-semibold text-[#4a6660]">This period</span>
          {onePeriod ? (
            <>
              <span className="block text-lg font-bold text-[#17322d]">{periodLabel}</span>
              <span className="block text-xs text-[#4a6660]">
                Meets {frequency === 'monthly' ? 'monthly' : 'quarterly'} · <b className="text-[#8a4b08]">{left === 0 ? 'last day' : `${left} days left`}</b>
              </span>
            </>
          ) : (
            <span className="block text-sm text-[#17322d]">{view.periods.length ? 'States in view meet on different periods; each row uses its own state\'s period.' : 'Nothing to show yet.'}</span>
          )}
        </div>
        <CountTile tone="met" label="Met" note="a meeting counts" count={view.counts.met} active={status === 'met'} onClick={() => setStatus(status === 'met' ? '' : 'met')} />
        <CountTile tone="incomplete" label="Not counted yet" note="recorded, something missing" count={view.counts.incomplete} active={status === 'incomplete'} onClick={() => setStatus(status === 'incomplete' ? '' : 'incomplete')} />
        <CountTile tone="none" label="No meeting" note="nothing recorded" count={view.counts.none} active={status === 'none'} onClick={() => setStatus(status === 'none' ? '' : 'none')} />
      </div>

      <div className={`grid gap-3 ${view.stateList.length > 1 ? 'sm:grid-cols-[1.4fr_1fr_1fr_1fr]' : 'sm:grid-cols-[1.4fr_1fr_1fr]'}`}>
        <label className="relative">
          <span className="sr-only">Search a facility</span>
          <Search aria-hidden="true" className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-[#6b8580]" />
          <input type="search" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search a facility" className={`${control} w-full pl-9`} />
        </label>
        {view.stateList.length > 1 && (
          <label>
            <span className="sr-only">State</span>
            <select value={stateName} onChange={(e) => { setStateName(e.target.value); setLga(''); }} className={`${control} w-full`}>
              <option value="">All states</option>
              {view.stateList.map((name) => <option key={name} value={name}>{name}</option>)}
            </select>
          </label>
        )}
        {view.stateList.length > 1 && !stateName ? (
          <label>
            <span className="sr-only">LGA</span>
            <select disabled className={`${control} w-full text-[#8aa39d]`}><option>Choose a state first</option></select>
          </label>
        ) : grouped ? (
          <label>
            <span className="sr-only">LGA</span>
            <select value={lga} onChange={(e) => setLga(e.target.value)} className={`${control} w-full`}>
              <option value="">All LGAs</option>
              {view.lgas.map((key) => <option key={key} value={key}>{view.states.size > 1 ? key : key.split(' › ')[1]}</option>)}
            </select>
          </label>
        ) : <span />}
        <label>
          <span className="sr-only">Status</span>
          <select value={status} onChange={(e) => setStatus(e.target.value)} className={`${control} w-full`}>
            <option value="">All statuses</option>
            {STATUS_FILTERS.map((s) => <option key={s.value} value={s.value}>{s.label}</option>)}
          </select>
        </label>
      </div>
      <label className="flex items-center gap-2 text-sm text-[#2e4a44]">
        <input type="checkbox" checked={!all} onChange={(e) => setAll(!e.target.checked)} className="h-4 w-4 accent-[#087f73]" />
        Only facilities with an active CQI plan
        <span className="text-xs text-[#4a6660]">({view.expected} of {view.total} {view.total === 1 ? "facility" : "facilities"})</span>
      </label>

      {!view.inScope.length ? (
        <p className="rounded-xl border border-dashed border-[#b4c9c3] bg-white p-6 text-center text-sm text-[#4a6660]">
          {facilities.length ? 'No facility in your area has an active CQI plan, so none is expected to meet yet.' : 'No facilities in your area yet.'}
        </p>
      ) : !view.shown.length ? (
        <p className="rounded-xl border border-dashed border-[#b4c9c3] bg-white p-6 text-center text-sm text-[#4a6660]">No facility matches these filters.</p>
      ) : (
        <div className="overflow-x-auto rounded-xl border border-[#cddcd7] bg-white">
          <table className="w-full min-w-[640px] text-sm">
            <thead>
              <tr className="bg-[#f4f8f7] text-left text-xs text-[#4d6660]">
                <th scope="col" className="px-3 py-2 font-semibold">Facility</th>
                <th scope="col" className="px-3 py-2 font-semibold">Active plans</th>
                <th scope="col" className="px-3 py-2 font-semibold">This period</th>
                <th scope="col" className="px-3 py-2 font-semibold">Last meeting</th>
              </tr>
            </thead>
            {grouped ? view.groups.map((g) => {
              const open = !closed.has(g.key);
              const Icon = open ? ChevronDown : ChevronRight;
              return (
                <tbody key={g.key}>
                  <tr className="border-t border-[#dfe8e5] bg-[#f4f8f7]">
                    <td colSpan={4} className="px-3 py-2">
                      <button type="button" aria-expanded={open} onClick={() => toggle(g.key)} className="inline-flex items-center gap-1.5 font-semibold text-[#17322d]">
                        <Icon aria-hidden="true" className="h-4 w-4" /> {g.label}
                        {g.total > 0 && <span className={`ml-1 rounded-full px-2 py-0.5 text-xs font-semibold ${g.met === g.total ? 'bg-[#d9efe9] text-[#064b3e]' : g.met === 0 ? 'bg-[#fde8e4] text-[#8f2b1c]' : 'bg-[#fff1d6] text-[#8a4b08]'}`}>
                          {g.met} of {g.total} met
                        </span>}
                      </button>
                    </td>
                  </tr>
                  {open && g.rows.map((f) => <FacilityRow key={f.id} f={f} onPick={pick} showPlace={false} />)}
                </tbody>
              );
            }) : (
              <tbody>
                {view.shown.map((f) => <FacilityRow key={f.id} f={f} onPick={pick} showPlace={false} />)}
              </tbody>
            )}
          </table>
        </div>
      )}
    </section>
  );
}

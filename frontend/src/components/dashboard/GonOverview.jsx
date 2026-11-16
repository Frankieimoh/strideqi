import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { CheckCircle2, CircleDashed } from 'lucide-react';
import { valueText } from '../../lib/results.js';

// The GON Administrator's part of the dashboard (agreed 16 November 2026):
// their queue, what they decided, and how the state's approved plans are
// doing, read-only. Only plans that reached GON review in their state.

function Tile({ label, value, note, to, warn }) {
  const style = `block rounded-2xl border p-4 shadow-sm ${warn ? 'border-[#f3c4bb] bg-[#fff4f1]' : 'border-[#cddcd7] bg-white'}`;
  const body = (
    <>
      <p className="text-sm text-[#3f5b55]">{label}</p>
      <p className="mt-1 text-2xl font-bold text-[#123f3a]">{value ?? '–'}</p>
      {note && <p className="mt-0.5 text-xs text-[#3f5b55]">{note}</p>}
    </>
  );
  return to ? <Link to={to} className={`${style} hover:border-[#9fd0c5]`}>{body}</Link> : <div className={style}>{body}</div>;
}

function Figure({ value, unit, status }) {
  if (value == null) return <span className="text-[#4a6660]">–</span>;
  return status === 'verified' ? (
    <span className="inline-flex items-center gap-1 font-semibold text-[#123f3a]">
      {valueText(value, unit)}
      <CheckCircle2 aria-hidden="true" className="h-3.5 w-3.5 text-[#087f73]" />
      <span className="sr-only">(verified)</span>
    </span>
  ) : (
    <span className="inline-flex items-center gap-1 text-[#4d6660]">
      {valueText(value, unit)}
      <CircleDashed aria-hidden="true" className="h-3 w-3 text-[#8a4b08]" />
      <span className="text-[11px] font-semibold text-[#8a4b08]">Not verified</span>
    </span>
  );
}

function Bar({ value }) {
  const shown = Math.max(0, Math.min(100, value ?? 0));
  return (
    <div className="flex items-center gap-2">
      <div className="h-2 w-24 overflow-hidden rounded-full bg-[#e3ece9]" aria-hidden="true">
        <div className="h-full rounded-full bg-[#087f73]" style={{ width: `${shown}%` }} />
      </div>
      <span className="text-sm font-semibold text-[#123f3a]">{value ?? 0}%</span>
    </div>
  );
}

const day = (value) =>
  value ? new Date(value).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }) : '–';

export default function GonOverview({ request, stateId, lgaId, facilityId, year, quarter }) {
  const query = new URLSearchParams();
  if (stateId) query.set('state_id', stateId);
  if (lgaId) query.set('lga_id', lgaId);
  if (facilityId) query.set('facility_id', facilityId);
  if (year) query.set('year', year);
  if (year && quarter) query.set('quarter', quarter);
  const qs = query.toString();
  const [state, setState] = useState({ key: null, data: null });
  const [error, setError] = useState('');

  useEffect(() => {
    let active = true;
    request(`/dashboard/gon${qs ? `?${qs}` : ''}`)
      .then((data) => { if (active) { setState({ key: qs, data }); setError(''); } })
      .catch((err) => { if (active) setError(err.message); });
    return () => { active = false; };
  }, [request, qs]);

  if (error) return <p role="alert" className="rounded-lg bg-red-50 p-3 text-sm text-red-700">{error}</p>;
  const d = state.key === qs ? state.data : null;
  if (!d) return <p role="status" className="text-sm text-[#4a6660]">Loading GON review figures…</p>;

  const decided = d.approved_by_me + d.returned_by_me + d.rejected_by_me;
  return (
    <section aria-labelledby="gon-title" className="space-y-4 rounded-2xl border border-[#cddcd7] bg-[#f9fbfa] p-5">
      <div>
        <h2 id="gon-title" className="text-lg font-semibold text-[#123f3a]">GON final approval</h2>
        <p className="text-sm text-[#3f5b55]">
          Plans in your state that reached GON review, and how the approved ones are doing. Read-only.
        </p>
      </div>

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Tile
          label="Waiting for your approval"
          value={d.waiting}
          to="/plans"
          warn={d.waiting_overdue > 0}
          note={d.waiting
            ? d.waiting_overdue ? `${d.waiting_overdue} past the 5 days allowed` : d.oldest_waiting_days === 0 ? 'Waiting since today' : `Oldest has waited ${d.oldest_waiting_days} day${d.oldest_waiting_days === 1 ? '' : 's'}`
            : 'Nothing waiting'}
        />
        <Tile
          label="Your decisions"
          value={decided}
          note={decided ? `${d.approved_by_me} approved · ${d.returned_by_me} returned · ${d.rejected_by_me} not approved` : 'None yet'}
        />
        <Tile
          label="Approved plans being carried out"
          value={d.carrying_out}
          note={d.carrying_out
            ? `Average progress ${d.average_progress ?? 0}%${d.with_overdue_activities ? ` · ${d.with_overdue_activities} with overdue activities` : ''}`
            : 'None yet'}
        />
        <Tile label="Completed plans" value={d.completed} note="Closed by the facility after M&E checked the endline" />
      </div>

      <div className="rounded-xl border border-[#cddcd7] bg-white">
        <p className="border-b border-[#e3ebe8] px-4 py-3 text-sm font-semibold text-[#123f3a]">Approved plans in your state</p>
        {d.plans.length === 0 ? (
          <p className="px-4 py-6 text-center text-sm text-[#3f5b55]">No approved plans yet for these filters.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[860px] text-sm">
              <thead>
                <tr className="bg-[#f4f8f7] text-left text-xs text-[#3f5b55]">
                  <th scope="col" className="px-4 py-2 font-semibold">Plan</th>
                  <th scope="col" className="px-3 py-2 font-semibold">Facility</th>
                  <th scope="col" className="px-3 py-2 font-semibold">Approved</th>
                  <th scope="col" className="px-3 py-2 font-semibold">Progress</th>
                  <th scope="col" className="px-3 py-2 font-semibold">Overdue</th>
                  <th scope="col" className="px-3 py-2 font-semibold">First objective: baseline → latest (target)</th>
                </tr>
              </thead>
              <tbody>
                {d.plans.map((p) => (
                  <tr key={p.id} className="border-t border-[#eaf0ee] align-top">
                    <td className="px-4 py-2.5">
                      <Link to={`/plans/${encodeURIComponent(p.reference_no)}/overview`} className="font-mono text-xs font-semibold text-[#087f73] underline">{p.reference_no}</Link>
                      <span className="block text-[#123f3a]">{p.title}</span>
                      {p.completed && <span className="mt-1 inline-block rounded-full bg-[#e3f2ed] px-2 py-0.5 text-xs font-semibold text-[#064b3e]">Completed</span>}
                    </td>
                    <td className="px-3 py-2.5 text-[#24443e]">{p.facility_name}<span className="block text-xs text-[#3f5b55]">{p.lga_name} LGA</span></td>
                    <td className="px-3 py-2.5 text-[#24443e]">{day(p.approved_at)}</td>
                    <td className="px-3 py-2.5"><Bar value={p.progress} /></td>
                    <td className={`px-3 py-2.5 ${p.overdue_actions ? 'font-semibold text-[#a3361f]' : 'text-[#3f5b55]'}`}>
                      {p.overdue_actions ? `${p.overdue_actions} activit${p.overdue_actions === 1 ? 'y' : 'ies'}` : 'None'}
                    </td>
                    <td className="px-3 py-2.5">
                      {p.target == null ? <span className="text-[#4a6660]">No objective</span> : (
                        <span className="flex flex-wrap items-center gap-1.5">
                          <Figure value={p.baseline} unit={p.unit} status={p.baseline_status} />
                          <span aria-hidden="true" className="text-[#5f7a74]">→</span>
                          {p.latest == null ? <span className="text-[#4a6660]">no result yet</span> : <Figure value={p.latest} unit={p.unit} status={p.latest_status} />}
                          <span className="text-[#3f5b55]">({valueText(p.target, p.unit)})</span>
                        </span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </section>
  );
}

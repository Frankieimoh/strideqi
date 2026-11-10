import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { CheckCircle2, CircleDashed } from 'lucide-react';
import { KIND_LABEL, monthName, valueText } from '../../lib/results.js';

// The M&E Officer's part of the dashboard (requirements sections 13 and 15):
// verification counts, reporting completeness, and each objective's latest
// result against its target. Verified and unverified figures look different:
// a verified figure is solid with a tick; an unverified one is marked
// "Not verified" with a dashed underline.

function Tile({ label, value, note, to }) {
  const body = (
    <>
      <p className="text-sm text-[#4d6660]">{label}</p>
      <p className="mt-1 text-2xl font-bold text-[#123f3a]">{value ?? '–'}</p>
      {note && <p className="mt-0.5 text-xs text-[#4a6660]">{note}</p>}
    </>
  );
  return to ? (
    <Link to={to} className="block rounded-2xl border border-[#cddcd7] bg-white p-4 shadow-sm hover:border-[#9fd0c5]">{body}</Link>
  ) : (
    <div className="rounded-2xl border border-[#cddcd7] bg-white p-4 shadow-sm">{body}</div>
  );
}

function Figure({ value, unit, status }) {
  if (value == null) return <span className="text-[#4a6660]">–</span>;
  if (status === 'verified') {
    return (
      <span className="inline-flex items-center gap-1 font-semibold text-[#123f3a]">
        {valueText(value, unit)}
        <CheckCircle2 aria-hidden="true" className="h-3.5 w-3.5 text-[#087f73]" />
        <span className="sr-only">(verified)</span>
      </span>
    );
  }
  return (
    <span className="inline-flex flex-col">
      <span className="border-b border-dashed border-[#b07a2a] text-[#4d6660]">{valueText(value, unit)}</span>
      <span className="mt-0.5 inline-flex items-center gap-1 text-[11px] font-semibold text-[#8a4b08]">
        <CircleDashed aria-hidden="true" className="h-3 w-3" /> Not verified
      </span>
    </span>
  );
}

function Meter({ value }) {
  if (value == null) return <span className="text-xs text-[#4a6660]">Not enough data</span>;
  const shown = Math.max(0, Math.min(100, value));
  return (
    <div className="flex items-center gap-2">
      <div className="h-2 w-28 overflow-hidden rounded-full bg-[#e3ece9]" aria-hidden="true">
        <div className="h-full rounded-full bg-[#087f73]" style={{ width: `${shown}%` }} />
      </div>
      <span className="text-sm font-semibold text-[#123f3a]">{value}%</span>
      {value < 0 && <span className="text-xs text-[#8f2b1c]">below baseline</span>}
    </div>
  );
}

export default function MeResults({ request, stateId, lgaId }) {
  const query = new URLSearchParams();
  if (stateId) query.set('state_id', stateId);
  if (lgaId) query.set('lga_id', lgaId);
  const qs = query.toString();
  const [data, setData] = useState({ key: null, summary: null, targets: [] });
  const [error, setError] = useState('');

  useEffect(() => {
    let active = true;
    Promise.all([
      request(`/verification/summary${qs ? `?${qs}` : ''}`),
      request(`/verification/targets${qs ? `?${qs}` : ''}`)
    ])
      .then(([summary, targets]) => { if (active) { setData({ key: qs, summary, targets }); setError(''); } })
      .catch((err) => { if (active) setError(err.message); });
    return () => { active = false; };
  }, [request, qs]);

  if (error) return <p role="alert" className="rounded-lg bg-red-50 p-3 text-sm text-red-700">{error}</p>;
  if (!data.summary) return null;
  const s = data.summary;
  const rows = data.targets;

  return (
    <section aria-labelledby="me-results-title" className="space-y-3">
      <h2 id="me-results-title" className="text-sm font-semibold uppercase tracking-wide text-[#4a6660]">Results and verification</h2>
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <Tile label="Results to verify" value={s.waiting} note="Recorded by facilities, not checked yet" to="/verification" />
        <Tile label="Returned for correction" value={s.returned} note="Waiting for the facility" to="/verification?tab=returned" />
        <Tile label={`Not reporting for ${monthName(s.month)}`} value={s.not_reporting} note="Approved plans with no result last month" to="/verification?tab=completeness" />
        <Tile label="Cannot be measured yet" value={s.missing_baseline + s.no_measurable_target}
          note="No baseline numbers, or no measurable target" to="/verification?tab=completeness" />
      </div>

      <div className="rounded-2xl border border-[#cddcd7] bg-white p-5 shadow-sm">
        <h3 className="font-semibold text-[#123f3a]">Results against target</h3>
        <p className="mt-0.5 text-sm text-[#4a6660]">
          Each objective on an approved plan: where it started, its latest result and how far it has moved towards the target.
          Figures with a tick are verified by M&E.
        </p>
        {rows.length ? (
          <div className="mt-3 overflow-x-auto">
            <table className="w-full min-w-[820px] border-collapse text-sm">
              <thead>
                <tr className="bg-[#f4f8f7] text-left text-xs text-[#4d6660]">
                  <th scope="col" className="px-3 py-2 font-semibold">Facility and objective</th>
                  <th scope="col" className="px-3 py-2 font-semibold">Baseline</th>
                  <th scope="col" className="px-3 py-2 font-semibold">Latest</th>
                  <th scope="col" className="px-3 py-2 font-semibold">Target</th>
                  <th scope="col" className="px-3 py-2 font-semibold">Towards target</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.objective_id} className="border-t border-[#eaf0ee] align-top">
                    <td className="max-w-md px-3 py-2.5">
                      <p className="text-xs text-[#4a6660]">
                        {r.facility_name} · {r.lga_name} ·{' '}
                        <Link to={`/plans/${encodeURIComponent(r.reference_no)}/results`} className="font-semibold text-[#087f73] underline">{r.reference_no}</Link>
                      </p>
                      <p className="text-[#17322d]">{r.statement}</p>
                    </td>
                    <td className="px-3 py-2.5">
                      {r.baseline != null
                        ? <Figure value={r.baseline} unit={r.unit} status={r.baseline_status} />
                        : <span className="text-xs text-[#8a4b08]">Not recorded</span>}
                    </td>
                    <td className="px-3 py-2.5">
                      {r.latest_value != null ? (
                        <>
                          <Figure value={r.latest_value} unit={r.unit} status={r.latest_status} />
                          <span className="block text-xs text-[#4a6660]">
                            {r.latest_kind === 'monthly' ? monthName(r.latest_period_end.slice(0, 7)) : KIND_LABEL[r.latest_kind]}
                          </span>
                        </>
                      ) : <span className="text-xs text-[#4a6660]">No result yet</span>}
                    </td>
                    <td className="px-3 py-2.5 font-semibold text-[#123f3a]">{valueText(r.target, r.unit)}</td>
                    <td className="px-3 py-2.5"><Meter value={r.towards_target} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <p className="py-8 text-center text-sm text-[#4a6660]">No approved plans with objectives in this area yet.</p>
        )}
      </div>
    </section>
  );
}

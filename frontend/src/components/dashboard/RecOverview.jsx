import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';

// Recommendations on the dashboard for National and State Administrators and
// the Super Administrator (requirements section 15): how many are still open,
// overdue and addressed, how many "start a CQI project" requests led to a
// plan, a row per state or LGA, and the oldest still open.

const day = (value) =>
  value ? new Date(`${String(value).slice(0, 10)}T00:00:00`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }) : '';

function ago(value) {
  const days = Math.max(0, Math.floor((Date.now() - new Date(value).getTime()) / 86400000));
  return days === 0 ? 'today' : days === 1 ? 'yesterday' : `${days} days ago`;
}

function Tile({ label, value, note, warn = false }) {
  return (
    <div className="rounded-xl border border-[#e3ece9] bg-[#fbfdfc] p-3">
      <p className="text-sm text-[#4d6660]">{label}</p>
      <p className={`mt-1 text-2xl font-bold ${warn && value ? 'text-[#8f2b1c]' : 'text-[#123f3a]'}`}>{value ?? '–'}</p>
      {note && <p className="mt-0.5 text-xs text-[#4a6660]">{note}</p>}
    </div>
  );
}

export default function RecOverview({ request, stateId, lgaId }) {
  const query = new URLSearchParams();
  if (stateId) query.set('state_id', stateId);
  if (lgaId) query.set('lga_id', lgaId);
  const qs = query.toString();
  const [data, setData] = useState(null);
  const [error, setError] = useState('');

  useEffect(() => {
    let active = true;
    request(`/recommendations/overview${qs ? `?${qs}` : ''}`)
      .then((result) => { if (active) { setData(result); setError(''); } })
      .catch((err) => { if (active) setError(err.message); });
    return () => { active = false; };
  }, [request, qs]);

  if (error) return <p role="alert" className="rounded-lg bg-red-50 p-3 text-sm text-red-700">{error}</p>;
  if (!data) return null;
  const t = data.totals;
  const stillOpen = t.open + t.acknowledged;
  const total = stillOpen + t.addressed;
  const levelName = data.by_area.some((r) => r.level === 'lga') ? 'LGA' : 'State';

  // Nothing made yet: one line instead of a whole empty section.
  if (total === 0) {
    return (
      <section aria-label="Recommendations" className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[#cddcd7] bg-white px-5 py-3 shadow-sm">
        <p className="text-sm text-[#4a6660]">
          <span className="font-semibold text-[#123f3a]">Recommendations:</span> none made in this area yet.
        </p>
        <Link to="/recommendations?view=all" className="text-sm font-semibold text-[#087f73] underline">Open Recommendations</Link>
      </section>
    );
  }

  return (
    <section aria-labelledby="rec-overview-title" className="rounded-2xl border border-[#cddcd7] bg-white p-5 shadow-sm">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h3 id="rec-overview-title" className="font-semibold text-[#123f3a]">Recommendations</h3>
          <p className="mt-0.5 text-sm text-[#4a6660]">Made to states, LGAs, facilities and plans in this area, and whether they were acted on.</p>
        </div>
        <Link to="/recommendations?view=all" className="text-sm font-semibold text-[#087f73] underline">Open Recommendations</Link>
      </div>

      {(
        <>
          <div className="mt-4 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
            <Tile label="Still open" value={stillOpen} note={`${t.open} waiting for a reply, ${t.acknowledged} acknowledged`} />
            <Tile label="Overdue" value={t.overdue} note="Past the reply-by date and not addressed" warn />
            <Tile label="Addressed" value={t.addressed}
              note={t.days_to_address != null ? (t.days_to_address < 1 ? 'Addressed within a day on average' : `${t.days_to_address} days on average to address`) : 'None addressed yet'} />
            <Tile label="CQI projects started" value={t.project_requests ? `${t.projects_started} of ${t.project_requests}` : '–'}
              note="Requests to start a CQI project that led to a plan" />
          </div>

          <div className="mt-4 grid gap-5 lg:grid-cols-2">
            <div className="overflow-x-auto">
              <table className="w-full min-w-[420px] border-collapse text-sm">
                <caption className="pb-2 text-left text-sm font-semibold text-[#2e4a44]">By {levelName}</caption>
                <thead>
                  <tr className="bg-[#f4f8f7] text-left text-xs text-[#4d6660]">
                    <th scope="col" className="px-3 py-2 font-semibold">{levelName}</th>
                    <th scope="col" className="px-3 py-2 text-right font-semibold">Waiting</th>
                    <th scope="col" className="px-3 py-2 text-right font-semibold">Acknowledged</th>
                    <th scope="col" className="px-3 py-2 text-right font-semibold">Addressed</th>
                    <th scope="col" className="px-3 py-2 text-right font-semibold">Overdue</th>
                  </tr>
                </thead>
                <tbody>
                  {data.by_area.map((row) => (
                    <tr key={row.id || 'state'} className="border-t border-[#eaf0ee]">
                      <th scope="row" className="px-3 py-2 text-left font-semibold text-[#17322d]">{row.name}</th>
                      <td className="px-3 py-2 text-right">{row.open}</td>
                      <td className="px-3 py-2 text-right">{row.acknowledged}</td>
                      <td className="px-3 py-2 text-right">{row.addressed}</td>
                      <td className={`px-3 py-2 text-right ${row.overdue ? 'font-semibold text-[#8f2b1c]' : ''}`}>{row.overdue}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div>
              <p className="pb-2 text-sm font-semibold text-[#2e4a44]">Oldest still open</p>
              {data.oldest_open.length ? (
                <ul className="divide-y divide-[#eaf0ee] text-sm">
                  {data.oldest_open.map((r) => (
                    <li key={r.id} className="py-2">
                      <Link to={`/recommendations?open=${r.id}`} className="font-semibold text-[#087f73] underline">{r.title}</Link>
                      <p className="text-xs text-[#4a6660]">
                        For {r.target_label} · from {r.author_name} · {ago(r.created_at)}
                        {r.due_date && r.due_date < new Date().toISOString().slice(0, 10) && (
                          <span className="font-semibold text-[#8f2b1c]"> · overdue since {day(r.due_date)}</span>
                        )}
                      </p>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="text-sm text-[#064b3e]">Nothing is still open.</p>
              )}
            </div>
          </div>
        </>
      )}
    </section>
  );
}

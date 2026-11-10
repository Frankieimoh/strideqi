import { Link } from 'react-router-dom';
import { DECISIONS, STEP_LABEL, countText, cyclesByAction, shortDate } from '../../lib/pdsa.js';

// "Changes being tested" on the Progress tab: one row per activity that has
// a PDSA log. Progress percentages below it work as before.

function nowAt(last) {
  if (last.status === 'completed') return `Cycle ${last.cycle_no} finished`;
  const until = last.status === 'do' && last.ended_on ? ` (until ${shortDate(last.ended_on)})` : '';
  return `Cycle ${last.cycle_no} · ${STEP_LABEL[last.status]}${until}`;
}

export default function PdsaSummary({ actions, cycles, actionsPath }) {
  const byAction = cyclesByAction(cycles);
  const rows = actions
    .filter((a) => byAction.has(String(a.id)))
    .map((a) => {
      const list = byAction.get(String(a.id));
      const last = list[list.length - 1];
      const counted = [...list].reverse().find((c) => countText(c));
      const decided = [...list].reverse().find((c) => c.status === 'completed' && c.decision);
      return { action: a, list, last, counted, decided };
    });

  if (!rows.length) return null;

  return (
    <section aria-labelledby="pdsa-summary-title" className="space-y-2">
      <div>
        <h4 id="pdsa-summary-title" className="font-semibold text-[#17322d]">Changes being tested</h4>
        <p className="text-sm text-[#65857e]">
          Activities with a PDSA log, and where each test stands. Open the <Link to={actionsPath} className="font-semibold text-[#087f73] underline">Action Plans tab</Link> to see every cycle.
        </p>
      </div>
      <div className="overflow-x-auto rounded-xl border border-[#dde7e4] bg-white">
        <table className="w-full min-w-[720px] border-collapse text-sm">
          <thead>
            <tr className="bg-[#f4f8f7] text-left text-xs text-[#4d6660]">
              <th scope="col" className="px-3.5 py-2.5 font-semibold">Change idea</th>
              <th scope="col" className="px-3.5 py-2.5 font-semibold">Cycles</th>
              <th scope="col" className="px-3.5 py-2.5 font-semibold">Now at</th>
              <th scope="col" className="px-3.5 py-2.5 font-semibold">Latest result</th>
              <th scope="col" className="px-3.5 py-2.5 font-semibold">Last decision</th>
            </tr>
          </thead>
          <tbody>
            {rows.map(({ action, list, last, counted, decided }) => (
              <tr key={action.id} className="border-t border-[#eaf0ee] align-top">
                <td className="px-3.5 py-3">
                  <span className="block font-mono text-xs text-[#65857e]">{action.reference_no}</span>
                  <span className="font-semibold text-[#17322d]">{action.title}</span>
                </td>
                <td className="px-3.5 py-3">{list.length}</td>
                <td className="px-3.5 py-3">{nowAt(last)}</td>
                <td className="px-3.5 py-3">
                  {counted ? `${countText(counted)} in cycle ${counted.cycle_no}` : <span className="text-[#65857e]">Not studied yet</span>}
                </td>
                <td className="px-3.5 py-3">
                  {decided ? (
                    <span className={`rounded-full px-2.5 py-0.5 text-xs font-bold ${DECISIONS[decided.decision].style}`}>
                      {DECISIONS[decided.decision].label} (cycle {decided.cycle_no})
                    </span>
                  ) : <span className="text-[#65857e]">None yet</span>}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}

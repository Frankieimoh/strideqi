import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import RunChart from './RunChart.jsx';
import PlanPhotos from './PlanPhotos.jsx';
import { MeetingCard } from '../meetings/MeetingsPanel.jsx';

// The evidence on a plan's Overview (board 16): a run chart for each
// objective with results, the before and after photos where the plan has
// them, and the CQI meetings that discussed the plan.
export default function PlanEvidence({ api, plan, resultsPath, onChanged }) {
  const [objectives, setObjectives] = useState([]);
  const [meetings, setMeetings] = useState([]);

  useEffect(() => {
    let active = true;
    api(`/cqi/plans/${plan.id}/results`)
      .then((body) => { if (active) setObjectives(body?.objectives || []); })
      .catch(() => { if (active) setObjectives([]); });
    api(`/meetings/plan/${plan.id}`)
      .then((rows) => { if (active) setMeetings(Array.isArray(rows) ? rows : []); })
      .catch(() => { if (active) setMeetings([]); });
    return () => { active = false; };
  }, [api, plan.id]);

  const charted = objectives.filter((o) => (o.results || []).length >= 2);

  return (
    <div className="space-y-5">
      <PlanPhotos api={api} plan={plan} where="overview" onChanged={onChanged} />
      {charted.length > 0 && (
        <section aria-labelledby="overview-runcharts" className="space-y-3 rounded-xl border border-[#cddcd7] bg-white p-5">
          <div className="flex flex-wrap items-end justify-between gap-2">
            <h3 id="overview-runcharts" className="font-semibold text-[#17322d]">Run charts</h3>
            <Link to={resultsPath} className="text-sm font-semibold text-[#087f73] hover:underline">All results</Link>
          </div>
          {charted.map((o) => (
            <div key={o.id}>
              <p className="mb-1 text-sm font-semibold text-[#2e4a44]">Objective {objectives.indexOf(o) + 1}: {o.statement}</p>
              <RunChart objective={o} compact />
            </div>
          ))}
        </section>
      )}
      {meetings.length > 0 && (
        <section aria-labelledby="overview-meetings" className="space-y-3">
          <h3 id="overview-meetings" className="font-semibold text-[#17322d]">CQI meetings that discussed this plan</h3>
          {meetings.map((m) => <MeetingCard key={m.id} api={api} meeting={m} canEdit={false} highlightPlanId={plan.id} />)}
        </section>
      )}
    </div>
  );
}

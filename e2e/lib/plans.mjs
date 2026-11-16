// Builds test plans through the API, the same way the screens do: the Focal
// Person writes the plan, and the LGA, State and GON reviewers approve it.
import { apiAs } from './session.mjs';
import { PEOPLE, PLACES } from './people.mjs';

let count = 0;

/** A complete draft plan at St Luke's: one priority cause, one objective with its baseline, two activities. */
export async function createDraftPlan({ title } = {}) {
  count += 1;
  const focal = await apiAs('focal');
  const plan = await focal.ok('POST', '/cqi/plans', {
    facility_id: PLACES.stLukes.id,
    title: title || `Improve viral load sample collection (test ${count} ${Date.now()})`,
    description: 'In the July to September 2026 quarter, only 124 of 200 ART clients due for a viral load test (62%) had a sample collected.',
    gap_source: 'dqa'
  });
  const { cause } = await focal.ok('POST', `/cqi/plans/${plan.id}/root-causes`, {
    category: 'processes', statement: 'No one checks who is due for viral load before the clinic day', is_priority: true
  });
  const year = new Date().getFullYear();
  const { objective } = await focal.ok('POST', `/cqi/plans/${plan.id}/objectives`, {
    statement: `Increase viral load sample collection among eligible ART clients from 62% to 90% by 31 December ${year + 1}.`,
    target: 90,
    unit: 'Percent',
    target_date: `${year + 1}-12-31`,
    feasibility_evidence: 'The facility reached 85% last year with daily due lists.',
    relevance_rationale: 'Clients without a viral load result cannot be confirmed as suppressed.',
    baseline_record: {
      period_start: `${year - 1}-07-01`, period_end: `${year - 1}-09-30`,
      numerator: 124, denominator: 200, source_note: 'VL register'
    }
  });
  const due = `${year + 1}-06-30`;
  const teamTask = (await focal.ok('POST', `/cqi/plans/${plan.id}/actions`, {
    title: 'Print a list of clients due for viral load each morning', objective_id: objective.id,
    assigned_to: PEOPLE.team.id, due_date: due, expected_output: 'Daily due list filed', frequency: 'daily',
    root_cause_ids: [cause.id]
  })).action;
  const focalTask = (await focal.ok('POST', `/cqi/plans/${plan.id}/actions`, {
    title: 'Train one nurse to take blood samples on Tuesdays', objective_id: objective.id,
    assigned_to: PEOPLE.focal.id, due_date: due, expected_output: 'Training attendance sheet', frequency: 'once',
    root_cause_ids: [cause.id]
  })).action;
  return { id: plan.id, ref: plan.reference_no, objectiveId: objective.id, teamTask, focalTask, focal };
}

/** The same plan, submitted and approved at all three stages. */
export async function createApprovedPlan(options) {
  const plan = await createDraftPlan(options);
  await plan.focal.ok('POST', `/cqi/plans/${plan.id}/submit`);
  for (const who of ['lga', 'coordinator', 'gon']) {
    const reviewer = await apiAs(who);
    await reviewer.ok('POST', `/cqi/plans/${plan.id}/decision`, { action: 'approve' });
  }
  return plan;
}

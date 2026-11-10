import { useCallback, useEffect, useState } from 'react';

// PDSA cycles (requirements section 10.3). The wording here is shared by the
// Action Plans tab, where cycles are written, and the Progress tab summary.

export const STEP_ORDER = ['plan', 'do', 'study', 'act', 'completed'];
export const STEP_LABEL = { plan: 'Plan', do: 'Do', study: 'Study', act: 'Act', completed: 'Finished' };

export const DECISIONS = {
  adopt: {
    label: 'Adopt',
    text: 'It worked. Make it the normal way of working.',
    style: 'bg-[#e6f4f0] text-[#064b3e]'
  },
  adapt: {
    label: 'Adapt',
    text: 'Promising. Change something and test again.',
    style: 'bg-[#fff1d6] text-[#8a4b08]'
  },
  abandon: {
    label: 'Abandon',
    text: 'It did not help. Stop, and record why.',
    style: 'bg-[#fde8e4] text-[#8f2b1c]'
  }
};

export const EXPECTATIONS = [
  ['better', 'Better than expected'],
  ['as', 'About as expected'],
  ['worse', 'Worse than expected']
];
export const EXPECTATION_LABEL = Object.fromEntries(EXPECTATIONS);

export const percent = (num, den) =>
  num == null || !den ? null : Math.round((Number(num) / Number(den)) * 100);

/** "41 of 47 (87%)", or null when no count was recorded. */
export function countText(cycle) {
  if (cycle?.result_numerator == null || cycle?.result_denominator == null) return null;
  return `${cycle.result_numerator} of ${cycle.result_denominator} (${percent(cycle.result_numerator, cycle.result_denominator)}%)`;
}

export const shortDate = (value) =>
  value
    ? new Date(`${String(value).slice(0, 10)}T00:00:00`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })
    : null;

export function cycleDates(cycle) {
  const from = shortDate(cycle.started_on);
  const to = shortDate(cycle.ended_on);
  if (from && to) return `${from} to ${to}`;
  if (from) return `from ${from}`;
  if (to) return `until ${to}`;
  return null;
}

/** Cycles grouped by activity id, oldest first. */
export function cyclesByAction(cycles) {
  const map = new Map();
  for (const cycle of cycles) {
    const key = String(cycle.action_plan_id);
    if (!map.has(key)) map.set(key, []);
    map.get(key).push(cycle);
  }
  for (const list of map.values()) list.sort((a, b) => a.cycle_no - b.cycle_no);
  return map;
}

/**
 * Loads every PDSA cycle on a plan and the activities this user may write
 * cycles on. Nothing is loaded for a plan that was never approved.
 */
export function usePlanPdsa(api, planId, enabled) {
  const [data, setData] = useState({ planId: null, cycles: [], writable: [] });
  const [error, setError] = useState('');
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    if (!planId || !enabled) return undefined;
    let active = true;
    api(`/cqi/plans/${planId}/pdsa`)
      .then((result) => {
        if (!active) return;
        setData({
          planId,
          cycles: result?.cycles || [],
          writable: (result?.writable_action_ids || []).map(String)
        });
        setError('');
      })
      .catch((err) => {
        if (active) setError(err.message || 'Could not load the PDSA cycles.');
      });
    return () => { active = false; };
  }, [api, planId, enabled, reloadKey]);

  const reload = useCallback(() => setReloadKey((key) => key + 1), []);
  const current = enabled && data.planId === planId ? data : { cycles: [], writable: [] };
  return { cycles: current.cycles, writable: current.writable, error: enabled ? error : '', reload };
}

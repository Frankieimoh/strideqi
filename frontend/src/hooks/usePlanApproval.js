import { useCallback, useEffect, useState } from 'react';

/**
 * Loads the approval picture for one plan: stage, history, what changed since the
 * last version, and the submit checklist. Data is stored with its plan id, so a
 * stale response for another plan is never shown.
 */
export function usePlanApproval(api, planId) {
  const [state, setState] = useState({ planId: null, data: null, error: '' });
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    if (!planId) return undefined;
    let active = true;
    api(`/cqi/plans/${planId}/approval`)
      .then((data) => { if (active) setState({ planId, data, error: '' }); })
      .catch((err) => { if (active) setState({ planId, data: null, error: err.message }); });
    return () => { active = false; };
  }, [api, planId, reloadKey]);

  const current = state.planId === planId ? state : { data: null, error: '' };
  return {
    approval: current.data,
    approvalError: current.error,
    approvalLoading: Boolean(planId) && state.planId !== planId,
    reloadApproval: useCallback(() => setReloadKey((key) => key + 1), [])
  };
}

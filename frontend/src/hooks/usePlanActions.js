import { useCallback, useEffect, useState } from 'react';

// Shared empty list, so "nothing loaded" is the same array on every render
// and never retriggers effects that depend on it.
const NONE = Object.freeze([]);

const asList = (data) => (Array.isArray(data) ? data : NONE);

/**
 * Loads a plan's activities and eligible assignees.
 *
 * Loaded data is stored together with the plan it belongs to. When the
 * selected plan changes, the old data is simply not shown (and loading is
 * reported) until the new plan's data arrives, so nothing has to be cleared
 * inside an effect.
 *
 * @param {Function} api - from useApi()
 * @param {string|null} planId
 */
export function usePlanActions(api, planId) {
  const [loaded, setLoaded] = useState({
    planId: null,
    actions: NONE,
    actionsError: '',
    assignees: NONE,
    assigneesError: ''
  });

  useEffect(() => {
    if (!planId) return undefined;

    let active = true;

    Promise.allSettled([
      api(`/cqi/plans/${planId}/actions`),
      api(`/cqi/plans/${planId}/assignees`)
    ]).then(([actions, assignees]) => {
      if (!active) return;

      setLoaded({
        planId,
        actions: actions.status === 'fulfilled' ? asList(actions.value) : NONE,
        actionsError: actions.status === 'rejected' ? actions.reason.message : '',
        assignees: assignees.status === 'fulfilled' ? asList(assignees.value) : NONE,
        assigneesError: assignees.status === 'rejected' ? assignees.reason.message : ''
      });
    });

    return () => {
      active = false;
    };
  }, [api, planId]);

  // Reload activities after an add, edit or progress change.
  const refreshActions = useCallback(async () => {
    if (!planId) return;

    const data = await api(`/cqi/plans/${planId}/actions`);

    setLoaded((previous) =>
      previous.planId === planId
        ? { ...previous, actions: asList(data), actionsError: '' }
        : previous
    );
  }, [api, planId]);

  const current = Boolean(planId) && loaded.planId === planId;

  return {
    actions: current ? loaded.actions : NONE,
    actionsLoadError: current ? loaded.actionsError : '',
    actionsLoading: Boolean(planId) && !current,
    assignees: current ? loaded.assignees : NONE,
    assigneesError: current ? loaded.assigneesError : '',
    refreshActions
  };
}

/**
 * Loads every progress update for a plan's activities, for the focal
 * person's validation queue. Reloads whenever the activity list changes.
 *
 * @param {Function} api - from useApi()
 * @param {Array} actions - from usePlanActions()
 * @param {boolean} enabled - only load when the queue is on screen
 */
export function useValidationQueue(api, actions, enabled) {
  const [loaded, setLoaded] = useState({ source: null, items: NONE, error: '' });

  useEffect(() => {
    if (!enabled) return undefined;

    let active = true;

    Promise.all(
      actions.map(async (action) => {
        const updates = await api(`/cqi/actions/${action.id}/updates`);

        if (!Array.isArray(updates)) {
          throw new Error('Invalid progress history response.');
        }

        return updates.map((update) => ({
          ...update,
          action_id: action.id,
          action_reference_no: action.reference_no,
          action_title: action.title
        }));
      })
    ).then(
      (histories) => {
        if (active) setLoaded({ source: actions, items: histories.flat(), error: '' });
      },
      (err) => {
        if (active) setLoaded({ source: actions, items: NONE, error: err.message });
      }
    );

    return () => {
      active = false;
    };
  }, [api, actions, enabled]);

  const current = enabled && loaded.source === actions;

  return {
    validationQueue: current ? loaded.items : NONE,
    validationQueueLoading: enabled && !current,
    validationQueueError: current ? loaded.error : ''
  };
}

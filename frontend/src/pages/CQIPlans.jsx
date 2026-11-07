import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { useApi } from '../lib/api.js';
import { usePlanActions } from '../hooks/usePlanActions.js';
import { usePlanApproval } from '../hooks/usePlanApproval.js';
import PlanHeader from '../components/plan/PlanHeader.jsx';
import PlanOverview from '../components/plan/PlanOverview.jsx';
import PlanReview from '../components/plan/PlanReview.jsx';
import ObjectivesTab from '../components/plan/ObjectivesTab.jsx';
import ProgressTab from '../components/plan/ProgressTab.jsx';
import ActionsTab from '../components/plan/ActionsTab.jsx';



// The plan workspace at /plans/:reference/:tab, where tab is one of PLAN_TABS.
// New plans are created on the NewPlan page.
export default function CQIPlans({
  token,
  roles = [],
  currentUserId,
  onSessionExpired,
  openReference,
  tab = 'overview'
}) {
  const canEditPlan = (plan) => {
    if (!plan || !['draft', 'revision_required'].includes(plan.approval_status)) {
      return false;
    }

    return roles.some((assignment) => {
      const roleCode = assignment.roleCode ?? assignment.code ?? assignment.role_code;
      const scopeType = assignment.scopeType ?? assignment.scope_type;
      const facilityId = assignment.facilityId ?? assignment.facility_id;

      return roleCode === 'facility_focal'
        && scopeType === 'facility'
        && String(facilityId) === String(plan.facility_id);
    });
  };


  const hasFacilityRole = (roleCode, facilityId) =>
    roles.some((assignment) => {
      const code = assignment.roleCode ?? assignment.code ?? assignment.role_code;
      const scope = assignment.scopeType ?? assignment.scope_type;
      const assignedFacility = assignment.facilityId ?? assignment.facility_id;

      return code === roleCode
        && scope === 'facility'
        && String(assignedFacility) === String(facilityId);
    });

  const [selectedPlan, setSelectedPlan] = useState(null);

  const [savedObjectives, setSavedObjectives] = useState([]);
  const [objectivesLoading, setObjectivesLoading] = useState(false);
  const [objectivesReload, setObjectivesReload] = useState(0);
  const [aiEnabled, setAiEnabled] = useState(false);
  const [objectivesError, setObjectivesError] = useState('');


  const [message, setMessage] = useState('');

  const [error, setError] = useState('');


  const api = useApi(token, onSessionExpired);

  const {
    actions,
    actionsLoadError,
    actionsLoading,
    assignees,
    assigneesError,
    refreshActions
  } = usePlanActions(api, selectedPlan?.id ?? null);

  const { approval, approvalError, reloadApproval } = usePlanApproval(api, selectedPlan?.id ?? null);
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState('');

  // Reloads the plan's row (status, counts, progress) after a change.
  async function refreshSelectedPlan() {
    const data = await api('/cqi/plans');
    const fresh = data.find((plan) => plan.id === selectedPlan?.id);
    if (fresh) setSelectedPlan(fresh);
    reloadApproval();
  }

  async function saveDescription(description) {
    await api(`/cqi/plans/${selectedPlan.id}`, {
      method: 'PUT',
      body: JSON.stringify({ title: selectedPlan.title, description })
    });
    await refreshSelectedPlan();
  }

  async function submitPlan() {
    setSubmitting(true);
    setSubmitError('');
    setMessage('');
    try {
      const result = await api(`/cqi/plans/${selectedPlan.id}/submit`, { method: 'POST', body: JSON.stringify({}) });
      setMessage(result.message);
      await refreshSelectedPlan();
    } catch (err) {
      setSubmitError(err.message);
      reloadApproval();
    } finally {
      setSubmitting(false);
    }
  }

  async function decide(action, comments) {
    const result = await api(`/cqi/plans/${selectedPlan.id}/decision`, {
      method: 'POST',
      body: JSON.stringify({ action, comments })
    });
    setMessage({
      approve: result.approval_status === 'approved' ? 'Plan approved. The team can now report progress.' : 'Approved and sent to the next reviewer.',
      request_revision: 'Returned to the Focal Person for revision.',
      reject: 'Plan rejected.'
    }[action]);
    await refreshSelectedPlan();
  }

  const planBase = selectedPlan ? `/plans/${encodeURIComponent(selectedPlan.reference_no)}` : '/plans';
  const commentCount = (approval?.timeline || []).filter((event) => event.comments).length;
  const planTabs = [
    { path: `${planBase}/overview`, label: 'Overview' },
    { path: `${planBase}/objectives`, label: 'SMART Objectives', count: savedObjectives.length },
    { path: `${planBase}/actions`, label: 'Action Plans', count: actions.length },
    { path: `${planBase}/progress`, label: 'Progress' },
    { path: `${planBase}/review`, label: 'Review & Approval', count: commentCount || null }
  ];


  useEffect(() => {
    if (!selectedPlan?.id) return;
    let active = true;
    api(`/cqi/plans/${selectedPlan.id}/objectives`)
      .then((data) => { if (active) setSavedObjectives(Array.isArray(data) ? data : []); })
      .catch((err) => { if (active) setObjectivesError(err.message); })
      .finally(() => { if (active) setObjectivesLoading(false); });
    return () => { active = false; };
  }, [selectedPlan?.id, api, objectivesReload]);

  useEffect(() => {
    let active = true;
    api('/cqi/smart-ai/status')
      .then((data) => { if (active) setAiEnabled(Boolean(data?.enabled)); })
      .catch(() => { if (active) setAiEnabled(false); });
    return () => { active = false; };
  }, [api]);

  // After an objective is added or edited: reload the list (order can change
  // with the target date) and the submit checklist.
  function objectiveSaved() {
    setObjectivesReload((key) => key + 1);
    reloadApproval();
  }


  useEffect(() => {

  let active = true;



  async function load() {

    try {

      const planData = await api('/cqi/plans');

      if (!active) return;

      if (openReference) {
        const match = planData.find((plan) => plan.reference_no === openReference);

        if (match) {
          setObjectivesLoading(true);
          setSelectedPlan(match);
        } else {
          setError(`CQI plan ${openReference} was not found, or you do not have access to it.`);
        }
      }



    } catch (err) {

      if (active) {

        setError(err.message);

      }

    }

  }



  load();



  return () => {

    active = false;

  };

}, [api, openReference]);


  return (

    <div className="space-y-6">

      <div className="space-y-2">

        <Link to="/plans" className="text-sm font-semibold text-[#087f73] hover:underline">
          ← All CQI plans
        </Link>

        {selectedPlan ? (
          <PlanHeader plan={selectedPlan} approval={approval} tabs={planTabs} />
        ) : (
          <h2 className="text-2xl font-bold">
            CQI Plan
          </h2>
        )}

      </div>

      {error && (

        <div role="alert" className="rounded-lg bg-red-50 p-4 text-red-700">

          {error}

        </div>

      )}

      {message && (

        <div role="status" className="rounded-lg bg-[#e6f4f0] p-4 text-[#064b3e]">

          {message}

        </div>

      )}

      {selectedPlan && approvalError && (
        <div role="alert" className="rounded-lg bg-red-50 p-4 text-red-700">{approvalError}</div>
      )}

      {selectedPlan && tab === 'overview' && (
        <PlanOverview
          plan={selectedPlan}
          approval={approval}
          objectivesCount={savedObjectives.length}
          actions={actions}
          canEdit={canEditPlan(selectedPlan)}
          canSubmit={canEditPlan(selectedPlan)}
          reviewPath={`${planBase}/review`}
          onSaveDescription={saveDescription}
          onSubmit={submitPlan}
          submitting={submitting}
          submitError={submitError}
        />
      )}

      {selectedPlan && tab === 'review' && (
        <PlanReview plan={selectedPlan} approval={approval} onDecide={decide} />
      )}


      {selectedPlan && tab === 'objectives' && (
        <ObjectivesTab
          api={api}
          plan={selectedPlan}
          objectives={savedObjectives}
          loading={objectivesLoading}
          error={objectivesError}
          actions={actions}
          canEdit={canEditPlan(selectedPlan)}
          aiEnabled={aiEnabled}
          actionsPath={`${planBase}/actions`}
          onSaved={objectiveSaved}
        />
      )}

      {selectedPlan && tab === 'progress' && (
        <ProgressTab
          api={api}
          plan={selectedPlan}
          actions={actions}
          loading={actionsLoading}
          error={actionsLoadError}
          objectives={savedObjectives}
          currentUserId={currentUserId}
          isFocal={hasFacilityRole('facility_focal', selectedPlan.facility_id)}
          isTeamMember={hasFacilityRole('facility_team_member', selectedPlan.facility_id)}
          actionsPath={`${planBase}/actions`}
          onChanged={() => { refreshActions(); refreshSelectedPlan(); }}
        />
      )}

      {selectedPlan && tab === 'actions' && (
        <ActionsTab
          api={api}
          plan={selectedPlan}
          actions={actions}
          loading={actionsLoading}
          error={actionsLoadError}
          objectives={savedObjectives}
          assignees={assignees}
          assigneesError={assigneesError}
          canEdit={canEditPlan(selectedPlan)}
          objectivesPath={`${planBase}/objectives`}
          onChanged={() => { refreshActions(); reloadApproval(); }}
        />
      )}

    </div>

  );

}

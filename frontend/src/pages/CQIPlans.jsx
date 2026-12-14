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
import ResultsTab from '../components/plan/ResultsTab.jsx';
import CompletionPanel from '../components/plan/CompletionPanel.jsx';
import PlanRecommendations from '../components/plan/PlanRecommendations.jsx';
import PrintPlanButton from '../components/plan/PrintPlanButton.jsx';
import PlanEvidence from '../components/plan/PlanEvidence.jsx';
import ActionsTab from '../components/plan/ActionsTab.jsx';
import { usePlanPdsa } from '../lib/pdsa.js';
import RootCausesTab from '../components/plan/RootCausesTab.jsx';
import { BookOpen } from 'lucide-react';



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

  const [causes, setCauses] = useState([]);
  const [causesLoading, setCausesLoading] = useState(false);
  const [causesError, setCausesError] = useState('');
  const [causesReload, setCausesReload] = useState(0);
  // Recommendations about this plan, shown on its Overview tab.
  const [recs, setRecs] = useState({ planId: null, data: null });
  const [recsReload, setRecsReload] = useState(0);
  const [examplePath, setExamplePath] = useState(null);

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
  // PDSA cycles exist only on approved plans (and the worked example).
  const pdsaEnabled = selectedPlan?.approval_status === 'approved';
  const pdsa = usePlanPdsa(api, selectedPlan?.id ?? null, pdsaEnabled);
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState('');

  // Reloads the plan's row (status, counts, progress) after a change.
  async function refreshSelectedPlan() {
    if (!selectedPlan) return;
    const data = await api(`/cqi/plans?reference=${encodeURIComponent(selectedPlan.reference_no)}`);
    const fresh = data.find((plan) => plan.id === selectedPlan.id);
    if (fresh) setSelectedPlan(fresh);
    reloadApproval();
  }

  async function saveDescription(description) {
    await api(`/cqi/plans/${selectedPlan.id}`, {
      method: 'PUT',
      body: JSON.stringify({ title: selectedPlan.title, description })
    });
    await refreshSelectedPlan();
    // The "repeats the problem" hints depend on the problem statement.
    setCausesReload((key) => key + 1);
  }

  async function saveGapSource(gapSource, note) {
    await api(`/cqi/plans/${selectedPlan.id}`, {
      method: 'PUT',
      body: JSON.stringify({
        title: selectedPlan.title,
        description: selectedPlan.description,
        gap_source: gapSource || null,
        gap_source_note: note || null
      })
    });
    await refreshSelectedPlan();
  }

  function causesChanged() {
    setCausesReload((key) => key + 1);
    refreshActions();
    reloadApproval();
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

  async function decide(action, comments, rootCauseId) {
    const result = await api(`/cqi/plans/${selectedPlan.id}/decision`, {
      method: 'POST',
      body: JSON.stringify({ action, comments, root_cause_id: rootCauseId || null })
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
  const priorityCauses = causes.filter((cause) => cause.is_priority).length;
  const lastReturn = selectedPlan?.approval_status === 'revision_required'
    ? [...(approval?.timeline || [])].reverse().find((event) => event.type === 'request_revision')
    : null;
  const planRecs = recs.planId === selectedPlan?.id ? recs.data : null;
  const waitingRecs = (planRecs?.recommendations || []).filter((r) => r.can_acknowledge).length;
  // Board 15 (14 December 2026): until a plan is approved, Progress is hidden,
  // and Results until it is submitted (nothing can be done there yet); the three working
  // tabs are numbered in the order to fill them.
  const planApproved = selectedPlan?.approval_status === 'approved';
  const step = (n, label) => (planApproved ? label : `${n} ${label}`);
  // The people writing a draft enter the baseline with each objective, so they
  // see Results once the plan is submitted. Others (M&E checking a baseline) always see it.
  const showResults = Boolean(selectedPlan)
    && (!['draft', 'revision_required'].includes(selectedPlan.approval_status) || !canEditPlan(selectedPlan));
  const planTabs = [
    { path: `${planBase}/overview`, label: 'Overview', count: waitingRecs || null, alert: waitingRecs > 0, countLabel: 'waiting for your reply' },
    { path: `${planBase}/causes`, label: step(1, 'Root Causes'), count: causes.length ? `${priorityCauses} priority` : null },
    { path: `${planBase}/objectives`, label: step(2, 'SMART Objectives'), count: savedObjectives.length },
    { path: `${planBase}/actions`, label: step(3, 'Action Plans'), count: actions.length },
    ...(planApproved ? [{ path: `${planBase}/progress`, label: 'Progress' }] : []),
    ...(showResults ? [{ path: `${planBase}/results`, label: 'Results' }] : []),
    { path: `${planBase}/review`, label: 'Review & Approval', count: commentCount || null }
  ];
  // The Next button under each working tab of a plan being written.
  const nextStep = {
    causes: { to: `${planBase}/objectives`, text: 'Next: SMART Objectives' },
    objectives: { to: `${planBase}/actions`, text: 'Next: Action Plans' },
    actions: { to: `${planBase}/overview`, text: 'Back to Overview to submit' }
  }[tab];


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
    if (!selectedPlan?.id) return;
    let active = true;
    api(`/recommendations/plan/${selectedPlan.id}`)
      .then((data) => { if (active) setRecs({ planId: selectedPlan.id, data }); })
      .catch(() => { if (active) setRecs({ planId: selectedPlan.id, data: null }); });
    return () => { active = false; };
  }, [selectedPlan?.id, api, recsReload]);

  useEffect(() => {
    if (!selectedPlan?.id) return;
    let active = true;
    api(`/cqi/plans/${selectedPlan.id}/root-causes`)
      .then((data) => { if (active) { setCauses(Array.isArray(data) ? data : []); setCausesError(''); } })
      .catch((err) => { if (active) setCausesError(err.message); })
      .finally(() => { if (active) setCausesLoading(false); });
    return () => { active = false; };
  }, [selectedPlan?.id, api, causesReload]);

  useEffect(() => {
    let active = true;
    api('/cqi/example-plan')
      .then((data) => { if (active && data?.reference_no) setExamplePath(`/plans/${encodeURIComponent(data.reference_no)}/overview`); })
      .catch(() => { if (active) setExamplePath(null); });
    return () => { active = false; };
  }, [api]);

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

      if (!openReference) return;

      const planData = await api(`/cqi/plans?reference=${encodeURIComponent(openReference)}`);

      if (!active) return;

      {
        const match = planData.find((plan) => plan.reference_no === openReference);

        if (match) {
          setObjectivesLoading(true);
          setCausesLoading(true);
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

      {selectedPlan?.is_example && (
        <div role="note" className="flex items-start gap-3 rounded-xl border border-[#c8daf3] bg-[#f2f7fd] p-4 text-sm text-[#1d4f91]">
          <BookOpen aria-hidden="true" className="mt-0.5 h-5 w-5 shrink-0" />
          <div>
            <p className="font-semibold">Worked example: a complete CQI plan to learn from</p>
            <p className="mt-0.5">
              Read it tab by tab: the problem, the root causes on the fishbone, the SMART objective, and the activities that fix each
              priority cause. It is read-only, is not a real facility, and is left out of every count and report.
            </p>
          </div>
        </div>
      )}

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

      {selectedPlan && tab === 'overview' && !selectedPlan.is_example && roles.some((a) => (a.roleCode ?? a.code ?? a.role_code) !== 'facility_team_member') && (
        <PrintPlanButton api={api} plan={selectedPlan} />
      )}

      {selectedPlan && tab === 'overview' && (
        <PlanRecommendations api={api} plan={selectedPlan} data={planRecs} onChanged={() => setRecsReload((k) => k + 1)} />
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
          causesPath={`${planBase}/causes`}
          causes={causes}
          onSaveDescription={saveDescription}
          onSaveGapSource={saveGapSource}
          onSubmit={submitPlan}
          submitting={submitting}
          submitError={submitError}
        />
      )}

      {selectedPlan && tab === 'overview' && (
        <PlanEvidence api={api} plan={selectedPlan} resultsPath={`${planBase}/results`} onChanged={reloadApproval} />
      )}

      {selectedPlan && tab === 'overview' && selectedPlan.approval_status === 'approved' && !selectedPlan.is_example && (
        <CompletionPanel api={api} plan={selectedPlan} planBase={planBase} onChanged={refreshSelectedPlan} />
      )}

      {selectedPlan && tab === 'review' && (
        <PlanReview plan={selectedPlan} approval={approval} causes={causes} actions={actions} causesPath={`${planBase}/causes`} onDecide={decide} />
      )}

      {selectedPlan && tab === 'causes' && (
        <RootCausesTab
          api={api}
          plan={selectedPlan}
          causes={causes}
          loading={causesLoading}
          error={causesError}
          actions={actions}
          canEdit={canEditPlan(selectedPlan)}
          examplePath={examplePath}
          pointedCauseId={lastReturn?.root_cause_id ?? null}
          onChanged={causesChanged}
        />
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

      {selectedPlan && ((tab === 'progress' && !planApproved) || (tab === 'results' && !showResults)) && (
        <p role="note" className="rounded-lg bg-[#f2f7fd] p-4 text-sm text-[#1d4f91]">
          {tab === 'progress' ? 'Progress is reported once the plan is approved.' : 'Results open once the plan is submitted. The baseline is entered with each SMART objective.'}
        </p>
      )}

      {selectedPlan && tab === 'progress' && planApproved && (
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
          pdsaCycles={pdsa.cycles}
        />
      )}

      {selectedPlan && tab === 'results' && showResults && (
        <ResultsTab
          api={api}
          plan={selectedPlan}
          onChanged={() => { reloadApproval(); setObjectivesReload((key) => key + 1); }}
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
          causes={causes}
          assignees={assignees}
          assigneesError={assigneesError}
          canEdit={canEditPlan(selectedPlan)}
          objectivesPath={`${planBase}/objectives`}
          causesPath={`${planBase}/causes`}
          onChanged={() => { refreshActions(); reloadApproval(); setCausesReload((key) => key + 1); }}
          pdsa={pdsaEnabled ? {
            cycles: pdsa.cycles,
            writable: pdsa.writable,
            error: pdsa.error,
            isFocal: hasFacilityRole('facility_focal', selectedPlan.facility_id),
            onChanged: (activityChanged) => {
              pdsa.reload();
              if (activityChanged) { refreshActions(); refreshSelectedPlan(); }
            }
          } : null}
        />
      )}

      {selectedPlan && nextStep && canEditPlan(selectedPlan) && (
        <div className="flex justify-end border-t border-[#e3ece9] pt-4">
          <Link to={nextStep.to} className="inline-flex items-center gap-1.5 rounded-lg bg-[#087f73] px-4 py-2 text-sm font-semibold text-white hover:bg-[#066a60]">
            {nextStep.text} →
          </Link>
        </div>
      )}

    </div>

  );

}

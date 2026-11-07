import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { useApi } from '../lib/api.js';
import { usePlanActions, useValidationQueue } from '../hooks/usePlanActions.js';
import { usePlanApproval } from '../hooks/usePlanApproval.js';
import PlanHeader from '../components/plan/PlanHeader.jsx';
import PlanOverview from '../components/plan/PlanOverview.jsx';
import PlanReview from '../components/plan/PlanReview.jsx';
import ObjectivesTab from '../components/plan/ObjectivesTab.jsx';


// Must match PROGRESS_REPORTING_STATUSES in backend/src/modules/cqi/routes.js
const PROGRESS_REPORTING_STATUSES = ['approved'];

// Handles /plans/new (mode "new") and the plan workspace at
// /plans/:reference/:tab (mode "plan"), where tab is one of PLAN_TABS.
export default function CQIPlans({
  token,
  roles = [],
  currentUserId,
  onSessionExpired,
  mode,
  openReference,
  tab = 'overview',
  onPlanCreated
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

  const canSubmitProgress = (plan, action) => {
    if (!plan || !action) return false;
    if (!PROGRESS_REPORTING_STATUSES.includes(plan.approval_status)) return false;

    if (hasFacilityRole('facility_focal', plan.facility_id)) {
      return true;
    }

    return Boolean(currentUserId)
      && hasFacilityRole('facility_team_member', plan.facility_id)
      && String(action.assigned_to) === String(currentUserId);
  };

  const canUpdateActivityStatus = (plan) =>
    Boolean(plan)
    && PROGRESS_REPORTING_STATUSES.includes(plan.approval_status)
    && hasFacilityRole('facility_focal', plan.facility_id);

  // Only a Facility CQI Focal Person creates plans, and only for their facility.
  const isFocalForFacility = (facilityId) =>
    hasFacilityRole('facility_focal', facilityId);
  const canCreatePlans = roles.some((assignment) =>
    (assignment.roleCode ?? assignment.code ?? assignment.role_code) === 'facility_focal');

  const canReviewProgress = (plan) =>
    Boolean(plan) && hasFacilityRole('facility_focal', plan.facility_id);
  const [facilities, setFacilities] = useState([]);




  const [templates, setTemplates] = useState([]);

  const [form, setForm] = useState({

    facility_id: '',

    template_version_id: '',

    title: '',

    description: '',

  });

  const [selectedPlan, setSelectedPlan] = useState(null);
  const [progressSection, setProgressSection] = useState('report');
  // The Action Plans tab manages activities; the Progress tab reports and validates.
  const actionSection = tab === 'actions' ? 'manage' : progressSection;

  const [savedObjectives, setSavedObjectives] = useState([]);
  const [objectivesLoading, setObjectivesLoading] = useState(false);
  const [objectivesReload, setObjectivesReload] = useState(0);
  const [aiEnabled, setAiEnabled] = useState(false);
  const [objectivesError, setObjectivesError] = useState('');


  // Action plans and progress tracking
  const blankAction = () => ({
    title: '', description: '', objective_id: '', assigned_to: '',
    due_date: '', status: 'pending',
  });
  // Errors from adding, editing or reviewing activities. Errors from
  // loading them come from usePlanActions as actionsLoadError.
  const [actionsError, setActionsError] = useState('');
  const [actionForm, setActionForm] = useState(blankAction);
  const [editingActionId, setEditingActionId] = useState(null);
  const [actionBusy, setActionBusy] = useState(false);
  const [actionMessage, setActionMessage] = useState('');
  const [progressActionId, setProgressActionId] = useState(null);
  const [progressForm, setProgressForm] = useState({ progress_percent: '0', notes: '', status: '' });
  const [progressHistory, setProgressHistory] = useState([]);
  const [progressLoading, setProgressLoading] = useState(false);
  const [reviewFeedback, setReviewFeedback] = useState({});
  const [validationFilter, setValidationFilter] = useState('pending');
  const actionStatuses = ['pending', 'in_progress', 'completed', 'blocked', 'cancelled'];
  const prettyStatus = (value) => String(value || 'pending').replaceAll('_', ' ');

  const [message, setMessage] = useState('');

  const [error, setError] = useState('');

  const [busy, setBusy] = useState(false);

  const api = useApi(token, onSessionExpired);

  const {
    actions,
    actionsLoadError,
    actionsLoading,
    assignees,
    assigneesError,
    refreshActions
  } = usePlanActions(api, selectedPlan?.id ?? null);

  const canReviewSelectedPlan = canReviewProgress(selectedPlan);

  const {
    validationQueue,
    validationQueueLoading,
    validationQueueError
  } = useValidationQueue(
    api,
    actions,
    actionSection === 'validate' && canReviewSelectedPlan && !actionsLoading
  );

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

      const [facilityData, planData, templateData] =
        await Promise.all([
          api('/geography/facilities'),
          api('/cqi/plans'),
          api('/cqi/templates')
        ]);

      if (!active) return;



      setFacilities(facilityData);


      setTemplates(templateData);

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

  async function createPlan(event) {

    event.preventDefault();

    setBusy(true);

    setError('');

    setMessage('');

    try {

      const payload = {

        facility_id: form.facility_id,

        title: form.title.trim(),

        description: form.description.trim() || null,

        template_version_id: form.template_version_id || null,

      };

      const created = await api('/cqi/plans', {

        method: 'POST',

        body: JSON.stringify(payload),

      });

      setSavedObjectives([]);
      setObjectivesError('');
      setObjectivesLoading(true);
      setActionsError('');
      setActionMessage('');
      setActionForm(blankAction());
      setEditingActionId(null);
      setProgressActionId(null);
      setProgressHistory([]);
      setSelectedPlan(created);
      onPlanCreated?.(created);

      setMessage('Draft CQI plan created successfully.');

      setForm({

        facility_id: '',

        template_version_id: '',

        title: '',

        description: '',

      });

    } catch (err) {

      setError(err.message);

    } finally {

      setBusy(false);

    }

  }

  function editAction(item) {
    setEditingActionId(item.id);
    setActionForm({
      title: item.title || '',
      description: item.description || '',
      objective_id: item.objective_id || '',
      assigned_to: item.assigned_to || '',
      due_date: item.due_date ? String(item.due_date).slice(0, 10) : '',
      status: item.status || 'pending',
    });
    setActionsError('');
    setActionMessage('');
  }

  function clearActionForm() {
    setEditingActionId(null);
    setActionForm(blankAction());
  }

  async function saveAction(event) {
    event.preventDefault();
    if (!selectedPlan || !canEditPlan(selectedPlan)) return;
    setActionBusy(true);
    setActionsError('');
    setActionMessage('');
    try {
      const payload = {
        title: actionForm.title.trim(),
        description: actionForm.description.trim() || null,
        objective_id: actionForm.objective_id || null,
        assigned_to: actionForm.assigned_to.trim() || null,
        due_date: actionForm.due_date || null,
        status: actionForm.status,
      };
      await api(editingActionId
        ? `/cqi/actions/${editingActionId}`
        : `/cqi/plans/${selectedPlan.id}/actions`, {
        method: editingActionId ? 'PUT' : 'POST',
        body: JSON.stringify(payload),
      });
      setActionMessage(editingActionId ? 'Action updated successfully.' : 'Action created successfully.');
      clearActionForm();
      await refreshActions();
    } catch (err) {
      setActionsError(err.message);
    } finally {
      setActionBusy(false);
    }
  }

  async function openProgress(item) {
    if (progressActionId === item.id) {
      setProgressActionId(null);
      return;
    }
    setProgressActionId(item.id);
    setProgressForm({ progress_percent: String(item.progress_percent ?? 0), notes: '', status: '' });
    setProgressHistory([]);
    setProgressLoading(true);
    setActionsError('');
    try {
      const data = await api(`/cqi/actions/${item.id}/updates`);
      setProgressHistory(Array.isArray(data) ? data : []);
    } catch (err) {
      setActionsError(err.message);
    } finally {
      setProgressLoading(false);
    }
  }

  async function saveProgress(event) {
    event.preventDefault();
    if (!progressActionId || !canSubmitProgress(selectedPlan, actions.find((item) => item.id === progressActionId))) return;
    setActionBusy(true);
    setActionsError('');
    setActionMessage('');
    try {
      const percent = Number(progressForm.progress_percent);
      if (!Number.isInteger(percent) || percent < 0 || percent > 100) {
        throw new Error('Progress must be a whole number between 0 and 100.');
      }
      const payload = {
        progress_percent: percent,
        notes: progressForm.notes.trim() || null,
        ...(canUpdateActivityStatus(selectedPlan) && progressForm.status
          ? { status: progressForm.status }
          : {}),
      };
      await api(`/cqi/actions/${progressActionId}/updates`, {
        method: 'POST', body: JSON.stringify(payload),
      });
      const [updatedHistory] = await Promise.all([
        api(`/cqi/actions/${progressActionId}/updates`),
        refreshActions(),
      ]);
      setProgressHistory(Array.isArray(updatedHistory) ? updatedHistory : []);
      setProgressForm((previous) => ({ ...previous, notes: '', status: '' }));
      setActionMessage('Progress update saved successfully.');
    } catch (err) {
      setActionsError(err.message);
    } finally {
      setActionBusy(false);
    }
  }

  async function reviewProgress(updateId, decision, reviewNotes = null) {
    if (!progressActionId || !canReviewProgress(selectedPlan)) return;
    if (!['validated', 'returned'].includes(decision)) return;

    const notes = typeof reviewNotes === 'string' ? reviewNotes.trim() : null;

    if (decision === 'returned' && !notes) {
      setActionsError('Please provide feedback before returning a progress update.');
      return;
    }

    setActionBusy(true);
    setActionsError('');
    setActionMessage('');

    try {
      await api(`/cqi/actions/${progressActionId}/updates/${updateId}/review`, {
        method: 'PATCH',
        body: JSON.stringify({
          validation_status: decision,
          review_notes: notes || null,
        }),
      });

      const [updatedHistory] = await Promise.all([
        api(`/cqi/actions/${progressActionId}/updates`),
        refreshActions(),
      ]);
      setProgressHistory(Array.isArray(updatedHistory) ? updatedHistory : []);
      setActionMessage(
        decision === 'validated'
          ? 'Progress update validated successfully.'
          : 'Progress update returned with feedback.'
      );
    } catch (err) {
      setActionsError(err.message);
    } finally {
      setActionBusy(false);
    }
  }
  const fieldClass =

    'w-full rounded-lg border border-[#c9d8d4] bg-white px-3 py-2 text-sm outline-none focus:border-[#087f73] focus:ring-2 focus:ring-[#087f73]/15';

  return (

    <div className="space-y-6">

      <div className="space-y-2">

        <Link to="/plans" className="text-sm font-semibold text-[#087f73] hover:underline">
          ← All CQI plans
        </Link>

        {mode === 'plan' && selectedPlan ? (
          <PlanHeader plan={selectedPlan} approval={approval} tabs={planTabs} />
        ) : (
          <h2 className="text-2xl font-bold">
            {mode === 'new' ? 'New CQI Plan' : 'CQI Plan'}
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

      {canCreatePlans && mode === 'new' && (
      <form

        onSubmit={createPlan}

        className="space-y-5 rounded-xl border border-[#dde7e4] bg-white p-6 shadow-sm"

      >

        <h3 className="text-lg font-semibold">Create New CQI Plan</h3>



        <label className="block text-sm font-medium">
          Health Facility
          <select required value={form.facility_id}
            onChange={(e) => setForm((prev) => ({ ...prev, facility_id: e.target.value }))}
            className={`${fieldClass} mt-2`}>
            <option value="">Select your facility</option>
            {facilities.filter((f) => isFocalForFacility(f.id)).map((f) => (
              <option key={f.id} value={f.id}>{f.name} · {f.lga_name}</option>
            ))}
          </select>
          <span className="mt-1 block text-xs text-[#65857e]">
            Only facilities where you are the Facility CQI Focal Person are listed.
          </span>
        </label>

        <label className="block text-sm font-medium">

          Plan Type

          <select

            value={form.template_version_id}

            onChange={(e) =>

              setForm({ ...form, template_version_id: e.target.value })

            }

            className={`${fieldClass} mt-2`}

          >

            <option value="">Custom CQI Plan</option>

            {templates.map((t) => (

              <option key={t.version_id} value={t.version_id}>

                {t.title} (Version {t.version_no})

              </option>

            ))}

          </select>

        </label>

        <label className="block text-sm font-medium">

          CQI Plan Title

          <input

            required

            minLength={3}

            maxLength={250}

            value={form.title}

            onChange={(e) => setForm({ ...form, title: e.target.value })}

            placeholder="e.g. Improving ART Appointment Adherence"

            className={`${fieldClass} mt-2`}

          />

        </label>

        <label className="block text-sm font-medium">

          Problem Description

          <textarea

            rows={4}

            value={form.description}

            onChange={(e) => setForm({ ...form, description: e.target.value })}

            placeholder="Describe the quality improvement problem..."

            className={`${fieldClass} mt-2`}

          />

        </label>

        <button

          type="submit"

          disabled={busy}

          className="rounded-lg bg-[#087f73] px-5 py-3 font-medium text-white hover:bg-[#066a60] disabled:opacity-50"

        >

          {busy ? 'Processing...' : 'Save Draft Plan'}

        </button>

      </form>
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

      {selectedPlan && (tab === 'actions' || tab === 'progress') && (
        <section className="space-y-5 rounded-xl border border-[#dde7e4] bg-white p-6 shadow-sm">
          <div>
            <h3 className="text-lg font-semibold">{tab === 'actions' ? 'Action Plans' : 'Progress'}</h3>
            <p className="text-sm text-[#65857e]">
              {tab === 'actions'
                ? 'The activities that will reach each SMART objective, with an owner and a due date.'
                : 'Team members report progress on their activities. The Focal Person validates each report before it counts.'}
            </p>
          </div>

          {tab === 'progress' && (
          <div aria-label="Progress sections" className="grid gap-3 sm:grid-cols-2">
            {[
              ['manage', 'Action Management', 'Create and manage activities'],
              ['report', 'Progress Reporting', 'Submit and view updates'],
              ['validate', 'Progress Validation', 'Review submitted updates'],
            ].filter(([key]) => key !== 'manage' && (key !== 'validate' || canReviewProgress(selectedPlan)))
              .map(([key, label, description]) => (
                <button
                  key={key}
                  type="button"
                  aria-pressed={actionSection === key}
                  onClick={() => {
                    setProgressSection(key);
                    setProgressActionId(null);
                  }}
                  className={`rounded-xl border p-4 text-left transition-colors ${
                    actionSection === key
                      ? 'border-[#087f73] bg-[#e6f4f0] text-[#064b3e]'
                      : 'border-[#dde7e4] bg-white text-[#2e4a44] hover:bg-[#f7faf9]'
                  }`}
                >
                  <span className="block text-sm font-semibold">{label}</span>
                  <span className="mt-1 block text-xs opacity-80">{description}</span>
                </button>
              ))}
          </div>
          )}
          {actionSection === 'validate' && canReviewProgress(selectedPlan) && (
            <div className="space-y-4 rounded-xl border border-[#dde7e4] bg-[#f7faf9] p-4">
              <div>
                <h4 className="font-semibold">Progress Validation Dashboard</h4>
                <p className="text-sm text-[#4d6660]">
                  Review submitted progress updates and track validation decisions.
                </p>
              </div>

              {validationQueueLoading && (
                <p role="status" className="text-sm text-[#4d6660]">
                  Loading progress submissions...
                </p>
              )}

              {validationQueueError && (
                <p role="alert" className="rounded-lg bg-red-50 p-3 text-sm text-red-700">
                  Unable to load validation submissions: {validationQueueError}
                </p>
              )}

              {!validationQueueLoading && !validationQueueError && (
                <>
                  <div className="grid gap-3 sm:grid-cols-3">
                    {[
                      ['pending', 'Pending Review'],
                      ['validated', 'Validated'],
                      ['returned', 'Returned'],
                    ].map(([status, label]) => (
                      <button
                        key={status}
                        type="button"
                        onClick={() => setValidationFilter(status)}
                        aria-pressed={validationFilter === status}
                        className={`rounded-lg border p-4 text-left ${
                          validationFilter === status
                            ? 'border-[#087f73] bg-[#e6f4f0]'
                            : 'border-[#dde7e4] bg-white'
                        }`}
                      >
                        <span className="block text-sm text-[#4d6660]">{label}</span>
                        <span className="mt-1 block text-2xl font-bold text-[#17322d]">
                          {validationQueue.filter(
                            (update) => update.validation_status === status
                          ).length}
                        </span>
                      </button>
                    ))}
                  </div>

                  <p className="text-sm text-[#4d6660]">
                    Showing {validationFilter.replaceAll('_', ' ')} submissions.
                  </p>

                  {validationQueue.filter(
                    (update) => update.validation_status === validationFilter
                  ).length === 0 && (
                    <p className="rounded-lg bg-white p-4 text-sm text-[#65857e]">
                      No {validationFilter} progress submissions found.
                    </p>
                  )}

                  <div className="space-y-3">
                    {validationQueue
                      .filter((update) => update.validation_status === validationFilter)
                      .sort((a, b) => new Date(b.created_at || 0) - new Date(a.created_at || 0))
                      .map((update) => (
                        <div
                          key={update.id}
                          className="rounded-lg border border-[#dde7e4] bg-white p-4"
                        >
                          <div className="flex flex-wrap items-start justify-between gap-3">
                            <div className="min-w-0 flex-1">
                              <p className="font-semibold text-[#17322d]">
                                {update.action_reference_no || 'Action'}: {update.action_title}
                              </p>
                              <p className="mt-1 text-sm text-[#4d6660]">
                                Reported progress: {update.progress_percent}%
                              </p>
                              <p className="mt-1 text-xs text-[#65857e]">
                                Submitted: {update.created_at
                                  ? new Date(update.created_at).toLocaleString()
                                  : 'Date unavailable'}
                              </p>
                              {update.notes && (
                                <p className="mt-2 whitespace-pre-wrap text-sm text-[#4d6660]">
                                  {update.notes}
                                </p>
                              )}
                              {update.review_notes && (
                                <p className="mt-2 text-sm text-[#4d6660]">
                                  Review feedback: {update.review_notes}
                                </p>
                              )}
                            </div>
                            <span className="rounded-full bg-[#edf2f0] px-3 py-1 text-xs font-semibold text-[#2e4a44]">
                              {prettyStatus(update.validation_status)}
                            </span>
                          </div>
                          <button
                            type="button"
                            onClick={() => {
                              const action = actions.find(
                                (item) => item.id === update.action_id
                              );
                              if (action) {
                                if (progressActionId !== action.id) {
                                  openProgress(action);
                                }
                                window.setTimeout(() => {
                                  document.getElementById(`progress-action-${action.id}`)
                                    ?.scrollIntoView({ behavior: 'smooth', block: 'start' });
                                }, 150);
                              }
                            }}
                            className="mt-3 rounded-lg border border-[#087f73] px-3 py-2 text-sm text-[#087f73]"
                          >
                            {progressActionId === update.action_id
                              ? 'View Opened Action'
                              : 'Open Action Progress'}
                          </button>
                        </div>
                      ))}
                  </div>
                </>
              )}
            </div>
          )}

          {(actionsError || actionsLoadError) && <p role="alert" className="rounded-lg bg-red-50 p-3 text-sm text-red-700">{actionsError || actionsLoadError}</p>}
          {actionMessage && <p role="status" className="rounded-lg bg-[#e6f4f0] p-3 text-sm text-[#064b3e]">{actionMessage}</p>}

          {actionSection === "manage" && canEditPlan(selectedPlan) && (
            <form onSubmit={saveAction} className="space-y-4 rounded-xl border border-[#dde7e4] bg-[#f7faf9] p-4">
              <h4 className="font-semibold">{editingActionId ? 'Edit Action Plan' : 'Create Action Plan'}</h4>
              <label className="block text-sm font-medium">Activity Title
                <input required minLength={3} maxLength={250} value={actionForm.title}
                  onChange={(e) => setActionForm((p) => ({ ...p, title: e.target.value }))}
                  placeholder="e.g. Review viral load sample collection workflow"
                  className={`${fieldClass} mt-2`} />
              </label>
              <label className="block text-sm font-medium">Linked SMART Objective
                <select value={actionForm.objective_id}
                  onChange={(e) => setActionForm((p) => ({ ...p, objective_id: e.target.value }))}
                  className={`${fieldClass} mt-2`}>
                  <option value="">No objective selected</option>
                  {savedObjectives.map((item, index) => (
                    <option key={item.id} value={item.id}>Objective {index + 1}: {item.statement}</option>
                  ))}
                </select>
              </label>
              <label className="block text-sm font-medium">Activity Description
                <textarea rows={3} value={actionForm.description}
                  onChange={(e) => setActionForm((p) => ({ ...p, description: e.target.value }))}
                  className={`${fieldClass} mt-2`} />
              </label>
              <div className="grid gap-4 md:grid-cols-3">
                <label className="block text-sm font-medium">Assigned To
                  <select value={actionForm.assigned_to}
                    onChange={(e) => setActionForm((p) => ({ ...p, assigned_to: e.target.value }))}
                    className={`${fieldClass} mt-2`}>
                    <option value="">Not assigned</option>
                    {assignees.map((user) => (
                      <option key={user.id} value={user.id}>{user.full_name}</option>
                    ))}
                  </select>
                  {assigneesError && <span className="mt-1 block text-xs text-red-700">{assigneesError}</span>}
                  {!assigneesError && assignees.length === 0 && <span className="mt-1 block text-xs text-[#65857e]">No eligible users found. You may leave this unassigned.</span>}
                </label>
                <label className="block text-sm font-medium">Due Date
                  <input type="date" value={actionForm.due_date}
                    onChange={(e) => setActionForm((p) => ({ ...p, due_date: e.target.value }))}
                    className={`${fieldClass} mt-2`} />
                </label>
                <label className="block text-sm font-medium">Status
                  <select value={actionForm.status}
                    onChange={(e) => setActionForm((p) => ({ ...p, status: e.target.value }))}
                    className={`${fieldClass} mt-2`}>
                    {actionStatuses.map((status) => <option key={status} value={status}>{prettyStatus(status)}</option>)}
                  </select>
                </label>
              </div>
              <div className="flex flex-wrap gap-3">
                <button type="submit" disabled={actionBusy}
                  className="rounded-lg bg-[#087f73] px-5 py-3 text-white disabled:opacity-50">
                  {actionBusy ? 'Saving...' : editingActionId ? 'Update Action' : 'Save Action'}
                </button>
                {editingActionId && <button type="button" onClick={clearActionForm}
                  className="rounded-lg border border-[#c9d8d4] px-5 py-3">Cancel Edit</button>}
              </div>
            </form>
          )}

          <div className="space-y-3">
            <h4 className="font-semibold">Saved Action Plans ({actions.length})</h4>
            {actionsLoading && <p className="text-sm text-[#65857e]">Loading action plans...</p>}
            {!actionsLoading && actions.length === 0 && !actionsError && !actionsLoadError &&
              <p className="text-sm text-[#65857e]">No action plans saved for this CQI plan yet.</p>}
            {actions.map((item, index) => (
              <div key={item.id} id={`progress-action-${item.id}`} className="scroll-mt-6 space-y-3 rounded-lg border border-[#dde7e4] p-4">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0 flex-1">
                    <p className="font-semibold">{item.reference_no || `Action ${index + 1}`}: {item.title}</p>
                    {item.description && <p className="mt-1 whitespace-pre-wrap text-sm text-[#4d6660]">{item.description}</p>}
                    <p className="mt-2 text-sm text-[#4d6660]">
                      Objective: {savedObjectives.find((obj) => obj.id === item.objective_id)?.statement || 'Not linked'}
                    </p>
                    {actionSection === 'validate' && item.latest_progress_validation_status === 'pending' && (
                      <span className="mt-2 inline-flex rounded-full bg-amber-100 px-3 py-1 text-xs font-semibold text-amber-800">
                        Pending Review
                      </span>
                    )}
                    <div className="mt-2 flex flex-wrap gap-x-5 gap-y-1 text-sm text-[#4d6660]">
                      <span>Assigned to: {assignees.find((u) => u.id === item.assigned_to)?.full_name || (item.assigned_to ? 'Assigned user' : 'Not assigned')}</span>
                      <span>Due: {item.due_date ? String(item.due_date).slice(0, 10) : 'Not set'}</span>
                      <span>Status: {prettyStatus(item.status)}</span>
                    </div>
                  </div>
                  {actionSection === "manage" && canEditPlan(selectedPlan) &&
                    <button type="button" onClick={() => editAction(item)}
                      className="rounded-lg bg-[#e6f4f0] px-3 py-2 text-sm text-[#087f73]">Edit Action</button>}
                </div>
                <div>
                  <div className="mb-1 flex justify-between text-sm">
                    <span>Validated Progress</span>
                    <span>{item.validated_progress_percent ?? 0}%</span>
                  </div>
                  <div className="h-2.5 overflow-hidden rounded-full bg-[#e1ece8]" role="progressbar"
                    aria-label={`Validated progress for ${item.title}`}
                    aria-valuenow={Number(item.validated_progress_percent ?? 0)}
                    aria-valuemin={0} aria-valuemax={100}>
                    <div className="h-full rounded-full bg-[#087f73]"
                      style={{ width: `${Math.max(0, Math.min(100, Number(item.validated_progress_percent ?? 0)))}%` }} />
                  </div>
                  <div className="mt-2 flex flex-wrap gap-x-5 gap-y-1 text-xs text-[#4d6660]">
                    <span>Latest reported: {item.progress_percent == null ? 'None' : `${item.progress_percent}%`}</span>
                    {item.pending_progress_percent != null && (
                      <span className="font-medium text-amber-700">
                        Pending validation: {item.pending_progress_percent}%
                      </span>
                    )}
                    {item.latest_progress_validation_status && (
                      <span>Latest report status: {prettyStatus(item.latest_progress_validation_status)}</span>
                    )}
                  </div>
                </div>
                {(actionSection === 'report' || (actionSection === 'validate' && canReviewProgress(selectedPlan))) && (
                  <button type="button" onClick={() => openProgress(item)}
                    className="rounded-lg border border-[#087f73] px-3 py-2 text-sm text-[#087f73]">
                    {progressActionId === item.id
                      ? 'Close Progress'
                      : actionSection === 'validate' ? 'Review Progress' : 'View / Update Progress'}
                  </button>
                )}
                {progressActionId === item.id && (
                  <div className="space-y-3 rounded-lg bg-[#f7faf9] p-4">
                    {actionSection === 'report' && canSubmitProgress(selectedPlan, item) && (
                      <form onSubmit={saveProgress} className="space-y-3">
                        <div className="grid gap-3 md:grid-cols-2">
                          <label className="block text-sm font-medium">Progress (%)
                            <input type="number" min="0" max="100" step="1" required
                              value={progressForm.progress_percent}
                              onChange={(e) => setProgressForm((p) => ({ ...p, progress_percent: e.target.value }))}
                              className={`${fieldClass} mt-2`} />
                          </label>
                          {canUpdateActivityStatus(selectedPlan) && (
                          <label className="block text-sm font-medium">Update Status (optional)
                            <select value={progressForm.status}
                              onChange={(e) => setProgressForm((p) => ({ ...p, status: e.target.value }))}
                              className={`${fieldClass} mt-2`}>
                              <option value="">Keep current status</option>
                              {actionStatuses.map((status) => <option key={status} value={status}>{prettyStatus(status)}</option>)}
                            </select>
                          </label>
                          )}
                        </div>
                        <label className="block text-sm font-medium">Progress Notes
                          <textarea rows={2} value={progressForm.notes}
                            onChange={(e) => setProgressForm((p) => ({ ...p, notes: e.target.value }))}
                            placeholder="Describe what was achieved or what is blocking progress"
                            className={`${fieldClass} mt-2`} />
                        </label>
                        <button type="submit" disabled={actionBusy}
                          className="rounded-lg bg-[#087f73] px-4 py-2 text-sm text-white disabled:opacity-50">
                          {actionBusy ? 'Saving...' : 'Save Progress Update'}
                        </button>
                      </form>
                    )}
                    <h5 className="text-sm font-semibold">Progress History</h5>
                    {progressLoading && <p className="text-sm text-[#65857e]">Loading updates...</p>}
                    {!progressLoading && progressHistory.length === 0 &&
                      <p className="text-sm text-[#65857e]">No progress updates recorded yet.</p>}
                    {progressHistory.map((update) => (
                      <div key={update.id} className="rounded-lg border border-[#dde7e4] bg-white p-3 text-sm">
                        <p className="font-medium">{update.progress_percent}%
                          {update.created_at ? ` · ${new Date(update.created_at).toLocaleString()}` : ''}
                        </p>
                        {update.notes && <p className="mt-1 whitespace-pre-wrap text-[#4d6660]">{update.notes}</p>}
                        <p className="mt-2 text-xs font-semibold text-[#2e4a44]">
                          Validation: {{
                            pending: 'Pending Review',
                            validated: 'Validated',
                            returned: 'Returned',
                            self_reported: 'Self Reported',
                          }[update.validation_status] || 'Not Available'}
                        </p>
                        {update.review_notes && (
                          <p className="mt-1 whitespace-pre-wrap text-sm text-[#4d6660]">
                            Review feedback: {update.review_notes}
                          </p>
                        )}
                        {update.reviewed_at && (
                          <p className="mt-1 text-xs text-[#65857e]">
                            Reviewed: {new Date(update.reviewed_at).toLocaleString()}
                          </p>
                        )}
                        {actionSection === 'validate'
                          && canReviewProgress(selectedPlan)
                          && update.validation_status === 'pending'
                          && Boolean(currentUserId)
                          && String(update.updated_by) !== String(currentUserId) && (
                            <div className="mt-3 space-y-2 border-t border-[#dde7e4] pt-3">
                              <label className="block text-sm font-medium">
                                Review Feedback
                                <textarea
                                  rows={2}
                                  value={reviewFeedback[update.id] || ''}
                                  onChange={(e) => setReviewFeedback((previous) => ({
                                    ...previous,
                                    [update.id]: e.target.value,
                                  }))}
                                  placeholder="Required when returning progress for correction"
                                  className={`${fieldClass} mt-2`}
                                />
                              </label>
                              <div className="flex flex-wrap gap-2">
                                <button
                                  type="button"
                                  disabled={actionBusy}
                                  onClick={() => reviewProgress(
                                    update.id,
                                    'validated',
                                    reviewFeedback[update.id]
                                  )}
                                  className="rounded-lg bg-[#087f73] px-3 py-2 text-sm text-white disabled:opacity-50"
                                >
                                  Validate Progress
                                </button>
                                <button
                                  type="button"
                                  disabled={actionBusy || !reviewFeedback[update.id]?.trim()}
                                  onClick={() => reviewProgress(
                                    update.id,
                                    'returned',
                                    reviewFeedback[update.id]
                                  )}
                                  className="rounded-lg border border-amber-600 px-3 py-2 text-sm text-amber-800 disabled:opacity-50"
                                >
                                  Return with Feedback
                                </button>
                              </div>
                            </div>
                          )}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            ))}
          </div>
        </section>
      )}

    </div>

  );

}

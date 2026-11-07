import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { useApi } from '../lib/api.js';
import { usePlanActions, useValidationQueue } from '../hooks/usePlanActions.js';
import { usePlanApproval } from '../hooks/usePlanApproval.js';
import PlanHeader from '../components/plan/PlanHeader.jsx';
import PlanOverview from '../components/plan/PlanOverview.jsx';
import PlanReview from '../components/plan/PlanReview.jsx';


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

  const [objective, setObjective] = useState({

    statement: '',

    baseline: '',

    target: '',

    unit: 'Percent',

    target_date: '',

    feasibility_evidence: '',

    relevance_rationale: '',

  });

  const [review, setReview] = useState(null);
  const [objectiveSaved, setObjectiveSaved] = useState(false);
  const [savedObjectives, setSavedObjectives] = useState([]);
  const [objectivesLoading, setObjectivesLoading] = useState(false);
  const [editingObjectiveId, setEditingObjectiveId] = useState(null);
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

  const blankObjective = () => ({ statement: '', baseline: '', target: '', unit: 'Percent', target_date: '', feasibility_evidence: '', relevance_rationale: '' });

  function startNewObjective() {
    setObjective(blankObjective());
    setEditingObjectiveId(null);
    setObjectiveSaved(false);
    setReview(null);
    setMessage('');
    setError('');
  }

  function startEditingObjective(item) {
    setObjective({
      statement: item.statement || '',
      baseline: item.baseline == null ? '' : String(item.baseline),
      target: item.target == null ? '' : String(item.target),
      unit: item.unit || 'Percent',
      target_date: item.target_date ? String(item.target_date).slice(0, 10) : '',
      feasibility_evidence: item.feasibility_evidence || '',
      relevance_rationale: item.relevance_rationale || '',
    });
    setEditingObjectiveId(item.id);
    setObjectiveSaved(false);
    setReview(null);
    setMessage('Editing an existing objective. Review changes before saving.');
    setError('');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  useEffect(() => {
    if (!selectedPlan?.id) return;
    let active = true;
    api(`/cqi/plans/${selectedPlan.id}/objectives`)
      .then((data) => { if (active) setSavedObjectives(Array.isArray(data) ? data : []); })
      .catch((err) => { if (active) setObjectivesError(err.message); })
      .finally(() => { if (active) setObjectivesLoading(false); });
    return () => { active = false; };
  }, [selectedPlan?.id, api]);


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
      setObjectiveSaved(false);
      setObjective(blankObjective());
      setReview(null);
      setEditingObjectiveId(null);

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

  function objectivePayload() {

    return {

      statement: objective.statement.trim(),

      baseline: objective.baseline === '' ? null : Number(objective.baseline),

      target: objective.target === '' ? null : Number(objective.target),

      unit: objective.unit.trim() || null,

      target_date: objective.target_date || null,

      feasibility_evidence: objective.feasibility_evidence.trim() || null,

      relevance_rationale: objective.relevance_rationale.trim() || null,

    };

  }

  async function handleObjective(action) {

    if (action === 'save' && objectiveSaved) return;

    setBusy(true);

    setError('');

    setMessage('');

    try {

      const isReview = action === 'review';
      const isEdit = Boolean(editingObjectiveId);
      const path = isReview
        ? '/cqi/smart-review'
        : isEdit
          ? `/cqi/objectives/${editingObjectiveId}`
          : `/cqi/plans/${selectedPlan.id}/objectives`;
      const data = await api(path, {
        method: isReview ? 'POST' : isEdit ? 'PUT' : 'POST',
        body: JSON.stringify(objectivePayload()),
      });
      setReview(isReview ? data : data.smart_review);
      if (!isReview) {
        setObjectiveSaved(true);
        setMessage(isEdit ? 'SMART objective updated successfully.' : 'SMART objective saved successfully. Select New Objective to add another.');
        setSavedObjectives((previous) => {
          if (isEdit) return previous.map((item) => item.id === data.objective.id ? data.objective : item);
          return previous.some((item) => item.id === data.objective.id) ? previous : [...previous, data.objective];
        });
      }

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

    'w-full rounded-lg border border-slate-300 bg-white p-3 outline-none focus:border-blue-600';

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

        <div role="status" className="rounded-lg bg-green-50 p-4 text-green-700">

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

        className="space-y-5 rounded-xl border border-slate-200 bg-white p-6 shadow-sm"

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
          <span className="mt-1 block text-xs text-slate-500">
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

          className="rounded-lg bg-blue-700 px-5 py-3 font-medium text-white hover:bg-blue-800 disabled:opacity-50"

        >

          {busy ? 'Processing...' : 'Save Draft Plan'}

        </button>

      </form>
      )}

      {selectedPlan && tab === 'objectives' && (

        <section className="space-y-5 rounded-xl border border-slate-200 bg-white p-6 shadow-sm">

          <div>

            <h3 className="text-lg font-semibold">

              {editingObjectiveId ? 'Edit SMART Objective' : 'SMART Objectives'}

            </h3>

            <p className="text-sm text-slate-500">

              Specific, measurable, achievable, relevant and time-bound. Each one needs a baseline and a target date.

            </p>

          </div>

          <div className="space-y-3 rounded-xl border border-slate-200 bg-slate-50 p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h4 className="font-semibold text-slate-900">Saved SMART Objectives ({savedObjectives.length})</h4>
              {canEditPlan(selectedPlan) && (
                <button type="button" onClick={startNewObjective} className="rounded-lg border border-blue-700 px-3 py-2 text-sm text-blue-700">
                  + New Objective
                </button>
              )}
            </div>
            {objectivesLoading && <p className="text-sm text-slate-500">Loading saved objectives...</p>}
            {objectivesError && <p role="alert" className="text-sm text-red-700">{objectivesError}</p>}
            {!objectivesLoading && !objectivesError && savedObjectives.length === 0 && (
              <p className="text-sm text-slate-500">No objectives saved under this plan yet.</p>
            )}
            {savedObjectives.map((item, index) => (
              <div key={item.id} className="rounded-lg border border-slate-200 bg-white p-4">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0 flex-1">
                    <p className="font-semibold text-slate-900">Objective {index + 1}</p>
                    <p className="mt-1 whitespace-pre-wrap text-sm text-slate-800">{item.statement}</p>
                  </div>
                  {canEditPlan(selectedPlan) && (
                    <button type="button" onClick={() => startEditingObjective(item)} className="rounded-lg bg-blue-50 px-3 py-2 text-sm font-medium text-blue-700">
                      Edit Objective
                    </button>
                  )}
                </div>
                <div className="mt-3 grid gap-2 text-sm text-slate-600 sm:grid-cols-3">
                  <span>Baseline: {item.baseline == null ? 'Not set' : `${Number(item.baseline)}${['Percent', '%'].includes(item.unit) ? '%' : ` ${item.unit || ''}`}`}</span>
                  <span>Target: {item.target == null ? 'Not set' : `${Number(item.target)}${['Percent', '%'].includes(item.unit) ? '%' : ` ${item.unit || ''}`}`}</span>
                  <span>Target date: {item.target_date ? String(item.target_date).slice(0, 10) : 'Not set'}</span>
                </div>
                {item.feasibility_evidence && <p className="mt-2 text-sm text-slate-600"><strong>Feasibility:</strong> {item.feasibility_evidence}</p>}
                {item.relevance_rationale && <p className="mt-1 text-sm text-slate-600"><strong>Relevance:</strong> {item.relevance_rationale}</p>}
              </div>
            ))}
          </div>
          {canEditPlan(selectedPlan) && <>
          <label className="block text-sm font-medium">

            Objective Statement

            <textarea

              rows={3}

              value={objective.statement}

              onChange={(e) =>

                setObjective({ ...objective, statement: e.target.value })

              }

              className={`${fieldClass} mt-2`}

              placeholder="Increase appointment adherence from 75% to 90% by 31 December 2026."

            />

          </label>

          <div className="grid gap-4 md:grid-cols-2">
            {[
              ['baseline', 'Baseline'],
              ['target', 'Target'],
            ].map(([key, label]) => (
              <label key={key} className="text-sm font-medium">
                {label}
                <input type="number" step="any" value={objective[key]}
                  onChange={(e) => setObjective((prev) => ({ ...prev, [key]: e.target.value }))}
                  className={`${fieldClass} mt-2`} />
              </label>
            ))}
            <label className="text-sm font-medium">
              Unit of Measurement
              <select value={objective.unit}
                onChange={(e) => setObjective((prev) => ({ ...prev, unit: e.target.value }))}
                className={`${fieldClass} mt-2`}>
                <option value="Percent">Percent (%)</option>
                <option value="Number">Number</option>
                <option value="Minutes">Minutes</option>
                <option value="Hours">Hours</option>
                <option value="Days">Days</option>
                <option value="Weeks">Weeks</option>
                <option value="Months">Months</option>
              </select>
            </label>
            <label className="text-sm font-medium">
              Target Date
              <input type="date" value={objective.target_date}
                onChange={(e) => setObjective((prev) => ({ ...prev, target_date: e.target.value }))}
                className={`${fieldClass} mt-2`} />
            </label>
          </div>

          {[

            ['feasibility_evidence', 'Feasibility Evidence'],

            ['relevance_rationale', 'Relevance Rationale'],

          ].map(([key, label]) => (

            <label key={key} className="block text-sm font-medium">

              {label}

              <textarea

                rows={2}

                value={objective[key]}

                onChange={(e) =>

                  setObjective({ ...objective, [key]: e.target.value })

                }

                className={`${fieldClass} mt-2`}

              />

            </label>

          ))}

          <div className="flex flex-wrap gap-3">

            <button

              type="button"

              disabled={busy || !objective.statement.trim()}

              onClick={() => handleObjective('review')}

              className="rounded-lg border border-blue-700 px-5 py-3 text-blue-700 disabled:opacity-50"

            >

              Review SMART Objective

            </button>

            <button

              type="button"

              disabled={busy || objectiveSaved || !canEditPlan(selectedPlan) || !objective.statement.trim()}

              onClick={() => handleObjective('save')}

              className="rounded-lg bg-blue-700 px-5 py-3 text-white disabled:opacity-50"

            >

              {objectiveSaved ? 'Objective Saved' : editingObjectiveId ? 'Update Objective' : 'Save Objective'}

            </button>

            {objectiveSaved && (
              <button
                type="button"
                disabled={busy}
                onClick={startNewObjective}
                className="rounded-lg border border-slate-300 px-5 py-3 text-slate-700 hover:bg-slate-50 disabled:opacity-50"
              >
                New Objective
              </button>
            )}

          </div>

          {review && (
            <div
              role="status"
              className="space-y-4 rounded-xl border border-slate-200 bg-slate-50 p-5"
            >
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h4 className="text-lg font-semibold text-slate-900">
                    SMART Objective Assessment
                  </h4>
                  <p className="text-sm text-slate-600">
                    {review.score} out of 5 criteria passed
                  </p>
                </div>
                <span className={`rounded-full px-3 py-1 text-sm font-semibold ${
                  review.score === 5
                    ? 'bg-green-100 text-green-800'
                    : 'bg-amber-100 text-amber-800'
                }`}>
                  {review.score === 5 ? 'All checks passed' : 'Needs improvement'}
                </span>
              </div>

              <div
                className="h-2.5 overflow-hidden rounded-full bg-slate-200"
                role="progressbar"
                aria-valuenow={review.score}
                aria-valuemin={0}
                aria-valuemax={5}
                aria-label="SMART criteria passed"
              >
                <div
                  className="h-full rounded-full bg-blue-700 transition-all"
                  style={{ width: `${Math.max(0, Math.min(5, review.score)) * 20}%` }}
                />
              </div>

              <ul className="grid gap-3 sm:grid-cols-2">
                {[
                  ['specific', 'Specific', 'The objective identifies a clear improvement.'],
                  ['measurable', 'Measurable', 'The objective provides measurable values.'],
                  ['achievable', 'Achievable', 'Feasibility information has been considered.'],
                  ['relevant', 'Relevant', 'The objective is linked to an improvement need.'],
                  ['time_bound', 'Time-bound', 'The objective has a defined timeframe.'],
                ].map(([key, label, description]) => {
                  const passed = review.checks?.[key] === true;
                  return (
                    <li key={key} className="flex gap-3 rounded-lg border border-slate-200 bg-white p-3">
                      <span
                        aria-label={passed ? 'Passed' : 'Needs improvement'}
                        className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-sm font-bold ${
                          passed
                            ? 'bg-green-100 text-green-800'
                            : 'bg-amber-100 text-amber-800'
                        }`}
                      >
                        {passed ? '✓' : '!'}
                      </span>
                      <div>
                        <p className="font-medium text-slate-900">{label}</p>
                        <p className="text-sm text-slate-600">
                          {passed ? description : 'Review and strengthen this part of the objective.'}
                        </p>
                      </div>
                    </li>
                  );
                })}
              </ul>

              {review.advisory && (
                <p className="rounded-lg bg-blue-50 p-3 text-sm text-blue-900">
                  This is an advisory assessment based on the current SMART checks.
                  A passing score does not independently verify the feasibility or
                  quality of the proposed improvement target.
                </p>
              )}
            </div>
          )}

          </>}
        </section>

      )}


      {selectedPlan && (tab === 'actions' || tab === 'progress') && (
        <section className="space-y-5 rounded-xl border border-slate-200 bg-white p-6 shadow-sm">
          <div>
            <h3 className="text-lg font-semibold">{tab === 'actions' ? 'Action Plans' : 'Progress'}</h3>
            <p className="text-sm text-slate-500">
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
                      ? 'border-blue-700 bg-blue-50 text-blue-900'
                      : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                  }`}
                >
                  <span className="block text-sm font-semibold">{label}</span>
                  <span className="mt-1 block text-xs opacity-80">{description}</span>
                </button>
              ))}
          </div>
          )}
          {actionSection === 'validate' && canReviewProgress(selectedPlan) && (
            <div className="space-y-4 rounded-xl border border-slate-200 bg-slate-50 p-4">
              <div>
                <h4 className="font-semibold">Progress Validation Dashboard</h4>
                <p className="text-sm text-slate-600">
                  Review submitted progress updates and track validation decisions.
                </p>
              </div>

              {validationQueueLoading && (
                <p role="status" className="text-sm text-slate-600">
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
                            ? 'border-blue-700 bg-blue-50'
                            : 'border-slate-200 bg-white'
                        }`}
                      >
                        <span className="block text-sm text-slate-600">{label}</span>
                        <span className="mt-1 block text-2xl font-bold text-slate-900">
                          {validationQueue.filter(
                            (update) => update.validation_status === status
                          ).length}
                        </span>
                      </button>
                    ))}
                  </div>

                  <p className="text-sm text-slate-600">
                    Showing {validationFilter.replaceAll('_', ' ')} submissions.
                  </p>

                  {validationQueue.filter(
                    (update) => update.validation_status === validationFilter
                  ).length === 0 && (
                    <p className="rounded-lg bg-white p-4 text-sm text-slate-500">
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
                          className="rounded-lg border border-slate-200 bg-white p-4"
                        >
                          <div className="flex flex-wrap items-start justify-between gap-3">
                            <div className="min-w-0 flex-1">
                              <p className="font-semibold text-slate-900">
                                {update.action_reference_no || 'Action'}: {update.action_title}
                              </p>
                              <p className="mt-1 text-sm text-slate-600">
                                Reported progress: {update.progress_percent}%
                              </p>
                              <p className="mt-1 text-xs text-slate-500">
                                Submitted: {update.created_at
                                  ? new Date(update.created_at).toLocaleString()
                                  : 'Date unavailable'}
                              </p>
                              {update.notes && (
                                <p className="mt-2 whitespace-pre-wrap text-sm text-slate-600">
                                  {update.notes}
                                </p>
                              )}
                              {update.review_notes && (
                                <p className="mt-2 text-sm text-slate-600">
                                  Review feedback: {update.review_notes}
                                </p>
                              )}
                            </div>
                            <span className="rounded-full bg-slate-100 px-3 py-1 text-xs font-semibold text-slate-700">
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
                            className="mt-3 rounded-lg border border-blue-700 px-3 py-2 text-sm text-blue-700"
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
          {actionMessage && <p role="status" className="rounded-lg bg-green-50 p-3 text-sm text-green-700">{actionMessage}</p>}

          {actionSection === "manage" && canEditPlan(selectedPlan) && (
            <form onSubmit={saveAction} className="space-y-4 rounded-xl border border-slate-200 bg-slate-50 p-4">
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
                  {!assigneesError && assignees.length === 0 && <span className="mt-1 block text-xs text-slate-500">No eligible users found. You may leave this unassigned.</span>}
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
                  className="rounded-lg bg-blue-700 px-5 py-3 text-white disabled:opacity-50">
                  {actionBusy ? 'Saving...' : editingActionId ? 'Update Action' : 'Save Action'}
                </button>
                {editingActionId && <button type="button" onClick={clearActionForm}
                  className="rounded-lg border border-slate-300 px-5 py-3">Cancel Edit</button>}
              </div>
            </form>
          )}

          <div className="space-y-3">
            <h4 className="font-semibold">Saved Action Plans ({actions.length})</h4>
            {actionsLoading && <p className="text-sm text-slate-500">Loading action plans...</p>}
            {!actionsLoading && actions.length === 0 && !actionsError && !actionsLoadError &&
              <p className="text-sm text-slate-500">No action plans saved for this CQI plan yet.</p>}
            {actions.map((item, index) => (
              <div key={item.id} id={`progress-action-${item.id}`} className="scroll-mt-6 space-y-3 rounded-lg border border-slate-200 p-4">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0 flex-1">
                    <p className="font-semibold">{item.reference_no || `Action ${index + 1}`}: {item.title}</p>
                    {item.description && <p className="mt-1 whitespace-pre-wrap text-sm text-slate-600">{item.description}</p>}
                    <p className="mt-2 text-sm text-slate-600">
                      Objective: {savedObjectives.find((obj) => obj.id === item.objective_id)?.statement || 'Not linked'}
                    </p>
                    {actionSection === 'validate' && item.latest_progress_validation_status === 'pending' && (
                      <span className="mt-2 inline-flex rounded-full bg-amber-100 px-3 py-1 text-xs font-semibold text-amber-800">
                        Pending Review
                      </span>
                    )}
                    <div className="mt-2 flex flex-wrap gap-x-5 gap-y-1 text-sm text-slate-600">
                      <span>Assigned to: {assignees.find((u) => u.id === item.assigned_to)?.full_name || (item.assigned_to ? 'Assigned user' : 'Not assigned')}</span>
                      <span>Due: {item.due_date ? String(item.due_date).slice(0, 10) : 'Not set'}</span>
                      <span>Status: {prettyStatus(item.status)}</span>
                    </div>
                  </div>
                  {actionSection === "manage" && canEditPlan(selectedPlan) &&
                    <button type="button" onClick={() => editAction(item)}
                      className="rounded-lg bg-blue-50 px-3 py-2 text-sm text-blue-700">Edit Action</button>}
                </div>
                <div>
                  <div className="mb-1 flex justify-between text-sm">
                    <span>Validated Progress</span>
                    <span>{item.validated_progress_percent ?? 0}%</span>
                  </div>
                  <div className="h-2.5 overflow-hidden rounded-full bg-slate-200" role="progressbar"
                    aria-label={`Validated progress for ${item.title}`}
                    aria-valuenow={Number(item.validated_progress_percent ?? 0)}
                    aria-valuemin={0} aria-valuemax={100}>
                    <div className="h-full rounded-full bg-blue-700"
                      style={{ width: `${Math.max(0, Math.min(100, Number(item.validated_progress_percent ?? 0)))}%` }} />
                  </div>
                  <div className="mt-2 flex flex-wrap gap-x-5 gap-y-1 text-xs text-slate-600">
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
                    className="rounded-lg border border-blue-700 px-3 py-2 text-sm text-blue-700">
                    {progressActionId === item.id
                      ? 'Close Progress'
                      : actionSection === 'validate' ? 'Review Progress' : 'View / Update Progress'}
                  </button>
                )}
                {progressActionId === item.id && (
                  <div className="space-y-3 rounded-lg bg-slate-50 p-4">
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
                          className="rounded-lg bg-blue-700 px-4 py-2 text-sm text-white disabled:opacity-50">
                          {actionBusy ? 'Saving...' : 'Save Progress Update'}
                        </button>
                      </form>
                    )}
                    <h5 className="text-sm font-semibold">Progress History</h5>
                    {progressLoading && <p className="text-sm text-slate-500">Loading updates...</p>}
                    {!progressLoading && progressHistory.length === 0 &&
                      <p className="text-sm text-slate-500">No progress updates recorded yet.</p>}
                    {progressHistory.map((update) => (
                      <div key={update.id} className="rounded-lg border border-slate-200 bg-white p-3 text-sm">
                        <p className="font-medium">{update.progress_percent}%
                          {update.created_at ? ` · ${new Date(update.created_at).toLocaleString()}` : ''}
                        </p>
                        {update.notes && <p className="mt-1 whitespace-pre-wrap text-slate-600">{update.notes}</p>}
                        <p className="mt-2 text-xs font-semibold text-slate-700">
                          Validation: {{
                            pending: 'Pending Review',
                            validated: 'Validated',
                            returned: 'Returned',
                            self_reported: 'Self Reported',
                          }[update.validation_status] || 'Not Available'}
                        </p>
                        {update.review_notes && (
                          <p className="mt-1 whitespace-pre-wrap text-sm text-slate-600">
                            Review feedback: {update.review_notes}
                          </p>
                        )}
                        {update.reviewed_at && (
                          <p className="mt-1 text-xs text-slate-500">
                            Reviewed: {new Date(update.reviewed_at).toLocaleString()}
                          </p>
                        )}
                        {actionSection === 'validate'
                          && canReviewProgress(selectedPlan)
                          && update.validation_status === 'pending'
                          && Boolean(currentUserId)
                          && String(update.updated_by) !== String(currentUserId) && (
                            <div className="mt-3 space-y-2 border-t border-slate-200 pt-3">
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
                                  className="rounded-lg bg-green-700 px-3 py-2 text-sm text-white disabled:opacity-50"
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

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

  // Only a Facility CQI Focal Person creates plans, and only for their facility.
  const isFocalForFacility = (facilityId) =>
    hasFacilityRole('facility_focal', facilityId);
  const canCreatePlans = roles.some((assignment) =>
    (assignment.roleCode ?? assignment.code ?? assignment.role_code) === 'facility_focal');

  const [facilities, setFacilities] = useState([]);




  const [templates, setTemplates] = useState([]);

  const [form, setForm] = useState({

    facility_id: '',

    template_version_id: '',

    title: '',

    description: '',

  });

  const [selectedPlan, setSelectedPlan] = useState(null);

  const [savedObjectives, setSavedObjectives] = useState([]);
  const [objectivesLoading, setObjectivesLoading] = useState(false);
  const [objectivesReload, setObjectivesReload] = useState(0);
  const [aiEnabled, setAiEnabled] = useState(false);
  const [objectivesError, setObjectivesError] = useState('');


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

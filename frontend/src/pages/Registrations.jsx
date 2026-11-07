
import { useCallback, useEffect, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  ChevronDown,
  MapPin,
  Pencil,
  RefreshCw,
  ShieldCheck,
  Users,
  X
} from 'lucide-react';

const API_BASE =
  import.meta.env.VITE_API_BASE_URL ||
  'http://localhost:4000/api';

// Mirrors backend/src/modules/shared/permissions.js. The backend enforces
// these rules; this list only decides what the form offers.
const ROLES = [
  { value: 'facility_focal', label: 'Facility CQI Focal Person', scopes: ['facility'] },
  { value: 'facility_team_member', label: 'Facility CQI Team Member', scopes: ['facility'] },
  { value: 'lga_supervisor', label: 'LGA CQI Supervisor', scopes: ['lga'] },
  { value: 'me_officer', label: 'M&E Officer', scopes: ['state', 'lga', 'national'] },
  { value: 'state_coordinator', label: 'State CQI Coordinator', scopes: ['state'], superAdminOnly: true },
  { value: 'state_admin', label: 'State Administrator', scopes: ['state'], superAdminOnly: true },
  { value: 'gon_administrator', label: 'GON Administrator', scopes: ['state'], superAdminOnly: true },
  { value: 'national_admin', label: 'National Administrator', scopes: ['national'], superAdminOnly: true }
];

const scopesFor = (roleCode, isSuperAdmin) =>
  (ROLES.find(role => role.value === roleCode)?.scopes || ['facility'])
    .filter(scope => isSuperAdmin || scope !== 'national');

const SCOPE_LABELS = {
  national: 'National',
  state: 'State',
  lga: 'LGA',
  facility: 'Facility'
};

const PAGE_SIZES = [20, 50, 100, 500];

const fieldClass =
  'w-full rounded-xl border-2 border-[#a5cbbf] bg-white px-4 py-3 text-sm text-[#123f3a] outline-none focus:border-[#087f73] focus:ring-2 focus:ring-[#087f73]/15 disabled:cursor-not-allowed disabled:bg-[#f2f8f6] disabled:text-[#819a92]';

const primaryButton =
  'inline-flex items-center justify-center gap-2 rounded-xl bg-[#087f73] px-5 py-3 text-sm font-semibold text-white hover:bg-[#066b61] disabled:cursor-not-allowed disabled:opacity-50';

const secondaryButton =
  'inline-flex items-center justify-center gap-2 rounded-xl border border-[#a5cbbf] bg-white px-4 py-2.5 text-sm font-medium text-[#123f3a] hover:bg-[#edf6f2] disabled:opacity-50';

function registrationId(item) {
  return item.registration_id || item.registrationId || item.id;
}

function userId(item) {
  return item.user_id || item.userId;
}

function reference(item) {
  return (
    item.reference_code ||
    item.referenceCode ||
    item.registration_reference ||
    item.registrationReference ||
    null
  );
}

function applicantName(item) {
  return item.full_name || item.fullName || 'Unknown applicant';
}

function locationName(item, type) {
  return (
    item[`requested_${type}_name`] ||
    item[`${type}_name`] ||
    item[`${type}Name`] ||
    'Not specified'
  );
}

function locationId(item, type) {
  return (
    item[`requested_${type}_id`] ||
    item[`${type}_id`] ||
    item[`${type}Id`] ||
    ''
  );
}

function roleLabel(code) {
  if (code === 'super_admin') return 'Super Administrator';
  return ROLES.find(role => role.value === code)?.label || code;
}

function responseItems(data, key) {
  if (Array.isArray(data)) return data;
  if (Array.isArray(data?.[key])) return data[key];
  if (Array.isArray(data?.data)) return data.data;
  if (Array.isArray(data?.items)) return data.items;
  return [];
}

function initialForm() {
  return {
    roleCode: 'facility_focal',
    scopeType: 'facility',
    stateId: '',
    lgaId: '',
    facilityId: '',
    reason: ''
  };
}

export default function Registrations({ token, onSessionExpired, isSuperAdmin = false }) {
  const assignableRoles = ROLES.filter(role => isSuperAdmin || !role.superAdminOnly);
  const [registrations, setRegistrations] = useState([]);
  const [status, setStatus] = useState('pending');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(20);
  const [total, setTotal] = useState(0);

  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [selected, setSelected] = useState(null);
  const [mode, setMode] = useState(null);
  const [form, setForm] = useState(initialForm());

  const [assignmentsByUser, setAssignmentsByUser] = useState({});
  const [assignmentsLoading, setAssignmentsLoading] = useState(false);
  const [selectedAssignmentId, setSelectedAssignmentId] = useState('');

  const [states, setStates] = useState([]);
  const [lgas, setLgas] = useState([]);
  const [facilities, setFacilities] = useState([]);

  const [loadingStates, setLoadingStates] = useState(false);
  const [loadingLgas, setLoadingLgas] = useState(false);
  const [loadingFacilities, setLoadingFacilities] = useState(false);

  const [error, setError] = useState('');
  const [message, setMessage] = useState('');

  const request = useCallback(async (path, options = {}) => {
    const response = await fetch(`${API_BASE}${path}`, {
      ...options,
      headers: {
        Authorization: `Bearer ${token}`,
        ...(options.body ? { 'Content-Type': 'application/json' } : {}),
        ...options.headers
      }
    });

    if (response.status === 401) {
      onSessionExpired?.();
      throw new Error('Your session has expired. Please sign in again.');
    }

    const contentType = response.headers.get('content-type') || '';
    const data = contentType.includes('application/json')
      ? await response.json()
      : await response.text();

    if (!response.ok) {
      throw new Error(
        typeof data === 'object'
          ? data.error || data.message || `HTTP ${response.status}`
          : data || `HTTP ${response.status}`
      );
    }

    return data;
  }, [token, onSessionExpired]);

  const loadRegistrations = useCallback(async () => {
    setLoading(true);
    setError('');

    try {
      const query = new URLSearchParams({
        status,
        page: String(page),
        pageSize: String(pageSize)
      });

      const data = await request(
        `/admin/registrations?${query.toString()}`
      );

      const rows = responseItems(data, 'registrations');
      setRegistrations(rows);
      setTotal(Number(data.total ?? data.pagination?.total ?? rows.length));
    } catch (err) {
      setError(err.message);
      setRegistrations([]);
      setTotal(0);
    } finally {
      setLoading(false);
    }
  }, [request, status, page, pageSize]);

  useEffect(() => {
    async function refreshRegistrations() {
      await loadRegistrations();
    }

    refreshRegistrations();
  }, [loadRegistrations]);

  // Fetch current roles for approved users.
  useEffect(() => {
    if (status !== 'approved' || !registrations.length) {
      return;
    }

    let cancelled = false;

    async function loadAssignments() {
      setAssignmentsLoading(true);

      const results = await Promise.all(
        registrations.map(async item => {
          const id = userId(item);
          if (!id) return [null, { assignments: [], error: 'Missing user ID' }];

          try {
            const data = await request(
              `/admin/users/${encodeURIComponent(id)}/assignments`
            );
            return [id, { assignments: data.assignments || [] }];
          } catch (err) {
            return [id, { assignments: [], error: err.message }];
          }
        })
      );

      if (!cancelled) {
        setAssignmentsByUser(
          Object.fromEntries(results.filter(([id]) => id))
        );
        setAssignmentsLoading(false);
      }
    }

    loadAssignments();

    return () => {
      cancelled = true;
    };
  }, [registrations, status, request]);

  // Load states when a form is open.
  useEffect(() => {
    if (!selected || form.scopeType === 'national') return;

    const controller = new AbortController();

    async function loadStates() {
      setLoadingStates(true);

      try {
        const response = await fetch(
          `${API_BASE}/auth/registration/states`,
          { signal: controller.signal }
        );

        if (!response.ok) throw new Error('Could not load states.');

        const data = await response.json();
        if (!controller.signal.aborted) {
          setStates(responseItems(data, 'states'));
        }
      } catch (err) {
        if (err.name !== 'AbortError') setError(err.message);
      } finally {
        if (!controller.signal.aborted) setLoadingStates(false);
      }
    }

    loadStates();
    return () => controller.abort();
  }, [selected, form.scopeType]);

  // Load LGAs for the selected state.
  useEffect(() => {
    const controller = new AbortController();

    if (
      !selected ||
      !form.stateId ||
      !['lga', 'facility'].includes(form.scopeType)
    ) {
      return () => controller.abort();
    }

    async function loadLgas() {
      setLoadingLgas(true);

      try {
        const response = await fetch(
          `${API_BASE}/auth/registration/lgas?state_id=${encodeURIComponent(form.stateId)}`,
          { signal: controller.signal }
        );

        if (!response.ok) throw new Error('Could not load LGAs.');

        const data = await response.json();
        if (!controller.signal.aborted) {
          setLgas(responseItems(data, 'lgas'));
        }
      } catch (err) {
        if (err.name !== 'AbortError') setError(err.message);
      } finally {
        if (!controller.signal.aborted) setLoadingLgas(false);
      }
    }

    loadLgas();
    return () => controller.abort();
  }, [selected, form.stateId, form.scopeType]);

  // Load facilities for the selected LGA.
  useEffect(() => {
    const controller = new AbortController();

    if (
      !selected ||
      !form.lgaId ||
      form.scopeType !== 'facility'
    ) {
      return () => controller.abort();
    }

    async function loadFacilities() {
      setLoadingFacilities(true);

      try {
        const response = await fetch(
          `${API_BASE}/auth/registration/facilities?lga_id=${encodeURIComponent(form.lgaId)}`,
          { signal: controller.signal }
        );

        if (!response.ok) throw new Error('Could not load facilities.');

        const data = await response.json();
        if (!controller.signal.aborted) {
          setFacilities(responseItems(data, 'facilities'));
        }
      } catch (err) {
        if (err.name !== 'AbortError') setError(err.message);
      } finally {
        if (!controller.signal.aborted) setLoadingFacilities(false);
      }
    }

    loadFacilities();
    return () => controller.abort();
  }, [selected, form.lgaId, form.scopeType]);

  function closeForm() {
    setSelected(null);
    setMode(null);
    setSelectedAssignmentId('');
    setForm(initialForm());
  }

  function openApproval(item) {
    setSelected(item);
    setMode('approve');
    setSelectedAssignmentId('');
    setForm({
      ...initialForm(),
      stateId: locationId(item, 'state'),
      lgaId: locationId(item, 'lga'),
      facilityId: locationId(item, 'facility')
    });
    setError('');
    setMessage('');
  }

  function applyAssignment(assignment) {
    if (!assignment) return;

    setSelectedAssignmentId(assignment.id);
    setForm({
      roleCode: assignment.role_code,
      scopeType: assignment.scope_type,
      stateId: assignment.state_id || assignment.resolved_state_id || '',
      lgaId: assignment.lga_id || '',
      facilityId: assignment.facility_id || '',
      reason: ''
    });
  }

  function openEdit(item) {
    const assignments = assignmentsByUser[userId(item)]?.assignments || [];
    const editable = assignments.filter(a => a.canEdit);

    if (!editable.length) {
      setError('No editable role assignment is available for this user.');
      return;
    }

    setSelected(item);
    setMode('edit');
    applyAssignment(editable[0]);
    setError('');
    setMessage('');
  }

  function changeRole(roleCode) {
    const scopeType = scopesFor(roleCode, isSuperAdmin)[0];

    setForm(current => ({
      ...current,
      roleCode,
      scopeType,
      stateId: scopeType === 'national' ? '' : current.stateId,
      lgaId: ['lga', 'facility'].includes(scopeType) ? current.lgaId : '',
      facilityId: scopeType === 'facility' ? current.facilityId : ''
    }));
  }

  function changeScope(scopeType) {
    setForm(current => ({
      ...current,
      scopeType,
      stateId: scopeType === 'national' ? '' : current.stateId,
      lgaId: ['lga', 'facility'].includes(scopeType) ? current.lgaId : '',
      facilityId: scopeType === 'facility' ? current.facilityId : ''
    }));
  }

  function changeState(stateId) {
    setLgas([]);
    setFacilities([]);
    setLoadingLgas(false);
    setLoadingFacilities(false);

    setForm(current => ({
      ...current,
      stateId,
      lgaId: '',
      facilityId: ''
    }));
  }

  function changeLga(lgaId) {
    setFacilities([]);
    setLoadingFacilities(false);

    setForm(current => ({
      ...current,
      lgaId,
      facilityId: ''
    }));
  }

  async function saveForm() {
    if (!selected || saving) return;

    if (form.scopeType !== 'national' && !form.stateId) {
      setError('Please select a State.');
      return;
    }

    if (['lga', 'facility'].includes(form.scopeType) && !form.lgaId) {
      setError('Please select an LGA.');
      return;
    }

    if (form.scopeType === 'facility' && !form.facilityId) {
      setError('Please select a Health Facility.');
      return;
    }

    if (mode === 'edit' && form.reason.trim().length < 5) {
      setError('Please provide a reason of at least 5 characters.');
      return;
    }

    if (loadingStates || loadingLgas || loadingFacilities) {
      setError('Please wait for the geographic options to finish loading.');
      return;
    }

    const payload = {
      roleCode: form.roleCode,
      scopeType: form.scopeType
    };

    if (form.scopeType === 'state') {
      payload.stateId = form.stateId;
    } else if (form.scopeType === 'lga') {
      payload.lgaId = form.lgaId;
    } else if (form.scopeType === 'facility') {
      payload.facilityId = form.facilityId;
    }

    if (mode === 'edit') {
      payload.reason = form.reason.trim();
    }

    setSaving(true);
    setError('');
    setMessage('');

    try {
      if (mode === 'approve') {
        await request(
          `/admin/registrations/${encodeURIComponent(registrationId(selected))}/approve`,
          {
            method: 'POST',
            body: JSON.stringify(payload)
          }
        );

        setMessage('Registration approved and role assigned successfully.');
      } else {
        await request(
          `/admin/users/${encodeURIComponent(userId(selected))}/assignments/${encodeURIComponent(selectedAssignmentId)}`,
          {
            method: 'PUT',
            body: JSON.stringify(payload)
          }
        );

        setMessage('User role and geographic assignment updated successfully.');
      }

      closeForm();
      await loadRegistrations();
    } catch (err) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  }

  const totalPages = Math.max(1, Math.ceil(total / pageSize));

  const currentAssignments =
    mode === 'edit'
      ? (assignmentsByUser[userId(selected)]?.assignments || [])
          .filter(a => a.canEdit)
      : [];

  const isBusy =
    saving || loadingStates || loadingLgas || loadingFacilities;

  return (
    <div className="space-y-6 text-[#123f3a]">

      {/* PAGE HEADING */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-2xl font-bold">User Registrations</h2>
          <p className="mt-1 text-sm text-[#65857e]">
            Review registrations, approve accounts and manage assigned roles.
          </p>
        </div>

        <button
          type="button"
          onClick={loadRegistrations}
          disabled={loading}
          className={secondaryButton}
        >
          <RefreshCw size={17} className={loading ? 'animate-spin' : ''} />
          Refresh
        </button>
      </div>

      {/* FEEDBACK */}
      {error && (
        <div
          role="alert"
          className="flex items-start gap-3 rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-700"
        >
          <AlertCircle size={19} className="shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {message && (
        <div
          role="status"
          className="flex items-center gap-3 rounded-xl border border-[#a5cbbf] bg-[#eaf7f1] p-4 text-sm text-[#087f73]"
        >
          <CheckCircle2 size={19} />
          <span>{message}</span>
        </div>
      )}

      {/* FILTERS */}
      <div className="rounded-2xl border border-[#dce9e4] bg-white p-5 shadow-sm">
        <div className="flex flex-wrap items-end gap-4">
          <div>
            <label
              htmlFor="registrationStatus"
              className="mb-2 block text-sm font-semibold"
            >
              Registration status
            </label>
            <select
              id="registrationStatus"
              value={status}
              onChange={event => {
                setStatus(event.target.value);
                setAssignmentsByUser({});
                setPage(1);
                closeForm();
              }}
              className={fieldClass}
            >
              <option value="pending">Pending</option>
              <option value="approved">Approved</option>
              <option value="rejected">Rejected</option>
            </select>
          </div>

          <div>
            <label
              htmlFor="registrationPageSize"
              className="mb-2 block text-sm font-semibold"
            >
              Records per page
            </label>
            <select
              id="registrationPageSize"
              value={pageSize}
              onChange={event => {
                setPageSize(Number(event.target.value));
                setPage(1);
                closeForm();
              }}
              className={fieldClass}
            >
              {PAGE_SIZES.map(size => (
                <option key={size} value={size}>{size}</option>
              ))}
            </select>
          </div>
        </div>
      </div>

      {/* REGISTRATION TABLE */}
      <div className="overflow-hidden rounded-2xl border border-[#dce9e4] bg-white shadow-sm">
        <div className="flex items-center gap-3 border-b border-[#dce9e4] px-5 py-4">
          <Users size={19} className="text-[#087f73]" />
          <h3 className="font-semibold capitalize">
            {status} Registrations
          </h3>
          <span className="ml-auto text-sm text-[#65857e]">
            {total} records
          </span>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="bg-[#f5faf8] text-[#456c63]">
              <tr>
                <th className="p-4">Applicant</th>
                <th className="p-4">State</th>
                <th className="p-4">LGA</th>
                <th className="p-4">Facility</th>
                {status === 'approved' && (
                  <th className="p-4">Assigned Role</th>
                )}
                <th className="p-4">Action</th>
              </tr>
            </thead>

            <tbody>
              {loading ? (
                <tr>
                  <td
                    colSpan={status === 'approved' ? 6 : 5}
                    className="p-8 text-center"
                  >
                    Loading registrations...
                  </td>
                </tr>
              ) : registrations.length === 0 ? (
                <tr>
                  <td
                    colSpan={status === 'approved' ? 6 : 5}
                    className="p-8 text-center text-[#65857e]"
                  >
                    No {status} registrations found.
                  </td>
                </tr>
              ) : (
                registrations.map(item => {
                  const id = userId(item);
                  const roleData = assignmentsByUser[id];
                  const assignments = roleData?.assignments || [];
                  const editable = assignments.some(a => a.canEdit);

                  return (
                    <tr
                      key={registrationId(item)}
                      className="border-t border-[#e6efeb]"
                    >
                      <td className="p-4">
                        <p className="font-semibold">
                          {applicantName(item)}
                        </p>
                        <p className="mt-1 text-xs text-[#65857e]">
                          {item.email || ''}
                        </p>
                        {reference(item) && (
                          <p className="mt-1 text-xs font-medium text-[#087f73]">
                            Ref: {reference(item)}
                          </p>
                        )}
                      </td>

                      <td className="p-4">
                        {locationName(item, 'state')}
                      </td>
                      <td className="p-4">
                        {locationName(item, 'lga')}
                      </td>
                      <td className="p-4">
                        {locationName(item, 'facility')}
                      </td>

                      {status === 'approved' && (
                        <td className="p-4">
                          {assignmentsLoading && !roleData ? (
                            <span className="text-[#65857e]">
                              Loading roles...
                            </span>
                          ) : roleData?.error ? (
                            <span
                              className="text-amber-700"
                              title={roleData.error}
                            >
                              Role unavailable
                            </span>
                          ) : assignments.length ? (
                            <div className="space-y-1">
                              {assignments.map(assignment => (
                                <div key={assignment.id}>
                                  <span className="font-medium">
                                    {roleLabel(assignment.role_code)}
                                  </span>
                                  <p className="text-xs text-[#65857e]">
                                    {assignment.scope_type === 'national'
                                      ? 'National'
                                      : assignment.facility_name ||
                                        assignment.lga_name ||
                                        assignment.state_name ||
                                        SCOPE_LABELS[assignment.scope_type]}
                                  </p>
                                </div>
                              ))}
                            </div>
                          ) : (
                            <span className="text-[#65857e]">
                              No accessible roles
                            </span>
                          )}
                        </td>
                      )}

                      <td className="p-4">
                        {status === 'pending' ? (
                          <button
                            type="button"
                            onClick={() => openApproval(item)}
                            className={primaryButton}
                          >
                            Review
                          </button>
                        ) : status === 'approved' ? (
                          editable ? (
                            <button
                              type="button"
                              onClick={() => openEdit(item)}
                              className={secondaryButton}
                            >
                              <Pencil size={15} />
                              Edit Role
                            </button>
                          ) : (
                            <span className="text-xs text-[#65857e]">
                              No edit permission
                            </span>
                          )
                        ) : (
                          <span className="capitalize text-[#65857e]">
                            {status}
                          </span>
                        )}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>

        {/* PAGINATION */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[#dce9e4] p-4">
          <span className="text-sm text-[#65857e]">
            Page {page} of {totalPages}
          </span>

          <div className="flex gap-2">
            <button
              type="button"
              disabled={page <= 1 || loading}
              onClick={() => {
                setPage(current => Math.max(1, current - 1));
                closeForm();
              }}
              className={secondaryButton}
            >
              Previous
            </button>
            <button
              type="button"
              disabled={page >= totalPages || loading}
              onClick={() => {
                setPage(current => current + 1);
                closeForm();
              }}
              className={secondaryButton}
            >
              Next
            </button>
          </div>
        </div>
      </div>

      {/* APPROVAL / EDIT PANEL */}
      {selected && (
        <div className="space-y-6 rounded-2xl border-2 border-[#a5cbbf] bg-white p-5 shadow-sm md:p-6">

          <div className="flex flex-wrap items-start justify-between gap-4">
            <div>
              <h3 className="text-xl font-bold">
                {mode === 'edit'
                  ? 'Edit User Role'
                  : 'Review Registration'}
              </h3>
              <p className="mt-1 text-sm text-[#65857e]">
                {applicantName(selected)} ({selected.email})
              </p>
              {reference(selected) && (
                <p className="mt-1 text-xs text-[#087f73]">
                  Reference: {reference(selected)}
                </p>
              )}
            </div>

            <button
              type="button"
              disabled={saving}
              onClick={closeForm}
              className={secondaryButton}
            >
              <X size={16} />
              Close
            </button>
          </div>

          {/* MULTIPLE ASSIGNMENTS */}
          {mode === 'edit' && currentAssignments.length > 1 && (
            <div>
              <label
                htmlFor="assignmentToEdit"
                className="mb-2 block text-sm font-semibold"
              >
                Select existing assignment to edit
              </label>
              <select
                id="assignmentToEdit"
                value={selectedAssignmentId}
                onChange={event => {
                  const assignment = currentAssignments.find(
                    a => a.id === event.target.value
                  );
                  applyAssignment(assignment);
                }}
                disabled={saving}
                className={fieldClass}
              >
                {currentAssignments.map(assignment => (
                  <option key={assignment.id} value={assignment.id}>
                    {roleLabel(assignment.role_code)} -{' '}
                    {assignment.facility_name ||
                      assignment.lga_name ||
                      assignment.state_name ||
                      'National'}
                  </option>
                ))}
              </select>
            </div>
          )}

          {/* ROLE AND SCOPE */}
          <div className="grid gap-4 md:grid-cols-2">
            <div>
              <label
                htmlFor="assignedRole"
                className="mb-2 block text-sm font-semibold"
              >
                {mode === 'edit' ? 'New role' : 'Assign role'}
              </label>
              <select
                id="assignedRole"
                value={form.roleCode}
                onChange={event => changeRole(event.target.value)}
                disabled={saving}
                className={fieldClass}
              >
                {assignableRoles.map(role => (
                  <option key={role.value} value={role.value}>
                    {role.label}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label
                htmlFor="assignedScope"
                className="mb-2 block text-sm font-semibold"
              >
                Geographic scope
              </label>
              <div className="relative">
                <select
                  id="assignedScope"
                  value={form.scopeType}
                  onChange={event => changeScope(event.target.value)}
                  disabled={saving}
                  className={fieldClass}
                >
                  {scopesFor(form.roleCode, isSuperAdmin).map(value => (
                    <option key={value} value={value}>
                      {SCOPE_LABELS[value]}
                    </option>
                  ))}
                </select>
                <ChevronDown
                  size={15}
                  className="pointer-events-none absolute right-8 top-4 hidden text-[#65857e]"
                />
              </div>
            </div>
          </div>

          {/* GEOGRAPHIC ASSIGNMENT */}
          {form.scopeType !== 'national' ? (
            <div className="space-y-5 border-t border-[#dce9e4] pt-5">
              <div className="flex items-center gap-2">
                <MapPin size={19} className="text-[#087f73]" />
                <h4 className="font-semibold">Geographic Assignment</h4>
              </div>

              <div className="grid gap-5 md:grid-cols-2">
                <div>
                  <label
                    htmlFor="assignedState"
                    className="mb-2 block text-sm font-semibold"
                  >
                    State *
                  </label>
                  <select
                    id="assignedState"
                    value={form.stateId}
                    onChange={event => changeState(event.target.value)}
                    disabled={loadingStates || saving}
                    className={fieldClass}
                  >
                    <option value="">
                      {loadingStates ? 'Loading States...' : 'Select State'}
                    </option>
                    {states.map(state => (
                      <option key={state.id} value={state.id}>
                        {state.name}
                      </option>
                    ))}
                  </select>
                </div>

                {['lga', 'facility'].includes(form.scopeType) && (
                  <div>
                    <label
                      htmlFor="assignedLga"
                      className="mb-2 block text-sm font-semibold"
                    >
                      LGA *
                    </label>
                    <select
                      id="assignedLga"
                      value={form.lgaId}
                      onChange={event => changeLga(event.target.value)}
                      disabled={!form.stateId || loadingLgas || saving}
                      className={fieldClass}
                    >
                      <option value="">
                        {loadingLgas ? 'Loading LGAs...' : 'Select LGA'}
                      </option>
                      {lgas.map(lga => (
                        <option key={lga.id} value={lga.id}>
                          {lga.name}
                        </option>
                      ))}
                    </select>
                  </div>
                )}

                {form.scopeType === 'facility' && (
                  <div className="md:col-span-2">
                    <label
                      htmlFor="assignedFacility"
                      className="mb-2 block text-sm font-semibold"
                    >
                      Health Facility *
                    </label>
                    <select
                      id="assignedFacility"
                      value={form.facilityId}
                      onChange={event => setForm(current => ({
                        ...current,
                        facilityId: event.target.value
                      }))}
                      disabled={!form.lgaId || loadingFacilities || saving}
                      className={fieldClass}
                    >
                      <option value="">
                        {loadingFacilities
                          ? 'Loading Facilities...'
                          : 'Select Health Facility'}
                      </option>
                      {facilities.map(facility => (
                        <option key={facility.id} value={facility.id}>
                          {facility.name}
                        </option>
                      ))}
                    </select>
                  </div>
                )}
              </div>
            </div>
          ) : (
            <div className="rounded-xl bg-[#edf6f2] p-4">
              <p className="text-sm font-semibold">
                National geographic coverage
              </p>
              <p className="mt-1 text-xs text-[#65857e]">
                This role is not restricted to a particular State, LGA
                or Health Facility.
              </p>
            </div>
          )}

          {/* REASON FOR ROLE CHANGE */}
          {mode === 'edit' && (
            <div>
              <label
                htmlFor="roleChangeReason"
                className="mb-2 block text-sm font-semibold"
              >
                Reason for role change *
              </label>
              <textarea
                id="roleChangeReason"
                rows={3}
                maxLength={2000}
                value={form.reason}
                onChange={event => setForm(current => ({
                  ...current,
                  reason: event.target.value
                }))}
                placeholder="Explain why this user's role or geographic assignment is changing..."
                disabled={saving}
                className={fieldClass}
              />
              <p className="mt-1 text-xs text-[#65857e]">
                At least 5 characters. This reason will be recorded
                in the audit log.
              </p>
            </div>
          )}

          {/* SECURITY NOTICE */}
          <div className="flex items-start gap-3 rounded-xl bg-[#edf6f2] p-4">
            <ShieldCheck
              size={20}
              className="shrink-0 text-[#087f73]"
            />
            <p className="text-xs leading-6 text-[#456c63]">
              {mode === 'edit'
                ? 'Role changes affect which CQI records a user can access. Confirm the new role, geographic assignment and reason before saving. The backend enforces administrator permissions.'
                : 'Confirm the applicant identity, assigned role and geographic scope before approval. These permissions determine which records and CQI plans the user can access.'}
            </p>
          </div>

          {/* ACTIONS */}
          <div className="flex flex-wrap gap-3">
            <button
              type="button"
              onClick={saveForm}
              disabled={isBusy}
              className={primaryButton}
            >
              <CheckCircle2 size={18} />
              {saving
                ? 'Saving...'
                : mode === 'edit'
                  ? 'Save Role Changes'
                  : 'Approve Registration'}
            </button>

            <button
              type="button"
              onClick={closeForm}
              disabled={saving}
              className={secondaryButton}
            >
              Cancel
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

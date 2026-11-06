import { useCallback, useEffect, useState } from 'react';
import {
  Activity,
  CalendarClock,
  ClipboardList,
  Clock3,
  ListChecks,
  Target,
  TrendingUp,
  UserRound
} from 'lucide-react';

const BASE = 'http://localhost:4000/api';

function MetricCard({ label, value, description, Icon }) {
  return (
    <div className="rounded-2xl border border-[#dce9e4] bg-white p-5 shadow-sm">
      <div className="flex items-center justify-between gap-3">
        <p className="text-sm font-medium text-[#65857e]">{label}</p>
        <div className="rounded-xl bg-[#eaf5f0] p-2.5 text-[#087f73]">
          <Icon size={20} />
        </div>
      </div>

      <p className="mt-4 text-3xl font-bold text-[#123f3a]">{value}</p>
      <p className="mt-2 text-xs leading-5 text-[#65857e]">
        {description}
      </p>
    </div>
  );
}

export default function Dashboard({
  user,
  roleLabel,
  locationLabel,
  token,
  roles = [],
  onSessionExpired
}) {
  const [metrics, setMetrics] = useState(null);
  const [participation, setParticipation] = useState([]);
  const [facilitySearch, setFacilitySearch] = useState('');
  const [selectedState, setSelectedState] = useState('');
  const [selectedLga, setSelectedLga] = useState('');

  const geographicSummary = {
    states: new Set(participation.map((item) => item.state)).size,
    lgas: new Set(participation.map((item) => `${item.state}:${item.lga}`)).size,
    facilities: participation.length
  };

  const lgaParticipation = Object.values(
    participation.reduce((groups, item) => {
      const key = `${item.state}:${item.lga}`;
      groups[key] ??= { key, lga: item.lga, state: item.state, count: 0 };
      groups[key].count += 1;
      return groups;
    }, {})
  ).sort((a, b) => b.count - a.count || a.lga.localeCompare(b.lga));

  const maxLgaCount = Math.max(1, ...lgaParticipation.map(({ count }) => count));

  const states = [...new Set(participation.map(({ state }) => state))].sort();
  const lgas = [...new Set(
    participation
      .filter(({ state }) => !selectedState || state === selectedState)
      .map(({ lga }) => lga)
  )].sort();

  const search = facilitySearch.trim().toLowerCase();
  const filteredParticipation = participation.filter(({ state, lga, facility }) =>
    (!selectedState || state === selectedState) &&
    (!selectedLga || lga === selectedLga) &&
    [state, lga, facility].some((value) =>
      String(value ?? '').toLowerCase().includes(search)
    )
  );
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const api = useCallback(async (path, signal) => {
    const response = await fetch(`${BASE}${path}`, {
      signal,
      headers: {
        Authorization: `Bearer ${token}`
      }
    });

    if (response.status === 401) {
      onSessionExpired();
      throw new Error('Your session has expired. Please log in again.');
    }

    const data = await response.json().catch(() => null);

    if (!response.ok) {
      throw new Error(
        data?.error ||
        (response.status === 403
          ? 'You do not have permission to view this information.'
          : `Request failed (${response.status})`)
      );
    }

    return data;
  }, [token, onSessionExpired]);

  useEffect(() => {
    const controller = new AbortController();
    let active = true;

    async function loadDashboard() {
      setLoading(true);
      setError('');
      setMetrics(null);

      try {
        const [plans, facilities, states] = await Promise.all([
          api('/cqi/plans', controller.signal),
          api('/geography/facilities', controller.signal),
          api('/geography/states', controller.signal)
        ]);

        if (!Array.isArray(plans)) {
          throw new Error('Unexpected CQI plans response.');
        }

        const results = await Promise.all(
          plans.map(async (plan) => {
            const [objectives, actions] = await Promise.all([
              api(`/cqi/plans/${plan.id}/objectives`, controller.signal),
              api(`/cqi/plans/${plan.id}/actions`, controller.signal)
            ]);

            if (!Array.isArray(objectives) || !Array.isArray(actions)) {
              throw new Error('Unexpected CQI performance data.');
            }

            return { objectives, actions };
          })
        );

        const allActions = results.flatMap((result) => result.actions);

        const today = new Date();
        const todayString = [
          today.getFullYear(),
          String(today.getMonth() + 1).padStart(2, '0'),
          String(today.getDate()).padStart(2, '0')
        ].join('-');

        const overdueActions = allActions.filter((action) => {
          const dueDate = action.due_date
            ? String(action.due_date).slice(0, 10)
            : null;

          return dueDate
            && dueDate < todayString
            && !['completed', 'cancelled'].includes(action.status);
        }).length;

        const reviewableFacilityIds = new Set(
          roles
            .filter((assignment) => {
              const roleCode =
                assignment.roleCode ??
                assignment.code ??
                assignment.role_code;

              const scopeType =
                assignment.scopeType ??
                assignment.scope_type;

              return roleCode === 'facility_focal'
                && scopeType === 'facility';
            })
            .map((assignment) =>
              String(
                assignment.facilityId ??
                assignment.facility_id
              )
            )
        );

        const reviewableActions = plans.flatMap((plan, index) => {
          if (!reviewableFacilityIds.has(String(plan.facility_id))) {
            return [];
          }

          return results[index].actions;
        });

        const pendingHistories = await Promise.all(
          reviewableActions.map(async (action) => {
            const updates = await api(
              `/cqi/actions/${action.id}/updates`,
              controller.signal
            );

            if (!Array.isArray(updates)) {
              throw new Error('Unexpected progress history response.');
            }

            return updates;
          })
        );

        const pendingValidations = pendingHistories
          .flat()
          .filter((update) =>
            update.validation_status === 'pending'
            && String(update.updated_by) !== String(user.id)
          ).length;

        const totalProgress = allActions.reduce((sum, action) => {
          const progress = Number(action.validated_progress_percent ?? 0);

          return sum + (
            Number.isFinite(progress)
              ? Math.min(100, Math.max(0, progress))
              : 0
          );
        }, 0);

        const averageProgress = allActions.length
          ? Math.round(totalProgress / allActions.length)
          : 0;

        if (active) {
          const stateNames = new Map(states.map(({ id, name }) => [id, name]));
          const facilityPlans = new Map();

          plans.forEach((plan) => {
            const key = String(plan.facility_id);
            const current = facilityPlans.get(key) ?? [];
            current.push(plan);
            facilityPlans.set(key, current);
          });

          setParticipation(
            facilities
              .filter((facility) => facilityPlans.has(String(facility.id)))
              .map((facility) => {
                const facilityId = String(facility.id);
                const matchedPlans = facilityPlans.get(facilityId);
                const statuses = [...new Set(
                  matchedPlans.map((plan) => plan.approval_status ?? 'unknown')
                )];
                const actions = plans.flatMap((plan, index) =>
                  String(plan.facility_id) === facilityId ? results[index].actions : []
                );
                const progress = actions.reduce((sum, action) => {
                  const value = Number(action.validated_progress_percent ?? 0);
                  return sum + (Number.isFinite(value)
                    ? Math.min(100, Math.max(0, value))
                    : 0);
                }, 0);

                return {
                  id: facility.id,
                  facility: facility.name,
                  lga: facility.lga_name,
                  state: stateNames.get(facility.state_id) ?? 'Unknown state',
                  plans: matchedPlans.length,
                  status: statuses.length === 1 ? statuses[0] : 'mixed',
                  progress: actions.length ? Math.round(progress / actions.length) : null
                };
              })
              .sort((a, b) => b.plans - a.plans || a.facility.localeCompare(b.facility))
          );

          setMetrics({
            plans: plans.length,
            objectives: results.reduce(
              (sum, result) => sum + result.objectives.length,
              0
            ),
            actions: allActions.length,
            averageProgress,
            pendingValidations,
            overdueActions
          });
        }
      } catch (err) {
        if (active && err.name !== 'AbortError') {
          setError(err.message);
        }
      } finally {
        if (active) {
          setLoading(false);
        }
      }
    }

    loadDashboard();

    return () => {
      active = false;
      controller.abort();
    };
  }, [api, roles, user.id]);

  return (
    <div className="space-y-6">
      {/* DASHBOARD OVERVIEW */}
      <header className="rounded-2xl border border-[#dce9e4] bg-white px-6 py-5 shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <p className="text-xs font-semibold uppercase tracking-wider text-[#087f73]">
              Healthcare Quality Improvement
            </p>
            <h3 className="mt-1 text-xl font-bold text-[#123f3a] md:text-2xl">
              Welcome, {user.fullName || 'User'}
            </h3>
            <p className="mt-1 text-sm text-[#65857e]">
              Monitor CQI plans, facility participation and improvement activities.
            </p>
          </div>

          <div className="flex items-center gap-3 rounded-xl bg-[#f2f8f5] px-4 py-3">
            <UserRound size={19} className="shrink-0 text-[#087f73]" />
            <div>
              <p className="text-xs font-semibold text-[#123f3a]">
                Your Access
              </p>
              <p className="text-xs text-[#65857e]">
                {roleLabel} {'\u00B7'} {locationLabel}
              </p>
            </div>
          </div>
        </div>
      </header>
      {/* CQI PERFORMANCE DASHBOARD */}
      <section className="space-y-4">
        <div className="flex items-center gap-3">
          <div className="rounded-xl bg-[#d9f3e8] p-3 text-[#087f73]">
            <Activity size={22} />
          </div>

          <div>
            <h4 className="text-lg font-semibold text-[#123f3a]">
              CQI Performance Dashboard
            </h4>
            <p className="text-sm text-[#65857e]">
              Current performance across your accessible CQI plans.
            </p>
          </div>
        </div>

        {loading && (
          <div role="status" className="rounded-xl border border-[#dce9e4] bg-white p-6 text-sm text-[#65857e]">
            Loading CQI performance indicators...
          </div>
        )}

        {!loading && error && (
          <div role="alert" className="rounded-xl border border-red-200 bg-red-50 p-5 text-sm text-red-700">
            Unable to load CQI dashboard: {error}
          </div>
        )}

        {!loading && !error && metrics && (
          <>
            <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
              <MetricCard
                label="CQI Plans"
                value={metrics.plans}
                description="Plans available within your assigned access."
                Icon={ClipboardList}
              />

              <MetricCard
                label="SMART Objectives"
                value={metrics.objectives}
                description="Saved objectives across accessible plans."
                Icon={Target}
              />

              <MetricCard
                label="Action Plans"
                value={metrics.actions}
                description="Activities recorded under CQI plans."
                Icon={ListChecks}
              />

              <MetricCard
                label="Accepted Progress"
                value={`${metrics.averageProgress}%`}
                description="Average accepted action progress, including validated and self-reported updates."
                Icon={TrendingUp}
              />
              <MetricCard
                label="Pending Validations"
                value={metrics.pendingValidations}
                description="Progress submissions awaiting your authorized review."
                Icon={Clock3}
              />

              <MetricCard
                label="Overdue Actions"
                value={metrics.overdueActions}
                description="Accessible activities past their due date, excluding completed and cancelled actions."
                Icon={CalendarClock}
              />
            </div>

            {metrics.plans === 0 && (
              <div className="rounded-xl border border-[#dce9e4] bg-white p-5 text-sm text-[#65857e]">
                No accessible CQI plans are available yet.
              </div>
            )}
          </>
        )}
      </section>

      {!loading && !error && metrics && (
        <section className="grid gap-4 sm:grid-cols-3">
          {[
            { label: 'Participating States', value: geographicSummary.states },
            { label: 'Participating LGAs', value: geographicSummary.lgas },
            { label: 'Participating Facilities', value: geographicSummary.facilities }
          ].map(({ label, value }) => (
            <div
              key={label}
              className="rounded-2xl border border-[#dce9e4] bg-white p-5 shadow-sm"
            >
              <p className="text-sm font-medium text-[#65857e]">{label}</p>
              <p className="mt-2 text-3xl font-bold text-[#123f3a]">{value}</p>
              <p className="mt-1 text-xs text-[#65857e]">
                Locations with accessible CQI plans
              </p>
            </div>
          ))}
        </section>
      )}

      {!loading && !error && metrics && participation.length > 0 && (
        <section className="rounded-2xl border border-[#dce9e4] bg-white p-5 shadow-sm md:p-6">
          <h4 className="text-lg font-semibold text-[#123f3a]">
            CQI Participation by LGA
          </h4>
          <p className="mt-1 text-sm text-[#65857e]">
            Number of facilities with CQI plans in each LGA.
          </p>

          <div className="mt-6 space-y-4">
            {lgaParticipation.map(({ key, state, lga, count }) => (
              <div key={key} className="grid grid-cols-[minmax(100px,180px)_1fr_32px] items-center gap-3">
                <div className="min-w-0">
                  <p className="truncate text-sm font-medium text-[#123f3a]">{lga}</p>
                  {geographicSummary.states > 1 && (
                    <p className="truncate text-xs text-[#65857e]">{state}</p>
                  )}
                </div>
                <div className="h-3 overflow-hidden rounded-full bg-[#eaf5f0]">
                  <div
                    className="h-full rounded-full bg-[#087f73]"
                    style={{ width: `${(count / maxLgaCount) * 100}%` }}
                  />
                </div>
                <span className="text-right text-sm font-semibold text-[#123f3a]">
                  {count}
                </span>
              </div>
            ))}
          </div>
        </section>
      )}

      {!loading && !error && metrics && (
        <section className="rounded-2xl border border-[#dce9e4] bg-white p-5 shadow-sm md:p-6">
          <div className="mb-5 flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
            <div>
              <h4 className="text-lg font-semibold text-[#123f3a]">
                Facilities and LGAs with CQI Plans
              </h4>
              <p className="mt-1 text-sm text-[#65857e]">
                {participation.length} participating facilities across your accessible plans.
              </p>
            </div>

            <div className="flex w-full flex-wrap gap-2 sm:w-auto">
              <select
                value={selectedState}
                onChange={(event) => {
                  setSelectedState(event.target.value);
                  setSelectedLga('');
                }}
                aria-label="Filter by state"
                className="min-w-36 flex-1 rounded-xl border border-[#dce9e4] bg-white px-3 py-2.5 text-sm text-[#123f3a] focus:border-[#087f73] sm:flex-none"
              >
                <option value="">All States</option>
                {states.map((state) => (
                  <option key={state} value={state}>{state}</option>
                ))}
              </select>

              <select
                value={selectedLga}
                onChange={(event) => setSelectedLga(event.target.value)}
                aria-label="Filter by LGA"
                className="min-w-36 flex-1 rounded-xl border border-[#dce9e4] bg-white px-3 py-2.5 text-sm text-[#123f3a] focus:border-[#087f73] sm:flex-none"
              >
                <option value="">All LGAs</option>
                {lgas.map((lga) => (
                  <option key={lga} value={lga}>{lga}</option>
                ))}
              </select>

              <input
                type="search"
                value={facilitySearch}
                onChange={(event) => setFacilitySearch(event.target.value)}
                placeholder="Search facility"
                aria-label="Search participating facilities"
                className="min-w-48 flex-1 rounded-xl border border-[#dce9e4] bg-white px-3 py-2.5 text-sm outline-none focus:border-[#087f73] sm:flex-none"
              />
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full min-w-[650px] text-left text-sm">
              <thead className="bg-[#f2f8f5] text-[#456a61]">
                <tr>
                  {['State', 'LGA', 'Facility', 'CQI Plans', 'Approval Status', 'Accepted Progress'].map((heading) => (
                    <th key={heading} className="px-4 py-3 font-semibold">
                      {heading}
                    </th>
                  ))}
                </tr>
              </thead>

              <tbody className="divide-y divide-[#e6efea]">
                {filteredParticipation.map((item) => (
                  <tr key={item.id} className="hover:bg-[#f7fbf9]">
                    <td className="px-4 py-3">{item.state}</td>
                    <td className="px-4 py-3">{item.lga}</td>
                    <td className="px-4 py-3 font-medium text-[#123f3a]">
                      {item.facility}
                    </td>
                    <td className="px-4 py-3 font-semibold">{item.plans}</td>
                    <td className="px-4 py-3 capitalize text-[#456a61]">
                      {item.status === 'mixed'
                        ? 'Mixed statuses'
                        : item.status.replaceAll('_', ' ')}
                    </td>
                    <td className="px-4 py-3 font-semibold text-[#123f3a]">
                      {item.progress === null ? 'No actions' : `${item.progress}%`}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>

            {filteredParticipation.length === 0 && (
              <p className="py-8 text-center text-sm text-[#65857e]">
                {participation.length === 0
                  ? 'No participating facilities found.'
                  : 'No facilities match your search.'}
              </p>
            )}
          </div>
        </section>
      )}
    </div>
  );
}
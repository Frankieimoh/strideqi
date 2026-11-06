import { useCallback, useEffect, useState } from 'react';
import {
  Activity,
  CalendarClock,
  ClipboardList,
  Clock3,
  HeartPulse,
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
        const plans = await api('/cqi/plans', controller.signal);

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
      {/* WELCOME PANEL */}
      <div className="rounded-2xl border border-[#dce9e4] bg-white p-6 shadow-sm md:p-8">
        <div className="flex flex-col justify-between gap-5 md:flex-row md:items-center">
          <div>
            <p className="mb-2 text-xs font-bold uppercase tracking-[0.14em] text-[#087f73]">
              Healthcare Quality Improvement
            </p>

            <h3 className="text-2xl font-bold text-[#123f3a] md:text-3xl">
              Welcome, {user.fullName || 'User'}
            </h3>

            <p className="mt-3 max-w-2xl text-sm leading-6 text-[#65857e]">
              Manage continuous quality improvement activities,
              review facility information and monitor CQI plans
              from one central platform.
            </p>
          </div>

          <div className="flex h-16 w-16 shrink-0 items-center justify-center rounded-2xl bg-[#d9f3e8]">
            <HeartPulse size={32} className="text-[#087f73]" />
          </div>
        </div>
      </div>

      {/* USER ACCESS INFORMATION */}
      <div className="rounded-2xl border border-[#dce9e4] bg-white p-6 shadow-sm">
        <div className="flex items-center gap-3">
          <div className="rounded-xl bg-[#eaf5f0] p-3 text-[#087f73]">
            <UserRound size={20} />
          </div>

          <div>
            <h4 className="font-semibold text-[#123f3a]">
              Your Access
            </h4>

            <p className="mt-1 text-sm text-[#65857e]">
              {roleLabel} {'\u00B7'} {locationLabel}
            </p>
          </div>
        </div>
      </div>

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
            <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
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
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              <MetricCard
                label="Pending Validations"
                value={metrics.pendingValidations}
                description="Progress submissions awaiting your review as a Facility CQI Focal Person."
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
    </div>
  );
}
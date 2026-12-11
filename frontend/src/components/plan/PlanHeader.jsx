import { NavLink } from 'react-router-dom';
import { Check } from 'lucide-react';
import { STATUS, statusLabel, stepTitle } from '../../lib/planStatus.js';

// Plans submitted before approval chains, and plans whose chain is not loaded yet.
const OLD_CHAIN = [
  { step_order: 1, role_code: 'lga_supervisor' },
  { step_order: 2, role_code: 'state_coordinator' },
  { step_order: 3, role_code: 'gon_administrator' }
];

/**
 * The stage line: Draft, each step of the plan's approval chain (its own copy
 * once submitted, else the chain it will follow), then Implementation.
 */
function stepStates(status, instance, chainSteps) {
  const chain = chainSteps?.length ? [...chainSteps].sort((a, b) => a.step_order - b.step_order) : OLD_CHAIN;
  const steps = [
    { label: 'Draft by Focal Person' },
    ...chain.map((s) => ({ label: stepTitle(s), reviewer: s.role_code })),
    { label: 'Implementation' }
  ];
  const last = steps.length - 1;
  const reviewStep = instance?.current_step ?? 1; // 1..n = position in the chain
  return steps.map((step, index) => {
    if (status === 'approved') return { ...step, state: index < last ? 'done' : 'current' };
    if (status === 'draft') return { ...step, state: index === 0 ? 'current' : 'todo' };
    if (status === 'revision_required') {
      if (index === 0) return { ...step, state: 'current' };
      if (index === reviewStep) return { ...step, state: 'returned', note: 'returned' };
      return { ...step, state: index < reviewStep ? 'done' : 'todo' };
    }
    if (status === 'rejected') {
      if (index === reviewStep) return { ...step, state: 'rejected', note: 'rejected' };
      return { ...step, state: index < reviewStep ? 'done' : 'todo' };
    }
    // submitted / under_review
    if (index < reviewStep) return { ...step, state: 'done' };
    return { ...step, state: index === reviewStep ? 'current' : 'todo' };
  });
}

// Tailwind needs whole class names, so the grid width per number of stages.
const GRID_COLS = { 3: 'sm:grid-cols-3', 4: 'sm:grid-cols-4', 5: 'sm:grid-cols-5', 6: 'sm:grid-cols-6', 7: 'sm:grid-cols-7' };

const STEP_STYLES = {
  done: 'border-[#9fd0c5] bg-[#e6f4f0] text-[#064b3e]',
  current: 'border-[#087f73] bg-[#087f73] text-white',
  returned: 'border-[#f1d6a4] bg-[#fff4e0] text-[#8a4b08]',
  rejected: 'border-[#f3c3ba] bg-[#fde8e4] text-[#8f2b1c]',
  todo: 'border-[#cddcd7] bg-white text-[#4a6660]'
};

export default function PlanHeader({ plan, approval, tabs }) {
  const steps = stepStates(plan.approval_status, approval?.instance, approval?.steps);

  return (
    <div className="space-y-4">
      <div className="rounded-xl border border-[#cddcd7] bg-white p-5 shadow-sm">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <p className="font-mono text-xs font-semibold tracking-wide text-[#087f73]">{plan.reference_no}</p>
            <h2 className="mt-1 text-2xl font-bold text-[#17322d]">{plan.title}</h2>
            <p className="mt-1 text-sm text-[#4a6660]">
              {[plan.facility_name, plan.lga_name && `${plan.lga_name} LGA`, plan.state_name].filter(Boolean).join(' · ')}
            </p>
          </div>
          {['completed', 'closed'].includes(plan.implementation_status) ? (
            <span className="whitespace-nowrap rounded-full bg-[#0f3d36] px-3 py-1 text-sm font-semibold text-white">Completed</span>
          ) : (
            <span className={`whitespace-nowrap rounded-full px-3 py-1 text-sm font-semibold ${STATUS[plan.approval_status]?.className ?? ''}`}>
              {statusLabel(plan.approval_status)}
            </span>
          )}
        </div>

        <ol aria-label="Plan stage" className={`mt-5 grid gap-2 ${GRID_COLS[steps.length] ?? 'sm:grid-cols-5'}`}>
          {steps.map((step, index) => (
            <li
              key={`${index}-${step.label}`}
              aria-current={step.state === 'current' ? 'step' : undefined}
              className={`flex items-center gap-2 rounded-lg border px-3 py-2 text-xs font-semibold ${STEP_STYLES[step.state]}`}
            >
              {step.state === 'done'
                ? <Check aria-hidden="true" className="h-3.5 w-3.5 shrink-0" />
                : <span aria-hidden="true">{index + 1}</span>}
              <span>{step.label}{step.note ? `: ${step.note}` : ''}</span>
            </li>
          ))}
        </ol>
        {approval?.skipped_steps?.length > 0 && (
          <p className="mt-2 text-xs text-[#4a6660]">
            Not used at this facility: {approval.skipped_steps.map((s) => stepTitle(s)).join(', ')} (nobody here holds that role).
          </p>
        )}
      </div>

      <nav aria-label="Plan sections" className="flex gap-1 overflow-x-auto overflow-y-hidden border-b border-[#cddcd7] [scrollbar-width:none]">
        {tabs.map((tab) => (
          <NavLink
            key={tab.path}
            to={tab.path}
            className={({ isActive }) =>
              `whitespace-nowrap border-b-2 px-4 py-2.5 text-sm font-semibold outline-none transition-colors focus-visible:rounded-t-md focus-visible:bg-[#e6f4f0] ${
                isActive
                  ? 'border-[#087f73] text-[#087f73]'
                  : 'border-transparent text-[#4d6660] hover:text-[#17322d]'
              }`}
          >
            {tab.label}
            {tab.count != null && (
              <span className={`ml-1.5 rounded-full px-2 py-0.5 text-xs ${tab.alert ? 'bg-[#fde3dd] font-bold text-[#a3361f]' : 'bg-[#edf2f0] text-[#4d6660]'}`}>
                {tab.count}
                {tab.countLabel && <span className="sr-only"> {tab.countLabel}</span>}
              </span>
            )}
          </NavLink>
        ))}
      </nav>
    </div>
  );
}

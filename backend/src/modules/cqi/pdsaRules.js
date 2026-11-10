// PDSA cycle rules (requirements section 10.3), free of the database so they
// can be tested on their own.

export const STEPS = ['plan', 'do', 'study', 'act', 'completed'];

const filled = (value) => typeof value === 'string' ? value.trim().length > 0 : value !== null && value !== undefined;

/**
 * What is still missing before a cycle can leave its current step.
 * Returns plain sentences for the screen; empty when it can move on.
 */
export function stepProblems(cycle) {
  const problems = [];
  if (cycle.status === 'plan') {
    if (!filled(cycle.plan_text)) problems.push('Say what you will try, with whom and where.');
    if (!filled(cycle.measure)) problems.push('Say what you will count.');
    if (cycle.started_on && cycle.ended_on && cycle.ended_on < cycle.started_on) problems.push('The end date is before the start date.');
  }
  if (cycle.status === 'do' && !filled(cycle.do_text)) problems.push('Say what happened when you tried it.');
  if (cycle.status === 'study') {
    if (!filled(cycle.result_numerator) || !filled(cycle.result_denominator)) problems.push('Enter the count, for example 41 of 47.');
    else if (cycle.result_numerator > cycle.result_denominator) problems.push('The first number cannot be bigger than the second.');
    if (!filled(cycle.expectation)) problems.push('Say how the result compares with what you expected.');
    if (!filled(cycle.study_text)) problems.push('Say what you learned.');
  }
  if (cycle.status === 'act' && !filled(cycle.decision)) problems.push('Choose Adopt, Adapt or Abandon.');
  return problems;
}


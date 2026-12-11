const RETURNED = 'A returned plan goes back to the Focal Person.';
const LEVEL_WORDS = { facility: 'facility', lga: 'LGA', state: 'state', national: 'national' };

// Step 4 of the guide. Each state sets its own review steps (System setup),
// so the guide shows the user's own state's chain when they work in one state.
export function reviewStep(mine) {
  const title = 'Review and approval';
  if (mine?.states === 1 && !mine.steps?.length) {
    return { title, who: `${mine.state.name} State`, text: 'Your state\u2019s review steps are not set up yet, so plans cannot be submitted. The Super Administrator or the State CQI Coordinator sets them on System setup.' };
  }
  if (mine?.states === 1) {
    const steps = mine.steps;
    const who = steps.map((st) => `${st.role_name} (${LEVEL_WORDS[st.level_code] ?? st.level_name})`).join(' → ');
    const days = [...new Set(steps.map((st) => st.due_days))];
    const timing = steps.length === 1
      ? `The reviewer has ${days[0]} days to approve or return it with comments.`
      : days.length === 1
        ? `Each reviewer has ${days[0]} days to approve or return it with comments.`
        : `Each reviewer approves or returns it with comments: ${steps.map((st) => `${st.role_name} within ${st.due_days} days`).join(', ')}.`;
    const skip = steps.some((st) => st.level_code === 'facility') && steps.length > 1
      ? ' A facility step is skipped where nobody at the facility holds that role.' : '';
    return { title, who, text: `${timing}${skip} ${RETURNED}` };
  }
  return { title, who: 'Set by each state', text: `Each state sets its own reviewers and how many days each has to approve or return the plan with comments. ${RETURNED}` };
}

// Activity progress rules (requirements section 12). Pure functions, so the
// unit tests can load them without a database.

/**
 * What is wrong with a progress figure, in plain words, or null when it is fine.
 * A report must move the activity on: more than 0%, and not below the
 * progress already accepted for it.
 */
export function progressProblem(percent, acceptedPercent) {
  if (!Number.isInteger(percent) || percent < 0 || percent > 100) return 'Progress must be a whole number from 1 to 100.';
  if (percent === 0) return 'Enter how far the activity has got: more than 0%.';
  if (acceptedPercent != null && percent < acceptedPercent) {
    return `This activity is already at ${acceptedPercent}%. Report ${acceptedPercent}% or more.`;
  }
  return null;
}

/**
 * The status an activity moves to once progress counts (validated, or the
 * Focal Person's own report), or null to leave it. 100% completes it; any
 * other progress starts a not-started or blocked activity. A cancelled
 * activity is never changed.
 */
export function statusAfterProgress(currentStatus, percent) {
  if (currentStatus === 'cancelled') return null;
  if (percent >= 100) return currentStatus === 'completed' ? null : 'completed';
  if (percent > 0 && ['pending', 'blocked'].includes(currentStatus)) return 'in_progress';
  return null;
}

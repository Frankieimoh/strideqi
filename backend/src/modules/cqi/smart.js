function isValidFutureDate(value) {
  if (typeof value !== 'string') {
    return false;
  }

  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    return false;
  }

  const [year, month, day] = value.split('-').map(Number);

  const date = new Date(Date.UTC(year, month - 1, day));

  if (
    date.getUTCFullYear() !== year ||
    date.getUTCMonth() !== month - 1 ||
    date.getUTCDate() !== day
  ) {
    return false;
  }

  const today = new Date();

  const todayUTC = Date.UTC(
    today.getFullYear(),
    today.getMonth(),
    today.getDate()
  );

  return date.getTime() > todayUTC;
}

export function smartReview(o) {
  const checks = {
    specific:
      typeof o.statement === 'string' &&
      o.statement.trim().length >= 25,

    measurable:
      Number.isFinite(o.baseline) &&
      Number.isFinite(o.target) &&
      typeof o.unit === 'string' &&
      o.unit.trim().length > 0,

    achievable:
      typeof o.feasibility_evidence === 'string' &&
      o.feasibility_evidence.trim().length > 0,

    relevant:
      typeof o.relevance_rationale === 'string' &&
      o.relevance_rationale.trim().length > 0,

    time_bound: isValidFutureDate(o.target_date)
  };

  return {
    checks,
    score: Object.values(checks).filter(Boolean).length,
    advisory: true
  };
}

import { z } from 'zod';
import { CAUSE_CATEGORIES, FREQUENCIES } from './rootCauses.js';

// A CQI template is a ready-made plan: a suggested title, a prompt for the
// problem statement, suggested root causes (with how to check each), SMART
// objectives with their indicator and a suggested target, activities placed
// on a timeline of weeks with a suggested person in charge, PDSA ideas,
// balancing measures and safeguards (ready-made fields agreed 11 December 2026).
// Facilities add their own baselines, priority causes and real people; nothing
// in a template is facility data.

export const TEMPLATE_UNITS = ['Percent', 'Number', 'Minutes', 'Hours', 'Days', 'Weeks', 'Months'];
export const MEASURE_FREQUENCIES = ['weekly', 'monthly', 'quarterly'];
export const MAX_WEEKS = 52;

const text = (max) => z.string().trim().max(max);

export const templateObjectiveSchema = z.object({
  key: z.string().trim().min(1).max(20),
  statement: text(500).min(10),
  unit: z.enum(TEMPLATE_UNITS).default('Percent'),
  relevance_rationale: text(1000).optional().default(''),
  guidance: text(1000).optional().default(''),
  numerator: text(300).optional().default(''),
  denominator: text(300).optional().default(''),
  data_source: text(300).optional().default(''),
  measure_frequency: z.enum(MEASURE_FREQUENCIES).nullable().optional().default(null),
  target: z.number().min(0).max(1e9).nullable().optional().default(null)
});

export const templateCauseSchema = z.object({
  key: z.string().trim().min(1).max(20),
  category: z.enum(CAUSE_CATEGORIES),
  statement: text(500).min(3),
  how_to_check: text(300).optional().default('')
});

export const templateActivitySchema = z.object({
  title: text(250).min(3),
  description: text(2000).optional().default(''),
  objective_key: z.string().trim().max(20).nullable().optional().default(null),
  cause_keys: z.array(z.string().trim().max(20)).max(20).optional().default([]),
  expected_output: text(500).optional().default(''),
  frequency: z.enum(FREQUENCIES).nullable().optional().default(null),
  week_from: z.number().int().min(1).max(MAX_WEEKS).nullable().optional().default(null),
  week_to: z.number().int().min(1).max(MAX_WEEKS).nullable().optional().default(null),
  suggested_owner: text(120).optional().default('')
}).refine((a) => !a.week_from || !a.week_to || a.week_to >= a.week_from, { message: 'An activity cannot end before the week it starts.', path: ['week_to'] });

export const templatePdsaSchema = z.object({
  title: text(120).min(3),
  plan: text(600).optional().default(''),
  study: text(600).optional().default(''),
  act: text(600).optional().default('')
});

export const EVIDENCE_RULES = ['numbers', 'numbers_and_photos'];
export const MAX_PHOTO_SPOTS = 8;
export const photoSpotSchema = z.object({
  key: z.string().trim().regex(/^[a-z0-9_]{1,60}$/, 'A photo spot key uses small letters, numbers and _ only.'),
  label: z.string().trim().min(3, 'Name each photo spot in a few words.').max(120)
});

/** Photo spots a new plan gets from its template, or null when the template asks for numbers only. */
export function photoSpotsFromTemplate(content) {
  const parsed = templateContentSchema.safeParse(content);
  if (!parsed.success || parsed.data.evidence !== 'numbers_and_photos') return null;
  return parsed.data.photo_spots.map((s) => ({ key: s.key, label: s.label }));
}

export const templateContentSchema = z.object({
  summary: text(600).optional().default(''),
  suggested_title: text(250).optional().default(''),
  problem_prompt: text(1000).optional().default(''),
  causes: z.array(templateCauseSchema).max(40).default([]),
  objectives: z.array(templateObjectiveSchema).max(10).default([]),
  activities: z.array(templateActivitySchema).max(30).default([]),
  duration_weeks: z.number().int().min(1).max(MAX_WEEKS).nullable().optional().default(null),
  pdsa_ideas: z.array(templatePdsaSchema).max(10).optional().default([]),
  balancing_measures: text(1000).optional().default(''),
  safeguards: text(2000).optional().default(''),
  // Board 16: "numbers" (the default) or "numbers_and_photos". With photos,
  // each spot is a place to photograph before the work and again after it.
  evidence: z.enum(EVIDENCE_RULES).optional().default('numbers'),
  photo_spots: z.array(photoSpotSchema).max(MAX_PHOTO_SPOTS).optional().default([])
}).superRefine((content, ctx) => {
  if (content.evidence === 'numbers_and_photos' && !content.photo_spots.length) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['photo_spots'], message: 'Name at least one place to photograph, or choose "Numbers only".' });
  }
  const spotKeys = content.photo_spots.map((s) => s.key);
  spotKeys.forEach((key, index) => {
    if (spotKeys.indexOf(key) !== index) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['photo_spots', index, 'key'], message: `Photo spot key "${key}" is used twice.` });
    }
  });
  content.activities.forEach((activity, index) => {
    if (content.duration_weeks && activity.week_to && activity.week_to > content.duration_weeks) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['activities', index, 'week_to'], message: `Activity "${activity.title}" ends after the plan's ${content.duration_weeks} weeks.` });
    }
  });
  const causeKeys = content.causes.map((c) => c.key);
  causeKeys.forEach((key, index) => {
    if (causeKeys.indexOf(key) !== index) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['causes', index, 'key'], message: `Cause key "${key}" is used twice.` });
    }
  });
  content.activities.forEach((activity, index) => {
    activity.cause_keys.forEach((key) => {
      if (!causeKeys.includes(key)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['activities', index, 'cause_keys'],
          message: `Activity "${activity.title}" points to cause "${key}", which does not exist.`
        });
      }
    });
  });
  const keys = content.objectives.map((o) => o.key);
  keys.forEach((key, index) => {
    if (keys.indexOf(key) !== index) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['objectives', index, 'key'], message: `Objective key "${key}" is used twice.` });
    }
  });
  content.activities.forEach((activity, index) => {
    if (activity.objective_key && !keys.includes(activity.objective_key)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['activities', index, 'objective_key'],
        message: `Activity "${activity.title}" points to objective "${activity.objective_key}", which does not exist.`
      });
    }
  });
});

/** Rules a template must meet before it can be published (drafts may be incomplete). */
export function publishProblems(content) {
  const problems = [];
  if (!content.summary) problems.push('Add a short summary so focal persons know when to use this template.');
  if (!content.objectives.length) problems.push('Add at least one suggested objective.');
  content.objectives.forEach((o, i) => {
    if (!content.activities.some((a) => a.objective_key === o.key)) {
      problems.push(`Objective ${i + 1} has no suggested activity.`);
    }
  });
  return problems;
}

const DAY_MS = 24 * 60 * 60 * 1000;
const addDays = (isoDate, days) => new Date(Date.parse(`${isoDate}T00:00:00Z`) + days * DAY_MS).toISOString().slice(0, 10);

/** Last day of week n of a plan that starts on startDate (week 1 is days 1 to 7). */
export const endOfWeek = (startDate, week) => addDays(startDate, week * 7 - 1);

/**
 * Turns a template into rows for a new plan. With a start date, targets get
 * the template's suggested value and the end of the plan as target date, and
 * activities get a due date at the end of their last week. Baselines,
 * feasibility notes and the real person in charge stay empty: those are the
 * facility's own facts. Suggested causes are copied unticked.
 */
export function planRowsFromTemplate(content, { startDate = null } = {}) {
  const parsed = templateContentSchema.parse(content);
  const weeks = parsed.duration_weeks;
  const planEnd = startDate && weeks ? endOfWeek(startDate, weeks) : null;
  return {
    causes: parsed.causes.map((c) => ({ key: c.key, category: c.category, statement: c.statement })),
    objectives: parsed.objectives.map((o) => ({
      key: o.key,
      statement: o.statement,
      unit: o.unit,
      relevance_rationale: o.relevance_rationale || null,
      numerator_definition: o.numerator || null,
      denominator_definition: o.denominator || null,
      data_source: o.data_source || null,
      target: o.target ?? null,
      target_date: o.target != null ? planEnd : null
    })),
    activities: parsed.activities.map((a) => ({
      title: a.title,
      description: a.description || null,
      objective_key: a.objective_key || null,
      cause_keys: a.cause_keys,
      expected_output: a.expected_output || null,
      frequency: a.frequency || null,
      suggested_owner: a.suggested_owner || null,
      due_date: startDate && (a.week_to || a.week_from) ? endOfWeek(startDate, a.week_to || a.week_from) : null
    }))
  };
}

export function templateCounts(content) {
  const parsed = templateContentSchema.safeParse(content);
  if (!parsed.success) return { causes: 0, objectives: 0, activities: 0 };
  return {
    causes: parsed.data.causes.length,
    objectives: parsed.data.objectives.length,
    activities: parsed.data.activities.length
  };
}

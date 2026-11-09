import { z } from 'zod';
import { CAUSE_CATEGORIES, FREQUENCIES } from './rootCauses.js';

// A CQI template is a starting point for a plan: a suggested title, a prompt
// for the problem statement, suggested root causes, SMART objectives and
// common activities.
// Facilities fill in their own numbers, dates and owners; nothing in a template
// is facility data.

export const TEMPLATE_UNITS = ['Percent', 'Number', 'Minutes', 'Hours', 'Days', 'Weeks', 'Months'];

const text = (max) => z.string().trim().max(max);

export const templateObjectiveSchema = z.object({
  key: z.string().trim().min(1).max(20),
  statement: text(500).min(10),
  unit: z.enum(TEMPLATE_UNITS).default('Percent'),
  relevance_rationale: text(1000).optional().default(''),
  guidance: text(1000).optional().default('')
});

export const templateCauseSchema = z.object({
  key: z.string().trim().min(1).max(20),
  category: z.enum(CAUSE_CATEGORIES),
  statement: text(500).min(3)
});

export const templateActivitySchema = z.object({
  title: text(250).min(3),
  description: text(2000).optional().default(''),
  objective_key: z.string().trim().max(20).nullable().optional().default(null),
  cause_keys: z.array(z.string().trim().max(20)).max(20).optional().default([]),
  expected_output: text(500).optional().default(''),
  frequency: z.enum(FREQUENCIES).nullable().optional().default(null)
});

export const templateContentSchema = z.object({
  summary: text(600).optional().default(''),
  suggested_title: text(250).optional().default(''),
  problem_prompt: text(1000).optional().default(''),
  causes: z.array(templateCauseSchema).max(40).default([]),
  objectives: z.array(templateObjectiveSchema).max(10).default([]),
  activities: z.array(templateActivitySchema).max(30).default([])
}).superRefine((content, ctx) => {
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

/**
 * Turns a template into rows for a new plan. Baselines, targets, dates,
 * feasibility notes and owners stay empty: those are the facility's own facts.
 * Suggested causes are copied unticked: the team decides which are priority.
 */
export function planRowsFromTemplate(content) {
  const parsed = templateContentSchema.parse(content);
  return {
    causes: parsed.causes.map((c) => ({ key: c.key, category: c.category, statement: c.statement })),
    objectives: parsed.objectives.map((o) => ({
      key: o.key,
      statement: o.statement,
      unit: o.unit,
      relevance_rationale: o.relevance_rationale || null
    })),
    activities: parsed.activities.map((a) => ({
      title: a.title,
      description: a.description || null,
      objective_key: a.objective_key || null,
      cause_keys: a.cause_keys,
      expected_output: a.expected_output || null,
      frequency: a.frequency || null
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

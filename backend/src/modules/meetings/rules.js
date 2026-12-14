// CQI meetings (agreed with Frank, 14 December 2026, mockup board 16).
//
// The Facility Focal Person records each CQI meeting of the facility with
// typed minutes: what was reviewed for each plan, the decisions, and the
// action points. A meeting counts as evidence once the number who attended,
// what was reviewed and the decisions are all filled in. Each state chooses
// whether its facilities meet monthly or quarterly (quarterly by default).
import { z } from 'zod';

export const FREQUENCIES = ['monthly', 'quarterly'];
export const MEETING_TYPES = ['monthly', 'quarterly', 'extra'];
export const MIN_DECISIONS = 10;

const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use a date like 2026-12-14.');
const optionalText = (max) => z.string().trim().max(max).optional().nullable().transform((v) => (v ? v : null));

export const meetingSchema = z.object({
  facility_id: z.string().uuid(),
  meeting_date: day,
  meeting_type: z.enum(MEETING_TYPES),
  attended_count: z.number().int().min(0).max(500).nullable().optional(),
  roles_present: z.array(z.string().trim().min(1).max(80)).max(20).default([]),
  decisions: optionalText(3000),
  plans: z.array(z.object({
    plan_id: z.string().uuid(),
    reviewed: z.string().trim().min(1, 'Say what was reviewed for each plan you tick.').max(2000)
  })).max(30).default([]),
  action_points: z.array(z.object({
    text: z.string().trim().min(3, 'Write each action point in a few words.').max(500),
    person: optionalText(200),
    due_date: day.optional().nullable(),
    plan_id: z.string().uuid().optional().nullable(),
    make_activity: z.boolean().optional().default(false)
  })).max(30).default([])
});

/** What is still missing before the meeting counts, in plain words. Empty when it counts. */
export function meetingGaps(meeting) {
  const gaps = [];
  if (!(Number(meeting.attended_count) > 0)) gaps.push('how many attended');
  if (!(meeting.plans || []).some((p) => (p.reviewed || '').trim())) gaps.push('what was reviewed');
  if ((meeting.decisions || '').trim().length < MIN_DECISIONS) gaps.push('the decisions');
  return gaps;
}

export const meetingCounts = (meeting) => meetingGaps(meeting).length === 0;

const iso = (d) => `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}-${String(d.getUTCDate()).padStart(2, '0')}`;
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/**
 * The meeting period a day falls in: the calendar month, or the calendar
 * quarter (January to March, and so on). Returns { start, end, label }.
 */
export function periodFor(frequency, today = new Date()) {
  const y = today.getUTCFullYear();
  const m = today.getUTCMonth();
  if (frequency === 'monthly') {
    return {
      start: iso(new Date(Date.UTC(y, m, 1))),
      end: iso(new Date(Date.UTC(y, m + 1, 0))),
      label: `${MONTHS[m]} ${y}`
    };
  }
  const q = Math.floor(m / 3);
  return {
    start: iso(new Date(Date.UTC(y, q * 3, 1))),
    end: iso(new Date(Date.UTC(y, q * 3 + 3, 0))),
    label: `${MONTHS[q * 3]} to ${MONTHS[q * 3 + 2]} ${y}`
  };
}

import { z } from 'zod';

// Optional AI feedback on SMART objectives. Advisory only: it never blocks a plan,
// and the submit checklist stays rule-based. It is off unless AI_PROVIDER and
// AI_API_KEY are set. Only the objective fields and the plan title are sent;
// never the problem statement, files, or anything about patients or users.

const PROVIDERS = {
  anthropic: { defaultModel: 'claude-haiku-5-5', call: callAnthropic },
  openai: { defaultModel: 'gpt-4o-mini', call: callOpenAi }
};

const CRITERIA = ['specific', 'measurable', 'achievable', 'relevant', 'time_bound'];

export class AiUnavailableError extends Error {
  constructor(message) {
    super(message);
    this.name = 'AiUnavailableError';
  }
}

export function aiConfig(env = process.env) {
  const provider = (env.AI_PROVIDER || '').trim().toLowerCase();
  const apiKey = (env.AI_API_KEY || '').trim();
  if (!PROVIDERS[provider] || !apiKey) return { enabled: false };
  return {
    enabled: true,
    provider,
    apiKey,
    model: (env.AI_MODEL || '').trim() || PROVIDERS[provider].defaultModel,
    timeoutMs: Number(env.AI_TIMEOUT_MS) > 0 ? Number(env.AI_TIMEOUT_MS) : 20000
  };
}

const SYSTEM_PROMPT = `You are a quality improvement coach for health facilities in Nigeria running
Continuous Quality Improvement (CQI) projects, mostly in HIV care (ART, viral load, PMTCT, HTS, TB).
You review one SMART objective written by a facility CQI focal person.

Judge each criterion:
- specific: says clearly what will improve, for which clients or service.
- measurable: has a baseline, a target and a unit, and the statement uses them.
- achievable: the target is realistic from the baseline in the time given, and the feasibility note supports it.
- relevant: the objective fits the plan title and the relevance note explains why it matters.
- time_bound: has a clear end date that is after today.

Rules:
- Be brief, practical and kind. Plain English, no jargon.
- Never invent data. Use only the numbers given. If something is missing, say what to add.
- suggested_statement: one improved sentence that keeps the given baseline, target, unit and date,
  or null if the statement is already good.
- Reply with JSON only, no other text, in exactly this shape:
{"criteria":{"specific":{"ok":true,"comment":"..."},"measurable":{"ok":true,"comment":"..."},
"achievable":{"ok":true,"comment":"..."},"relevant":{"ok":true,"comment":"..."},
"time_bound":{"ok":true,"comment":"..."}},"summary":"one or two sentences","suggested_statement":"... or null"}`;

/** The exact data sent to the provider. Kept small and free of personal data. */
export function buildAiInput(objective, planTitle, today = new Date()) {
  return {
    today: today.toISOString().slice(0, 10),
    plan_title: planTitle || null,
    objective: {
      statement: objective.statement,
      baseline: objective.baseline ?? null,
      target: objective.target ?? null,
      unit: objective.unit ?? null,
      target_date: objective.target_date ?? null,
      feasibility_evidence: objective.feasibility_evidence ?? null,
      relevance_rationale: objective.relevance_rationale ?? null
    }
  };
}

const text = (max) => z.string().trim().max(max);
const resultSchema = z.object({
  criteria: z.object(Object.fromEntries(CRITERIA.map((key) => [
    key,
    z.object({ ok: z.boolean(), comment: text(400) })
  ]))),
  summary: text(600),
  suggested_statement: z.union([text(600), z.null()]).optional().default(null)
});

/** Pulls the JSON object out of the model's reply and checks its shape. */
export function parseAiReply(reply) {
  const start = reply.indexOf('{');
  const end = reply.lastIndexOf('}');
  if (start < 0 || end <= start) throw new AiUnavailableError('The AI reply was not in the expected format.');
  let data;
  try {
    data = JSON.parse(reply.slice(start, end + 1));
  } catch {
    throw new AiUnavailableError('The AI reply was not in the expected format.');
  }
  const truncated = (value, max) => (typeof value === 'string' ? value.slice(0, max) : value);
  if (data && typeof data === 'object') {
    data.summary = truncated(data.summary, 600);
    if (typeof data.suggested_statement === 'string') {
      data.suggested_statement = data.suggested_statement.trim().slice(0, 600) || null;
      if (/^null$/i.test(data.suggested_statement ?? '')) data.suggested_statement = null;
    }
    for (const key of CRITERIA) {
      if (data.criteria?.[key]) data.criteria[key].comment = truncated(data.criteria[key].comment, 400);
    }
  }
  const parsed = resultSchema.safeParse(data);
  if (!parsed.success) throw new AiUnavailableError('The AI reply was not in the expected format.');
  const score = CRITERIA.filter((key) => parsed.data.criteria[key].ok).length;
  return { ...parsed.data, score };
}

async function postJson(fetchImpl, url, headers, body, timeoutMs) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetchImpl(url, {
      method: 'POST',
      headers: { 'content-type': 'application/json', ...headers },
      body: JSON.stringify(body),
      signal: controller.signal
    });
    if (!response.ok) {
      // Do not pass the provider's error text to users; it can mention keys or quotas.
      console.error(`AI provider returned HTTP ${response.status}`);
      throw new AiUnavailableError('The AI service did not respond properly. Try again later.');
    }
    return await response.json();
  } catch (err) {
    if (err instanceof AiUnavailableError) throw err;
    throw new AiUnavailableError(err.name === 'AbortError'
      ? 'The AI service took too long to answer. Try again.'
      : 'Could not reach the AI service. Try again later.');
  } finally {
    clearTimeout(timer);
  }
}

async function callAnthropic(config, input, fetchImpl) {
  const data = await postJson(fetchImpl, 'https://api.anthropic.com/v1/messages', {
    'x-api-key': config.apiKey,
    'anthropic-version': '2023-06-01'
  }, {
    model: config.model,
    max_tokens: 900,
    system: SYSTEM_PROMPT,
    messages: [{ role: 'user', content: JSON.stringify(input) }]
  }, config.timeoutMs);
  return (data?.content || []).filter((part) => part.type === 'text').map((part) => part.text).join('');
}

async function callOpenAi(config, input, fetchImpl) {
  const data = await postJson(fetchImpl, 'https://api.openai.com/v1/chat/completions', {
    authorization: `Bearer ${config.apiKey}`
  }, {
    model: config.model,
    max_tokens: 900,
    response_format: { type: 'json_object' },
    messages: [
      { role: 'system', content: SYSTEM_PROMPT },
      { role: 'user', content: JSON.stringify(input) }
    ]
  }, config.timeoutMs);
  return data?.choices?.[0]?.message?.content || '';
}

export async function aiSmartReview(objective, planTitle, { config = aiConfig(), fetchImpl = fetch, today } = {}) {
  if (!config.enabled) throw new AiUnavailableError('AI suggestions are switched off.');
  const reply = await PROVIDERS[config.provider].call(config, buildAiInput(objective, planTitle, today), fetchImpl);
  return parseAiReply(reply);
}

// Simple per-user limit so a stuck button or a script cannot run up costs.
const RATE_LIMIT = 20;
const RATE_WINDOW_MS = 60 * 60 * 1000;
const usage = new Map();

export function takeAiQuota(userId, now = Date.now()) {
  const recent = (usage.get(userId) || []).filter((time) => now - time < RATE_WINDOW_MS);
  if (recent.length >= RATE_LIMIT) {
    usage.set(userId, recent);
    return false;
  }
  recent.push(now);
  usage.set(userId, recent);
  return true;
}

export function resetAiQuota() {
  usage.clear();
}

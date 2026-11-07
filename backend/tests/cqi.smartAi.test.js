import test from 'node:test';
import assert from 'node:assert/strict';
import {
  aiConfig, aiSmartReview, buildAiInput, parseAiReply, takeAiQuota, resetAiQuota, AiUnavailableError
} from '../src/modules/cqi/smartAi.js';

const objective = {
  statement: 'Increase ART appointment adherence from 71% to 91% by 31 December 2026',
  baseline: 71,
  target: 91,
  unit: 'Percent',
  target_date: '2026-12-31',
  feasibility_evidence: 'Phone reminders are already budgeted',
  relevance_rationale: 'Missed appointments lead to interruption in treatment'
};

const goodReply = {
  criteria: {
    specific: { ok: true, comment: 'Clear.' },
    measurable: { ok: true, comment: 'Has numbers.' },
    achievable: { ok: false, comment: 'A 20-point rise in 8 weeks is steep.' },
    relevant: { ok: true, comment: 'Fits the plan.' },
    time_bound: { ok: true, comment: 'Has a date.' }
  },
  summary: 'Good objective; check the target is realistic.',
  suggested_statement: 'Increase ART appointment adherence among adults from 71% to 85% by 31 December 2026.'
};

const fakeFetch = (body, { ok = true, status = 200 } = {}) => {
  const calls = [];
  const fn = async (url, init) => {
    calls.push({ url, init });
    return { ok, status, json: async () => body };
  };
  fn.calls = calls;
  return fn;
};

test('AI is off unless both provider and key are set', () => {
  assert.equal(aiConfig({}).enabled, false);
  assert.equal(aiConfig({ AI_PROVIDER: 'anthropic' }).enabled, false);
  assert.equal(aiConfig({ AI_PROVIDER: 'something-else', AI_API_KEY: 'k' }).enabled, false);
  const on = aiConfig({ AI_PROVIDER: 'Anthropic', AI_API_KEY: 'k' });
  assert.equal(on.enabled, true);
  assert.equal(on.provider, 'anthropic');
  assert.equal(aiConfig({ AI_PROVIDER: 'openai', AI_API_KEY: 'k', AI_MODEL: 'my-model' }).model, 'my-model');
});

test('only objective fields, plan title and date are sent', () => {
  const input = buildAiInput({ ...objective, problem_statement: 'secret', id: 'x' }, 'ART adherence', new Date('2026-11-07'));
  assert.deepEqual(Object.keys(input), ['today', 'plan_title', 'objective']);
  assert.deepEqual(Object.keys(input.objective), [
    'statement', 'baseline', 'target', 'unit', 'target_date', 'feasibility_evidence', 'relevance_rationale'
  ]);
  assert.equal(JSON.stringify(input).includes('secret'), false);
});

test('parses a reply wrapped in extra text and counts the score', () => {
  const result = parseAiReply(`Here you go:\n${JSON.stringify(goodReply)}\nThanks`);
  assert.equal(result.score, 4);
  assert.equal(result.criteria.achievable.ok, false);
});

test('a "null" suggestion string becomes null', () => {
  assert.equal(parseAiReply(JSON.stringify({ ...goodReply, suggested_statement: 'null' })).suggested_statement, null);
});

test('rejects replies that are not the expected shape', () => {
  assert.throws(() => parseAiReply('no json here'), AiUnavailableError);
  assert.throws(() => parseAiReply('{"summary": "missing criteria"}'), AiUnavailableError);
});

test('calls Anthropic with the key header and reads the text reply', async () => {
  const fetchImpl = fakeFetch({ content: [{ type: 'text', text: JSON.stringify(goodReply) }] });
  const config = aiConfig({ AI_PROVIDER: 'anthropic', AI_API_KEY: 'test-key' });
  const result = await aiSmartReview(objective, 'ART adherence', { config, fetchImpl });
  assert.equal(result.score, 4);
  const [{ url, init }] = fetchImpl.calls;
  assert.equal(url, 'https://api.anthropic.com/v1/messages');
  assert.equal(init.headers['x-api-key'], 'test-key');
  assert.match(JSON.parse(init.body).messages[0].content, /71% to 91%/);
});

test('calls OpenAI with a bearer token and reads the message', async () => {
  const fetchImpl = fakeFetch({ choices: [{ message: { content: JSON.stringify(goodReply) } }] });
  const config = aiConfig({ AI_PROVIDER: 'openai', AI_API_KEY: 'test-key' });
  const result = await aiSmartReview(objective, 'ART adherence', { config, fetchImpl });
  assert.equal(result.suggested_statement.startsWith('Increase ART'), true);
  assert.equal(fetchImpl.calls[0].init.headers.authorization, 'Bearer test-key');
});

test('provider errors become a friendly message without provider details', async () => {
  const fetchImpl = fakeFetch({ error: { message: 'invalid x-api-key sk-123' } }, { ok: false, status: 401 });
  const config = aiConfig({ AI_PROVIDER: 'anthropic', AI_API_KEY: 'bad' });
  const original = console.error;
  console.error = () => {};
  try {
    await assert.rejects(aiSmartReview(objective, 'T', { config, fetchImpl }), (err) =>
      err instanceof AiUnavailableError && !err.message.includes('sk-123'));
  } finally {
    console.error = original;
  }
});

test('switched-off AI refuses without calling anything', async () => {
  const fetchImpl = fakeFetch({});
  await assert.rejects(aiSmartReview(objective, 'T', { config: { enabled: false }, fetchImpl }), AiUnavailableError);
  assert.equal(fetchImpl.calls.length, 0);
});

test('each user gets 20 AI checks per hour', () => {
  resetAiQuota();
  const start = 1_000_000;
  for (let i = 0; i < 20; i += 1) assert.equal(takeAiQuota('u1', start + i), true);
  assert.equal(takeAiQuota('u1', start + 100), false);
  assert.equal(takeAiQuota('u2', start + 100), true);
  assert.equal(takeAiQuota('u1', start + 60 * 60 * 1000 + 1), true);
});

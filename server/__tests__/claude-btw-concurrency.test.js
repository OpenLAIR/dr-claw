import { afterEach, expect, it, vi } from 'vitest';

vi.mock('@anthropic-ai/claude-agent-sdk', () => ({ query: vi.fn() }));
vi.mock('../projects.js', () => ({
  encodeProjectPath: p => p, ensureProjectSkillLinks: vi.fn(), reconcileClaudeSessionIndex: vi.fn(),
}));
vi.mock('../compute-node.js', () => ({ getActiveNode: () => null }));
vi.mock('../templates/index.js', () => ({ writeProjectTemplates: vi.fn() }));
vi.mock('../utils/sessionIndex.js', () => ({
  applyStageTagsToSession: vi.fn(), recordIndexedSession: vi.fn(),
}));

import { query } from '@anthropic-ai/claude-agent-sdk';
import { reconcileClaudeSessionIndex } from '../projects.js';
import { reserveSessionTurn } from '../utils/sessionTurnLock.js';
import { queryClaudeSDK, isClaudeSDKSessionActive, runClaudeBtw } from '../claude-sdk.js';

const request = { question: 'Why?', transcript: 'User: hello', cwd: '/tmp' };

afterEach(() => {
  vi.unstubAllEnvs();
  vi.resetAllMocks();
});

it('keeps concurrent side-question environments private even when they finish out of order', async () => {
  vi.stubEnv('CLAUDE_CODE_STREAM_CLOSE_TIMEOUT', 'original');
  const releases = [];
  query.mockImplementation(({ options }) => (async function* () {
    await new Promise(resolve => releases.push(resolve));
    yield { type: 'result', subtype: 'success', result: options.env.CLAUDE_CODE_STREAM_CLOSE_TIMEOUT };
  })());

  const first = runClaudeBtw(request);
  const second = runClaudeBtw(request);
  expect(process.env.CLAUDE_CODE_STREAM_CLOSE_TIMEOUT).toBe('original');
  const environments = query.mock.calls.map(([arg]) => arg.options.env);
  expect(environments[0]).not.toBe(environments[1]);
  expect(environments[0].PATH).toBe(process.env.PATH);
  releases[1]();
  expect(await second).toEqual({ answer: '120000' });
  expect(process.env.CLAUDE_CODE_STREAM_CLOSE_TIMEOUT).toBe('original');
  releases[0]();
  expect(await first).toEqual({ answer: '120000' });
  expect(process.env.CLAUDE_CODE_STREAM_CLOSE_TIMEOUT).toBe('original');
});

it('does not alter the process environment when SDK construction throws', async () => {
  vi.stubEnv('CLAUDE_CODE_STREAM_CLOSE_TIMEOUT', undefined);
  query.mockImplementation(() => { throw new Error('spawn failed'); });
  await expect(runClaudeBtw(request)).rejects.toThrow('spawn failed');
  expect(process.env.CLAUDE_CODE_STREAM_CLOSE_TIMEOUT).toBeUndefined();
});

it('cancels the SDK while waiting for the next message', async () => {
  const controller = new AbortController();
  query.mockImplementation(({ options }) => (async function* () {
    await new Promise((resolve, reject) => {
      options.abortController.signal.addEventListener('abort', () => reject(new Error('cancelled')), { once: true });
    });
  })());
  const pending = runClaudeBtw({ ...request, signal: controller.signal });
  controller.abort();
  await expect(pending).resolves.toEqual({ answer: '' });
});

it('does not start a query for an already-cancelled request', async () => {
  const controller = new AbortController();
  controller.abort();
  expect(await runClaudeBtw({ ...request, signal: controller.signal })).toEqual({ answer: '' });
  expect(query).not.toHaveBeenCalled();
});

it('keeps a restricted main-turn environment intact and does not mutate it', async () => {
  vi.stubEnv('DRCLAW_PRIVATE_TEST', 'server-only');
  const env = { PATH: '/scoped/bin' };
  query.mockReturnValue([]);
  await queryClaudeSDK('hello', { env }, { send() {} });
  const childEnv = query.mock.calls[0][0].options.env;
  expect(childEnv.DRCLAW_PRIVATE_TEST).toBeUndefined();
  expect(childEnv.PATH).toBe('/scoped/bin');
  expect(childEnv.CLAUDE_CODE_STREAM_CLOSE_TIMEOUT).toBe('300000');
  expect(env).toEqual({ PATH: '/scoped/bin' });
});

it('allows the queued Claude turn while the previous turn is indexing', async () => {
  const sessionId = 'queue-claude';
  const release = reserveSessionTurn('claude', sessionId);
  const events = [];
  let next;
  query.mockReturnValue([]);
  reconcileClaudeSessionIndex.mockImplementationOnce(() => {
    next = reserveSessionTurn('claude', sessionId);
  });
  try {
    await queryClaudeSDK('hello', { sessionId, cwd: '/tmp' }, { send: event => events.push(event) }, release);
    expect(events.at(-1)?.type).toBe('claude-complete');
    expect(isClaudeSDKSessionActive(sessionId)).toBeFalsy();
    expect(next).toBeTypeOf('function');
  } finally {
    release();
    next?.();
  }
});

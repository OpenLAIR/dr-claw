import { expect, it, vi } from 'vitest';
import { isCodexSessionActive, queryCodex } from '../openai-codex.js';
import { reconcileCodexSessionIndex } from '../projects.js';
import { reserveSessionTurn } from '../utils/sessionTurnLock.js';

vi.mock('@openai/codex-sdk', () => ({
  Codex: class {
    resumeThread(id) {
      return { id, runStreamed: async () => ({ events: [] }) };
    }
  },
}));
vi.mock('../projects.js', () => ({
  encodeProjectPath: p => p, ensureProjectSkillLinks: vi.fn(), reconcileCodexSessionIndex: vi.fn(),
}));
vi.mock('../database/db.js', () => ({ sessionDb: {} }));
vi.mock('../utils/sessionIndex.js', () => ({ applyStageTagsToSession: vi.fn(), recordIndexedSession: vi.fn() }));

it('allows the next Codex turn while the previous turn is indexing', async () => {
  const sessionId = 'queue-codex';
  const release = reserveSessionTurn('codex', sessionId);
  const events = [];
  let next;
  let activeDuringIndexing;
  reconcileCodexSessionIndex.mockImplementationOnce(() => {
    activeDuringIndexing = isCodexSessionActive(sessionId);
    next = reserveSessionTurn('codex', sessionId);
  });
  try {
    await queryCodex('hello', { sessionId }, { isWebSocketWriter: true, send: event => events.push(event) }, release);
    expect(events.at(-1)?.type).toBe('codex-complete');
    expect(activeDuringIndexing).toBe(false);
    expect(next).toBeTypeOf('function');
  } finally {
    release();
    next?.();
  }
});

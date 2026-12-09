import { EventEmitter } from 'node:events';
import { expect, it, vi } from 'vitest';
import { spawnGemini } from '../gemini-cli.js';
import { spawnCursor } from '../cursor-cli.js';
import { reconcileGeminiSessionIndex } from '../projects.js';
import { applyStageTagsToSession } from '../utils/sessionIndex.js';
import { reserveSessionTurn } from '../utils/sessionTurnLock.js';

const { spawn } = vi.hoisted(() => ({ spawn: vi.fn() }));
vi.mock('child_process', () => ({ spawn }));
vi.mock('cross-spawn', () => ({ default: spawn }));
vi.mock('../utils/cursorCommand.js', () => ({ resolveCursorCliCommand: () => 'cursor-agent' }));
vi.mock('../projects.js', () => ({
  encodeProjectPath: p => p, ensureProjectSkillLinks: vi.fn(), reconcileGeminiSessionIndex: vi.fn(),
}));
vi.mock('../templates/index.js', () => ({ writeProjectTemplates: vi.fn() }));
vi.mock('../utils/sessionIndex.js', () => ({ applyStageTagsToSession: vi.fn(), recordIndexedSession: vi.fn() }));
vi.mock('../utils/memoryPrompt.js', () => ({ buildMemoryBlock: () => '' }));

it('releases the Gemini CLI turn before indexing the completed session', async () => {
  const sessionId = 'queue-gemini';
  const release = reserveSessionTurn('gemini', sessionId);
  let next;
  spawn.mockImplementationOnce(() => {
    const child = new EventEmitter();
    child.pid = 10;
    child.stdout = new EventEmitter();
    child.stderr = new EventEmitter();
    child.stdin = { end: () => queueMicrotask(() => child.emit('close', 0)) };
    return child;
  });
  reconcileGeminiSessionIndex.mockImplementationOnce(() => {
    next = reserveSessionTurn('gemini', sessionId);
  });
  try {
    await spawnGemini('hello', { sessionId, env: {} }, { send() {} }, release);
    expect(next).toBeTypeOf('function');
  } finally {
    release();
    next?.();
  }
});

it.each([['cursor', spawnCursor], ['gemini', spawnGemini]])('%s propagates setup errors so the lock can be released', async (provider, run) => {
  applyStageTagsToSession.mockImplementationOnce(() => { throw new Error('tag setup failed'); });
  const release = reserveSessionTurn(provider, 'setup');
  await expect(run('hello', { sessionId: 'setup' }, { send() {} }).finally(release)).rejects.toThrow('tag setup failed');
  const retry = reserveSessionTurn(provider, 'setup');
  expect(retry).toBeTypeOf('function');
  retry();
}, 1000);

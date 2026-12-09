import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { EventEmitter } from 'node:events';
import { spawn } from 'child_process';

vi.mock('child_process', () => ({ spawn: vi.fn() }));

let home, current, legacy, compute;
const node = { id: 'n', user: 'research', host: 'cluster', workDir: '~', port: 2222 };
const config = JSON.stringify({ nodes: [node], activeNodeId: node.id });

beforeEach(async () => {
  home = await fs.mkdtemp(path.join(os.tmpdir(), 'compute-config-'));
  current = path.join(home, '.dr-claw', 'compute-node.json');
  legacy = path.join(home, '.openclaw', 'compute-node.json');
  await fs.mkdir(path.dirname(current));
  await fs.mkdir(path.dirname(legacy));
  vi.spyOn(os, 'homedir').mockReturnValue(home);
  vi.resetModules();
  compute = await import('../compute-node.js');
});

afterEach(async () => {
  vi.restoreAllMocks();
  vi.clearAllMocks();
  await fs.rm(home, { recursive: true, force: true });
});

describe('compute and community settings', () => {
  it('migrates an absent destination once and preserves a later edit', async () => {
    await fs.writeFile(legacy, config);
    expect(await compute.getActiveNode()).toEqual(node);
    if (process.platform !== 'win32') expect((await fs.stat(current)).mode & 0o777).toBe(0o600);
    await fs.writeFile(current, config.replace('cluster', 'edited'));
    expect((await compute.getActiveNode()).host).toBe('edited');
  });

  it('starts empty only if neither file exists and never imports broken legacy JSON', async () => {
    expect(await compute.loadAllNodes()).toEqual({ nodes: [], activeNodeId: null });
    await fs.writeFile(legacy, '{"password":"private"');
    await expect(compute.loadAllNodes()).rejects.toThrow('Invalid configuration');
    await expect(fs.stat(current)).rejects.toMatchObject({ code: 'ENOENT' });
  });

  it('does not replace a malformed current file with legacy settings', async () => {
    await fs.writeFile(current, '{"nodes":[');
    await fs.writeFile(legacy, config);
    await expect(compute.loadAllNodes()).rejects.toThrow();
    expect(await fs.readFile(current, 'utf8')).toBe('{"nodes":[');
  });

  it('does not treat an unreadable destination as missing', async () => {
    await fs.mkdir(current);
    await fs.writeFile(legacy, config);
    await expect(compute.loadAllNodes()).rejects.toMatchObject({ code: 'EISDIR' });
  });

  it('leaves a concurrently created configuration intact', async () => {
    await fs.writeFile(legacy, config);
    const readFile = fs.readFile;
    vi.spyOn(fs, 'readFile').mockImplementation(async (file, ...args) => {
      if (file === legacy) await fs.writeFile(current, config.replace('cluster', 'winner'));
      return readFile(file, ...args);
    });
    expect((await compute.getActiveNode()).host).toBe('winner');
    expect(await fs.readFile(current, 'utf8')).toContain('winner');
  });

  it('reports broken community settings instead of overwriting them', async () => {
    const file = path.join(path.dirname(current), 'community-tools.json');
    await fs.writeFile(file, '{"envKeys":');
    await fs.writeFile(path.join(path.dirname(legacy), 'community-tools.json'), '{}');
    await fs.mkdir(path.join(home, 'skills'));
    const { default: router } = await import('../routes/community-tools.js');
    const handler = router.stack.find(layer => layer.route?.path === '/configure').route.stack[0].handle;
    const res = { json: vi.fn(), status: vi.fn().mockReturnThis() };
    await handler({ body: { projectPath: home, apiKeys: { DEMO: 'example' } } }, res);
    expect(res.json).toHaveBeenCalledWith(expect.objectContaining({ success: false }));
    expect(await fs.readFile(file, 'utf8')).toBe('{"envKeys":');
  });

  it('accepts an agent-only node and passes remote commands literally to noninteractive ssh', async () => {
    await fs.writeFile(current, config);
    expect(await compute.isComputeConfigured()).toBe(true);
    spawn.mockImplementation(() => {
      const proc = Object.assign(new EventEmitter(), { stdout: new EventEmitter(), stderr: new EventEmitter() });
      queueMicrotask(() => proc.emit('close', 0));
      return proc;
    });
    const command = 'echo "$HOME"';
    await compute.ComputeNode.run({ command, skipSync: true });
    const [binary, args, options] = spawn.mock.calls[0];
    expect(binary).toBe('ssh');
    expect(args).toEqual(expect.arrayContaining(['BatchMode=yes', '2222', 'research@cluster', command]));
    expect(options.shell).toBe(false);
    await compute.ComputeNode.sync({ cwd: '/tmp/local project' });
    const [rsync, argv] = spawn.mock.calls.at(-1);
    expect(rsync).toBe('rsync');
    expect(argv).toContain('/tmp/local project/');
    expect(argv).toContainEqual(expect.stringContaining('BatchMode=yes'));
    await compute.ComputeNode.sync({ direction: 'down', cwd: '/tmp/project', files: ['a', 'b'] });
    expect(spawn.mock.calls.at(-1)[1]).toEqual(expect.arrayContaining([
      'research@cluster:~/project/a', 'research@cluster:~/project/b',
    ]));
  });
});

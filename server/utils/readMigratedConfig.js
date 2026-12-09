import fs from 'fs/promises';
import path from 'path';
import os from 'os';
import { randomUUID } from 'crypto';

function parseConfig(contents, filename) {
  try {
    const config = JSON.parse(contents);
    if (config && typeof config === 'object' && !Array.isArray(config)) return config;
  } catch {
    // JSON parser messages can include fragments of credentials.
  }
  throw new Error(`Invalid configuration in ${filename}`);
}

// Only a missing file permits fallback. Never replace a concurrent writer's
// configuration or publish a partial copy of a file containing credentials.
export async function readMigratedConfig(destination, fallback) {
  const readCurrent = async () => parseConfig(await fs.readFile(destination, 'utf8'), destination);
  try {
    return await readCurrent();
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
  }

  const legacy = path.join(os.homedir(), '.openclaw', path.basename(destination));
  let contents;
  try {
    contents = await fs.readFile(legacy, 'utf8');
  } catch (error) {
    if (error.code === 'ENOENT') return fallback;
    throw error;
  }
  const config = parseConfig(contents, legacy);
  await fs.mkdir(path.dirname(destination), { recursive: true });
  const temporary = `${destination}.${randomUUID()}.tmp`;
  try {
    await fs.writeFile(temporary, contents, { mode: 0o600, flag: 'wx' });
    try {
      await fs.link(temporary, destination);
    } catch (error) {
      if (error.code !== 'EEXIST') throw error;
      return await readCurrent();
    }
    return config;
  } finally {
    await fs.rm(temporary, { force: true });
  }
}

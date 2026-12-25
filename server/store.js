import { mkdir, readFile, writeFile, rename } from 'node:fs/promises';
import { join } from 'node:path';
import { randomBytes, createHash } from 'node:crypto';

export const secret = () => randomBytes(32).toString('base64url');
export const hash = value => createHash('sha256').update(value).digest('hex');

// Serialize writes and replace the file atomically to avoid partial JSON files.
export class Store {
  constructor(directory) {
    this.directory = directory;
    this.path = join(directory, 'workspace.json');
    this.queue = Promise.resolve();
  }
  async load() {
    await mkdir(join(this.directory, 'uploads'), { recursive: true });
    try {
      this.data = JSON.parse(await readFile(this.path, 'utf8'));
      if (this.data.version !== 1) throw new Error('Unsupported workspace version');
    } catch (error) {
      if (error.code !== 'ENOENT') throw error;
      this.data = { version: 1, invite: secret(), users: [], sessions: [], offices: [] };
      await this.save();
    }
    return this.data;
  }
  save() {
    const snapshot = JSON.stringify(this.data);
    const task = this.queue.catch(() => {}).then(async () => {
      await writeFile(this.path + '.tmp', snapshot, { mode: 0o600 });
      await rename(this.path + '.tmp', this.path);
    });
    this.queue = task;
    return task;
  }
}

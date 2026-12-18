import path from 'node:path';
import { readFile } from 'node:fs/promises';
import { setTimeout as delay } from 'node:timers/promises';
import type { SecretRequest } from '../shared/bridge';
import { pluginFileKey, readOwnedFile, writeJsonAtomic } from './storage';

interface Encryption {
  available(): Promise<boolean>;
  encrypt(value: string): Promise<Buffer>;
  decrypt(bytes: Buffer): Promise<{ result: string; shouldReEncrypt: boolean; isTemporarilyUnavailable?: boolean }>;
}

export async function waitForWindowsCredentialKey(userData: string): Promise<void> {
  // Electron 45 batches Local State writes, including a fresh DPAPI-wrapped key.
  // Acknowledge ciphertext only after its key exists on disk. See electron#55978.
  const deadline = Date.now() + 15_000;
  do {
    try {
      const localState = JSON.parse(await readFile(path.join(userData, 'Local State'), 'utf8'));
      if (typeof localState.os_crypt?.encrypted_key === 'string' && localState.os_crypt.encrypted_key) return;
    } catch {}
    await delay(100);
  } while (Date.now() < deadline);
  throw new Error('Electron credential key has not persisted');
}

export class PluginSecretsStore {
  private tail: Promise<unknown> = Promise.resolve();

  constructor(private readonly directory: string, private readonly encryption: Encryption) {}

  use(id: string, request: SecretRequest): Promise<string | boolean | undefined> {
    const next = this.tail.then(() => this.access(id, request));
    this.tail = next.catch(() => {});
    return next;
  }

  private async access(id: string, request: SecretRequest): Promise<string | boolean | undefined> {
    if (typeof id !== 'string' || !id || typeof request?.name !== 'string' || !request.name)
      throw new TypeError('Expected a plugin ID and secret name');
    const file = path.join(this.directory, `${pluginFileKey(id)}.json`);
    const secrets = new Map<string, string>();
    try {
      const entry = readOwnedFile(file, id);
      if (entry) {
        if (!Array.isArray(entry.secrets)) throw new Error();
        for (const pair of entry.secrets) {
          if (!Array.isArray(pair) || pair.length !== 2 || typeof pair[0] !== 'string' ||
            typeof pair[1] !== 'string' || !pair[1] || !/^[\w+/]+={0,2}$/.test(pair[1]) ||
            Buffer.from(pair[1], 'base64').toString('base64') !== pair[1]) throw new Error();
          secrets.set(pair[0], pair[1]);
        }
      }
    } catch {
      throw new Error('Plugin credential store is unreadable');
    }
    const { name } = request;
    const save = () => writeJsonAtomic(file, { version: 1, id, secrets: [...secrets] });
    const current = secrets.get(name);
    if (request.kind === 'has') return current !== undefined;
    if ((request.kind === 'get' || request.kind === 'delete') && current === undefined) return;
    if (!await this.encryption.available().catch(() => false))
      throw new Error('Plugin credential encryption is unavailable');
    const encrypt = async (value: string) => {
      try {
        const bytes = await this.encryption.encrypt(value);
        if (!bytes.length) throw new Error();
        return bytes.toString('base64');
      } catch {
        throw new Error('Plugin credential encryption is unavailable');
      }
    };
    const decrypt = async (ciphertext: string) => {
      let decoded: Awaited<ReturnType<Encryption['decrypt']>>;
      try {
        decoded = await this.encryption.decrypt(Buffer.from(ciphertext, 'base64'));
      } catch {
        throw new Error('Plugin credential could not be decrypted');
      }
      if (decoded.isTemporarilyUnavailable) throw new Error('Plugin credential encryption is temporarily unavailable');
      return decoded;
    };
    if (request.kind === 'delete' && current !== undefined) {
      await decrypt(current);
      secrets.delete(name);
      save();
      return;
    }
    if (request.kind === 'set') {
      if (typeof request.value !== 'string') throw new TypeError('Expected a credential string');
      // Verify existing ciphertext before replacing it in a different profile.
      if (current !== undefined) await decrypt(current);
      secrets.set(name, await encrypt(request.value));
      save();
      return;
    }
    if (request.kind !== 'get' || current === undefined) throw new Error('Invalid plugin credential request');
    const decoded = await decrypt(current);
    if (decoded.shouldReEncrypt) {
      secrets.set(name, await encrypt(decoded.result));
      save();
    }
    return decoded.result;
  }
}

import fs from 'node:fs';
import path from 'node:path';
import { safeStorage } from 'electron';
import type { AIProviderId, CredentialStatus } from '../../src/shared/types';

const PROVIDERS: AIProviderId[] = ['gemini', 'openai', 'anthropic', 'custom'];

interface StoredBlob {
  encrypted: boolean;
  value: string; // base64 encrypted buffer (DPAPI on Windows)
}

/**
 * Secure credential vault backed by Electron safeStorage (Windows DPAPI).
 * Plaintext keys are NEVER returned over IPC or written to logs.
 */
export class CredentialStore {
  private filePath: string;
  private cache: Partial<Record<AIProviderId, string>> = {};

  constructor(userDataDir: string) {
    this.filePath = path.join(userDataDir, 'credentials.json');
    this.load();
  }

  isEncryptionAvailable(): boolean {
    try {
      return safeStorage.isEncryptionAvailable();
    } catch {
      return false;
    }
  }

  private readRaw(): Partial<Record<AIProviderId, StoredBlob>> {
    if (!fs.existsSync(this.filePath)) return {};
    try {
      return JSON.parse(fs.readFileSync(this.filePath, 'utf-8')) as Partial<
        Record<AIProviderId, StoredBlob>
      >;
    } catch {
      return {};
    }
  }

  private writeRaw(data: Partial<Record<AIProviderId, StoredBlob>>): void {
    fs.mkdirSync(path.dirname(this.filePath), { recursive: true });
    const tmp = `${this.filePath}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(data, null, 2), { mode: 0o600 });
    fs.renameSync(tmp, this.filePath);
  }

  private load(): void {
    const raw = this.readRaw();
    for (const provider of PROVIDERS) {
      const entry = raw[provider];
      if (!entry?.value) continue;
      try {
        if (entry.encrypted && this.isEncryptionAvailable()) {
          const decrypted = safeStorage.decryptString(Buffer.from(entry.value, 'base64'));
          this.cache[provider] = decrypted;
        } else if (!entry.encrypted) {
          this.cache[provider] = Buffer.from(entry.value, 'base64').toString('utf-8');
        }
      } catch {
        // Ignore corrupted/different-user DPAPI blob
      }
    }
  }

  getKey(provider: AIProviderId): string | null {
    const key = this.cache[provider]?.trim();
    return key && key.length > 0 ? key : null;
  }

  saveKey(provider: AIProviderId, apiKey: string): CredentialStatus {
    const clean = apiKey.trim();
    const raw = this.readRaw();
    if (!clean) {
      delete raw[provider];
      delete this.cache[provider];
      this.writeRaw(raw);
      return this.getStatus(provider);
    }

    const canEncrypt = this.isEncryptionAvailable();
    if (canEncrypt) {
      const encryptedBuf = safeStorage.encryptString(clean);
      raw[provider] = { encrypted: true, value: encryptedBuf.toString('base64') };
    } else {
      throw new Error(
        'Windows secure credential storage (DPAPI) is unavailable in this environment. Refusing to store API key insecurely.',
      );
    }

    this.cache[provider] = clean;
    this.writeRaw(raw);
    return this.getStatus(provider);
  }

  deleteKey(provider: AIProviderId): CredentialStatus {
    const raw = this.readRaw();
    delete raw[provider];
    delete this.cache[provider];
    this.writeRaw(raw);
    return this.getStatus(provider);
  }

  getStatus(provider: AIProviderId): CredentialStatus {
    const key = this.getKey(provider);
    let maskedHint = '';
    if (key) {
      maskedHint =
        key.length <= 8 ? '••••' : `${key.slice(0, 4)}••••${key.slice(-4)}`;
    }
    return {
      provider,
      hasKey: Boolean(key),
      maskedHint,
      encryptionAvailable: this.isEncryptionAvailable(),
    };
  }

  getAllStatuses(): CredentialStatus[] {
    return PROVIDERS.map((p) => this.getStatus(p));
  }
}

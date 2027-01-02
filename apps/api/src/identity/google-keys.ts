import { parseJwks, type KeySource, type ProviderKeys } from './id-token.js';

const URL_GOOGLE = 'https://www.googleapis.com/oauth2/v3/certs';
const MAX_AGE_MS = 60 * 60 * 1000;
const RETRY_MS = 60 * 1000;
const TIMEOUT_MS = 5000;

export class GoogleKeys implements KeySource {
  private keys: ProviderKeys = new Map();
  private loadedAt = 0;
  private triedAt = 0;
  private pending: Promise<void> | null = null;

  constructor(
    private readonly fetcher: typeof fetch = fetch,
    private readonly now: () => number = Date.now,
  ) {}

  async find(kid: string): Promise<ProviderKeys> {
    const old = this.now() - this.loadedAt > MAX_AGE_MS;
    if (
      (old || !this.keys.has(kid)) &&
      (this.pending !== null || this.now() - this.triedAt > RETRY_MS)
    ) {
      this.pending ??= this.load().finally(() => {
        this.pending = null;
      });
      await this.pending;
    }
    return this.keys;
  }

  private async load(): Promise<void> {
    this.triedAt = this.now();
    try {
      const res = await this.fetcher(URL_GOOGLE, {
        redirect: 'error',
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
      if (!res.ok) {
        return;
      }
      const found = parseJwks(`{"GOOGLE":${await res.text()}}`).GOOGLE;
      if (found !== undefined && found.size > 0) {
        this.keys = found;
        this.loadedAt = this.now();
      }
    } catch {
      return;
    }
  }
}

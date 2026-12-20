import type { Advisory } from './advisory.types';

/** The part of vscode.Memento the store needs. */
export interface Storage {
  get(key: string): unknown;
  update(key: string, value: unknown): PromiseLike<void>;
}

export interface SecurityData {
  version: 1;
  advisories: Advisory[];
  /** Ids already announced or cleared; they never interrupt again. */
  notified: string[];
  lastSuccess?: string;
}

const KEY = 'bugBuddy.security.state';
const MAX_ADVISORIES = 200;
const MAX_NOTIFIED = 1000;

const isAdvisory = (a: unknown): a is Advisory => {
  const x = a as Advisory;
  return !!x && typeof x.id === 'string' && typeof x.title === 'string' && typeof x.severity === 'string' &&
    Array.isArray(x.affected) && Array.isArray(x.unaffectedMajors) && Array.isArray(x.references) && !x.simulated;
};

export class AdvisoryStore {
  constructor(private readonly storage: Storage) {}

  read(): SecurityData {
    const raw = this.storage.get(KEY) as Partial<SecurityData> | undefined;
    return {
      version: 1,
      advisories: Array.isArray(raw?.advisories) ? raw.advisories.filter(isAdvisory) : [],
      notified: Array.isArray(raw?.notified) ? raw.notified.filter((i) => typeof i === 'string') : [],
      lastSuccess: typeof raw?.lastSuccess === 'string' ? raw.lastSuccess : undefined,
    };
  }

  /** The demonstration advisory is refused here, so it can never reach the history. */
  async saveAdvisories(advisories: Advisory[], at: Date): Promise<void> {
    const kept = advisories.filter(isAdvisory)
      .sort((a, b) => (b.published ?? '').localeCompare(a.published ?? ''))
      .slice(0, MAX_ADVISORIES);
    await this.storage.update(KEY, { ...this.read(), advisories: kept, lastSuccess: at.toISOString() });
  }

  async markNotified(ids: string[]): Promise<void> {
    const data = this.read();
    const real = new Set(data.advisories.map((a) => a.id));
    const notified = [...new Set([...data.notified, ...ids.filter((i) => real.has(i))])].slice(-MAX_NOTIFIED);
    await this.storage.update(KEY, { ...data, notified });
  }
}

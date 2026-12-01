import { beforeEach, describe, expect, it } from 'vitest';
import { MAX_LOG_ENTRIES, MAX_STORED_BODY_CHARS, StorageService, planBodyEviction, responseBodyKey } from './StorageService';
import type { RequestLogEntry } from '../shared/types';

let store: Record<string, unknown>;

beforeEach(() => {
  store = {};
  (globalThis as unknown as { chrome: unknown }).chrome = {
    storage: {
      local: {
        get: async (keys: string | Record<string, unknown>) => {
          if (typeof keys === 'string') {
            return keys in store ? { [keys]: store[keys] } : {};
          }
          return Object.fromEntries(Object.entries(keys).map(([key, fallback]) => [key, key in store ? store[key] : fallback]));
        },
        set: async (values: Record<string, unknown>) => {
          Object.assign(store, values);
        },
        remove: async (keys: string[]) => {
          keys.forEach((key) => delete store[key]);
        }
      }
    }
  };
});

function entry(id: string): RequestLogEntry {
  return { id, tabId: 1, url: 'https://x.dev/api', method: 'GET', result: 'discovered', responseBodyPreview: 'preview', createdAt: 1 };
}

describe('StorageService response bodies', () => {
  it('keeps the full body next to a truncated preview', async () => {
    const storage = new StorageService();
    const body = JSON.stringify({ items: Array.from({ length: 2000 }, (_, i) => ({ id: i })) });

    const [log] = await storage.addLog(entry('a'), body);

    expect(log).toMatchObject({ responseBodySize: body.length, responseBodyStored: true });
    expect(await storage.getResponseBody('a')).toBe(body);
  });

  it('does not keep bodies over the per-body limit', async () => {
    const storage = new StorageService();
    const [log] = await storage.addLog(entry('big'), 'x'.repeat(MAX_STORED_BODY_CHARS + 1));

    expect(log.responseBodyStored).toBe(false);
    expect(await storage.getResponseBody('big')).toBeUndefined();
  });

  it('removes bodies of log entries that fall off the history', async () => {
    const storage = new StorageService();
    await storage.addLog(entry('oldest'), '{}');
    for (let i = 0; i < MAX_LOG_ENTRIES; i += 1) {
      await storage.addLog(entry(`log_${i}`));
    }

    expect(store[responseBodyKey('oldest')]).toBeUndefined();
  });

  it('clears stored bodies with the log', async () => {
    const storage = new StorageService();
    await storage.addLog(entry('a'), '{}');
    await storage.clearLogs();

    expect(store[responseBodyKey('a')]).toBeUndefined();
    expect(store.logs).toEqual([]);
  });

  it('writes a batch of entries newest first in one call', async () => {
    const storage = new StorageService();
    const logs = await storage.addLogs([{ entry: entry('first') }, { entry: entry('second'), fullBody: '[1]' }]);

    expect(logs.map((log) => log.id)).toEqual(['second', 'first']);
    expect(await storage.getResponseBody('second')).toBe('[1]');
  });

  it('evicts the oldest bodies once the total budget is exceeded', () => {
    const logs = ['new', 'mid', 'old'].map((id) => ({ ...entry(id), responseBodyStored: true, responseBodySize: 40 }));

    expect([...planBodyEviction(logs, 100)]).toEqual(['old']);
  });
});

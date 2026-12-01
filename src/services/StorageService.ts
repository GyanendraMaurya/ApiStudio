import type { ApiRule, AppStorageSnapshot, InterceptionState, RequestLogEntry } from '../shared/types';

export const MAX_LOG_ENTRIES = 100;
/** Full bodies larger than this are not kept; only the short preview is. */
export const MAX_STORED_BODY_CHARS = 1_000_000;
/** Total budget for kept full bodies; the oldest are dropped first. chrome.storage.local allows ~10 MB. */
export const MAX_TOTAL_STORED_BODY_CHARS = 4_000_000;

/** Full response bodies live under their own key so log updates stay small. */
export function responseBodyKey(logId: string): string {
  return `responseBody:${logId}`;
}

/**
 * Decides which kept bodies to drop so the newest ones fit in the total budget.
 * `logs` is newest first; returns the ids whose bodies should be removed.
 */
export function planBodyEviction(logs: RequestLogEntry[], budget = MAX_TOTAL_STORED_BODY_CHARS): Set<string> {
  const evict = new Set<string>();
  let used = 0;
  for (const log of logs) {
    if (!log.responseBodyStored) {
      continue;
    }
    used += log.responseBodySize ?? 0;
    if (used > budget) {
      evict.add(log.id);
    }
  }
  return evict;
}

export const DEFAULT_STORAGE: AppStorageSnapshot = {
  rules: [],
  tabStates: {},
  logs: [],
  studioSettings: {
    discoverEnabled: true
  }
};

type StorageKey = keyof AppStorageSnapshot;

function chromeGet<T extends Partial<AppStorageSnapshot>>(defaults: T): Promise<T> {
  return chrome.storage.local.get(defaults) as Promise<T>;
}

function chromeSet(values: Partial<AppStorageSnapshot>): Promise<void> {
  return chrome.storage.local.set(values);
}

export class StorageService {
  async getSnapshot(): Promise<AppStorageSnapshot> {
    return chromeGet(DEFAULT_STORAGE);
  }

  async getRules(): Promise<ApiRule[]> {
    const data = await chromeGet({ rules: DEFAULT_STORAGE.rules });
    return data.rules;
  }

  async saveRules(rules: ApiRule[]): Promise<void> {
    await chromeSet({ rules });
  }

  async upsertRule(rule: ApiRule): Promise<ApiRule[]> {
    const rules = await this.getRules();
    const index = rules.findIndex((item) => item.id === rule.id);
    const nextRules = index >= 0 ? rules.map((item, itemIndex) => (itemIndex === index ? rule : item)) : [rule, ...rules];
    await this.saveRules(nextRules);
    return nextRules;
  }

  async deleteRule(ruleId: string): Promise<ApiRule[]> {
    const rules = await this.getRules();
    const nextRules = rules.filter((rule) => rule.id !== ruleId);
    await this.saveRules(nextRules);
    return nextRules;
  }

  /** Re-inserts a rule at a position, used to undo a delete. */
  async insertRule(rule: ApiRule, index: number): Promise<ApiRule[]> {
    const rules = (await this.getRules()).filter((item) => item.id !== rule.id);
    const nextRules = [...rules.slice(0, index), rule, ...rules.slice(index)];
    await this.saveRules(nextRules);
    return nextRules;
  }

  async deleteAllRules(): Promise<void> {
    await this.saveRules([]);
  }

  async getTabState(tabId: number): Promise<InterceptionState | undefined> {
    const data = await chromeGet({ tabStates: DEFAULT_STORAGE.tabStates });
    return data.tabStates[String(tabId)];
  }

  async setTabState(state: InterceptionState): Promise<void> {
    const data = await chromeGet({ tabStates: DEFAULT_STORAGE.tabStates });
    await chromeSet({
      tabStates: {
        ...data.tabStates,
        [state.tabId]: state
      }
    });
  }

  async removeTabState(tabId: number): Promise<void> {
    const data = await chromeGet({ tabStates: DEFAULT_STORAGE.tabStates });
    const nextStates = { ...data.tabStates };
    delete nextStates[String(tabId)];
    await chromeSet({ tabStates: nextStates });
  }

  /**
   * Adds a log entry. When `fullBody` is given and small enough, it is kept under its own key so a
   * rule can later be created from the complete response (the entry's preview is truncated).
   */
  async addLog(entry: RequestLogEntry, fullBody?: string): Promise<RequestLogEntry[]> {
    const data = await chromeGet({ logs: DEFAULT_STORAGE.logs });
    const keepBody = fullBody !== undefined && fullBody.length <= MAX_STORED_BODY_CHARS;
    const newEntry: RequestLogEntry = fullBody === undefined
      ? entry
      : { ...entry, responseBodySize: fullBody.length, responseBodyStored: keepBody };

    const all = [newEntry, ...data.logs];
    const kept = all.slice(0, MAX_LOG_ENTRIES);
    const evict = planBodyEviction(kept);
    const logs = kept.map((log) => (evict.has(log.id) ? { ...log, responseBodyStored: false } : log));
    const staleKeys = [
      ...all.slice(MAX_LOG_ENTRIES).filter((log) => log.responseBodyStored).map((log) => responseBodyKey(log.id)),
      ...[...evict].map(responseBodyKey)
    ];

    const values: Record<string, unknown> = { logs };
    if (keepBody && !evict.has(newEntry.id)) {
      values[responseBodyKey(newEntry.id)] = fullBody;
    }

    try {
      await chrome.storage.local.set(values);
    } catch {
      // Most likely the storage quota: keep the log entry, drop its full body.
      logs[0] = { ...logs[0], responseBodyStored: false };
      await chromeSet({ logs });
    }
    if (staleKeys.length > 0) {
      await chrome.storage.local.remove(staleKeys);
    }
    return logs;
  }

  /** Full response body kept for a log entry, if it is still stored. */
  async getResponseBody(logId: string): Promise<string | undefined> {
    const key = responseBodyKey(logId);
    const data = await chrome.storage.local.get(key);
    const value = data[key];
    return typeof value === 'string' ? value : undefined;
  }

  async clearLogs(): Promise<void> {
    const data = await chromeGet({ logs: DEFAULT_STORAGE.logs });
    const bodyKeys = data.logs.filter((log) => log.responseBodyStored).map((log) => responseBodyKey(log.id));
    await chromeSet({ logs: [] });
    if (bodyKeys.length > 0) {
      await chrome.storage.local.remove(bodyKeys);
    }
  }

  async getStudioSettings() {
    const data = await chromeGet({ studioSettings: DEFAULT_STORAGE.studioSettings });
    return data.studioSettings;
  }

  async setDiscoverEnabled(discoverEnabled: boolean) {
    const data = await chromeGet({ studioSettings: DEFAULT_STORAGE.studioSettings });
    const studioSettings = {
      ...data.studioSettings,
      discoverEnabled
    };
    await chromeSet({ studioSettings });
    return studioSettings;
  }

  static storageKeys(): StorageKey[] {
    return ['rules', 'tabStates', 'logs', 'studioSettings'];
  }
}

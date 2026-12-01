import { describe, expect, it } from 'vitest';
import { DEFAULT_STORAGE, MAX_LOG_ENTRIES, StorageService } from './StorageService';

describe('StorageService constants', () => {
  it('defines empty defaults for extension storage', () => {
    expect(DEFAULT_STORAGE).toEqual({
      rules: [],
      tabStates: {},
      logs: [],
      studioSettings: {
        // On by default so first-time users see requests in Studio without hunting for a toggle.
        discoverEnabled: true
      }
    });
  });

  it('keeps the storage keys explicit', () => {
    expect(StorageService.storageKeys()).toEqual(['rules', 'tabStates', 'logs', 'studioSettings']);
  });

  it('caps logs at a small local history size', () => {
    expect(MAX_LOG_ENTRIES).toBe(100);
  });
});

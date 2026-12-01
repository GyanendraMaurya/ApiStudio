import { afterEach, describe, expect, it, vi } from 'vitest';
import { LogWriter } from './LogWriter';
import type { RequestLogEntry } from '../shared/types';

function entry(id: string): RequestLogEntry {
  return { id, tabId: 1, url: 'https://x.dev/api', method: 'GET', result: 'discovered', createdAt: 1 };
}

afterEach(() => {
  vi.useRealTimers();
});

describe('LogWriter', () => {
  it('batches entries into one storage write', async () => {
    vi.useFakeTimers();
    const addLogs = vi.fn(async () => []);
    const writer = new LogWriter({ addLogs });

    writer.add(entry('a'));
    writer.add(entry('b'), '{"ok":true}');
    expect(addLogs).not.toHaveBeenCalled();

    await vi.advanceTimersByTimeAsync(300);

    expect(addLogs).toHaveBeenCalledTimes(1);
    expect(addLogs).toHaveBeenCalledWith([{ entry: entry('a'), fullBody: undefined }, { entry: entry('b'), fullBody: '{"ok":true}' }]);
  });

  it('serializes writes so batches never overlap', async () => {
    const order: string[] = [];
    let release!: () => void;
    const addLogs = vi.fn(async (items: { entry: RequestLogEntry }[]) => {
      order.push(`start ${items[0].entry.id}`);
      if (items[0].entry.id === 'a') {
        await new Promise<void>((resolve) => (release = resolve));
      }
      order.push(`end ${items[0].entry.id}`);
      return [];
    });
    const writer = new LogWriter({ addLogs });

    writer.add(entry('a'));
    const first = writer.flush();
    writer.add(entry('b'));
    const second = writer.flush();
    await Promise.resolve();
    release();
    await Promise.all([first, second]);

    expect(order).toEqual(['start a', 'end a', 'start b', 'end b']);
  });

  it('keeps working after a failed write', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const addLogs = vi.fn().mockRejectedValueOnce(new Error('quota')).mockResolvedValue([]);
    const writer = new LogWriter({ addLogs });

    writer.add(entry('a'));
    await writer.flush();
    writer.add(entry('b'));
    await writer.flush();

    expect(addLogs).toHaveBeenCalledTimes(2);
    warn.mockRestore();
  });
});

import type { StorageService } from '../services/StorageService';
import type { RequestLogEntry } from '../shared/types';

const FLUSH_DELAY_MS = 250;
const MAX_BATCH = 25;

interface PendingLog {
  entry: RequestLogEntry;
  fullBody?: string;
}

/**
 * Buffers request log entries and writes them to storage in batches.
 *
 * - Callers never await storage, so logging stays off the request's critical path.
 * - One read-modify-write per batch instead of per request, and writes are serialized,
 *   so concurrent requests can no longer overwrite each other's entries.
 */
export class LogWriter {
  private queue: PendingLog[] = [];
  private timer?: ReturnType<typeof setTimeout>;
  private writing: Promise<void> = Promise.resolve();

  constructor(
    private readonly storage: Pick<StorageService, 'addLogs'>,
    private readonly delayMs = FLUSH_DELAY_MS
  ) {}

  add(entry: RequestLogEntry, fullBody?: string): void {
    this.queue.push({ entry, fullBody });
    if (this.queue.length >= MAX_BATCH) {
      void this.flush();
    } else if (!this.timer) {
      this.timer = setTimeout(() => void this.flush(), this.delayMs);
    }
  }

  /** Writes everything queued so far; resolves once it is stored. */
  flush(): Promise<void> {
    if (this.timer) {
      clearTimeout(this.timer);
      this.timer = undefined;
    }
    const batch = this.queue;
    this.queue = [];
    if (batch.length > 0) {
      this.writing = this.writing
        .then(() => this.storage.addLogs(batch))
        .then(
          () => undefined,
          (error) => console.warn('API Studio: failed to write request logs', error)
        );
    }
    return this.writing;
  }
}

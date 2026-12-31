/**
 * Per-page debounced draft save queue for Website Studio.
 *
 * Guarantees that editing Page A and immediately switching to (and editing) Page B
 * never cancels Page A's pending save, supports instant flushing on page switch,
 * Publish Live, Preview, AI actions, and unmount, and guards against out-of-order
 * or failed saves clearing newer dirty edits.
 */
import type { SitePage } from '../types/siteBuilder';

export interface SiteDraftSaveState {
  savingCount: number;
  dirtyPageIds: string[];
}

export interface SiteDraftSaveQueueOptions {
  debounceMs?: number;
  persist: (page: SitePage, options?: { keepalive?: boolean }) => Promise<void>;
  onStateChange?: (state: SiteDraftSaveState) => void;
  onError?: (page: SitePage, error: unknown) => void;
}

export class SiteDraftSaveQueue {
  private readonly debounceMs: number;
  private readonly persist: (page: SitePage, options?: { keepalive?: boolean }) => Promise<void>;
  private readonly onStateChange?: (state: SiteDraftSaveState) => void;
  private readonly onError?: (page: SitePage, error: unknown) => void;

  /** Latest unsaved page payload per pageId waiting for debounce or retry */
  private readonly pendingPages = new Map<string, SitePage>();
  /** Independent debounce timer per pageId */
  private readonly timers = new Map<string, ReturnType<typeof setTimeout>>();
  /** Monotonic revision counter per pageId to ignore stale completions */
  private readonly revisions = new Map<string, number>();
  /** Active save promises per pageId (serialized per page so older writes never finish after newer writes) */
  private readonly inFlight = new Map<string, Promise<void>>();
  /** Pages whose latest revision has not yet been confirmed saved on the server */
  private readonly dirtyIds = new Set<string>();
  private savingCount = 0;

  constructor(options: SiteDraftSaveQueueOptions) {
    this.debounceMs = options.debounceMs ?? 900;
    this.persist = options.persist;
    this.onStateChange = options.onStateChange;
    this.onError = options.onError;
  }

  private emitState(): void {
    this.onStateChange?.({
      savingCount: this.savingCount,
      dirtyPageIds: Array.from(this.dirtyIds),
    });
  }

  /**
   * Schedules a debounced draft save for `page` without affecting timers for any other page.
   */
  schedule(page: SitePage): void {
    const rev = (this.revisions.get(page.id) ?? 0) + 1;
    this.revisions.set(page.id, rev);
    this.pendingPages.set(page.id, page);
    this.dirtyIds.add(page.id);

    const existingTimer = this.timers.get(page.id);
    if (existingTimer) clearTimeout(existingTimer);

    const timer = setTimeout(() => {
      this.timers.delete(page.id);
      void this.flushPage(page.id);
    }, this.debounceMs);
    this.timers.set(page.id, timer);
    this.emitState();
  }

  /**
   * Saves a page immediately (cancelling any pending debounce timer for that page).
   * Useful for explicit saves like toggling a page's visibility/menu status.
   */
  saveNow(page: SitePage, options?: { keepalive?: boolean }): Promise<void> {
    const rev = (this.revisions.get(page.id) ?? 0) + 1;
    this.revisions.set(page.id, rev);
    this.pendingPages.set(page.id, page);
    this.dirtyIds.add(page.id);
    const existingTimer = this.timers.get(page.id);
    if (existingTimer) {
      clearTimeout(existingTimer);
      this.timers.delete(page.id);
    }
    this.emitState();
    return this.flushPage(page.id, options);
  }

  /**
   * Cancels any pending save for `pageId` (e.g., after deleting the page or replacing it from the server).
   */
  cancelPage(pageId: string): void {
    const timer = this.timers.get(pageId);
    if (timer) {
      clearTimeout(timer);
      this.timers.delete(pageId);
    }
    // Bump revision so any already in-flight save for this page cannot re-mark state
    this.revisions.set(pageId, (this.revisions.get(pageId) ?? 0) + 1);
    this.pendingPages.delete(pageId);
    this.dirtyIds.delete(pageId);
    this.emitState();
  }

  /**
   * Clears all pending timers and dirty markers (e.g., after a full studio reload or AI batch sync).
   */
  clearAll(): void {
    for (const timer of this.timers.values()) clearTimeout(timer);
    this.timers.clear();
    for (const id of new Set([...this.pendingPages.keys(), ...this.dirtyIds, ...this.inFlight.keys()])) {
      this.revisions.set(id, (this.revisions.get(id) ?? 0) + 1);
    }
    this.pendingPages.clear();
    this.dirtyIds.clear();
    this.emitState();
  }

  /**
   * Immediately flushes any pending draft for `pageId` and waits for any in-flight save of that page.
   */
  async flushPage(pageId: string, options?: { keepalive?: boolean }): Promise<void> {
    const timer = this.timers.get(pageId);
    if (timer) {
      clearTimeout(timer);
      this.timers.delete(pageId);
    }

    const runDrain = async (): Promise<void> => {
      while (this.pendingPages.has(pageId)) {
        const pageToSave = this.pendingPages.get(pageId)!;
        const targetRev = this.revisions.get(pageId) ?? 0;
        this.pendingPages.delete(pageId);

        this.savingCount += 1;
        this.emitState();
        try {
          await this.persist(pageToSave, options);
          if ((this.revisions.get(pageId) ?? 0) === targetRev && !this.pendingPages.has(pageId)) {
            this.dirtyIds.delete(pageId);
          }
        } catch (err) {
          // Keep page dirty and re-queue for retry if no newer edit superseded it
          if ((this.revisions.get(pageId) ?? 0) === targetRev && !this.pendingPages.has(pageId)) {
            this.pendingPages.set(pageId, pageToSave);
            this.dirtyIds.add(pageId);
          }
          this.onError?.(pageToSave, err);
          // Break out of drain loop so a failed network call doesn't spin infinitely
          break;
        } finally {
          this.savingCount = Math.max(0, this.savingCount - 1);
          this.emitState();
        }
      }
    };

    const existing = this.inFlight.get(pageId);
    if (existing) {
      // Wait for active request, then drain any newer pending edit that arrived while it was running
      await existing;
      if (this.pendingPages.has(pageId)) {
        return this.flushPage(pageId, options);
      }
      return;
    }

    if (!this.pendingPages.has(pageId)) {
      return;
    }

    const promise = runDrain().finally(() => {
      if (this.inFlight.get(pageId) === promise) {
        this.inFlight.delete(pageId);
      }
    });
    this.inFlight.set(pageId, promise);
    await promise;
  }

  /**
   * Flushes EVERY pending page draft in parallel and waits for all in-flight page saves to finish.
   */
  async flushAll(options?: { keepalive?: boolean }): Promise<void> {
    const ids = new Set<string>([
      ...this.timers.keys(),
      ...this.pendingPages.keys(),
      ...this.inFlight.keys(),
    ]);
    if (ids.size === 0) return;
    await Promise.all(Array.from(ids).map(id => this.flushPage(id, options)));
  }

  hasUnsavedChanges(): boolean {
    return this.dirtyIds.size > 0 || this.pendingPages.size > 0 || this.savingCount > 0;
  }

  getDirtyPageIds(): string[] {
    return Array.from(this.dirtyIds);
  }
}

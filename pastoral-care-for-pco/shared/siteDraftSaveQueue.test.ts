/**
 * Unit tests for SiteDraftSaveQueue:
 * - Editing Page A then immediately switching to & editing Page B never cancels Page A's save
 * - Switching away flushes the outgoing page immediately without affecting other pages
 * - Rapid edits on the same page coalesce and serialize writes so older saves never overwrite newer ones
 * - flushAll() flushes every dirty page and awaits in-flight saves before Publish Live
 * - Failed saves preserve dirty status for retry
 * - cancelPage() prevents deleted pages from being saved by stale timers
 */
import assert from 'node:assert/strict';
import { SiteDraftSaveQueue } from './siteDraftSaveQueue';
import type { SitePage } from '../types/siteBuilder';

function makePage(id: string, heading: string): SitePage {
  return {
    id,
    slug: id === 'home' ? '/' : `/${id}`,
    title: id,
    showInNav: true,
    navOrder: 1,
    draftBlocks: [
      {
        id: `blk_${id}`,
        type: 'rich_text',
        visible: true,
        heading,
        data: { html: `<p>${heading}</p>` },
      },
    ],
    publishedBlocks: [],
    updatedAt: new Date().toISOString(),
  };
}

const wait = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));

async function run() {
  // 1. Editing Page A, switching to Page B within debounce, and editing Page B saves BOTH pages
  {
    const saved: Array<{ id: string; heading: string }> = [];
    const queue = new SiteDraftSaveQueue({
      debounceMs: 40,
      persist: async page => {
        saved.push({ id: page.id, heading: page.draftBlocks[0]?.heading || '' });
      },
    });

    queue.schedule(makePage('home', 'Home Edited'));
    await wait(10);
    // Simulate quick switch & edit on another page well within debounce window
    queue.schedule(makePage('visit', 'Visit Edited'));
    await wait(80);

    assert.equal(saved.length, 2, 'Both pages must be saved even when edited within debounce window');
    assert.deepEqual(
      saved.map(s => s.id).sort(),
      ['home', 'visit']
    );
    assert.equal(queue.hasUnsavedChanges(), false);
  }

  // 2. Switching away immediately flushes Page A while Page B stays debounced independently
  {
    const saved: string[] = [];
    const queue = new SiteDraftSaveQueue({
      debounceMs: 120,
      persist: async page => {
        saved.push(page.id);
      },
    });

    queue.schedule(makePage('home', 'Home Draft'));
    await queue.flushPage('home'); // user switches away from Home immediately
    assert.deepEqual(saved, ['home']);
    assert.equal(queue.getDirtyPageIds().length, 0);

    queue.schedule(makePage('about', 'About Draft'));
    assert.deepEqual(queue.getDirtyPageIds(), ['about']);
    await queue.flushAll();
    assert.deepEqual(saved, ['home', 'about']);
    assert.equal(queue.hasUnsavedChanges(), false);
  }

  // 3. New edit arriving while an earlier save is in-flight keeps page dirty and triggers follow-up save
  {
    const savedHeadings: string[] = [];
    let releaseFirst!: () => void;
    let firstStarted = false;

    const queue = new SiteDraftSaveQueue({
      debounceMs: 20,
      persist: async page => {
        const heading = page.draftBlocks[0]?.heading || '';
        if (!firstStarted) {
          firstStarted = true;
          await new Promise<void>(resolve => {
            releaseFirst = resolve;
          });
        }
        savedHeadings.push(heading);
      },
    });

    queue.schedule(makePage('home', 'Version 1'));
    const flushPromise = queue.flushPage('home');
    await wait(10); // first save is now in flight

    // User makes another edit while Version 1 is still saving
    queue.schedule(makePage('home', 'Version 2'));
    releaseFirst();
    await flushPromise;
    await queue.flushAll();

    assert.deepEqual(savedHeadings, ['Version 1', 'Version 2']);
    assert.equal(queue.hasUnsavedChanges(), false);
  }

  // 4. Failed save keeps page dirty and retries cleanly on next flushAll()
  {
    let shouldFail = true;
    let attempts = 0;
    let errorCount = 0;

    const queue = new SiteDraftSaveQueue({
      debounceMs: 30,
      persist: async () => {
        attempts += 1;
        if (shouldFail) throw new Error('Network offline');
      },
      onError: () => {
        errorCount += 1;
      },
    });

    queue.schedule(makePage('events', 'Events Updated'));
    await queue.flushAll();

    assert.equal(attempts, 1);
    assert.equal(errorCount, 1);
    assert.deepEqual(queue.getDirtyPageIds(), ['events'], 'Failed save must stay marked dirty');

    shouldFail = false;
    await queue.flushAll();
    assert.equal(attempts, 2);
    assert.deepEqual(queue.getDirtyPageIds(), [], 'Retry flush should succeed and clear dirty state');
  }

  // 5. cancelPage() cancels pending timer so deleted page is never saved
  {
    const saved: string[] = [];
    const queue = new SiteDraftSaveQueue({
      debounceMs: 30,
      persist: async page => {
        saved.push(page.id);
      },
    });

    queue.schedule(makePage('temp', 'To Delete'));
    queue.cancelPage('temp');
    await wait(60);

    assert.deepEqual(saved, []);
    assert.equal(queue.hasUnsavedChanges(), false);
  }

  console.log('✓ All siteDraftSaveQueue tests passed!');
}

run().catch(err => {
  console.error(err);
  process.exit(1);
});

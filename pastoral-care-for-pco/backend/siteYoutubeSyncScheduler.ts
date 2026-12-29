/**
 * Periodic Background YouTube Auto-Refresh for Published Church Websites.
 *
 * Keeps published church websites' Recent Sermon, Shorts, and Playlist blocks fresh
 * automatically (every ~4 hours per site) without requiring pastors to manually click
 * "Sync" and "Publish Live" after every Sunday upload.
 *
 * - Guarded by `acquireDistributedLock` so multi-instance Cloud Run never double-syncs.
 * - Updates ONLY `sermons`, `youtubePlaylists`, and `youtubeSettings.lastSyncedAt` on
 *   `published_sites/{churchId}` (never leaking unpublished draft blocks) and purges
 *   the church's Cloudflare cache tag.
 */
import type { Firestore } from 'firebase-admin/firestore';
import { acquireDistributedLock } from './schedulerLock';
import { syncChurchYoutubeMedia } from './siteYoutubeManager';
import type { ChurchSiteConfig } from '../types/siteBuilder';

const POLL_INTERVAL_MS = 30 * 60 * 1000;      // Check every 30 minutes
const SITE_SYNC_COOLDOWN_MS = 4 * 60 * 60 * 1000; // Refresh each church at most every 4 hours
const INITIAL_DELAY_MS = 2 * 60 * 1000;       // Wait 2 min after boot

let schedulerTimer: ReturnType<typeof setInterval> | null = null;
let initialTimer: ReturnType<typeof setTimeout> | null = null;

async function runYoutubeAutoSyncPass(db: Firestore): Promise<void> {
  const locked = await acquireDistributedLock(db, 'site_youtube_auto_sync', 25 * 60 * 1000);
  if (!locked) return;

  try {
    const snap = await db.collection('church_sites').where('status', '==', 'published').limit(100).get();
    if (snap.empty) return;

    const nowMs = Date.now();
    let refreshedCount = 0;

    for (const doc of snap.docs) {
      const site = doc.data() as ChurchSiteConfig;
      const churchId = site.churchId || doc.id;
      if (site.youtubeSettings?.autoSyncEnabled === false) continue;

      const channelUrl =
        site.churchInfo?.youtubeChannelUrl?.trim() ||
        (site.churchInfo?.youtubeChannelId
          ? `https://www.youtube.com/channel/${site.churchInfo.youtubeChannelId}`
          : '');
      if (!channelUrl) continue;

      const lastSyncedMs = site.youtubeSettings?.lastSyncedAt
        ? Date.parse(site.youtubeSettings.lastSyncedAt)
        : 0;
      if (lastSyncedMs && nowMs - lastSyncedMs < SITE_SYNC_COOLDOWN_MS) {
        continue;
      }

      try {
        const res = await syncChurchYoutubeMedia({
          churchId,
          youtubeChannelUrl: channelUrl,
          refreshPublishedSnapshot: true,
        });
        refreshedCount += 1;
        console.log(
          `[SiteYoutubeScheduler] Refreshed ${churchId}: ${res.stats.longFormCount} sermons, ${res.stats.shortsCount} Shorts, ${res.stats.playlistCount} playlists (liveUpdated=${res.liveSnapshotUpdated})`
        );
      } catch (err: any) {
        console.warn(`[SiteYoutubeScheduler] Failed refreshing ${churchId}:`, err?.message || err);
      }
    }

    if (refreshedCount > 0) {
      console.log(`[SiteYoutubeScheduler] Completed pass: refreshed ${refreshedCount} published site(s).`);
    }
  } catch (err: any) {
    console.warn('[SiteYoutubeScheduler] Pass error:', err?.message || err);
  }
}

export function startSiteYoutubeSyncScheduler(db: Firestore): void {
  if (schedulerTimer || initialTimer) return;

  initialTimer = setTimeout(() => {
    initialTimer = null;
    runYoutubeAutoSyncPass(db).catch(err =>
      console.warn('[SiteYoutubeScheduler] Initial pass failed:', err?.message || err)
    );
  }, INITIAL_DELAY_MS);

  schedulerTimer = setInterval(() => {
    runYoutubeAutoSyncPass(db).catch(err =>
      console.warn('[SiteYoutubeScheduler] Periodic pass failed:', err?.message || err)
    );
  }, POLL_INTERVAL_MS);

  console.log('[SiteYoutubeScheduler] Started (30m check interval, 4h per-site refresh window).');
}

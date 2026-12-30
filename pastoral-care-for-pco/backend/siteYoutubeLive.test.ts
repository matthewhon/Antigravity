/**
 * Unit tests for quota-safe YouTube Live Stream Detection (`siteYoutubeLive.ts`).
 */
import assert from 'node:assert/strict';
import {
  detectYoutubeChannelLiveStatus,
  extractBalancedJsonAfter,
  parseYoutubeLivePageHtml,
  selectLiveAndUpcomingFromVideoItems,
} from './siteYoutubeLive';

// 1. Balanced JSON extractor handles nested braces and escaped quotes
const sampleScript = `
  <script>
    var ytInitialPlayerResponse = {"videoDetails":{"videoId":"abc123DEF45","title":"Sunday \\"Live\\" {Worship}","isLive":true}};
    var other = {};
  </script>
`;
const parsedObj = extractBalancedJsonAfter(sampleScript, /ytInitialPlayerResponse\s*=\s*\{/);
assert.equal(parsedObj?.videoDetails?.videoId, 'abc123DEF45');
assert.equal(parsedObj?.videoDetails?.title, 'Sunday "Live" {Worship}');

// 2. HTML Parser: actively live stream (`isLiveNow: true`)
const liveHtml = `
  <!doctype html><html><head>
    <link rel="canonical" href="https://www.youtube.com/watch?v=LiveVid1234">
  </head><body>
    <script>var ytInitialPlayerResponse = ${JSON.stringify({
      playabilityStatus: { status: 'OK' },
      videoDetails: {
        videoId: 'LiveVid1234',
        title: 'Sunday Morning Worship — 10:30 AM',
        isLive: true,
        isLiveContent: true,
        viewCount: '184',
        thumbnail: {
          thumbnails: [
            { url: 'https://i.ytimg.com/vi/LiveVid1234/default.jpg', width: 120 },
            { url: 'https://i.ytimg.com/vi/LiveVid1234/maxresdefault.jpg', width: 1280 },
          ],
        },
      },
      microformat: {
        playerMicroformatRenderer: {
          liveBroadcastDetails: {
            isLiveNow: true,
            startTimestamp: '2026-12-27T16:30:00+00:00',
          },
        },
      },
    })};</script>
  </body></html>
`;
const liveParsed = parseYoutubeLivePageHtml(liveHtml);
assert.equal(liveParsed.state, 'live');
assert.equal(liveParsed.videoId, 'LiveVid1234');
assert.equal(liveParsed.title, 'Sunday Morning Worship — 10:30 AM');
assert.equal(liveParsed.concurrentViewers, 184);
assert.equal(liveParsed.thumbnailUrl, 'https://i.ytimg.com/vi/LiveVid1234/maxresdefault.jpg');

// 3. HTML Parser: upcoming scheduled stream (NOT actively live yet!)
const upcomingHtml = `
  <!doctype html><html><head>
    <link rel="canonical" href="https://www.youtube.com/watch?v=UpcVid56789">
  </head><body>
    <script>var ytInitialPlayerResponse = ${JSON.stringify({
      playabilityStatus: { status: 'LIVE_STREAM_OFFLINE', reason: 'Live in 2 days' },
      videoDetails: {
        videoId: 'UpcVid56789',
        title: 'Christmas Eve Candlelight Service',
        isUpcoming: true,
        isLiveContent: true,
      },
      microformat: {
        playerMicroformatRenderer: {
          liveBroadcastDetails: {
            isLiveNow: false,
            startTimestamp: '2026-12-24T23:00:00+00:00',
          },
        },
      },
    })};</script>
  </body></html>
`;
const upParsed = parseYoutubeLivePageHtml(upcomingHtml);
assert.equal(upParsed.state, 'upcoming');
assert.equal(upParsed.videoId, 'UpcVid56789');
assert.equal(upParsed.scheduledStartTime, '2026-12-24T23:00:00+00:00');

// 4. HTML Parser: finished VOD / past livestream is reported as offline
const endedHtml = `
  <!doctype html><html><head>
    <link rel="canonical" href="https://www.youtube.com/watch?v=OldVid00001">
  </head><body>
    <script>var ytInitialPlayerResponse = ${JSON.stringify({
      playabilityStatus: { status: 'OK' },
      videoDetails: { videoId: 'OldVid00001', title: 'Last Sunday', isLive: false, isLiveContent: true },
      microformat: {
        playerMicroformatRenderer: {
          liveBroadcastDetails: {
            isLiveNow: false,
            startTimestamp: '2026-12-20T16:30:00+00:00',
            endTimestamp: '2026-12-20T17:45:00+00:00',
          },
        },
      },
    })};</script>
  </body></html>
`;
assert.equal(parseYoutubeLivePageHtml(endedHtml).state, 'offline');

// 5. HTML Parser: channel page redirect (clean offline)
const channelOfflineHtml = `
  <!doctype html><html><head>
    <link rel="canonical" href="https://www.youtube.com/channel/UC1234567890123456789012">
  </head><body>
    <script>var ytInitialData = {"metadata":{"channelMetadataRenderer":{"title":"Grace Church"}}};</script>
  </body></html>
`;
assert.equal(parseYoutubeLivePageHtml(channelOfflineHtml).state, 'offline');

// 6. HTML Parser: EU/datacenter consent wall triggers `indeterminate` (API fallback!)
const consentHtml = `
  <!doctype html><html><head><title>Before you continue to YouTube</title></head>
  <body><form action="https://consent.youtube.com/save">Before you continue to YouTube</form></body></html>
`;
assert.equal(parseYoutubeLivePageHtml(consentHtml).state, 'indeterminate');

// 7. Data API v3 selector: picks active live + soonest upcoming and ignores ended streams
const now = Date.parse('2026-12-30T15:00:00Z');
const apiSel = selectLiveAndUpcomingFromVideoItems(
  [
    {
      id: 'Ended000001',
      snippet: { title: 'Ended', liveBroadcastContent: 'none' },
      liveStreamingDetails: {
        actualStartTime: '2026-12-27T15:00:00Z',
        actualEndTime: '2026-12-27T16:15:00Z',
      },
    },
    {
      id: 'UpLater0002',
      snippet: { title: 'Next Week', liveBroadcastContent: 'upcoming' },
      liveStreamingDetails: { scheduledStartTime: '2027-01-10T16:00:00Z' },
    },
    {
      id: 'ActiveLive3',
      snippet: {
        title: 'Midweek Prayer Live',
        liveBroadcastContent: 'live',
        thumbnails: { high: { url: 'https://i.ytimg.com/vi/ActiveLive3/hqdefault.jpg' } },
      },
      liveStreamingDetails: {
        actualStartTime: '2026-12-30T14:55:00Z',
        concurrentViewers: '62',
      },
    },
    {
      id: 'UpSooner004',
      snippet: { title: 'New Year Eve', liveBroadcastContent: 'upcoming' },
      liveStreamingDetails: { scheduledStartTime: '2026-12-31T23:00:00Z' },
    },
  ],
  now
);
assert.equal(apiSel.live?.videoId, 'ActiveLive3');
assert.equal(apiSel.live?.concurrentViewers, 62);
assert.equal(apiSel.upcoming?.videoId, 'UpSooner004');

// 8. Layered detector: 0-quota `/live` hit succeeds without invoking YouTube API
async function runAsyncTests() {
  const calls: string[] = [];
  const resFromHtml = await detectYoutubeChannelLiveStatus({
    channelId: 'UC1234567890123456789012',
    apiKey: 'fake_api_key',
    fetchFn: (async (url: any) => {
      calls.push(String(url));
      return new Response(liveHtml, { status: 200 });
    }) as any,
  });
  assert.equal(resFromHtml.isLive, true);
  assert.equal(resFromHtml.liveVideoId, 'LiveVid1234');
  assert.equal(resFromHtml.source, 'youtube_live_page');
  assert.equal(calls.length, 1); // Zero YouTube API calls used!

  // 9. Layered detector: when `/live` hits consent wall, cleanly falls back to UULV + videos.list (2 quota units)
  const fallbackCalls: string[] = [];
  const resFromFallback = await detectYoutubeChannelLiveStatus({
    channelId: 'UC1234567890123456789012',
    apiKey: 'fake_api_key',
    fetchFn: (async (url: any) => {
      const u = String(url);
      fallbackCalls.push(u);
      if (u.includes('/channel/UC1234567890123456789012/live')) {
        return new Response(consentHtml, { status: 200 });
      }
      if (u.includes('playlistItems') && u.includes('UULV1234567890123456789012')) {
        return new Response(
          JSON.stringify({ items: [{ contentDetails: { videoId: 'ActiveLive3' } }] }),
          { status: 200 }
        );
      }
      if (u.includes('youtube/v3/videos')) {
        return new Response(
          JSON.stringify({
            items: [
              {
                id: 'ActiveLive3',
                snippet: { title: 'Sunday Service Live', liveBroadcastContent: 'live' },
                liveStreamingDetails: {
                  actualStartTime: '2026-12-30T15:00:00Z',
                  concurrentViewers: '95',
                },
              },
            ],
          }),
          { status: 200 }
        );
      }
      return new Response('Not found', { status: 404 });
    }) as any,
  });
  assert.equal(resFromFallback.isLive, true);
  assert.equal(resFromFallback.liveVideoId, 'ActiveLive3');
  assert.equal(resFromFallback.concurrentViewers, 95);
  assert.equal(resFromFallback.source, 'youtube_api');
  assert.equal(fallbackCalls.length, 3); // /live + playlistItems(UULV) + videos.list — NEVER search.list!
  assert.ok(!fallbackCalls.some(u => u.includes('/search')));

  // 10. Unconfigured channel returns clean unconfigured status without network errors
  const unconfigured = await detectYoutubeChannelLiveStatus({
    channelId: '',
    channelUrl: 'https://evil.example.com/not-youtube',
    apiKey: '',
    fetchFn: (async () => {
      throw new Error('Should not fetch non-YouTube URL!');
    }) as any,
  });
  assert.equal(unconfigured.isLive, false);
  assert.equal(unconfigured.source, 'unconfigured');
  assert.equal(unconfigured.channelId, null);

  console.log('✓ All siteYoutubeLive tests passed!');
}

runAsyncTests().catch(err => {
  console.error(err);
  process.exit(1);
});

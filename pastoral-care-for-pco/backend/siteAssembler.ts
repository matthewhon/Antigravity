/**
 * Assembles an extracted church website payload + hosted media + YouTube sermons/Shorts/playlists +
 * ALL LIVE Barnabas website tools (PCO Events, Featured Event, Groups, Registrations, Forms &
 * Forms Directory Hub, Livestream Banner, Podcast, Digital Bulletin, Sermon Notes, Prayer Wall,
 * Polls, Assessments, Pledge Campaigns, Newsletter Widgets, Photo Galleries, Guest Photo Uploader,
 * Online Giving, and Custom HTML Embeds) into a complete multi-page draft site.
 */
import crypto from 'crypto';
import { getDb } from './firebase';
import { fetchFromPco } from './publicApi';
import {
  normalizeAnnouncementBar,
  normalizeCustomHtmlBlockData,
  normalizePageSlug,
  normalizeSubdomain,
  normalizeYoutubeSettings,
} from '../shared/siteValidation';
import { hasHomeInNavigation } from '../shared/siteNavigation';
import { reconcileYoutubePagesAndNav } from './siteYoutubeManager';
import type {
  ChurchSiteConfig,
  ExtractedSitePayload,
  NativeToolBlockType,
  SiteBlock,
  SiteChurchInfo,
  SitePage,
  SiteScanOptions,
  SiteSermon,
  SiteThemeId,
  SiteYoutubePlaylist,
} from '../types/siteBuilder';

export interface BoundBarnabasToolsInventory {
  planVisitFormId?: string;
  contactFormId?: string;
  forms: Array<{ id: string; title: string; workflowNames?: string[] }>;
  workflows?: Array<{
    id: string;
    name: string;
    trigger: string;
    triggerFormId?: string | null;
    isActive: boolean;
  }>;
  pcoForms: Array<{ id: string; title: string }>;
  pledgeCampaigns: Array<{ id: string; title: string }>;
  newsletterWidgets: Array<{ id: string; title: string }>;
  photoAlbums: Array<{ id: string; title: string; publicGalleryToken: string }>;
  uploadAlbums: Array<{ id: string; title: string; guestUploadToken: string }>;
  bulletins: Array<{ id: string; title: string; status: string; publishedAt?: number }>;
  polls: Array<{ id: string; title: string; status: string }>;
  notes: Array<{ id: string; title: string; status: string; authorName?: string }>;
  featuredEvent?: { eventId: string; eventSource: 'calendar' | 'registrations' };
  hasPcoConnection: boolean;
  hasPcoEvents: boolean;
  hasPcoGroups: boolean;
  hasPcoRegistrations: boolean;
  hasPrayerWallActivity: boolean;
  churchYoutubeChannel?: string;
  churchGivingUrl?: string;
  churchCenterSubdomain?: string;
  churchNameFromDb?: string;
}

/**
 * Queries Firestore (Admin SDK) + lightweight Planning Center API probes to discover
 * every live Barnabas Website Tool configured for this church so both the AI Website
 * Scanner and AI Page Builder bind them natively with real IDs and tokens.
 */
export async function discoverChurchBarnabasTools(churchId: string): Promise<BoundBarnabasToolsInventory> {
  const db = getDb();

  const [
    churchSnap,
    formsSnap,
    pledgeConfigsSnap,
    legacyPledgesSnap,
    newslettersSnap,
    albumsSnap,
    bulletinsSnap,
    pollsSnap,
    notesSnap,
    regsSnap,
    prayersSnap,
    workflowsSnap,
  ] = await Promise.all([
    db.collection('churches').doc(churchId).get().catch(() => null),
    db.collection('pco_forms').where('churchId', '==', churchId).limit(30).get().catch(() => null),
    db.collection('churches').doc(churchId).collection('pledge_campaign_configs').limit(20).get().catch(() => null),
    db.collection('pledge_campaigns').where('churchId', '==', churchId).limit(15).get().catch(() => null),
    db.collection('newsletter_widgets').where('churchId', '==', churchId).limit(15).get().catch(() => null),
    db.collection('photoAlbums').where('churchId', '==', churchId).limit(30).get().catch(() => null),
    db.collection('digital_bulletins').where('churchId', '==', churchId).limit(20).get().catch(() => null),
    db.collection('polls').where('churchId', '==', churchId).limit(25).get().catch(() => null),
    db.collection('church_notes').where('churchId', '==', churchId).limit(25).get().catch(() => null),
    db.collection('pco_registrations').where('churchId', '==', churchId).limit(1).get().catch(() => null),
    db.collection('site_prayer_requests').where('churchId', '==', churchId).limit(1).get().catch(() => null),
    db.collection('smsWorkflows').where('churchId', '==', churchId).limit(50).get().catch(() => null),
  ]);

  const churchData: any = churchSnap?.exists ? churchSnap.data() : {};
  const hasPcoConnection = Boolean(churchData?.pcoAccessToken);

  // Lightweight parallel PCO probes when the church is connected to Planning Center
  let pcoEventsFound = false;
  let pcoGroupsFound = false;
  let pcoRegsFound = Boolean(regsSnap && !regsSnap.empty);
  let pcoForms: Array<{ id: string; title: string }> = [];
  const pledgeMap = new Map<string, { id: string; title: string }>();

  // Seed pledge campaigns from Firestore configs / legacy docs first
  for (const d of pledgeConfigsSnap?.docs || []) {
    const data = d.data() || {};
    pledgeMap.set(d.id, {
      id: d.id,
      title: String(data.customTitle || data.title || data.name || 'Pledge Campaign'),
    });
  }
  for (const d of legacyPledgesSnap?.docs || []) {
    if (!pledgeMap.has(d.id)) {
      const data = d.data() || {};
      pledgeMap.set(d.id, {
        id: d.id,
        title: String(data.title || data.name || 'Pledge Campaign'),
      });
    }
  }

  if (hasPcoConnection) {
    const [pcoEvRes, pcoGrpRes, pcoRegRes, pcoFormRes, pcoPledgeRes] = await Promise.all([
      fetchFromPco(churchId, 'https://api.planningcenteronline.com/calendar/v2/event_instances?filter=future&per_page=1').catch(() => null),
      fetchFromPco(churchId, 'https://api.planningcenteronline.com/groups/v2/groups?per_page=5').catch(() => null),
      fetchFromPco(churchId, 'https://api.planningcenteronline.com/registrations/v2/signups?filter=unarchived&per_page=1').catch(() => null),
      fetchFromPco(churchId, 'https://api.planningcenteronline.com/people/v2/forms?per_page=50').catch(() => null),
      fetchFromPco(churchId, 'https://api.planningcenteronline.com/giving/v2/pledge_campaigns?per_page=50').catch(() => null),
    ]);

    if (Array.isArray(pcoEvRes?.data) && pcoEvRes.data.length > 0) pcoEventsFound = true;
    if (
      Array.isArray(pcoGrpRes?.data) &&
      pcoGrpRes.data.some((g: any) => !g.attributes?.archived_at && g.attributes?.publicly_visible !== false)
    ) {
      pcoGroupsFound = true;
    }
    if (Array.isArray(pcoRegRes?.data) && pcoRegRes.data.some((r: any) => !r.attributes?.archived_at)) {
      pcoRegsFound = true;
    }
    if (Array.isArray(pcoFormRes?.data)) {
      pcoForms = pcoFormRes.data
        .filter((f: any) => f.attributes?.active !== false && !f.attributes?.archived_at)
        .map((f: any) => ({
          id: `pco_${f.id}`,
          title: String(f.attributes?.name || 'Planning Center Form'),
        }));
    }
    if (Array.isArray(pcoPledgeRes?.data)) {
      for (const c of pcoPledgeRes.data) {
        const id = String(c.id || '');
        if (!id) continue;
        const existing = pledgeMap.get(id);
        pledgeMap.set(id, {
          id,
          title: existing?.title || String(c.attributes?.name || 'Pledge Campaign'),
        });
      }
    }
  }

  const workflows = (workflowsSnap?.docs || [])
    .map(d => {
      const data = d.data() || {};
      return {
        id: d.id,
        name: String(data.name || 'Untitled Workflow'),
        trigger: String(data.trigger || 'manual'),
        triggerFormId: data.triggerFormId ? String(data.triggerFormId) : null,
        isActive: data.isActive !== false,
      };
    })
    .sort((a, b) => a.name.localeCompare(b.name));

  const forms = (formsSnap?.docs || [])
    .filter(d => d.data()?.isActive !== false && d.data()?.active !== false && !d.data()?.archived)
    .map(d => {
      const data = d.data() || {};
      const directWfId = data.actions?.enrollInBarnabasWorkflowId || '';
      const linkedNames = workflows
        .filter(w => w.id === directWfId || (w.trigger === 'form_submission' && w.triggerFormId === d.id))
        .map(w => w.name);
      return {
        id: d.id,
        title: String(data.title || data.name || 'Church Form'),
        ...(linkedNames.length > 0 ? { workflowNames: linkedNames } : {}),
      };
    });

  const planVisitForm = forms.find(f => /visit|guest|new\s*here|welcome|connect/i.test(f.title));
  const contactForm = forms.find(f => /contact|message|prayer|question/i.test(f.title));

  const pledgeCampaigns = Array.from(pledgeMap.values());

  const newsletterWidgets = (newslettersSnap?.docs || []).map(d => ({
    id: d.id,
    title: String(d.data()?.title || d.data()?.name || 'Newsletter'),
  }));

  const allAlbumDocs = albumsSnap?.docs || [];
  const photoAlbums = allAlbumDocs
    .filter(d => Boolean(d.data()?.publicGalleryEnabled && d.data()?.publicGalleryToken))
    .map(d => ({
      id: d.id,
      title: String(d.data()?.title || 'Photo Gallery'),
      publicGalleryToken: String(d.data()?.publicGalleryToken),
    }));

  const uploadAlbums = allAlbumDocs
    .filter(d => Boolean(d.data()?.guestUploadEnabled && d.data()?.guestUploadToken))
    .map(d => ({
      id: d.id,
      title: String(d.data()?.title || 'Event Photo Upload'),
      guestUploadToken: String(d.data()?.guestUploadToken),
    }));

  const bulletins = (bulletinsSnap?.docs || [])
    .map(d => {
      const data = d.data() || {};
      return {
        id: d.id,
        title: String(data.title || 'Digital Bulletin'),
        status: String(data.status || 'draft'),
        publishedAt: typeof data.publishedAt === 'number' ? data.publishedAt : Number(data.updatedAt || 0),
      };
    })
    .sort((a, b) => (b.publishedAt || 0) - (a.publishedAt || 0));

  const polls = (pollsSnap?.docs || [])
    .map(d => {
      const data = d.data() || {};
      return {
        id: d.id,
        title: String(data.title || 'Church Poll'),
        status: String(data.status || 'draft'),
      };
    })
    .filter(p => p.status !== 'closed');

  const notes = (notesSnap?.docs || [])
    .map(d => {
      const data = d.data() || {};
      return {
        id: d.id,
        title: String(data.title || 'Church Note'),
        status: String(data.status || 'draft'),
        authorName: data.authorName ? String(data.authorName) : undefined,
        updatedAt: Number(data.updatedAt || data.createdAt || 0),
      };
    })
    .sort((a, b) => b.updatedAt - a.updatedAt)
    .map(({ updatedAt: _u, ...rest }) => rest);

  const featuredEvent = churchData?.featuredEventId
    ? {
        eventId: String(churchData.featuredEventId),
        eventSource:
          churchData.featuredEventSource === 'registrations'
            ? ('registrations' as const)
            : ('calendar' as const),
      }
    : undefined;

  const rawYtChannel = String(
    churchData?.metricsSettings?.youtubeChannelId ||
      churchData?.youtubeChannel ||
      churchData?.youtubeUrl ||
      ''
  ).trim();

  const normalizedYtUrl = !rawYtChannel
    ? undefined
    : rawYtChannel.startsWith('http')
    ? rawYtChannel
    : /^UC[A-Za-z0-9_-]{22}$/.test(rawYtChannel)
    ? `https://www.youtube.com/channel/${rawYtChannel}`
    : rawYtChannel.startsWith('@')
    ? `https://www.youtube.com/${rawYtChannel}`
    : `https://www.youtube.com/@${rawYtChannel}`;

  const churchCenterSubdomain =
    typeof churchData?.subdomain === 'string' && churchData.subdomain.trim()
      ? churchData.subdomain.trim().toLowerCase()
      : undefined;

  const churchGivingUrl =
    (typeof churchData?.givingUrl === 'string' && /^https?:\/\//i.test(churchData.givingUrl.trim())
      ? churchData.givingUrl.trim()
      : undefined) ||
    (churchCenterSubdomain ? `https://${churchCenterSubdomain}.churchcenter.com/giving` : undefined);

  return {
    planVisitFormId: planVisitForm?.id || forms[0]?.id,
    contactFormId: contactForm?.id || forms[0]?.id,
    forms,
    workflows,
    pcoForms,
    pledgeCampaigns,
    newsletterWidgets,
    photoAlbums,
    uploadAlbums,
    bulletins,
    polls,
    notes,
    featuredEvent,
    hasPcoConnection,
    hasPcoEvents: pcoEventsFound || hasPcoConnection,
    hasPcoGroups: pcoGroupsFound || hasPcoConnection,
    hasPcoRegistrations: pcoRegsFound,
    hasPrayerWallActivity: Boolean(prayersSnap && !prayersSnap.empty),
    churchYoutubeChannel: normalizedYtUrl,
    churchGivingUrl,
    churchCenterSubdomain,
    churchNameFromDb: churchData?.name || undefined,
  };
}

function makeBlockId(prefix: string): string {
  return `${prefix}_${crypto.randomBytes(4).toString('hex')}`;
}

/**
 * Shared factory that builds a modern, schema-complete SiteBlock for ANY of the
 * 24 Native Barnabas Tool Blocks, auto-binding live tenant IDs, tokens, URLs, and media.
 */
export function buildBoundNativeToolBlock(params: {
  type: NativeToolBlockType;
  tools: BoundBarnabasToolsInventory;
  churchInfo?: Partial<SiteChurchInfo>;
  extracted?: Partial<ExtractedSitePayload>;
  sermons?: SiteSermon[];
  playlists?: SiteYoutubePlaylist[];
  overrides?: {
    eyebrow?: string;
    heading?: string;
    subheading?: string;
    variant?: SiteBlock['variant'];
    data?: Record<string, any>;
  };
}): SiteBlock {
  const { type, tools, churchInfo, extracted, sermons = [], playlists = [], overrides = {} } = params;
  const publishedBulletin = tools.bulletins.find(b => b.status === 'published') || tools.bulletins[0];
  const activePoll = tools.polls.find(p => p.status === 'active') || tools.polls[0];
  const publishedNote = tools.notes.find(n => n.status === 'published') || tools.notes[0];
  const givingUrl = extracted?.givingUrl || churchInfo?.givingUrl || tools.churchGivingUrl || '';
  const weeklyRhythm = (churchInfo?.serviceTimes || [])
    .slice(0, 3)
    .map(s => `${s.day}: ${s.time}`)
    .join(' | ');

  const merge = (base: Omit<SiteBlock, 'id' | 'type' | 'visible'>): SiteBlock => ({
    id: makeBlockId(type.replace(/^tool_/, '')),
    type,
    visible: true,
    eyebrow: overrides.eyebrow ?? base.eyebrow,
    heading: overrides.heading ?? base.heading,
    subheading: overrides.subheading ?? base.subheading,
    variant: overrides.variant ?? base.variant ?? 'default',
    data: { ...base.data, ...(overrides.data || {}) },
  });

  switch (type) {
    case 'tool_events':
      return merge({
        eyebrow: 'Coming Up',
        heading: 'Upcoming Events',
        subheading: 'See what is happening next at our church.',
        variant: 'default',
        data: {
          source: 'calendar',
          layout: 'cards',
          gridCols: '3',
          imageRatio: '16:9',
          maxItems: 6,
          showLocation: true,
          showTime: true,
          showDescription: false,
          showAction: true,
          showSearch: false,
          showTagFilters: false,
          showLocationFilters: false,
          showFeaturedHero: false,
          allowViewSwitch: false,
          showCalendarLink: false,
          showWeeklyRhythm: false,
          weeklyRhythmText: weeklyRhythm || 'Sundays: 9:00 AM & 11:00 AM | Wednesdays: 6:00 PM',
          planVisitUrl: '/visit',
          tagFilter: '',
          posterCtaText: 'Register',
          posterCtaAccent: false,
          tableStyle: 'clean',
          tableHeaderStyle: 'accent',
          tableDensity: 'comfortable',
          tableDateFormat: 'badge',
          ctaText: 'Details',
          viewAllHref: '/events',
        },
      });

    case 'tool_featured_event':
      return merge({
        eyebrow: 'Featured Event',
        heading: 'Join Us for Something Special',
        subheading: 'Reserve your spot and invite a friend.',
        variant: 'alt',
        data: {
          source: tools.featuredEvent?.eventSource || 'auto',
          eventId: tools.featuredEvent?.eventId || '',
          eventStyle: 'card',
          imageRatio: '16:9',
          showCountdown: true,
          showLocation: true,
          ctaText: 'Register Now',
        },
      });

    case 'tool_registrations':
      return merge({
        eyebrow: 'Sign Up',
        heading: 'Open Registrations',
        subheading: 'Register your family online for upcoming classes, camps, and special events.',
        variant: 'alt',
        data: {
          layout: 'cards',
          gridCols: '3',
          imageRatio: '16:9',
          dateFilter: 'future',
          includeArchived: false,
          tagFilter: '',
          maxItems: 12,
          showSearch: true,
          ctaText: 'Register Now',
        },
      });

    case 'tool_groups':
      return merge({
        eyebrow: 'Community',
        heading: 'Bible Classes & Small Groups',
        subheading: 'Connect with others studying Scripture and walking through life together.',
        variant: 'default',
        data: {
          layout: 'grid',
          gridCols: '3',
          imageRatio: '16:9',
          groupType: '',
          maxItems: 20,
          showTags: true,
          showSearch: true,
          showSchedule: true,
          ...(extracted?.groups?.length ? { fallbackGroups: extracted.groups } : {}),
        },
      });

    case 'tool_form':
      return merge({
        eyebrow: 'Connect With Us',
        heading: 'Tell Us You Are Coming',
        subheading: 'Fill out the quick form below and our team will follow up with you personally.',
        variant: 'alt',
        data: {
          formId: tools.planVisitFormId || tools.forms[0]?.id || '',
          formPurpose: 'visit',
          submitLabel: 'Submit',
        },
      });

    case 'tool_forms_directory':
      return merge({
        eyebrow: 'Take Action',
        heading: 'Church Forms & Signups',
        subheading: 'Find volunteer applications, baptism requests, care forms, and more in one place.',
        variant: 'default',
        data: {
          layout: 'grid',
          gridCols: '3',
          showSearch: true,
          openInModal: true,
          visibleFormIds: [],
          maxItems: 12,
          ctaLabel: 'Open Form',
        },
      });

    case 'tool_sermons':
      return merge({
        eyebrow: 'Watch',
        heading: 'Latest Sermon',
        subheading: 'Watch our most recent Sunday message anytime.',
        variant: 'alt',
        data: {
          layout: 'latest_single',
          maxItems: 1,
          excludeShorts: true,
          playlistId: '',
          showSeriesFilter: true,
          viewAllHref: '/sermons',
        },
      });

    case 'tool_youtube_live':
      return merge({
        eyebrow: 'Watch Live',
        heading: 'Live Worship Service',
        subheading: 'Join us live directly from our YouTube channel.',
        variant: 'default',
        data: {
          channelUrl: '',
          layout: 'cinema_player',
          offlineBehavior: 'hide',
          showUpcoming: false,
          autoplayMuted: true,
          showLiveChatButton: true,
          showViewerCount: true,
          liveBadgeLabel: 'LIVE NOW',
          offlineHeading: 'We’re Not Live Right Now',
          offlineMessage: 'Our live worship broadcast appears here automatically whenever we go live on YouTube.',
          offlineCtaLabel: 'Watch Recent Sermons',
          offlineCtaHref: '/sermons',
          actionCtaLabel: '',
          actionCtaHref: '',
          pollIntervalSec: 60,
        },
      });

    case 'tool_youtube_featured': {
      const candidateVid =
        extracted?.featuredYoutubeVideoId || sermons.find(s => !s.isShort)?.videoId || sermons[0]?.videoId || '';
      return merge({
        eyebrow: 'Featured Message',
        heading: 'Watch This Message',
        subheading: 'A great starting point to experience worship and teaching at our church.',
        variant: 'default',
        data: {
          videoId: candidateVid,
          layout: 'split_spotlight',
          badgeLabel: 'Featured Video',
          note: '',
          ctaLabel: 'Browse All Sermons',
          ctaHref: '/sermons',
        },
      });
    }

    case 'tool_youtube_shorts':
      return merge({
        eyebrow: 'Quick Clips',
        heading: 'Shorts & Highlights',
        subheading: 'Bite-sized Scripture encouragement and Sunday highlights.',
        variant: 'alt',
        data: {
          layout: 'horizontal_rail',
          maxItems: 8,
          playlistId: '',
          viewAllHref: '/shorts',
        },
      });

    case 'tool_youtube_playlists':
      return merge({
        eyebrow: 'Watch by Series',
        heading: 'Sermon Series & Playlists',
        subheading: 'Explore teaching series, Bible studies, and ministry video collections.',
        variant: 'default',
        data: {
          displayMode: 'series_grid',
          playlistId: playlists[0]?.playlistId || '',
          playlistIds: [],
          maxVideosPerPlaylist: 8,
          showVideoCount: true,
          showDescription: true,
        },
      });

    case 'tool_livestream_banner':
      return merge({
        eyebrow: 'Worship Online',
        heading: 'Join Us Live This Sunday',
        subheading: 'Can’t make it in person? Watch our live service stream from anywhere.',
        variant: 'accent',
        data: {
          streamUrl: extracted?.livestreamUrl || '',
          liveLabel: 'Watch Live Now',
          offlineLabel: 'Watch Recent Sermons',
          offlineHref: '/sermons',
          forceLive: false,
          showCountdown: true,
        },
      });

    case 'tool_podcast':
      return merge({
        eyebrow: 'Listen Anytime',
        heading: 'Church Sermon Podcast',
        subheading: 'Listen to weekly Bible teaching on your commute or subscribe in your favorite podcast app.',
        variant: 'alt',
        data: {
          rssFeedUrl: extracted?.podcast?.rssFeedUrl || '',
          applePodcastsUrl: extracted?.podcast?.applePodcastsUrl || '',
          spotifyUrl: extracted?.podcast?.spotifyUrl || '',
          maxEpisodes: 8,
        },
      });

    case 'tool_bulletin':
      return merge({
        eyebrow: 'Sunday Guide',
        heading: publishedBulletin?.title || 'Weekly Digital Bulletin',
        subheading: 'Announcements, service order, and next steps for this Sunday.',
        variant: 'default',
        data: {
          bulletinId: '', // Auto-tracks latest published bulletin each week
          displayMode: 'inline',
          height: 760,
        },
      });

    case 'tool_poll':
      return merge({
        eyebrow: 'Weigh In',
        heading: activePoll?.title || 'Church Poll',
        subheading: 'Share your feedback with our team in less than a minute.',
        variant: 'alt',
        data: {
          pollId: activePoll?.id || '',
        },
      });

    case 'tool_assessment':
      return merge({
        eyebrow: 'Discover Your Design',
        heading: 'Spiritual Gifts Assessment',
        subheading: 'Discover how God has uniquely gifted you to serve our church and community.',
        variant: 'alt',
        data: {
          assessmentType: 'gifts',
          displayMode: 'card',
          ctaLabel: 'Start Assessment',
          height: 760,
        },
      });

    case 'tool_sermon_notes':
      return merge({
        eyebrow: 'Follow Along',
        heading: publishedNote?.title || 'Sunday Sermon Notes',
        subheading: 'Scripture references, outline points, and your personal takeaway scratchpad.',
        variant: 'default',
        data: {
          noteId: '', // Auto-tracks latest published church note
          allowPersonalNotes: true,
        },
      });

    case 'tool_prayer_request':
      return merge({
        eyebrow: 'How Can We Pray?',
        heading: 'Share a Prayer Request',
        subheading: 'Our pastors and prayer team are honored to pray with you this week.',
        variant: 'alt',
        data: {
          showPrayerWall: true,
          allowPublicOption: true,
          requireApproval: false,
          submitLabel: 'Submit Prayer Request',
          maxWallItems: 12,
        },
      });

    case 'tool_pledge_campaign':
      return merge({
        eyebrow: 'Building Together',
        heading: tools.pledgeCampaigns[0]?.title || 'Help Us Expand',
        subheading: 'Partner with us as we invest in the future of our church.',
        variant: 'alt',
        data: {
          campaignId: tools.pledgeCampaigns[0]?.id || '',
          viewMode: 'campaign_card',
          graphicStyle: 'auto',
          progressBasis: 'auto',
          colorTheme: 'auto',
          themeMode: 'auto',
          showBanner: true,
          showCountdown: true,
          showDates: true,
          showMilestones: true,
          showGivingButton: true,
          givingButtonUrl: '',
          givingEmbedMode: 'auto',
          allowOnlinePledging: true,
          givingButtonText: '',
          pledgeButtonText: '',
          customButtons: [],
          showThermometer: true,
          showRecentPledges: false,
        },
      });

    case 'tool_newsletter':
      return merge({
        eyebrow: 'Stay Connected',
        heading: 'Weekly Church Updates',
        subheading: 'Receive Sunday reminders, ministry highlights, and encouragement by email.',
        variant: 'default',
        data: {
          widgetId: tools.newsletterWidgets[0]?.id || '',
          buttonLabel: 'Subscribe',
        },
      });

    case 'tool_photo_gallery':
      return merge({
        eyebrow: 'Life Together',
        heading: tools.photoAlbums[0]?.title || 'Recent Photos',
        subheading: 'Recent moments from worship, fellowship, and outreach.',
        variant: 'alt',
        data: {
          albumId: tools.photoAlbums[0]?.id || '',
          galleryToken: tools.photoAlbums[0]?.publicGalleryToken || '',
          maxPhotos: 12,
        },
      });

    case 'tool_photo_upload':
      return merge({
        eyebrow: 'Share Your Photos',
        heading: tools.uploadAlbums[0]?.title || 'Upload Event Photos',
        subheading: 'Snap a great moment at church? Upload your photos directly to our church album.',
        variant: 'default',
        data: {
          albumId: tools.uploadAlbums[0]?.id || '',
          uploadToken: tools.uploadAlbums[0]?.guestUploadToken || '',
        },
      });

    case 'tool_giving':
      return merge({
        eyebrow: 'Give',
        heading: 'Generosity Changes Things',
        subheading: 'Thank you for partnering with our mission to share the gospel and care for our community.',
        variant: 'accent',
        data: {
          layout: 'accent_banner',
          ctaLabel: 'Give Online',
          givingUrl,
          secondaryNote: 'Simple, secure online giving. One-time or recurring gifts.',
          showTrustBadges: true,
        },
      });

    case 'tool_custom_html':
      return merge({
        eyebrow: '',
        heading: '',
        subheading: '',
        variant: 'default',
        data: normalizeCustomHtmlBlockData(overrides.data || {}),
      });
  }
}

export async function assembleChurchSiteDraft(params: {
  churchId: string;
  sourceUrl?: string;
  extracted: ExtractedSitePayload;
  hostedMediaMap: Map<string, string>;
  sermons: SiteSermon[];
  playlists?: SiteYoutubePlaylist[];
  youtubeChannelId?: string | null;
  tools: BoundBarnabasToolsInventory;
  themeId?: SiteThemeId;
  existingConfig?: ChurchSiteConfig | null;
  options?: SiteScanOptions;
}): Promise<{
  config: ChurchSiteConfig;
  pages: SitePage[];
  toolsBound: string[];
}> {
  const {
    churchId,
    sourceUrl,
    extracted,
    hostedMediaMap,
    sermons,
    playlists = [],
    youtubeChannelId,
    tools,
    existingConfig,
    options = {},
  } = params;

  const buildSmartPages = options.buildSmartPages !== false;
  const now = new Date().toISOString();
  const resolveMedia = (src?: string): string | undefined => {
    if (!src) return undefined;
    return hostedMediaMap.get(src) || src;
  };

  const heroImages = extracted.heroImageUrls.map(u => resolveMedia(u)).filter(Boolean) as string[];
  const galleryImages = extracted.galleryImageUrls.map(u => resolveMedia(u)).filter(Boolean) as string[];
  const logoUrl = resolveMedia(extracted.logoUrl);

  const toolsBoundSet = new Set<string>();
  const addBound = (label: string) => toolsBoundSet.add(label);

  const effectiveGivingUrl = extracted.givingUrl || tools.churchGivingUrl || existingConfig?.churchInfo?.givingUrl || '';
  const effectiveYoutubeUrl =
    tools.churchYoutubeChannel || extracted.youtubeChannelUrl || existingConfig?.churchInfo?.youtubeChannelUrl || '';

  const serviceTimes =
    extracted.serviceTimes.length > 0
      ? extracted.serviceTimes.map((s, i) => ({ id: `svc_${i + 1}`, ...s }))
      : [
          { id: 'svc_1', day: 'Sundays', time: '9:00 AM & 11:00 AM', label: 'Worship Service' },
          { id: 'svc_2', day: 'Wednesdays', time: '7:00 PM', label: 'Bible Study & Youth' },
        ];

  const primarySundayLine =
    extracted.heroEyebrow ||
    serviceTimes
      .filter(s => /sun/i.test(s.day))
      .map(s => s.time)
      .filter(Boolean)
      .slice(0, 2)
      .join(' & ') ||
    'JOIN US THIS SUNDAY';

  const ministries = extracted.ministries.map((m, idx) => ({
    id: `min_${idx + 1}`,
    name: m.name,
    ageGroup: m.ageGroup,
    schedule: m.schedule,
    description: m.description,
    imageUrl: resolveMedia(m.sourceImageUrl) || galleryImages[idx % Math.max(1, galleryImages.length)],
  }));

  const staff = extracted.staff.map((s, idx) => ({
    id: `stf_${idx + 1}`,
    name: s.name,
    role: s.role,
    bio: s.bio,
    email: s.email,
    imageUrl: resolveMedia(s.sourceImageUrl),
  }));

  const beliefs = extracted.beliefs.map((b, idx) => ({
    id: `blf_${idx + 1}`,
    title: b.title,
    body: b.body,
    scripture: b.scripture,
  }));

  const churchInfo: SiteChurchInfo = {
    address: extracted.address,
    phone: extracted.phone,
    email: extracted.email,
    serviceTimes,
    nurseryNote: extracted.nurseryNote,
    socialLinks: extracted.socialLinks,
    givingUrl: effectiveGivingUrl || undefined,
    youtubeChannelUrl: effectiveYoutubeUrl || undefined,
    youtubeChannelId: youtubeChannelId || existingConfig?.churchInfo?.youtubeChannelId || undefined,
  };

  const makeTool = (
    type: NativeToolBlockType,
    overrides?: Parameters<typeof buildBoundNativeToolBlock>[0]['overrides']
  ) =>
    buildBoundNativeToolBlock({
      type,
      tools,
      churchInfo,
      extracted,
      sermons,
      playlists,
      overrides,
    });

  const publishedBulletins = tools.bulletins.filter(b => b.status === 'published');
  const publishedNotes = tools.notes.filter(n => n.status === 'published');
  const activePolls = tools.polls.filter(p => p.status === 'active');
  const shortsCount = sermons.filter(s => s.isShort).length;
  const hasYoutubeMedia = Boolean(sermons.length > 0 || playlists.length > 0 || effectiveYoutubeUrl);
  const hasPodcast = Boolean(
    extracted.podcast?.rssFeedUrl || extracted.podcast?.applePodcastsUrl || extracted.podcast?.spotifyUrl
  );
  const hasLivestream = Boolean(extracted.livestreamUrl || effectiveYoutubeUrl);
  const totalFormsCount = tools.forms.length + tools.pcoForms.length;
  const hasSundayHubSignals = Boolean(
    publishedBulletins.length > 0 ||
      publishedNotes.length > 0 ||
      activePolls.length > 0 ||
      extracted.hasBulletinOrNotesPage
  );
  const hasPrayerSignals = Boolean(extracted.hasPrayerPage || tools.hasPrayerWallActivity);
  const hasNextStepsSignals = Boolean(
    extracted.hasAssessmentOrServePage || (extracted.nextSteps && extracted.nextSteps.length > 0)
  );
  const hasPhotosPageSignals = Boolean(tools.photoAlbums.length > 0 || tools.uploadAlbums.length > 0);
  const hasFormsHubSignals = totalFormsCount >= 2;
  const hasGivePageSignals = Boolean(effectiveGivingUrl || tools.pledgeCampaigns.length > 0);

  // ── 1. HOME PAGE ───────────────────────────────────────────────────
  const homeBlocks: SiteBlock[] = [
    {
      id: makeBlockId('hero'),
      type: 'hero',
      visible: true,
      eyebrow: primarySundayLine.toUpperCase(),
      heading: extracted.heroHeadline || `Welcome to ${extracted.churchName}`,
      subheading:
        extracted.heroSubheadline ||
        'Come find help for the journey of life. Inspiring worship, Bible teaching, and community for every generation.',
      variant: 'default',
      data: {
        images: heroImages.length > 0 ? heroImages : galleryImages.slice(0, 3),
        primaryCta: { label: 'Plan a Visit', href: '/visit', style: 'primary' },
        secondaryCta: { label: 'Watch Online', href: '/sermons', style: 'outline' },
      },
    },
    {
      id: makeBlockId('welcome'),
      type: 'split_feature',
      visible: true,
      eyebrow: extracted.welcomeEyebrow || 'Why We Exist',
      heading: extracted.welcomeHeadline || `What's It Like at ${extracted.churchName}?`,
      variant: 'default',
      data: {
        body:
          extracted.welcomeBody ||
          `Relax in a welcoming, family-friendly place where you can explore faith, connect with genuine people, and grow in Christ.`,
        images: galleryImages.slice(0, 4),
        cta: { label: 'Our Story & Beliefs', href: '/about', style: 'outline' },
      },
    },
    {
      id: makeBlockId('visit'),
      type: 'service_times_map',
      visible: true,
      eyebrow: 'Plan a Visit',
      heading: 'Join Us This Sunday',
      subheading: extracted.nurseryNote || 'Friendly greeters, safe kids ministries, and Bible preaching every week.',
      variant: 'alt',
      data: {
        showMap: true,
        primaryCta: { label: 'Plan Your Visit', href: '/visit', style: 'primary' },
      },
    },
  ];

  // Auto-bind Featured Single Event on Home when pinned in Barnabas
  if (tools.featuredEvent) {
    addBound('Featured Event Spotlight');
    homeBlocks.push(makeTool('tool_featured_event', { variant: 'default' }));
  }

  if (ministries.length > 0) {
    homeBlocks.push({
      id: makeBlockId('min'),
      type: 'ministries_grid',
      visible: true,
      eyebrow: 'New Here?',
      heading: 'Find Out More',
      subheading: 'Ministries crafted to serve every age group in your family.',
      variant: 'default',
      data: {
        items: ministries.slice(0, 4),
        viewAllHref: '/ministries',
      },
    });
  }

  // If the scanned site had an embedded welcome/featured YouTube video distinct from the latest sermon
  const latestLongFormId = sermons.find(s => !s.isShort)?.videoId;
  if (extracted.featuredYoutubeVideoId && extracted.featuredYoutubeVideoId !== latestLongFormId) {
    addBound('YouTube Highlighted Video');
    homeBlocks.push(
      makeTool('tool_youtube_featured', {
        eyebrow: 'Start Here',
        heading: `Welcome to ${extracted.churchName}`,
        subheading: 'Watch a quick introduction to our church family.',
        variant: 'alt',
        data: { videoId: extracted.featuredYoutubeVideoId },
      })
    );
  }

  // Auto-bind Livestream Banner on Home if explicit livestream URL was discovered on their site
  if (extracted.livestreamUrl) {
    addBound('Livestream & Countdown');
    homeBlocks.push(makeTool('tool_livestream_banner'));
  }

  // Auto-bind YouTube Sermons block (defaults to clean single latest sermon on Homepage)
  if (hasYoutubeMedia) {
    addBound(playlists.length > 0 ? 'YouTube Sermons & Playlists' : 'YouTube Sermons');
    homeBlocks.push(
      makeTool('tool_sermons', {
        data: { layout: 'latest_single', maxItems: 1, excludeShorts: true, viewAllHref: '/sermons' },
      })
    );
  }

  // Auto-bind Live PCO Events block
  addBound('PCO Events');
  homeBlocks.push(
    makeTool('tool_events', {
      data: {
        source: 'calendar',
        layout: 'cards',
        maxItems: 4,
        showLocation: true,
        showTime: true,
        ctaText: 'Details',
        viewAllHref: '/events',
      },
    })
  );

  // Auto-bind Next Steps Pathway on Home if extracted from the scanned site
  if (extracted.nextSteps && extracted.nextSteps.length > 0) {
    homeBlocks.push({
      id: makeBlockId('steps'),
      type: 'next_steps',
      visible: true,
      eyebrow: 'Get Involved',
      heading: 'Find Your Next Step',
      variant: 'alt',
      data: {
        steps: extracted.nextSteps.slice(0, 4).map((st, idx) => ({
          id: `step_${idx + 1}`,
          ...st,
        })),
      },
    });
  }

  // Auto-bind Active Pledge Campaign if church has one in Planning Center Giving
  if (tools.pledgeCampaigns.length > 0) {
    addBound('Pledge Campaign');
    homeBlocks.push(makeTool('tool_pledge_campaign'));
  }

  // Auto-bind Active Poll on Home if an active poll is running
  if (activePolls.length > 0) {
    addBound('Live Church Poll');
    homeBlocks.push(makeTool('tool_poll'));
  }

  // Auto-bind Newsletter if configured
  if (tools.newsletterWidgets.length > 0) {
    addBound('Newsletter Signup');
    homeBlocks.push(makeTool('tool_newsletter'));
  }

  // Auto-bind Public Photo Gallery if configured
  if (tools.photoAlbums.length > 0) {
    addBound('Photo Gallery');
    homeBlocks.push(
      makeTool('tool_photo_gallery', {
        data: { maxPhotos: 8 },
      })
    );
  }

  // Attach any home-page custom embeds discovered on the crawled homepage
  for (const emb of (extracted.customEmbeds || []).filter(e => e.pagePath === '/').slice(0, 2)) {
    addBound('Custom Embed');
    homeBlocks.push(
      makeTool('tool_custom_html', {
        heading: emb.label,
        data: { html: emb.html, label: emb.label, renderMode: 'sandboxed', height: 480, autoHeight: true },
      })
    );
  }

  // Generosity / Giving Banner
  if (effectiveGivingUrl) addBound('Online Giving');
  homeBlocks.push(makeTool('tool_giving'));

  if (tools.planVisitFormId) addBound('Plan a Visit Form & Bubble');
  if (tools.hasPcoGroups) addBound('PCO Groups Directory');
  if (tools.hasPcoRegistrations) addBound('PCO Registrations');

  // ── 2. SUBPAGES (Core Church Architecture + Smart Widget Pages + Crawled Custom Pages) ──
  const makePage = (
    id: string,
    slug: string,
    title: string,
    navLabel: string,
    showInNav: boolean,
    navOrder: number,
    metaDescription: string,
    blocks: SiteBlock[],
    extra?: Partial<Pick<SitePage, 'enabled' | 'managedSource'>>
  ): SitePage => ({
    id,
    slug: normalizePageSlug(slug),
    title,
    navLabel,
    metaDescription,
    enabled: extra?.enabled !== false,
    ...(extra?.managedSource ? { managedSource: extra.managedSource } : {}),
    showInNav,
    navOrder,
    draftBlocks: blocks,
    publishedBlocks: [],
    updatedAt: now,
  });

  const hadHomeInNav = hasHomeInNavigation(existingConfig?.navigation);

  // Sermons page blocks (includes auto-show YouTube Live Player when YouTube is connected, Livestream banner if streaming, Sermon Archive, Sermon Notes if published, Podcast if detected)
  const sermonsPageBlocks: SiteBlock[] = [];
  if (effectiveYoutubeUrl || youtubeChannelId) {
    addBound('YouTube Live Player');
    sermonsPageBlocks.push(makeTool('tool_youtube_live'));
  }
  if (hasLivestream) {
    addBound('Livestream & Countdown');
    sermonsPageBlocks.push(makeTool('tool_livestream_banner', { variant: 'accent' }));
  }
  sermonsPageBlocks.push(
    makeTool('tool_sermons', {
      eyebrow: 'Watch Online',
      heading: 'Sermon Archive',
      subheading: 'Every Sunday message is synced automatically from our YouTube channel.',
      variant: 'default',
      data: {
        layout: 'archive',
        maxItems: 24,
        excludeShorts: true,
        showSeriesFilter: true,
        viewAllHref: '',
      },
    })
  );
  if (publishedNotes.length > 0 && !buildSmartPages) {
    addBound('Sermon Notes');
    sermonsPageBlocks.push(makeTool('tool_sermon_notes', { variant: 'alt' }));
  }
  if (hasPodcast && !buildSmartPages) {
    addBound('Sermon Podcast');
    sermonsPageBlocks.push(makeTool('tool_podcast', { variant: 'alt' }));
  }

  // Events page blocks (Featured Event if configured + rich PCO Calendar with search/tags/view-switcher + PCO Registrations)
  const eventsPageBlocks: SiteBlock[] = [];
  if (tools.featuredEvent) {
    addBound('Featured Event Spotlight');
    eventsPageBlocks.push(
      makeTool('tool_featured_event', {
        variant: 'alt',
        data: { eventStyle: 'hero' },
      })
    );
  }
  eventsPageBlocks.push(
    makeTool('tool_events', {
      eyebrow: 'Calendar',
      heading: 'Upcoming Events',
      subheading: 'Live calendar synced directly with Planning Center.',
      variant: 'default',
      data: {
        source: 'calendar',
        layout: 'cards',
        gridCols: '3',
        maxItems: 18,
        showLocation: true,
        showTime: true,
        showSearch: true,
        showTagFilters: true,
        allowViewSwitch: true,
        showWeeklyRhythm: true,
        ctaText: 'Details',
        viewAllHref: '',
      },
    })
  );
  if (tools.hasPcoRegistrations) {
    addBound('PCO Registrations');
    eventsPageBlocks.push(makeTool('tool_registrations', { variant: 'alt' }));
  }

  const pages: SitePage[] = [
    makePage(
      'home',
      '/',
      extracted.churchName,
      'Home',
      hadHomeInNav,
      0,
      extracted.heroSubheadline || `Welcome to ${extracted.churchName}`,
      homeBlocks
    ),
    makePage(
      'visit',
      '/visit',
      `Plan a Visit | ${extracted.churchName}`,
      'Visit',
      true,
      1,
      `Service times, directions, and what to expect on your first Sunday at ${extracted.churchName}.`,
      [
        {
          id: makeBlockId('visit_map'),
          type: 'service_times_map',
          visible: true,
          eyebrow: 'Your First Sunday',
          heading: `Plan Your Visit to ${extracted.churchName}`,
          subheading:
            extracted.nurseryNote ||
            'Let us know you are coming so we can meet you at the door and help with kids check-in.',
          variant: 'default',
          data: { showMap: true },
        },
        makeTool('tool_form', {
          eyebrow: 'Reserve Your Spot',
          heading: 'Tell Us You Are Coming',
          subheading: 'Our pastoral team will send a quick welcome note and answer any questions ahead of Sunday.',
          variant: 'alt',
          data: {
            formId: tools.planVisitFormId || '',
            formPurpose: 'visit',
            submitLabel: 'Plan My Visit',
          },
        }),
      ]
    ),
    makePage(
      'sermons',
      '/sermons',
      `Sermons | ${extracted.churchName}`,
      'Sermons',
      true,
      2,
      `Watch recent sermons and Bible messages from ${extracted.churchName}.`,
      sermonsPageBlocks,
      { enabled: true, managedSource: { kind: 'youtube_sermons' } }
    ),
    makePage(
      'events',
      '/events',
      `Events | ${extracted.churchName}`,
      'Events',
      true,
      3,
      `Upcoming church events, Bible classes, and registrations at ${extracted.churchName}.`,
      eventsPageBlocks
    ),
    makePage(
      'ministries',
      '/ministries',
      `Ministries | ${extracted.churchName}`,
      'Ministries',
      true,
      4,
      `Explore kids, youth, adults, and outreach ministries at ${extracted.churchName}.`,
      [
        {
          id: makeBlockId('min_full'),
          type: 'ministries_grid',
          visible: true,
          eyebrow: 'Serve & Grow',
          heading: 'Our Ministries',
          subheading: 'Discover how your whole family can connect and serve.',
          variant: 'default',
          data: {
            items:
              ministries.length > 0
                ? ministries
                : [
                    {
                      id: 'min_1',
                      name: "Children's Ministry",
                      ageGroup: 'Nursery – 6th Grade',
                      description: 'Safe, joyful Bible teaching every week.',
                    },
                    {
                      id: 'min_2',
                      name: 'Youth Ministry',
                      ageGroup: '7th – 12th Grade',
                      description: 'Helping teens build lasting faith and friendships.',
                    },
                  ],
          },
        },
        {
          id: makeBlockId('min_cta'),
          type: 'cta_banner',
          visible: true,
          eyebrow: 'Get Involved',
          heading: 'Looking for a Place to Serve?',
          subheading: 'Discover your gifts and connect with a ministry team this month.',
          variant: 'accent',
          data: {
            primaryCta: {
              label: hasNextStepsSignals && buildSmartPages ? 'Explore Next Steps' : 'Contact Our Team',
              href: hasNextStepsSignals && buildSmartPages ? '/next-steps' : '/contact',
              style: 'primary',
            },
          },
        },
      ]
    ),
    makePage(
      'groups',
      '/groups',
      `Groups | ${extracted.churchName}`,
      'Groups',
      true,
      5,
      `Find a Bible class or small group at ${extracted.churchName}.`,
      [makeTool('tool_groups')]
    ),
    makePage(
      'about',
      '/about',
      `About & Beliefs | ${extracted.churchName}`,
      'About',
      true,
      6,
      `Learn what ${extracted.churchName} believes and stands for.`,
      [
        {
          id: makeBlockId('about_story'),
          type: 'split_feature',
          visible: true,
          eyebrow: 'Who We Are',
          heading: `About ${extracted.churchName}`,
          variant: 'default',
          data: {
            body:
              extracted.welcomeBody ||
              `${extracted.churchName} is committed to loving God, preaching the Bible faithfully, and caring for our neighbors.`,
            images: galleryImages.slice(0, 4),
          },
        },
        {
          id: makeBlockId('beliefs_list'),
          type: 'beliefs_accordion',
          visible: true,
          eyebrow: 'What We Believe',
          heading: 'Our Core Beliefs',
          subheading: 'Explore the biblical convictions that guide our teaching and ministry.',
          variant: 'alt',
          data: { items: beliefs },
        },
      ]
    ),
    makePage(
      'staff',
      '/staff',
      `Leadership | ${extracted.churchName}`,
      'Staff',
      false,
      7,
      `Meet the pastors and ministry leaders at ${extracted.churchName}.`,
      [
        {
          id: makeBlockId('staff_full'),
          type: 'staff_grid',
          visible: true,
          eyebrow: 'Leadership',
          heading: 'Meet Our Team',
          subheading: `The pastors and ministry leaders serving ${extracted.churchName}.`,
          variant: 'default',
          data: { items: staff },
        },
      ]
    ),
    makePage(
      'contact',
      '/contact',
      `Contact | ${extracted.churchName}`,
      'Contact',
      false,
      8,
      `Get in touch with ${extracted.churchName}.`,
      [
        {
          id: makeBlockId('contact_map'),
          type: 'service_times_map',
          visible: true,
          eyebrow: 'Reach Out',
          heading: 'Contact & Location',
          subheading: 'Call, visit, or send us a message anytime.',
          variant: 'default',
          data: { showMap: true },
        },
        makeTool('tool_form', {
          eyebrow: 'Send a Message',
          heading: 'How Can We Help?',
          subheading: 'Ask a question or reach out to our pastoral team.',
          variant: 'alt',
          data: {
            formId: tools.contactFormId || '',
            formPurpose: 'contact',
            submitLabel: 'Send Message',
          },
        }),
        ...(!hasPrayerSignals || !buildSmartPages
          ? [
              (() => {
                addBound('Prayer Request & Wall');
                return makeTool('tool_prayer_request', {
                  variant: 'default',
                  data: { showPrayerWall: false },
                });
              })(),
            ]
          : []),
      ]
    ),
  ];

  // Track footer connect links dynamically for smart pages
  const extraFooterLinks: Array<{ label: string; href: string }> = [];

  // ── 3. SMART AUTO-BUILT PAGES FOR NEW BARNABAS WIDGETS & CRAWLED SUBPAGES ──
  if (buildSmartPages) {
    // Sunday Hub (`/sunday`) — Digital Bulletin + Sermon Notes + Livestream + Active Poll
    if (hasSundayHubSignals) {
      const sundayBlocks: SiteBlock[] = [];
      if (hasLivestream) {
        addBound('Livestream & Countdown');
        sundayBlocks.push(makeTool('tool_livestream_banner'));
      }
      if (publishedBulletins.length > 0 || extracted.hasBulletinOrNotesPage) {
        addBound('Live Digital Bulletin');
        sundayBlocks.push(makeTool('tool_bulletin', { variant: 'default' }));
      }
      if (publishedNotes.length > 0 || extracted.hasBulletinOrNotesPage) {
        addBound('Sermon Notes');
        sundayBlocks.push(makeTool('tool_sermon_notes', { variant: 'alt' }));
      }
      if (activePolls.length > 0) {
        addBound('Live Church Poll');
        sundayBlocks.push(makeTool('tool_poll', { variant: 'default' }));
      }
      pages.push(
        makePage(
          'sunday',
          '/sunday',
          `Sunday Hub | ${extracted.churchName}`,
          'Sunday',
          false,
          9,
          `This Sunday's digital bulletin, sermon notes, and live worship stream at ${extracted.churchName}.`,
          sundayBlocks
        )
      );
      extraFooterLinks.push({ label: 'Sunday Bulletin & Notes', href: '/sunday' });
    }

    // Prayer & Care (`/prayer`) — Prayer Request & Wall + Pastoral Care Check-In Assessment
    if (hasPrayerSignals) {
      addBound('Prayer Request & Wall');
      addBound('Care Check-In Assessment');
      pages.push(
        makePage(
          'prayer',
          '/prayer',
          `Prayer & Care | ${extracted.churchName}`,
          'Prayer',
          false,
          10,
          `Submit a prayer request or join our church family in praying for one another at ${extracted.churchName}.`,
          [
            makeTool('tool_prayer_request', { variant: 'default' }),
            makeTool('tool_assessment', {
              eyebrow: 'Pastoral Care',
              heading: 'Life Season & Care Check-In',
              subheading: 'Walking through a big transition or need extra support? Let our pastors know confidentially.',
              variant: 'alt',
              data: { assessmentType: 'life_check', displayMode: 'card', ctaLabel: 'Start Check-In' },
            }),
          ]
        )
      );
      extraFooterLinks.push({ label: 'Prayer Requests', href: '/prayer' });
    }

    // Sermon Podcast (`/podcast`)
    if (hasPodcast) {
      addBound('Sermon Podcast');
      pages.push(
        makePage(
          'podcast',
          '/podcast',
          `Podcast | ${extracted.churchName}`,
          'Podcast',
          false,
          11,
          `Listen to weekly sermons and Bible teaching from ${extracted.churchName}.`,
          [makeTool('tool_podcast', { variant: 'default' })]
        )
      );
      extraFooterLinks.push({ label: 'Sermon Podcast', href: '/podcast' });
    }

    // Next Steps & Serve (`/next-steps`) — Next Steps + Spiritual Gifts Assessment + Forms Directory
    if (hasNextStepsSignals) {
      addBound('Spiritual Gifts Assessment');
      const nextStepBlocks: SiteBlock[] = [
        {
          id: makeBlockId('next_steps_path'),
          type: 'next_steps',
          visible: true,
          eyebrow: 'Grow & Serve',
          heading: 'Take Your Next Step',
          subheading: `Discover how to get plugged into community and serving at ${extracted.churchName}.`,
          variant: 'default',
          data: {
            steps:
              extracted.nextSteps && extracted.nextSteps.length > 0
                ? extracted.nextSteps.map((s, i) => ({ id: `ns_${i + 1}`, ...s }))
                : [
                    { id: 'ns_1', stepNumber: '01', title: 'Plan a Sunday Visit', description: 'Join us this weekend and meet our pastoral team.', ctaLabel: 'Plan a Visit', ctaHref: '/visit' },
                    { id: 'ns_2', stepNumber: '02', title: 'Join a Group', description: 'Build lasting friendships in a Bible class or small group.', ctaLabel: 'Find a Group', ctaHref: '/groups' },
                    { id: 'ns_3', stepNumber: '03', title: 'Discover Your Gifts', description: 'Take our Spiritual Gifts Assessment to find where you thrive serving.', ctaLabel: 'Take Assessment', ctaHref: '#gifts' },
                  ],
          },
        },
        makeTool('tool_assessment', {
          variant: 'alt',
          data: { assessmentType: 'gifts', displayMode: 'card' },
        }),
      ];
      if (totalFormsCount > 0) {
        addBound('Church Forms Directory');
        nextStepBlocks.push(makeTool('tool_forms_directory', { variant: 'default' }));
      }
      pages.push(
        makePage(
          'next_steps',
          '/next-steps',
          `Next Steps & Serve | ${extracted.churchName}`,
          'Next Steps',
          false,
          12,
          `Discover your spiritual gifts and next steps at ${extracted.churchName}.`,
          nextStepBlocks
        )
      );
      extraFooterLinks.push({ label: 'Next Steps & Serve', href: '/next-steps' });
    }

    // Forms Directory Hub (`/forms`)
    if (hasFormsHubSignals) {
      addBound('Church Forms Directory');
      pages.push(
        makePage(
          'forms',
          '/forms',
          `Forms & Signups | ${extracted.churchName}`,
          'Forms',
          false,
          13,
          `Access church forms, volunteer applications, and signups for ${extracted.churchName}.`,
          [makeTool('tool_forms_directory', { variant: 'default' })]
        )
      );
      extraFooterLinks.push({ label: 'Forms & Signups', href: '/forms' });
    }

    // Community Photos & Guest Upload (`/photos`)
    if (hasPhotosPageSignals) {
      const photoBlocks: SiteBlock[] = [];
      if (tools.photoAlbums.length > 0) {
        addBound('Photo Gallery');
        photoBlocks.push(makeTool('tool_photo_gallery', { variant: 'default', data: { maxPhotos: 24 } }));
      }
      if (tools.uploadAlbums.length > 0) {
        addBound('Guest Photo Uploader');
        photoBlocks.push(makeTool('tool_photo_upload', { variant: 'alt' }));
      }
      pages.push(
        makePage(
          'photos',
          '/photos',
          `Photos | ${extracted.churchName}`,
          'Photos',
          false,
          14,
          `Browse church photo galleries and share photos from recent events at ${extracted.churchName}.`,
          photoBlocks
        )
      );
      extraFooterLinks.push({ label: 'Photo Gallery', href: '/photos' });
    }

    // Generosity & Capital Campaigns (`/give`)
    if (hasGivePageSignals) {
      const giveBlocks: SiteBlock[] = [makeTool('tool_giving', { variant: 'accent' })];
      if (tools.pledgeCampaigns.length > 0) {
        addBound('Pledge Campaign');
        giveBlocks.push(makeTool('tool_pledge_campaign', { variant: 'default' }));
      }
      pages.push(
        makePage(
          'give',
          '/give',
          `Give | ${extracted.churchName}`,
          'Give',
          false,
          15,
          `Partner generously with the mission and ministries of ${extracted.churchName}.`,
          giveBlocks
        )
      );
    }

    // Distinctive crawled subpages extracted from the tenant's existing website (e.g. /kids, /youth, /missions, /school)
    const usedSlugs = new Set(pages.map(p => normalizePageSlug(p.slug)));
    for (const [idx, cp] of (extracted.customPages || []).slice(0, 5).entries()) {
      const slug = normalizePageSlug(cp.slug);
      if (slug === '/' || usedSlugs.has(slug)) continue;
      usedSlugs.add(slug);

      const cpImages = (cp.imageUrls || []).map(u => resolveMedia(u)).filter(Boolean) as string[];
      const cpBlocks: SiteBlock[] = [];
      if (cp.bodyHtml) {
        cpBlocks.push({
          id: makeBlockId('cp_text'),
          type: 'rich_text',
          visible: true,
          eyebrow: cp.eyebrow || extracted.churchName,
          heading: cp.heading || cp.title,
          variant: 'default',
          data: { html: cp.bodyHtml },
        });
      } else if (cpImages.length > 0) {
        cpBlocks.push({
          id: makeBlockId('cp_split'),
          type: 'split_feature',
          visible: true,
          eyebrow: cp.eyebrow || extracted.churchName,
          heading: cp.heading || cp.title,
          variant: 'default',
          data: { body: cp.subheading || '', images: cpImages },
        });
      }

      for (const widgetType of cp.suggestedWidgets || []) {
        if (widgetType.startsWith('tool_')) {
          cpBlocks.push(makeTool(widgetType as NativeToolBlockType, { variant: cpBlocks.length % 2 === 1 ? 'alt' : 'default' }));
          addBound(widgetType.replace(/^tool_/, '').replace(/_/g, ' '));
        }
      }

      // Attach any third-party embeds found on that crawled page
      const matchingEmbeds = (extracted.customEmbeds || []).filter(
        e => e.pagePath === cp.sourcePath || e.pagePath === slug
      );
      for (const emb of matchingEmbeds.slice(0, 2)) {
        addBound('Custom Embed');
        cpBlocks.push(
          makeTool('tool_custom_html', {
            heading: emb.label,
            data: { html: emb.html, label: emb.label, renderMode: 'sandboxed', height: 480, autoHeight: true },
          })
        );
      }

      if (cpBlocks.length === 0) continue;
      const cpId = slug.replace(/^\//, '').replace(/[^a-z0-9_-]/g, '_').slice(0, 48) || `custom_${idx + 1}`;
      pages.push(
        makePage(
          cpId,
          slug,
          `${cp.title} | ${extracted.churchName}`,
          cp.navLabel || cp.title,
          false,
          20 + idx,
          cp.metaDescription || `${cp.title} at ${extracted.churchName}.`,
          cpBlocks
        )
      );
      extraFooterLinks.push({ label: cp.navLabel || cp.title, href: slug });
    }
  }

  // Auto-generate clean default subdomain from church name or existing config
  const defaultSubdomain =
    existingConfig?.subdomain ||
    normalizeSubdomain(extracted.churchName || churchId) ||
    `church-${churchId.slice(0, 8).toLowerCase()}`;

  const announcementBar =
    existingConfig?.announcementBar?.message
      ? existingConfig.announcementBar
      : extracted.announcementBanner?.message
      ? normalizeAnnouncementBar({ ...extracted.announcementBanner, enabled: true })
      : undefined;

  const enablePlaylistsHub =
    existingConfig?.youtubeSettings?.enablePlaylistsHubPage ?? (buildSmartPages && playlists.length >= 2);
  const enableShortsPage =
    existingConfig?.youtubeSettings?.enableShortsPage ?? (buildSmartPages && shortsCount >= 3);

  if (enablePlaylistsHub) addBound('YouTube Playlists Hub');
  if (enableShortsPage) addBound('YouTube Shorts Page');

  const baseConfig: ChurchSiteConfig = {
    churchId,
    status: existingConfig?.status || 'draft',
    subdomain: defaultSubdomain,
    themeId: params.themeId || existingConfig?.themeId || 'beacon',
    brand: {
      churchName: extracted.churchName,
      tagline: extracted.tagline || existingConfig?.brand?.tagline,
      logoUrl: logoUrl || existingConfig?.brand?.logoUrl,
      primaryColor: extracted.primaryColor || existingConfig?.brand?.primaryColor || '#2F6FED',
      borderRadius: existingConfig?.brand?.borderRadius || 'rounded',
    },
    churchInfo,
    youtubeSettings: normalizeYoutubeSettings({
      ...(existingConfig?.youtubeSettings || {}),
      homepageMode: existingConfig?.youtubeSettings?.homepageMode || 'recent_single',
      enableSermonsPage: existingConfig?.youtubeSettings?.enableSermonsPage ?? true,
      enablePlaylistsHubPage: enablePlaylistsHub,
      enableShortsPage: enableShortsPage,
      enabledPlaylistPageIds: existingConfig?.youtubeSettings?.enabledPlaylistPageIds || [],
      navGrouping: existingConfig?.youtubeSettings?.navGrouping || 'watch_dropdown',
      autoSyncEnabled: existingConfig?.youtubeSettings?.autoSyncEnabled ?? true,
      lastSyncedAt: sermons.length > 0 || playlists.length > 0 ? now : existingConfig?.youtubeSettings?.lastSyncedAt,
    }),
    navigation: [
      ...(hadHomeInNav ? [{ id: 'nav_home', label: 'Home', href: '/' }] : []),
      { id: 'nav_visit', label: 'Visit', href: '/visit' },
      { id: 'nav_sermons', label: 'Sermons', href: '/sermons' },
      { id: 'nav_events', label: 'Events', href: '/events' },
      { id: 'nav_ministries', label: 'Ministries', href: '/ministries' },
      { id: 'nav_about', label: 'About', href: '/about' },
      ...(effectiveGivingUrl
        ? [{ id: 'nav_give', label: 'Give', href: effectiveGivingUrl, isExternal: true, isCta: true }]
        : []),
    ],
    footerColumns: [
      {
        title: 'Explore',
        links: [
          { label: 'Plan a Visit', href: '/visit' },
          { label: 'Sermons', href: '/sermons' },
          { label: 'About & Beliefs', href: '/about' },
          { label: 'Upcoming Events', href: '/events' },
          { label: 'Ministries', href: '/ministries' },
        ],
      },
      {
        title: 'Connect',
        links: [
          { label: 'Groups', href: '/groups' },
          { label: 'Leadership & Staff', href: '/staff' },
          { label: 'Contact Us', href: '/contact' },
          ...extraFooterLinks.slice(0, 5),
          ...(effectiveGivingUrl
            ? [{ label: 'Online Giving', href: buildSmartPages ? '/give' : effectiveGivingUrl, isExternal: !buildSmartPages }]
            : []),
        ],
      },
    ],
    floatingWidget: {
      enabled: existingConfig?.floatingWidget?.enabled ?? true,
      mode: existingConfig?.floatingWidget?.mode || 'text',
      label: existingConfig?.floatingWidget?.label || 'Plan a Visit',
      hoverLabel: existingConfig?.floatingWidget?.hoverLabel || 'Take a Next Step',
      icon: existingConfig?.floatingWidget?.icon || '👋',
      position: existingConfig?.floatingWidget?.position || 'right',
      formId: tools.planVisitFormId || existingConfig?.floatingWidget?.formId || '',
      fallbackHref: '/visit',
      quickLinks: [
        { label: 'Plan a Sunday Visit', href: '/visit', description: 'Let us know you are coming' },
        { label: 'Watch Latest Sermon', href: '/sermons', description: 'Stream online anytime' },
        ...(hasSundayHubSignals && buildSmartPages
          ? [{ label: 'Sunday Bulletin & Notes', href: '/sunday', description: 'Follow along this weekend' }]
          : [{ label: 'Upcoming Events', href: '/events', description: 'See what is happening this week' }]),
        ...(hasPrayerSignals && buildSmartPages
          ? [{ label: 'Prayer & Care', href: '/prayer', description: 'Share a prayer request' }]
          : [{ label: 'Contact & Prayer', href: '/contact', description: 'Message our pastoral team' }]),
      ],
    },
    ...(announcementBar ? { announcementBar } : {}),
    ...(existingConfig?.customCode ? { customCode: existingConfig.customCode } : {}),
    redirects: extracted.legacyRedirects.map((r, idx) => ({
      id: `redir_${idx + 1}`,
      fromPath: r.fromPath,
      toPath: r.toPath,
      statusCode: 301,
    })),
    domains: existingConfig?.domains || [],
    seo: {
      defaultTitle: `${extracted.churchName}${
        extracted.address.city ? ` — ${extracted.address.city}, ${extracted.address.state}` : ''
      }`,
      defaultDescription:
        extracted.heroSubheadline ||
        `Join ${extracted.churchName} this Sunday for worship, Bible teaching, and community.`,
      ogImageUrl: heroImages[0] || galleryImages[0],
    },
    previewToken: existingConfig?.previewToken || crypto.randomBytes(18).toString('base64url'),
    sourceUrl: sourceUrl || existingConfig?.sourceUrl,
    lastScannedAt: now,
    draftVersion: (existingConfig?.draftVersion || 0) + 1,
    publishedVersion: existingConfig?.publishedVersion || 0,
    publishedAt: existingConfig?.publishedAt,
    updatedAt: now,
  };

  // Reconcile managed YouTube pages (/playlists, /shorts) + Watch dropdown cleanly when enabled
  if (enablePlaylistsHub || enableShortsPage || (existingConfig?.youtubeSettings?.enabledPlaylistPageIds?.length || 0) > 0) {
    const reconciled = reconcileYoutubePagesAndNav({
      config: baseConfig,
      pages,
      playlists,
      settings: baseConfig.youtubeSettings || {},
      now,
    });
    return {
      config: reconciled.config,
      pages: reconciled.pages,
      toolsBound: Array.from(toolsBoundSet),
    };
  }

  return { config: baseConfig, pages, toolsBound: Array.from(toolsBoundSet) };
}

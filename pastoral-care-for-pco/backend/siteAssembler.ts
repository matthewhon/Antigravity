/**
 * Assembles an extracted church website payload + hosted media + YouTube sermons +
 * LIVE existing Barnabas website tools (PCO Events, Groups, Registrations, Forms,
 * Pledge Campaigns, Newsletter Widgets, Photo Albums) into a complete multi-page draft site.
 */
import crypto from 'crypto';
import { getDb } from './firebase';
import { normalizeSubdomain, normalizePageSlug, normalizeYoutubeSettings } from '../shared/siteValidation';
import type {
  ChurchSiteConfig,
  ExtractedSitePayload,
  SiteBlock,
  SitePage,
  SiteSermon,
  SiteThemeId,
  SiteYoutubePlaylist,
} from '../types/siteBuilder';

export interface BoundBarnabasToolsInventory {
  planVisitFormId?: string;
  contactFormId?: string;
  forms: Array<{ id: string; title: string }>;
  pledgeCampaigns: Array<{ id: string; title: string }>;
  newsletterWidgets: Array<{ id: string; title: string }>;
  photoAlbums: Array<{ id: string; title: string; publicGalleryToken: string }>;
  uploadAlbums: Array<{ id: string; title: string; guestUploadToken: string }>;
  bulletins: Array<{ id: string; title: string; status: string; publishedAt?: number }>;
  polls: Array<{ id: string; title: string; status: string }>;
  notes: Array<{ id: string; title: string; status: string; authorName?: string }>;
  hasPcoEvents: boolean;
  hasPcoGroups: boolean;
  hasPcoRegistrations: boolean;
  churchYoutubeChannel?: string;
  churchNameFromDb?: string;
}

/**
 * Queries Firestore (Admin SDK) to discover all existing Barnabas Website Tools
 * already configured for this church so the AI scanner binds them natively.
 */
export async function discoverChurchBarnabasTools(churchId: string): Promise<BoundBarnabasToolsInventory> {
  const db = getDb();

  const [
    churchSnap,
    formsSnap,
    pledgesSnap,
    newslettersSnap,
    albumsSnap,
    bulletinsSnap,
    pollsSnap,
    notesSnap,
    eventsSnap,
    groupsSnap,
    regsSnap,
  ] = await Promise.all([
    db.collection('churches').doc(churchId).get().catch(() => null),
    db.collection('pco_forms').where('churchId', '==', churchId).limit(30).get().catch(() => null),
    db.collection('pledge_campaigns').where('churchId', '==', churchId).limit(15).get().catch(() => null),
    db.collection('newsletter_widgets').where('churchId', '==', churchId).limit(15).get().catch(() => null),
    db.collection('photoAlbums').where('churchId', '==', churchId).limit(30).get().catch(() => null),
    db.collection('digital_bulletins').where('churchId', '==', churchId).limit(20).get().catch(() => null),
    db.collection('polls').where('churchId', '==', churchId).limit(25).get().catch(() => null),
    db.collection('church_notes').where('churchId', '==', churchId).limit(25).get().catch(() => null),
    db.collection('pco_events').where('churchId', '==', churchId).limit(1).get().catch(() => null),
    db.collection('pco_groups').where('churchId', '==', churchId).limit(1).get().catch(() => null),
    db.collection('pco_registrations').where('churchId', '==', churchId).limit(1).get().catch(() => null),
  ]);

  const churchData: any = churchSnap?.exists ? churchSnap.data() : {};

  const forms = (formsSnap?.docs || []).map(d => ({
    id: d.id,
    title: String(d.data()?.title || d.data()?.name || 'Church Form'),
  }));

  const planVisitForm = forms.find(f => /visit|guest|new\s*here|welcome|connect/i.test(f.title));
  const contactForm = forms.find(f => /contact|message|prayer|question/i.test(f.title));

  const pledgeCampaigns = (pledgesSnap?.docs || []).map(d => ({
    id: d.id,
    title: String(d.data()?.title || d.data()?.name || 'Pledge Campaign'),
  }));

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

  return {
    planVisitFormId: planVisitForm?.id || forms[0]?.id,
    contactFormId: contactForm?.id || forms[0]?.id,
    forms,
    pledgeCampaigns,
    newsletterWidgets,
    photoAlbums,
    uploadAlbums,
    bulletins,
    polls,
    notes,
    hasPcoEvents: Boolean(eventsSnap && !eventsSnap.empty),
    hasPcoGroups: Boolean(groupsSnap && !groupsSnap.empty),
    hasPcoRegistrations: Boolean(regsSnap && !regsSnap.empty),
    churchYoutubeChannel: normalizedYtUrl,
    churchNameFromDb: churchData?.name || undefined,
  };
}

function makeBlockId(prefix: string): string {
  return `${prefix}_${crypto.randomBytes(4).toString('hex')}`;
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
  } = params;

  const now = new Date().toISOString();
  const resolveMedia = (src?: string): string | undefined => {
    if (!src) return undefined;
    return hostedMediaMap.get(src) || src;
  };

  const heroImages = extracted.heroImageUrls.map(u => resolveMedia(u)).filter(Boolean) as string[];
  const galleryImages = extracted.galleryImageUrls.map(u => resolveMedia(u)).filter(Boolean) as string[];
  const logoUrl = resolveMedia(extracted.logoUrl);

  const toolsBound: string[] = [];

  const serviceTimes = extracted.serviceTimes.length > 0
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

  // Auto-bind YouTube Sermons block (defaults to clean single latest sermon on Homepage)
  if (sermons.length > 0 || playlists.length > 0 || extracted.youtubeChannelUrl || tools.churchYoutubeChannel) {
    toolsBound.push(playlists.length > 0 ? 'YouTube Sermons & Playlists' : 'YouTube Sermons');
    homeBlocks.push({
      id: makeBlockId('sermons'),
      type: 'tool_sermons',
      visible: true,
      eyebrow: 'Watch',
      heading: 'Latest Sermon',
      subheading: 'Watch our most recent Sunday message anytime.',
      variant: 'alt',
      data: {
        layout: 'latest_single',
        maxItems: 1,
        excludeShorts: true,
        viewAllHref: '/sermons',
      },
    });
  }

  // Auto-bind Live PCO Events block
  toolsBound.push('PCO Events');
  homeBlocks.push({
    id: makeBlockId('events'),
    type: 'tool_events',
    visible: true,
    eyebrow: 'Coming Up',
    heading: 'Upcoming Events',
    subheading: 'See what is happening next at our church.',
    variant: 'default',
    data: {
      source: 'calendar',
      layout: 'cards',
      maxItems: 4,
      showLocation: true,
      showTime: true,
      ctaText: 'Details',
      viewAllHref: '/events',
    },
  });

  // Auto-bind Pledge Campaign if church has an active one
  if (tools.pledgeCampaigns.length > 0) {
    toolsBound.push('Pledge Campaign');
    homeBlocks.push({
      id: makeBlockId('pledge'),
      type: 'tool_pledge_campaign',
      visible: true,
      eyebrow: 'Building Together',
      heading: tools.pledgeCampaigns[0].title,
      subheading: 'Partner with us as we invest in the future of our church.',
      variant: 'alt',
      data: {
        campaignId: tools.pledgeCampaigns[0].id,
        showThermometer: true,
      },
    });
  }

  // Auto-bind Newsletter if configured
  if (tools.newsletterWidgets.length > 0) {
    toolsBound.push('Newsletter Signup');
    homeBlocks.push({
      id: makeBlockId('news'),
      type: 'tool_newsletter',
      visible: true,
      eyebrow: 'Stay Connected',
      heading: 'Weekly Church Updates',
      subheading: 'Receive Sunday reminders, ministry highlights, and encouragement by email.',
      variant: 'default',
      data: {
        widgetId: tools.newsletterWidgets[0].id,
        buttonLabel: 'Subscribe',
      },
    });
  }

  // Auto-bind Public Photo Gallery if configured
  if (tools.photoAlbums.length > 0) {
    toolsBound.push('Photo Gallery');
    homeBlocks.push({
      id: makeBlockId('gallery'),
      type: 'tool_photo_gallery',
      visible: true,
      eyebrow: 'Life Together',
      heading: tools.photoAlbums[0].title,
      subheading: 'Recent moments from worship, fellowship, and outreach.',
      variant: 'alt',
      data: {
        albumId: tools.photoAlbums[0].id,
        galleryToken: tools.photoAlbums[0].publicGalleryToken,
        maxPhotos: 8,
      },
    });
  }

  // Generosity / Giving Banner
  homeBlocks.push({
    id: makeBlockId('giving'),
    type: 'tool_giving',
    visible: true,
    eyebrow: 'Give',
    heading: 'Generosity Changes Things',
    subheading: 'Thank you for partnering with our mission to share the gospel and care for our community.',
    variant: 'accent',
    data: {
      ctaLabel: 'Give Online',
      givingUrl: extracted.givingUrl || '',
      secondaryNote: 'Simple, secure online giving.',
    },
  });

  if (tools.planVisitFormId) toolsBound.push('Plan a Visit Form & Bubble');
  if (tools.hasPcoGroups) toolsBound.push('PCO Groups Directory');
  if (tools.hasPcoRegistrations) toolsBound.push('PCO Registrations');

  // ── 2. DEDICATED SUBPAGES (Matches White Oak Media's Clean 8-Route Architecture) ──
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

  const pages: SitePage[] = [
    makePage(
      'home',
      '/',
      extracted.churchName,
      'Home',
      false,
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
          subheading: extracted.nurseryNote || 'Let us know you are coming so we can meet you at the door and help with kids check-in.',
          variant: 'default',
          data: { showMap: true },
        },
        {
          id: makeBlockId('visit_form'),
          type: 'tool_form',
          visible: true,
          eyebrow: 'Reserve Your Spot',
          heading: 'Tell Us You Are Coming',
          subheading: 'Our pastoral team will send a quick welcome note and answer any questions ahead of Sunday.',
          variant: 'alt',
          data: {
            formId: tools.planVisitFormId || '',
            formPurpose: 'visit',
            submitLabel: 'Plan My Visit',
          },
        },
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
      [
        {
          id: makeBlockId('sermons_archive'),
          type: 'tool_sermons',
          visible: true,
          eyebrow: 'Watch Online',
          heading: 'Sermon Archive',
          subheading: 'Every Sunday message is synced automatically from our YouTube channel.',
          variant: 'default',
          data: {
            layout: 'archive',
            maxItems: 24,
            excludeShorts: true,
            showSeriesFilter: true,
          },
        },
      ],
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
      [
        {
          id: makeBlockId('events_full'),
          type: 'tool_events',
          visible: true,
          eyebrow: 'Calendar',
          heading: 'Upcoming Events',
          subheading: 'Live calendar synced directly with Planning Center.',
          variant: 'default',
          data: {
            source: 'calendar',
            layout: 'table',
            maxItems: 15,
            showLocation: true,
            showTime: true,
            ctaText: 'Details',
          },
        },
        ...(tools.hasPcoRegistrations
          ? [
              {
                id: makeBlockId('regs_full'),
                type: 'tool_registrations' as const,
                visible: true,
                eyebrow: 'Sign Up',
                heading: 'Open Registrations',
                subheading: 'Register your family online for upcoming church events.',
                variant: 'alt' as const,
                data: { maxItems: 12, showSearch: true, ctaText: 'Register' },
              },
            ]
          : []),
      ]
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
                    { id: 'min_1', name: "Children's Ministry", ageGroup: 'Nursery – 6th Grade', description: 'Safe, joyful Bible teaching every week.' },
                    { id: 'min_2', name: 'Youth Ministry', ageGroup: '7th – 12th Grade', description: 'Helping teens build lasting faith and friendships.' },
                  ],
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
      [
        {
          id: makeBlockId('groups_full'),
          type: 'tool_groups',
          visible: true,
          eyebrow: 'Community',
          heading: 'Bible Classes & Small Groups',
          subheading: 'Connect with others studying Scripture and walking through life together.',
          variant: 'default',
          data: {
            groupType: '',
            maxItems: 20,
            showSearch: true,
            showSchedule: true,
            fallbackGroups: extracted.groups,
          },
        },
      ]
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
        {
          id: makeBlockId('contact_form'),
          type: 'tool_form',
          visible: true,
          eyebrow: 'Send a Message',
          heading: 'How Can We Help?',
          subheading: 'Ask a question or share a prayer request with our pastors.',
          variant: 'alt',
          data: {
            formId: tools.contactFormId || '',
            formPurpose: 'contact',
            submitLabel: 'Send Message',
          },
        },
      ]
    ),
  ];

  // Auto-generate clean default subdomain from church name or existing config
  const defaultSubdomain =
    existingConfig?.subdomain ||
    normalizeSubdomain(extracted.churchName || churchId) ||
    `church-${churchId.slice(0, 8).toLowerCase()}`;

  const config: ChurchSiteConfig = {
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
    churchInfo: {
      address: extracted.address,
      phone: extracted.phone,
      email: extracted.email,
      serviceTimes,
      nurseryNote: extracted.nurseryNote,
      socialLinks: extracted.socialLinks,
      givingUrl: extracted.givingUrl,
      youtubeChannelUrl: tools.churchYoutubeChannel || extracted.youtubeChannelUrl,
      youtubeChannelId: youtubeChannelId || undefined,
    },
    youtubeSettings: normalizeYoutubeSettings({
      ...(existingConfig?.youtubeSettings || {}),
      homepageMode: existingConfig?.youtubeSettings?.homepageMode || 'recent_single',
      enableSermonsPage: existingConfig?.youtubeSettings?.enableSermonsPage ?? true,
      enablePlaylistsHubPage: existingConfig?.youtubeSettings?.enablePlaylistsHubPage ?? false,
      enableShortsPage: existingConfig?.youtubeSettings?.enableShortsPage ?? false,
      enabledPlaylistPageIds: existingConfig?.youtubeSettings?.enabledPlaylistPageIds || [],
      navGrouping: existingConfig?.youtubeSettings?.navGrouping || 'watch_dropdown',
      autoSyncEnabled: existingConfig?.youtubeSettings?.autoSyncEnabled ?? true,
      lastSyncedAt: sermons.length > 0 || playlists.length > 0 ? now : existingConfig?.youtubeSettings?.lastSyncedAt,
    }),
    navigation: [
      { id: 'nav_visit', label: 'Visit', href: '/visit' },
      { id: 'nav_sermons', label: 'Sermons', href: '/sermons' },
      { id: 'nav_events', label: 'Events', href: '/events' },
      { id: 'nav_ministries', label: 'Ministries', href: '/ministries' },
      { id: 'nav_about', label: 'About', href: '/about' },
      ...(extracted.givingUrl
        ? [{ id: 'nav_give', label: 'Give', href: extracted.givingUrl, isExternal: true, isCta: true }]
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
          ...(extracted.givingUrl ? [{ label: 'Online Giving', href: extracted.givingUrl, isExternal: true }] : []),
        ],
      },
    ],
    floatingWidget: {
      enabled: true,
      label: 'Plan a Visit',
      hoverLabel: 'Take a Next Step',
      icon: '👋',
      position: 'right',
      formId: tools.planVisitFormId || '',
      fallbackHref: '/visit',
      quickLinks: [
        { label: 'Plan a Sunday Visit', href: '/visit', description: 'Let us know you are coming' },
        { label: 'Watch Latest Sermon', href: '/sermons', description: 'Stream online anytime' },
        { label: 'Upcoming Events', href: '/events', description: 'See what is happening this week' },
        { label: 'Contact & Prayer', href: '/contact', description: 'Message our pastoral team' },
      ],
    },
    redirects: extracted.legacyRedirects.map((r, idx) => ({
      id: `redir_${idx + 1}`,
      fromPath: r.fromPath,
      toPath: r.toPath,
      statusCode: 301,
    })),
    domains: existingConfig?.domains || [],
    seo: {
      defaultTitle: `${extracted.churchName}${extracted.address.city ? ` — ${extracted.address.city}, ${extracted.address.state}` : ''}`,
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

  return { config, pages, toolsBound };
}

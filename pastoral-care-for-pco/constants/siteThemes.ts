/**
 * Multi-Theme Design System & Block Catalog for the Church Website Studio.
 * Switching themes updates visual tokens and typography while preserving 100% of page content & blocks.
 */
import type { SiteBlock, SiteBlockType, SiteBrandConfig, SiteThemeId } from '../types/siteBuilder';

export interface SiteThemeDefinition {
  id: SiteThemeId;
  name: string;
  tagline: string;
  previewSwatches: [string, string, string];
  googleFontsQuery: string;
  tokens: {
    bg: string;
    surface: string;
    surfaceAlt: string;
    border: string;
    text: string;
    muted: string;
    defaultPrimary: string;
    primaryFg: string;
    headerBg: 'primary' | 'surface' | 'dark' | 'transparent';
    headerFg: string;
    footerBg: string;
    footerFg: string;
    headingFont: string;
    bodyFont: string;
    headingTransform: 'uppercase' | 'none';
    headingLetterSpacing: string;
    cardRadius: string;
    buttonRadius: string;
    heroStyle: 'framed' | 'fullbleed' | 'split';
  };
}

export const SITE_THEMES: Record<SiteThemeId, SiteThemeDefinition> = {
  beacon: {
    id: 'beacon',
    name: 'Beacon',
    tagline: 'Bold condensed display typography, warm stone canvas, crisp framed hero cards.',
    previewSwatches: ['#2F6FED', '#F5F3EE', '#26292E'],
    googleFontsQuery: 'family=Oswald:wght@500;600;700&family=Montserrat:wght@400;500;600;700',
    tokens: {
      bg: '#F5F3EE',
      surface: '#FFFFFF',
      surfaceAlt: '#ECE9E1',
      border: '#E2DDD3',
      text: '#1E2226',
      muted: '#5D646E',
      defaultPrimary: '#2F6FED',
      primaryFg: '#FFFFFF',
      headerBg: 'primary',
      headerFg: '#FFFFFF',
      footerBg: '#2A2D32',
      footerFg: '#F3F4F6',
      headingFont: '"Oswald", ui-sans-serif, system-ui, sans-serif',
      bodyFont: '"Montserrat", ui-sans-serif, system-ui, sans-serif',
      headingTransform: 'uppercase',
      headingLetterSpacing: '0.03em',
      cardRadius: '20px',
      buttonRadius: '9999px',
      heroStyle: 'framed',
    },
  },
  sanctuary: {
    id: 'sanctuary',
    name: 'Sanctuary',
    tagline: 'Warm editorial serif headings with timeless welcoming proportions.',
    previewSwatches: ['#8B5E3C', '#FAF7F2', '#1F1B18'],
    googleFontsQuery: 'family=Playfair+Display:wght@500;600;700&family=Inter:wght@400;500;600;700',
    tokens: {
      bg: '#FAF7F2',
      surface: '#FFFFFF',
      surfaceAlt: '#F2ECE1',
      border: '#E6DDD0',
      text: '#1F1B18',
      muted: '#665D54',
      defaultPrimary: '#8B5E3C',
      primaryFg: '#FFFFFF',
      headerBg: 'surface',
      headerFg: '#1F1B18',
      footerBg: '#1F1B18',
      footerFg: '#F5F0E8',
      headingFont: '"Playfair Display", Georgia, serif',
      bodyFont: '"Inter", ui-sans-serif, system-ui, sans-serif',
      headingTransform: 'none',
      headingLetterSpacing: '-0.01em',
      cardRadius: '14px',
      buttonRadius: '10px',
      heroStyle: 'fullbleed',
    },
  },
  harbor: {
    id: 'harbor',
    name: 'Harbor',
    tagline: 'Clean coastal minimalism, generous whitespace, and clear modern hierarchy.',
    previewSwatches: ['#0F766E', '#F8FAFC', '#0F172A'],
    googleFontsQuery: 'family=Plus+Jakarta+Sans:wght@500;600;700;800&family=Inter:wght@400;500;600',
    tokens: {
      bg: '#F8FAFC',
      surface: '#FFFFFF',
      surfaceAlt: '#F1F5F9',
      border: '#E2E8F0',
      text: '#0F172A',
      muted: '#475569',
      defaultPrimary: '#0F766E',
      primaryFg: '#FFFFFF',
      headerBg: 'surface',
      headerFg: '#0F172A',
      footerBg: '#0F172A',
      footerFg: '#F1F5F9',
      headingFont: '"Plus Jakarta Sans", ui-sans-serif, system-ui, sans-serif',
      bodyFont: '"Inter", ui-sans-serif, system-ui, sans-serif',
      headingTransform: 'none',
      headingLetterSpacing: '-0.02em',
      cardRadius: '16px',
      buttonRadius: '12px',
      heroStyle: 'fullbleed',
    },
  },
  evergreen: {
    id: 'evergreen',
    name: 'Evergreen',
    tagline: 'Organic forest palette with soft rounded cards and approachable warmth.',
    previewSwatches: ['#2D5A3D', '#F4F6F1', '#1D2921'],
    googleFontsQuery: 'family=Fraunces:wght@500;600;700&family=DM+Sans:wght@400;500;600;700',
    tokens: {
      bg: '#F4F6F1',
      surface: '#FFFFFF',
      surfaceAlt: '#E7ECE2',
      border: '#D5DEC9',
      text: '#1D2921',
      muted: '#506055',
      defaultPrimary: '#2D5A3D',
      primaryFg: '#FFFFFF',
      headerBg: 'dark',
      headerFg: '#F4F6F1',
      footerBg: '#1D2921',
      footerFg: '#E7ECE2',
      headingFont: '"Fraunces", Georgia, serif',
      bodyFont: '"DM Sans", ui-sans-serif, system-ui, sans-serif',
      headingTransform: 'none',
      headingLetterSpacing: '-0.015em',
      cardRadius: '24px',
      buttonRadius: '9999px',
      heroStyle: 'framed',
    },
  },
  midnight: {
    id: 'midnight',
    name: 'Midnight',
    tagline: 'High-contrast contemporary dark canvas built for video & media-first churches.',
    previewSwatches: ['#6366F1', '#0B0F19', '#161E2E'],
    googleFontsQuery: 'family=Space+Grotesk:wght@500;600;700&family=Inter:wght@400;500;600',
    tokens: {
      bg: '#0B0F19',
      surface: '#131A2A',
      surfaceAlt: '#1B253A',
      border: '#27344E',
      text: '#F8FAFC',
      muted: '#94A3B8',
      defaultPrimary: '#6366F1',
      primaryFg: '#FFFFFF',
      headerBg: 'dark',
      headerFg: '#F8FAFC',
      footerBg: '#060910',
      footerFg: '#CBD5E1',
      headingFont: '"Space Grotesk", ui-sans-serif, system-ui, sans-serif',
      bodyFont: '"Inter", ui-sans-serif, system-ui, sans-serif',
      headingTransform: 'none',
      headingLetterSpacing: '-0.02em',
      cardRadius: '18px',
      buttonRadius: '12px',
      heroStyle: 'fullbleed',
    },
  },
};

export const SITE_THEME_LIST: SiteThemeDefinition[] = Object.values(SITE_THEMES);

export function getThemeGoogleFontsUrl(themeId: SiteThemeId): string {
  const theme = SITE_THEMES[themeId] || SITE_THEMES.beacon;
  return `https://fonts.googleapis.com/css2?${theme.googleFontsQuery}&display=swap`;
}

export function getSiteThemeCssVars(
  themeId: SiteThemeId,
  brand?: Partial<SiteBrandConfig>
): Record<string, string> {
  const theme = SITE_THEMES[themeId] || SITE_THEMES.beacon;
  const primary = brand?.primaryColor || theme.tokens.defaultPrimary;
  const radiusOverride =
    brand?.borderRadius === 'sharp'
      ? { card: '4px', btn: '4px' }
      : brand?.borderRadius === 'pill'
      ? { card: '24px', btn: '9999px' }
      : null;

  const headerBgValue =
    theme.tokens.headerBg === 'primary'
      ? primary
      : theme.tokens.headerBg === 'dark'
      ? theme.tokens.footerBg
      : theme.tokens.surface;

  return {
    '--site-bg': theme.tokens.bg,
    '--site-surface': theme.tokens.surface,
    '--site-surface-alt': theme.tokens.surfaceAlt,
    '--site-border': theme.tokens.border,
    '--site-text': theme.tokens.text,
    '--site-muted': theme.tokens.muted,
    '--site-primary': primary,
    '--site-primary-fg': theme.tokens.primaryFg,
    '--site-header-bg': headerBgValue,
    '--site-header-fg': theme.tokens.headerFg,
    '--site-footer-bg': theme.tokens.footerBg,
    '--site-footer-fg': theme.tokens.footerFg,
    '--site-font-heading': brand?.headingFont || theme.tokens.headingFont,
    '--site-font-body': brand?.bodyFont || theme.tokens.bodyFont,
    '--site-heading-transform': theme.tokens.headingTransform,
    '--site-heading-tracking': theme.tokens.headingLetterSpacing,
    '--site-radius-card': radiusOverride ? radiusOverride.card : theme.tokens.cardRadius,
    '--site-radius-btn': radiusOverride ? radiusOverride.btn : theme.tokens.buttonRadius,
  };
}

export interface SiteBlockCatalogItem {
  type: SiteBlockType;
  category: 'content' | 'barnabas_tool';
  label: string;
  description: string;
  createDefault: () => SiteBlock;
}

const makeId = (prefix: string) => `${prefix}_${Math.random().toString(36).slice(2, 9)}`;

export const SITE_BLOCK_CATALOG: SiteBlockCatalogItem[] = [
  // ── Content Sections ──────────────────────────────────────────────
  {
    type: 'hero',
    category: 'content',
    label: 'Hero Banner',
    description: 'Full-width or framed hero slideshow with service times and CTAs.',
    createDefault: () => ({
      id: makeId('hero'),
      type: 'hero',
      visible: true,
      eyebrow: 'SUNDAYS AT 9:00 & 11:00 AM',
      heading: "Find What You're Looking For",
      subheading: 'A welcoming church family with inspiring worship, Biblical teaching, and something for every generation.',
      variant: 'default',
      data: {
        images: [],
        primaryCta: { label: 'Plan a Visit', href: '/visit', style: 'primary' },
        secondaryCta: { label: 'Watch Online', href: '/sermons', style: 'outline' },
      },
    }),
  },
  {
    type: 'split_feature',
    category: 'content',
    label: 'Welcome / Photo Story',
    description: 'Split text and photo collage introducing your church story.',
    createDefault: () => ({
      id: makeId('split'),
      type: 'split_feature',
      visible: true,
      eyebrow: 'Why We Exist',
      heading: "What's It Like Here?",
      subheading: '',
      variant: 'default',
      data: {
        body: 'Relax in a family-friendly, welcoming place where you can explore faith, build real friendships, and grow in Christ at your own pace.',
        images: [],
        cta: { label: 'About Our Church', href: '/about', style: 'outline' },
      },
    }),
  },
  {
    type: 'service_times_map',
    category: 'content',
    label: 'Service Times & Map',
    description: 'Displays your weekly meeting times, street address, directions, and map.',
    createDefault: () => ({
      id: makeId('visit'),
      type: 'service_times_map',
      visible: true,
      eyebrow: 'Plan a Visit',
      heading: 'Join Us This Sunday',
      subheading: 'We would love to meet you and your family this weekend.',
      variant: 'alt',
      data: {
        showMap: true,
        primaryCta: { label: 'Plan Your Visit', href: '/visit', style: 'primary' },
      },
    }),
  },
  {
    type: 'ministries_grid',
    category: 'content',
    label: 'Ministries Grid',
    description: 'Showcase kids, youth, singles, outreach, and care ministries.',
    createDefault: () => ({
      id: makeId('min'),
      type: 'ministries_grid',
      visible: true,
      eyebrow: 'New Here?',
      heading: 'Something for Everyone',
      subheading: 'Explore ministries designed for every age and stage of life.',
      variant: 'default',
      data: {
        items: [
          { id: makeId('m'), name: "Children's Ministry", ageGroup: 'Birth – 6th Grade', description: 'Safe, fun, Bible-centered classes every service.' },
          { id: makeId('m'), name: 'Youth Ministry', ageGroup: '7th – 12th Grade', description: 'Weekly gatherings, friendships, and discipleship for students.' },
        ],
      },
    }),
  },
  {
    type: 'staff_grid',
    category: 'content',
    label: 'Leadership & Staff',
    description: 'Pastor and ministry team profiles with photo or clean initials avatars.',
    createDefault: () => ({
      id: makeId('staff'),
      type: 'staff_grid',
      visible: true,
      eyebrow: 'Our Team',
      heading: 'Meet Our Leadership',
      subheading: 'Dedicated pastors and ministry leaders serving our church family.',
      variant: 'default',
      data: { items: [] },
    }),
  },
  {
    type: 'beliefs_accordion',
    category: 'content',
    label: 'Beliefs / FAQ Accordion',
    description: 'Expandable doctrinal statements or frequently asked visitor questions.',
    createDefault: () => ({
      id: makeId('beliefs'),
      type: 'beliefs_accordion',
      visible: true,
      eyebrow: 'What We Believe',
      heading: 'Rooted in Scripture',
      subheading: 'Learn more about our core biblical convictions.',
      variant: 'default',
      data: { items: [] },
    }),
  },
  {
    type: 'next_steps',
    category: 'content',
    label: 'Next Steps Pathway',
    description: 'Numbered cards guiding guests toward visiting, groups, and serving.',
    createDefault: () => ({
      id: makeId('steps'),
      type: 'next_steps',
      visible: true,
      eyebrow: 'Get Involved',
      heading: 'Find Your Next Step',
      variant: 'alt',
      data: {
        steps: [
          { id: makeId('st'), stepNumber: '01', title: 'Plan a Sunday Visit', description: 'Let us know you are coming so we can welcome you.', ctaLabel: 'Plan a Visit', ctaHref: '/visit' },
          { id: makeId('st'), stepNumber: '02', title: 'Join a Group', description: 'Connect in a Bible class or small group during the week.', ctaLabel: 'Browse Groups', ctaHref: '/groups' },
          { id: makeId('st'), stepNumber: '03', title: 'Watch Recent Messages', description: 'Catch up on Sunday sermons anytime online.', ctaLabel: 'Watch Sermons', ctaHref: '/sermons' },
        ],
      },
    }),
  },
  {
    type: 'cta_banner',
    category: 'content',
    label: 'Call to Action Banner',
    description: 'High-impact highlighted banner for special initiatives or invitations.',
    createDefault: () => ({
      id: makeId('cta'),
      type: 'cta_banner',
      visible: true,
      eyebrow: 'Take Action',
      heading: 'We Would Love to Connect',
      subheading: 'Have questions or need prayer? Reach out to our pastoral team anytime.',
      variant: 'accent',
      data: {
        primaryCta: { label: 'Contact Us', href: '/contact', style: 'primary' },
      },
    }),
  },
  {
    type: 'rich_text',
    category: 'content',
    label: 'Rich Text Section',
    description: 'Flexible formatted text block for custom announcements or pages.',
    createDefault: () => ({
      id: makeId('text'),
      type: 'rich_text',
      visible: true,
      heading: 'Custom Section',
      variant: 'default',
      data: {
        html: '<p>Click here to write your message, story, or announcement.</p>',
      },
    }),
  },

  // ── Native Barnabas Website Tool Blocks ──────────────────────────
  {
    type: 'tool_events',
    category: 'barnabas_tool',
    label: 'Live PCO Events',
    description: 'Automatically displays live upcoming events from Planning Center (cards, table, or featured).',
    createDefault: () => ({
      id: makeId('tevents'),
      type: 'tool_events',
      visible: true,
      eyebrow: 'Coming Up',
      heading: 'Upcoming Events',
      subheading: 'Stay connected with what is happening in the life of our church.',
      variant: 'default',
      data: {
        source: 'calendar', // 'calendar' | 'registrations'
        layout: 'cards',    // 'cards' | 'table' | 'featured'
        maxItems: 6,
        showLocation: true,
        showTime: true,
        ctaText: 'Details',
        viewAllHref: '/events',
      },
    }),
  },
  {
    type: 'tool_registrations',
    category: 'barnabas_tool',
    label: 'Live PCO Registrations',
    description: 'Live Planning Center event signups and registrations with direct signup links.',
    createDefault: () => ({
      id: makeId('tregs'),
      type: 'tool_registrations',
      visible: true,
      eyebrow: 'Sign Up',
      heading: 'Open Registrations',
      subheading: 'Register online for upcoming classes, camps, and special events.',
      variant: 'default',
      data: {
        maxItems: 6,
        showSearch: true,
        ctaText: 'Register Now',
      },
    }),
  },
  {
    type: 'tool_groups',
    category: 'barnabas_tool',
    label: 'Live PCO Groups Directory',
    description: 'Searchable Planning Center small groups and Bible classes directory.',
    createDefault: () => ({
      id: makeId('tgroups'),
      type: 'tool_groups',
      visible: true,
      eyebrow: 'Community',
      heading: 'Find a Group',
      subheading: 'Grow in faith and friendship through weekly Bible classes and small groups.',
      variant: 'default',
      data: {
        groupType: '',
        maxItems: 9,
        showSearch: true,
        showSchedule: true,
      },
    }),
  },
  {
    type: 'tool_sermons',
    category: 'barnabas_tool',
    label: 'YouTube Recent Sermons',
    description: 'Latest single sermon spotlight, featured grid, recent strip, or searchable sermon archive.',
    createDefault: () => ({
      id: makeId('tsermons'),
      type: 'tool_sermons',
      visible: true,
      eyebrow: 'Watch',
      heading: 'Latest Sermon',
      subheading: 'Watch our most recent Sunday message anytime.',
      variant: 'alt',
      data: {
        layout: 'latest_single', // 'latest_single' | 'featured_grid' | 'recent_strip' | 'archive'
        maxItems: 1,
        excludeShorts: true,
        playlistId: '',
        showSeriesFilter: true,
        viewAllHref: '/sermons',
      },
    }),
  },
  {
    type: 'tool_youtube_featured',
    category: 'barnabas_tool',
    label: 'YouTube Highlighted Sermon',
    description: 'Pin any specific sermon, Easter service, or welcome video with a custom spotlight note.',
    createDefault: () => ({
      id: makeId('tytfeat'),
      type: 'tool_youtube_featured',
      visible: true,
      eyebrow: 'Featured Message',
      heading: 'Watch This Message',
      subheading: 'A special message we recommend starting with this week.',
      variant: 'default',
      data: {
        videoId: '',
        layout: 'split_spotlight', // 'split_spotlight' | 'cinema_banner' | 'centered_card'
        badgeLabel: 'Highlighted Sermon',
        note: '',
        ctaLabel: '',
        ctaHref: '',
      },
    }),
  },
  {
    type: 'tool_youtube_shorts',
    category: 'barnabas_tool',
    label: 'YouTube Shorts Shelf',
    description: 'Vertical 9:16 sermon clips and short encouragements in a swipeable rail or grid.',
    createDefault: () => ({
      id: makeId('tytshorts'),
      type: 'tool_youtube_shorts',
      visible: true,
      eyebrow: 'Quick Clips',
      heading: 'Recent Shorts',
      subheading: 'Bite-sized Scripture encouragement and Sunday highlights.',
      variant: 'alt',
      data: {
        layout: 'horizontal_rail', // 'horizontal_rail' | 'portrait_grid'
        maxItems: 8,
        playlistId: '',
        viewAllHref: '',
      },
    }),
  },
  {
    type: 'tool_youtube_playlists',
    category: 'barnabas_tool',
    label: 'YouTube Playlists & Series',
    description: 'Show sermon series and playlists as cover cards, interactive tabs, stacked shelves, or a queue player.',
    createDefault: () => ({
      id: makeId('tytpl'),
      type: 'tool_youtube_playlists',
      visible: true,
      eyebrow: 'Watch by Series',
      heading: 'Sermon Series & Playlists',
      subheading: 'Explore teaching series, youth nights, and worship playlists.',
      variant: 'default',
      data: {
        displayMode: 'series_grid', // 'series_grid' | 'tabbed_browser' | 'stacked_rows' | 'single_playlist'
        playlistId: '',
        playlistIds: [],
        maxVideosPerPlaylist: 8,
        showVideoCount: true,
        showDescription: true,
      },
    }),
  },
  {
    type: 'tool_form',
    category: 'barnabas_tool',
    label: 'Barnabas Form (Plan a Visit / Contact)',
    description: 'Native form synced directly to Planning Center and Email/SMS follow-ups.',
    createDefault: () => ({
      id: makeId('tform'),
      type: 'tool_form',
      visible: true,
      eyebrow: 'Connect With Us',
      heading: 'Plan Your Visit',
      subheading: 'Fill out the quick form below and our team will be ready to welcome you.',
      variant: 'default',
      data: {
        formId: '', // Auto-bound to church's pco_forms document, or falls back to built-in contact/visit form
        formPurpose: 'visit', // 'visit' | 'contact' | 'prayer' | 'custom'
        submitLabel: 'Submit',
      },
    }),
  },
  {
    type: 'tool_giving',
    category: 'barnabas_tool',
    label: 'Online Giving Section',
    description: 'Generosity section linked to your Church Center or online giving portal.',
    createDefault: () => ({
      id: makeId('tgiving'),
      type: 'tool_giving',
      visible: true,
      eyebrow: 'Give',
      heading: 'Generosity Changes Things',
      subheading: 'Thank you for partnering with us to share the gospel and serve our community.',
      variant: 'accent',
      data: {
        ctaLabel: 'Give Online',
        givingUrl: '',
        secondaryNote: 'Safe, secure online giving. One-time or recurring gifts.',
      },
    }),
  },
  {
    type: 'tool_pledge_campaign',
    category: 'barnabas_tool',
    label: 'Live Pledge Campaign',
    description: 'Interactive capital campaign goal thermometer & online pledge card.',
    createDefault: () => ({
      id: makeId('tpledge'),
      type: 'tool_pledge_campaign',
      visible: true,
      eyebrow: 'Building Together',
      heading: 'Help Us Expand',
      subheading: 'Track our campaign progress and make a faith commitment online.',
      variant: 'default',
      data: {
        campaignId: '',
        showThermometer: true,
        showRecentPledges: false,
      },
    }),
  },
  {
    type: 'tool_newsletter',
    category: 'barnabas_tool',
    label: 'Newsletter Signup',
    description: 'Connected directly to your Barnabas Email & Newsletter subscriber list.',
    createDefault: () => ({
      id: makeId('tnews'),
      type: 'tool_newsletter',
      visible: true,
      eyebrow: 'Stay Informed',
      heading: 'Weekly Church Updates',
      subheading: 'Get Sunday reminders, upcoming events, and encouragement in your inbox.',
      variant: 'alt',
      data: {
        widgetId: '',
        buttonLabel: 'Subscribe',
      },
    }),
  },
  {
    type: 'tool_photo_gallery',
    category: 'barnabas_tool',
    label: 'Live Photo Gallery',
    description: 'Displays a public church Photo Album from your Barnabas File Manager.',
    createDefault: () => ({
      id: makeId('tgallery'),
      type: 'tool_photo_gallery',
      visible: true,
      eyebrow: 'Life Together',
      heading: 'Recent Photos',
      subheading: 'Moments from worship, fellowship, and outreach.',
      variant: 'default',
      data: {
        galleryToken: '',
        albumId: '',
        maxPhotos: 12,
      },
    }),
  },
];

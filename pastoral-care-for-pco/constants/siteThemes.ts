/**
 * 15 Distinct Architectural Church Website Template Layouts & Block Catalog.
 *
 * Every template consumes the exact same church data & live Barnabas Website Tools,
 * while genuinely reshaping 5 independent layout axes:
 *   1. Header Architecture (including transparent & frosted-pill hero overlays)
 *   2. Hero Composition (framed, split, Bento hub, editorial, full-bleed edge-to-edge)
 *   3. Card & Border Language
 *   4. Sermon & Event Section Rhythm
 *   5. Typography & Palette Personality (including mixed display/script/serif accents)
 */
import type {
  GivingSectionLayout,
  HistoryTimelineLayout,
  MinistriesListLayout,
  NextStepsLayout,
  PhotoCardsLayout,
  ServiceTimesMapLayout,
  SiteBlock,
  SiteBlockType,
  SiteBrandConfig,
  SiteColorOverrides,
  SiteThemeId,
  SocialLinksLayout,
  StaffGridLayout,
} from '../types/siteBuilder';

export interface GivingSectionLayoutOption {
  id: GivingSectionLayout;
  label: string;
  description: string;
}

export const GIVING_SECTION_LAYOUTS: GivingSectionLayoutOption[] = [
  {
    id: 'accent_banner',
    label: 'Classic Banner',
    description: 'Centered bold generosity banner',
  },
  {
    id: 'split_story',
    label: 'Split Story',
    description: 'Story & verse beside elevated give card',
  },
  {
    id: 'ways_to_give',
    label: 'Ways to Give',
    description: 'Multi-card grid for online, in-person, text & mail',
  },
  {
    id: 'dark_spotlight',
    label: 'Dark Spotlight',
    description: 'High-contrast dark band with glass action panel',
  },
  {
    id: 'editorial_scripture',
    label: 'Editorial & Verse',
    description: 'Airy hairline layout with Scripture pull-quote',
  },
  {
    id: 'bento_impact',
    label: 'Bento Hub',
    description: 'Modular give tile with impact & giving details',
  },
];

export interface ServiceTimesMapLayoutOption {
  id: ServiceTimesMapLayout;
  label: string;
  description: string;
}

export const SERVICE_TIMES_MAP_LAYOUTS: ServiceTimesMapLayoutOption[] = [
  {
    id: 'split_cards',
    label: 'Classic Split',
    description: 'Side-by-side info card and map',
  },
  {
    id: 'map_backdrop',
    label: 'Map Overlay',
    description: 'Full-width map with floating card',
  },
  {
    id: 'stacked_banner',
    label: 'Times Strip + Map',
    description: 'Horizontal time tiles above wide map',
  },
  {
    id: 'dark_spotlight',
    label: 'Dark Spotlight',
    description: 'High-contrast dark band with split map',
  },
  {
    id: 'editorial_rows',
    label: 'Editorial Rows',
    description: 'Unboxed hairline schedule & side map',
  },
  {
    id: 'bento_campus',
    label: 'Bento Campus',
    description: 'Modular times, location, kids & map tiles',
  },
];

export interface MinistriesListLayoutOption {
  id: MinistriesListLayout;
  label: string;
  description: string;
}

export const MINISTRIES_LIST_LAYOUTS: MinistriesListLayoutOption[] = [
  {
    id: 'theme_auto',
    label: 'Theme Default',
    description: 'Follows your active template style',
  },
  {
    id: 'alternating_rows',
    label: 'Alternating Rows',
    description: 'Editorial photo & full copy rows',
  },
  {
    id: 'cards_grid',
    label: 'Photo Cards',
    description: 'Balanced 2, 3, or 4-column card grid',
  },
  {
    id: 'spotlight_grid',
    label: 'Spotlight + Grid',
    description: 'Lead featured item above card grid',
  },
  {
    id: 'horizontal_cards',
    label: 'Side-by-Side',
    description: 'Compact 2-column horizontal cards',
  },
  {
    id: 'editorial_list',
    label: 'Minimal Rows',
    description: 'Clean numbered hairline directory',
  },
  {
    id: 'tabbed_showcase',
    label: 'Interactive Tabs',
    description: 'Clickable list with focused detail view',
  },
  {
    id: 'accent_cards',
    label: 'Accent Cards',
    description: 'Colored top bar, age pill & filter chips',
  },
  {
    id: 'portrait_tiles',
    label: 'Portrait Tiles',
    description: '3:4 photo overlay tiles, icons & banner',
  },
  {
    id: 'flip_carousel',
    label: 'Flip Carousel',
    description: 'Scrolling 2:3 flip-cards with arrows',
  },
];

export interface PhotoCardsLayoutOption {
  id: PhotoCardsLayout;
  label: string;
  description: string;
}

export const PHOTO_CARDS_LAYOUTS: PhotoCardsLayoutOption[] = [
  {
    id: 'bento_mosaic',
    label: 'Bento Photo Mosaic',
    description: 'Asymmetric tall + short photo & accent cards',
  },
  {
    id: 'portrait_overlay',
    label: 'Portrait Photo Tiles',
    description: '3:4 overlay cards with icon badges & banner',
  },
  {
    id: 'flip_rail',
    label: 'Flip-Tile Carousel',
    description: 'Scrolling 2:3 flip-cards with prev/next arrows',
  },
  {
    id: 'numbered_split',
    label: 'Numbered Photo Steps',
    description: '50/50 split with numbered photo thumbnails',
  },
  {
    id: 'photo_strip',
    label: 'Community Photo Strip',
    description: 'Horizontal scrolling strip of rounded photos',
  },
];

export interface NextStepsLayoutOption {
  id: NextStepsLayout;
  label: string;
  description: string;
}

export const NEXT_STEPS_LAYOUTS: NextStepsLayoutOption[] = [
  {
    id: 'cards',
    label: 'Classic Step Cards',
    description: 'Clean numbered grid or editorial rows',
  },
  {
    id: 'bento_mosaic',
    label: 'Bento Photo Mosaic',
    description: 'Asymmetric tall & short photo + highlight cards',
  },
  {
    id: 'numbered_split',
    label: 'Numbered Photo Steps',
    description: '50/50 split with large numerals & photo chips',
  },
];

export interface StaffGridLayoutOption {
  id: StaffGridLayout;
  label: string;
  description: string;
}

export const STAFF_GRID_LAYOUTS: StaffGridLayoutOption[] = [
  {
    id: 'avatar_cards',
    label: 'Classic Avatars',
    description: 'Side circular headshot with role & bio',
  },
  {
    id: 'portrait_cards',
    label: 'Portrait Cards',
    description: 'Full-width top portrait above crisp bio',
  },
  {
    id: 'pastor_spotlight',
    label: 'Lead Spotlight',
    description: 'Featured lead pastor card above team grid',
  },
  {
    id: 'centered_circles',
    label: 'Centered Headshots',
    description: 'Warm centered circular portrait cards',
  },
  {
    id: 'magazine_overlay',
    label: 'Photo Overlay',
    description: 'Full-bleed portraits with editorial overlay',
  },
  {
    id: 'editorial_rows',
    label: 'Editorial Bios',
    description: 'Wide alternating rows for full pastor bios',
  },
];

export interface HistoryTimelineLayoutOption {
  id: HistoryTimelineLayout;
  label: string;
  description: string;
}

export const HISTORY_TIMELINE_LAYOUTS: HistoryTimelineLayoutOption[] = [
  {
    id: 'center_spine',
    label: 'Classic Year Spine',
    description: 'Center line with circular year badges & date-stamped cards',
  },
  {
    id: 'alternating_editorial',
    label: 'Alternating Milestones',
    description: 'Individual alternating cards with full-bleed top photos',
  },
  {
    id: 'left_rail',
    label: 'Compact Left Rail',
    description: 'Single-column vertical timeline ideal for long stories',
  },
];

export interface SocialLinksLayoutOption {
  id: SocialLinksLayout;
  label: string;
  description: string;
}

export const SOCIAL_LINKS_LAYOUTS: SocialLinksLayoutOption[] = [
  {
    id: 'icon_cards',
    label: 'Social Cards Grid',
    description: 'Branded cards with icon, handle & follow arrow',
  },
  {
    id: 'pill_bar',
    label: 'Follow Pills Bar',
    description: 'Clean horizontal strip of icon + label pills',
  },
  {
    id: 'icon_circles',
    label: 'Minimal Icon Strip',
    description: 'Sleek circular icon buttons with hover polish',
  },
  {
    id: 'split_spotlight',
    label: 'Connect Spotlight',
    description: 'Editorial intro on left, social directory on right',
  },
  {
    id: 'brand_tiles',
    label: 'Bold Brand Tiles',
    description: 'Full-color platform tiles for high visibility',
  },
  {
    id: 'compact_banner',
    label: 'Accent Follow Banner',
    description: 'High-contrast horizontal follow-us bar',
  },
];

export type CanonicalSiteThemeId =
  | 'beacon'
  | 'cornerstone'
  | 'cathedral'
  | 'revival'
  | 'table'
  | 'editorial'
  | 'bento'
  | 'meadow'
  | 'stillwater'
  | 'monolith'
  | 'northshore'
  | 'citylight'
  | 'foothills'
  | 'parish'
  | 'commons'
  | 'meridian';

export type HeaderLayoutVariant =
  | 'solid_brand'          // Beacon: solid brand color bar, centered nav, Give + drawer
  | 'classic_center'       // Cornerstone: white bar, centered nav, gold square Give button
  | 'three_tier_split'     // Cathedral: thin times bar + pine announcement + split nav flanking centered monogram
  | 'dark_full'            // Revival: near-black bar, full uppercase nav, bold square Give (announcement below hero)
  | 'under_announcement'   // Table: clean white nav with terracotta announcement bar underneath
  | 'minimal_stark'        // Editorial: black top strip + ultra-minimal white bar (logo | 5 centered links | menu)
  | 'floating_pill'        // Bento: floating translucent pill nav over airy canvas
  | 'stacked_parchment'    // Meadow: forest top bar + warm parchment header with 2-line Church Name / City, ST logo
  | 'linen_underlined'     // Stillwater: warm linen bar, understated underlined active link, dark pill Give
  | 'swiss_flush'          // Monolith: stark black top bar + white nav with 0px flush-right accent Give block
  | 'northshore_clean'     // Northshore: off-white editorial bar, bold logo, crisp links, coral pill Give
  | 'cream_editorial'      // Citylight: warm cream bar, refined wordmark, deep navy-teal pill CTA
  | 'transparent_overlay'  // Foothills: transparent header overlaid over full-bleed hero with sharp outline CTA
  | 'parish_cream'         // Parish: warm cream header, refined 2-line serif church mark, terracotta pill Give
  | 'frosted_overlay_pill' // Commons: frosted glass pill navbar floating directly over full-bleed daylight hero
  | 'meridian_sharp';      // Meridian: crisp white bar, clean dark nav links, sharp 0px warm-gradient CTA block

export type HeroLayoutVariant =
  | 'framed'               // Beacon: rounded photo card floating inside warm canvas padding
  | 'centered_pills'       // Cornerstone: centered symmetrical full-bleed hero with dual frosted time pills
  | 'editorial_above'      // Cathedral: 1/3 times left + 2/3 serif headline right ABOVE wide photo band
  | 'dark_concert'         // Revival: full-bleed dark worship hero, left neon time badge + massive condensed type + below-hero ribbon
  | 'split_polaroid'       // Table: 50/50 split with italic serif left + 3 tilted overlapping Polaroids on color block right
  | 'floating_corner_rails'// Editorial: full-bleed moody photo with rotated side rails + floating bottom-right "Join Us" card
  | 'bento_hub'            // Bento: asymmetric Bento Box hero (photo left + 3 live tiles right: Sunday Times, Latest Sermon, Next Steps)
  | 'lower_left_bar'       // Meadow: full-bleed landscape hero, lower-left italic headline + anchored bottom location/times bar
  | 'panoramic_below_cta'  // Stillwater: edge-to-edge panoramic photo holding headline only; copy & CTA below in open linen whitespace
  | 'swiss_poster'         // Monolith: oversized Swiss all-caps poster headline on pure white above split service-times / sharp photo
  | 'editorial_card_stage' // Northshore: light editorial script eyebrow + bold sans + CTAs above rounded photo card with floating pills + 3-card quick-action strip
  | 'arched_split_bar'     // Citylight: warm cream split hero (bold sans + italic serif accent & underline | arched photo + polaroid inset) + full-width dark 3-column info bar
  | 'fullbleed_heritage'   // Foothills: edge-to-edge scenic hero under transparent nav, diamond divider, classical serif, bordered Sunday badge, sharp rectangular CTAs
  | 'fullbleed_steeple'    // Parish: edge-to-edge daylight building hero flush beneath cream header, left-aligned bold sans headline & dual pill CTAs
  | 'fullbleed_community'  // Commons: edge-to-edge congregation photo under frosted pill nav, angled welcome ribbon badge, bold centered display headline & bright pills
  | 'framed_social_rail';  // Meridian: 6%/88%/6% framed sharp hero on white with bottom-left vertical social icons rail & bottom-right vertical SCROLL arrow

export type CardLayoutVariant =
  | 'soft_card'          // Rounded white cards with soft shadows
  | 'classic_band'       // Warm cream cards paired with deep dark accent bands
  | 'hairline_editorial' // Unboxed 2-column editorial rows separated by 1px hairlines
  | 'contrast_dark'      // Alternating carbon-black & warm-cream high-contrast surfaces
  | 'color_blocks'       // Edge-to-edge color-blocked strips & warm tactile surfaces
  | 'sharp_architectural'// 0px sharp rectangular blocks on warm stone
  | 'bento_tile'         // Modular rounded bento tiles with crisp subtle borders
  | 'circular_rustic'    // Warm parchment surfaces with circular thumbnails & tabular rows
  | 'airy_unboxed'       // High-whitespace borderless editorial composition
  | 'swiss_rules'        // Pure white, 0px radius, bold 1px black structural gridlines
  | 'editorial_rounded'  // Rounded editorial white cards paired with dark slate-navy sermon bands
  | 'warm_editorial'     // Warm cream cards paired with golden-amber highlight bands & navy-teal anchors
  | 'heritage_sharp'     // Sharp-cornered stone editorial cards with classical serif accents
  | 'parish_clean'       // Visitor-first clean cream/white rounded cards with terracotta accents
  | 'community_clean';   // Bright cyan-accented modern community cards

export interface SiteThemeDefinition {
  id: CanonicalSiteThemeId;
  name: string;
  archetype: string;
  tagline: string;
  previewSwatches: [string, string, string];
  googleFontsQuery: string;
  layout: {
    headerVariant: HeaderLayoutVariant;
    heroVariant: HeroLayoutVariant;
    cardVariant: CardLayoutVariant;
    sermonVariant: 'featured_grid' | 'dark_spotlight' | 'offset_overlap' | 'right_offset';
    eventsVariant: 'cards' | 'tabular_rows' | 'sharp_list';
    announcementPosition: 'top' | 'below_nav' | 'below_hero' | 'none';
    fullBleedHero?: boolean;
    overlayHeader?: boolean;
    darkSermonBand?: boolean;
    verticalSectionRails?: boolean;
  };
  tokens: {
    bg: string;
    surface: string;
    surfaceAlt: string;
    border: string;
    text: string;
    muted: string;
    defaultPrimary: string;
    primaryFg: string;
    accent: string;
    announcementBg: string;
    announcementFg: string;
    headerBg: 'primary' | 'surface' | 'dark' | 'bg';
    headerFg: string;
    footerBg: string;
    footerFg: string;
    headingFont: string;
    bodyFont: string;
    accentFont?: string;
    headingTransform: 'uppercase' | 'none';
    headingLetterSpacing: string;
    cardRadius: string;
    buttonRadius: string;
  };
}

export const SITE_THEMES: Record<CanonicalSiteThemeId, SiteThemeDefinition> = {
  beacon: {
    id: 'beacon',
    name: 'Beacon',
    archetype: 'Modern Family Community',
    tagline: 'Solid brand header, framed rounded hero card, 2×2 photo mosaic, bold condensed headlines.',
    previewSwatches: ['#2F6FED', '#F5F3EE', '#26292E'],
    googleFontsQuery: 'family=Oswald:wght@500;600;700&family=Montserrat:wght@400;500;600;700',
    layout: {
      headerVariant: 'solid_brand',
      heroVariant: 'framed',
      cardVariant: 'soft_card',
      sermonVariant: 'featured_grid',
      eventsVariant: 'cards',
      announcementPosition: 'top',
    },
    tokens: {
      bg: '#F5F3EE',
      surface: '#FFFFFF',
      surfaceAlt: '#ECE9E1',
      border: '#E2DDD3',
      text: '#1E2226',
      muted: '#5D646E',
      defaultPrimary: '#2F6FED',
      primaryFg: '#FFFFFF',
      accent: '#9EB5E5',
      announcementBg: '#1D2939',
      announcementFg: '#F8FAFC',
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
    },
  },

  cornerstone: {
    id: 'cornerstone',
    name: 'Cornerstone',
    archetype: 'Traditional & Heritage',
    tagline: 'Symmetrical full-bleed hero with frosted time pills, classic serif, deep navy sermon band & gold CTA.',
    previewSwatches: ['#1B2432', '#C6933A', '#FAF8F3'],
    googleFontsQuery: 'family=Libre+Baskerville:ital,wght@0,400;0,700;1,400&family=Inter:wght@400;500;600;700',
    layout: {
      headerVariant: 'classic_center',
      heroVariant: 'centered_pills',
      cardVariant: 'classic_band',
      sermonVariant: 'dark_spotlight',
      eventsVariant: 'cards',
      announcementPosition: 'top',
    },
    tokens: {
      bg: '#FAF8F3',
      surface: '#FFFFFF',
      surfaceAlt: '#F1ECE1',
      border: '#E4DCCB',
      text: '#1B2432',
      muted: '#5A6270',
      defaultPrimary: '#C6933A',
      primaryFg: '#FFFFFF',
      accent: '#1B2432',
      announcementBg: '#1B2432',
      announcementFg: '#FAF8F3',
      headerBg: 'surface',
      headerFg: '#1B2432',
      footerBg: '#1B2432',
      footerFg: '#F1ECE1',
      headingFont: '"Libre Baskerville", Georgia, serif',
      bodyFont: '"Inter", ui-sans-serif, system-ui, sans-serif',
      headingTransform: 'none',
      headingLetterSpacing: '-0.01em',
      cardRadius: '14px',
      buttonRadius: '8px',
    },
  },

  cathedral: {
    id: 'cathedral',
    name: 'Cathedral',
    archetype: 'Historic & Liturgical',
    tagline: '3-tier split-nav monogram header, typographic editorial hero above the photo, unboxed hairline rows.',
    previewSwatches: ['#274939', '#EEF2EE', '#1A241F'],
    googleFontsQuery: 'family=Playfair+Display:ital,wght@0,500;0,600;0,700;1,500&family=Inter:wght@400;500;600',
    layout: {
      headerVariant: 'three_tier_split',
      heroVariant: 'editorial_above',
      cardVariant: 'hairline_editorial',
      sermonVariant: 'featured_grid',
      eventsVariant: 'tabular_rows',
      announcementPosition: 'top',
    },
    tokens: {
      bg: '#FCFBF8',
      surface: '#FFFFFF',
      surfaceAlt: '#EEF2EE',
      border: '#D7DFD8',
      text: '#1A241F',
      muted: '#57645C',
      defaultPrimary: '#274939',
      primaryFg: '#FFFFFF',
      accent: '#3F6F58',
      announcementBg: '#274939',
      announcementFg: '#F8FAF8',
      headerBg: 'surface',
      headerFg: '#1A241F',
      footerBg: '#192921',
      footerFg: '#E9EFEA',
      headingFont: '"Playfair Display", Georgia, serif',
      bodyFont: '"Inter", ui-sans-serif, system-ui, sans-serif',
      headingTransform: 'none',
      headingLetterSpacing: '-0.01em',
      cardRadius: '2px',
      buttonRadius: '2px',
    },
  },

  revival: {
    id: 'revival',
    name: 'Revival',
    archetype: 'Modern Worship & Multi-Site',
    tagline: 'Full-bleed dark worship hero, electric time badge, below-hero announcement ribbon & alternating black/cream bands.',
    previewSwatches: ['#111216', '#2563EB', '#D4FF2A'],
    googleFontsQuery: 'family=Oswald:wght@600;700&family=Plus+Jakarta+Sans:wght@400;500;600;700;800',
    layout: {
      headerVariant: 'dark_full',
      heroVariant: 'dark_concert',
      cardVariant: 'contrast_dark',
      sermonVariant: 'dark_spotlight',
      eventsVariant: 'cards',
      announcementPosition: 'below_hero',
    },
    tokens: {
      bg: '#111216',
      surface: '#1C1D22',
      surfaceAlt: '#17181E',
      border: '#2E3038',
      text: '#F8FAFC',
      muted: '#A1A6B3',
      defaultPrimary: '#2563EB',
      primaryFg: '#FFFFFF',
      accent: '#D4FF2A',
      announcementBg: '#2563EB',
      announcementFg: '#FFFFFF',
      headerBg: 'dark',
      headerFg: '#FFFFFF',
      footerBg: '#090A0D',
      footerFg: '#E5E7EB',
      headingFont: '"Oswald", ui-sans-serif, system-ui, sans-serif',
      bodyFont: '"Plus Jakarta Sans", ui-sans-serif, system-ui, sans-serif',
      headingTransform: 'uppercase',
      headingLetterSpacing: '0.02em',
      cardRadius: '14px',
      buttonRadius: '6px',
    },
  },

  table: {
    id: 'table',
    name: 'Table',
    archetype: 'Neighborhood & Hospitality',
    tagline: '50/50 split hero with tilted Polaroid photo collage, announcement below nav, edge-to-edge color blocks.',
    previewSwatches: ['#A94228', '#E8C5BA', '#F5F2EB'],
    googleFontsQuery: 'family=Fraunces:ital,wght@0,500;0,600;0,700;1,500&family=DM+Sans:wght@400;500;600;700',
    layout: {
      headerVariant: 'under_announcement',
      heroVariant: 'split_polaroid',
      cardVariant: 'color_blocks',
      sermonVariant: 'offset_overlap',
      eventsVariant: 'cards',
      announcementPosition: 'below_nav',
    },
    tokens: {
      bg: '#F5F2EB',
      surface: '#FFFFFF',
      surfaceAlt: '#EFE6DC',
      border: '#E2D4C6',
      text: '#231915',
      muted: '#66534A',
      defaultPrimary: '#A94228',
      primaryFg: '#FFFFFF',
      accent: '#E8C5BA',
      announcementBg: '#A94228',
      announcementFg: '#FFF8F5',
      headerBg: 'surface',
      headerFg: '#231915',
      footerBg: '#231915',
      footerFg: '#F5EDE6',
      headingFont: '"Fraunces", Georgia, serif',
      bodyFont: '"DM Sans", ui-sans-serif, system-ui, sans-serif',
      headingTransform: 'none',
      headingLetterSpacing: '-0.015em',
      cardRadius: '12px',
      buttonRadius: '9999px',
    },
  },

  editorial: {
    id: 'editorial',
    name: 'Editorial',
    archetype: 'Creative & Urban Minimalist',
    tagline: 'Full-bleed moody hero with vertical side labels & floating corner card, 0px sharp architectural blocks.',
    previewSwatches: ['#111111', '#EAE8E3', '#FFFFFF'],
    googleFontsQuery: 'family=Space+Grotesk:wght@500;600;700&family=Inter:wght@400;500;600',
    layout: {
      headerVariant: 'minimal_stark',
      heroVariant: 'floating_corner_rails',
      cardVariant: 'sharp_architectural',
      sermonVariant: 'featured_grid',
      eventsVariant: 'sharp_list',
      announcementPosition: 'top',
    },
    tokens: {
      bg: '#EAE8E3',
      surface: '#FFFFFF',
      surfaceAlt: '#DFDDD6',
      border: '#C9C6BE',
      text: '#111111',
      muted: '#555450',
      defaultPrimary: '#111111',
      primaryFg: '#FFFFFF',
      accent: '#4A4945',
      announcementBg: '#111111',
      announcementFg: '#F5F4F0',
      headerBg: 'surface',
      headerFg: '#111111',
      footerBg: '#111111',
      footerFg: '#EAE8E3',
      headingFont: '"Space Grotesk", ui-sans-serif, system-ui, sans-serif',
      bodyFont: '"Inter", ui-sans-serif, system-ui, sans-serif',
      headingTransform: 'none',
      headingLetterSpacing: '-0.025em',
      cardRadius: '0px',
      buttonRadius: '0px',
    },
  },

  bento: {
    id: 'bento',
    name: 'Bento',
    archetype: 'Interactive Hub & Live Tools',
    tagline: 'Floating pill navbar, asymmetric Bento hero with live Sunday times & latest sermon tile right above the fold.',
    previewSwatches: ['#4F46E5', '#F8FAFC', '#0F172A'],
    googleFontsQuery: 'family=Plus+Jakarta+Sans:wght@500;600;700;800&family=Inter:wght@400;500;600',
    layout: {
      headerVariant: 'floating_pill',
      heroVariant: 'bento_hub',
      cardVariant: 'bento_tile',
      sermonVariant: 'featured_grid',
      eventsVariant: 'cards',
      announcementPosition: 'none',
    },
    tokens: {
      bg: '#F1F5F9',
      surface: '#FFFFFF',
      surfaceAlt: '#E2E8F0',
      border: '#CBD5E1',
      text: '#0F172A',
      muted: '#475569',
      defaultPrimary: '#4F46E5',
      primaryFg: '#FFFFFF',
      accent: '#0EA5E9',
      announcementBg: '#0F172A',
      announcementFg: '#FFFFFF',
      headerBg: 'surface',
      headerFg: '#0F172A',
      footerBg: '#0F172A',
      footerFg: '#E2E8F0',
      headingFont: '"Plus Jakarta Sans", ui-sans-serif, system-ui, sans-serif',
      bodyFont: '"Inter", ui-sans-serif, system-ui, sans-serif',
      headingTransform: 'none',
      headingLetterSpacing: '-0.025em',
      cardRadius: '24px',
      buttonRadius: '14px',
    },
  },

  meadow: {
    id: 'meadow',
    name: 'Meadow',
    archetype: 'Small-Town & Multi-Generational',
    tagline: 'Warm parchment header with 2-line city/state logo, lower-left italic hero, circular thumbnails & tabular events.',
    previewSwatches: ['#A15636', '#1F2A1E', '#F7F3EC'],
    googleFontsQuery: 'family=Fraunces:ital,wght@0,500;0,600;0,700;1,500&family=DM+Sans:wght@400;500;600;700',
    layout: {
      headerVariant: 'stacked_parchment',
      heroVariant: 'lower_left_bar',
      cardVariant: 'circular_rustic',
      sermonVariant: 'dark_spotlight',
      eventsVariant: 'tabular_rows',
      announcementPosition: 'top',
    },
    tokens: {
      bg: '#F7F3EC',
      surface: '#FFFFFF',
      surfaceAlt: '#ECE5D8',
      border: '#DDD3C2',
      text: '#1F2A1E',
      muted: '#5A6156',
      defaultPrimary: '#A15636',
      primaryFg: '#FFFFFF',
      accent: '#2D5A3D',
      announcementBg: '#1F2A1E',
      announcementFg: '#F7F3EC',
      headerBg: 'bg',
      headerFg: '#1F2A1E',
      footerBg: '#1F2A1E',
      footerFg: '#EAE4D8',
      headingFont: '"Fraunces", Georgia, serif',
      bodyFont: '"DM Sans", ui-sans-serif, system-ui, sans-serif',
      headingTransform: 'none',
      headingLetterSpacing: '-0.015em',
      cardRadius: '18px',
      buttonRadius: '9999px',
    },
  },

  stillwater: {
    id: 'stillwater',
    name: 'Stillwater',
    archetype: 'Calm, Coastal & Contemplative',
    tagline: 'Panoramic tranquil photo with below-photo welcome copy & CTA, generous linen whitespace, right-offset sermon.',
    previewSwatches: ['#254457', '#F7F5F0', '#9FB4C2'],
    googleFontsQuery: 'family=Cormorant+Garamond:ital,wght@0,500;0,600;0,700;1,500&family=Inter:wght@400;500;600',
    layout: {
      headerVariant: 'linen_underlined',
      heroVariant: 'panoramic_below_cta',
      cardVariant: 'airy_unboxed',
      sermonVariant: 'right_offset',
      eventsVariant: 'tabular_rows',
      announcementPosition: 'top',
    },
    tokens: {
      bg: '#F7F5F0',
      surface: '#FFFFFF',
      surfaceAlt: '#EEEAE0',
      border: '#DFD9CC',
      text: '#1E2C36',
      muted: '#5C6B75',
      defaultPrimary: '#254457',
      primaryFg: '#FFFFFF',
      accent: '#7A9BAE',
      announcementBg: '#254457',
      announcementFg: '#F7F5F0',
      headerBg: 'bg',
      headerFg: '#1E2C36',
      footerBg: '#1B313F',
      footerFg: '#EDEBE6',
      headingFont: '"Cormorant Garamond", Georgia, serif',
      bodyFont: '"Inter", ui-sans-serif, system-ui, sans-serif',
      headingTransform: 'none',
      headingLetterSpacing: '0em',
      cardRadius: '8px',
      buttonRadius: '9999px',
    },
  },

  monolith: {
    id: 'monolith',
    name: 'Monolith',
    archetype: 'Swiss Modernist & Evening Liturgy',
    tagline: 'Oversized Swiss poster headline on pure white, flush-right royal-blue Give block, 0px radius & crisp 1px gridlines.',
    previewSwatches: ['#1E34C9', '#111111', '#FFFFFF'],
    googleFontsQuery: 'family=Space+Grotesk:wght@600;700&family=Inter:wght@400;500;600;700',
    layout: {
      headerVariant: 'swiss_flush',
      heroVariant: 'swiss_poster',
      cardVariant: 'swiss_rules',
      sermonVariant: 'featured_grid',
      eventsVariant: 'sharp_list',
      announcementPosition: 'top',
    },
    tokens: {
      bg: '#FFFFFF',
      surface: '#FFFFFF',
      surfaceAlt: '#F4F4F5',
      border: '#111111',
      text: '#111111',
      muted: '#52525B',
      defaultPrimary: '#1E34C9',
      primaryFg: '#FFFFFF',
      accent: '#111111',
      announcementBg: '#111111',
      announcementFg: '#FFFFFF',
      headerBg: 'surface',
      headerFg: '#111111',
      footerBg: '#111111',
      footerFg: '#FFFFFF',
      headingFont: '"Space Grotesk", ui-sans-serif, system-ui, sans-serif',
      bodyFont: '"Inter", ui-sans-serif, system-ui, sans-serif',
      headingTransform: 'uppercase',
      headingLetterSpacing: '-0.02em',
      cardRadius: '0px',
      buttonRadius: '0px',
    },
  },

  northshore: {
    id: 'northshore',
    name: 'Northshore',
    archetype: 'Modern Editorial & Multi-Campus',
    tagline: 'Handwritten script eyebrow, bold slate sans, rounded community photo stage with floating badges, quick-action cards & dark navy sermon band.',
    previewSwatches: ['#E85D4A', '#1B2A38', '#F7F6F2'],
    googleFontsQuery: 'family=Plus+Jakarta+Sans:wght@400;500;600;700;800&family=Caveat:wght@600;700',
    layout: {
      headerVariant: 'northshore_clean',
      heroVariant: 'editorial_card_stage',
      cardVariant: 'editorial_rounded',
      sermonVariant: 'dark_spotlight',
      eventsVariant: 'cards',
      announcementPosition: 'none',
      darkSermonBand: true,
    },
    tokens: {
      bg: '#F7F6F2',
      surface: '#FFFFFF',
      surfaceAlt: '#EFECE5',
      border: '#DFDBD2',
      text: '#1B2A38',
      muted: '#546472',
      defaultPrimary: '#E85D4A',
      primaryFg: '#FFFFFF',
      accent: '#1B2A38',
      announcementBg: '#1B2A38',
      announcementFg: '#F8FAFC',
      headerBg: 'bg',
      headerFg: '#1B2A38',
      footerBg: '#1B2A38',
      footerFg: '#F1F5F9',
      headingFont: '"Plus Jakarta Sans", ui-sans-serif, system-ui, sans-serif',
      bodyFont: '"Plus Jakarta Sans", ui-sans-serif, system-ui, sans-serif',
      accentFont: '"Caveat", cursive',
      headingTransform: 'none',
      headingLetterSpacing: '-0.025em',
      cardRadius: '20px',
      buttonRadius: '9999px',
    },
  },

  citylight: {
    id: 'citylight',
    name: 'Citylight',
    archetype: 'Warm Urban Editorial',
    tagline: 'Warm cream split hero mixing bold sans + italic serif & golden underline, arched photo + polaroid inset, anchored dark 3-column Sunday bar & amber CTAs.',
    previewSwatches: ['#172B3A', '#E2A03F', '#FAF8F3'],
    googleFontsQuery: 'family=Plus+Jakarta+Sans:wght@400;500;600;700;800&family=Instrument+Serif:ital@0;1',
    layout: {
      headerVariant: 'cream_editorial',
      heroVariant: 'arched_split_bar',
      cardVariant: 'warm_editorial',
      sermonVariant: 'featured_grid',
      eventsVariant: 'cards',
      announcementPosition: 'none',
      fullBleedHero: true,
    },
    tokens: {
      bg: '#FAF8F3',
      surface: '#FFFFFF',
      surfaceAlt: '#F2ECE0',
      border: '#E5DCCB',
      text: '#172B3A',
      muted: '#52606D',
      defaultPrimary: '#172B3A',
      primaryFg: '#FFFFFF',
      accent: '#E2A03F',
      announcementBg: '#172B3A',
      announcementFg: '#FAF8F3',
      headerBg: 'bg',
      headerFg: '#172B3A',
      footerBg: '#172B3A',
      footerFg: '#F2ECE0',
      headingFont: '"Plus Jakarta Sans", ui-sans-serif, system-ui, sans-serif',
      bodyFont: '"Plus Jakarta Sans", ui-sans-serif, system-ui, sans-serif',
      accentFont: '"Instrument Serif", Georgia, serif',
      headingTransform: 'none',
      headingLetterSpacing: '-0.02em',
      cardRadius: '18px',
      buttonRadius: '9999px',
    },
  },

  foothills: {
    id: 'foothills',
    name: 'Foothills',
    archetype: 'Heritage & Nature-Rooted Serif',
    tagline: 'Transparent header over edge-to-edge scenic hero, diamond rule divider, classical serif & italic subtitle, bordered Sunday badge & sharp terracotta CTAs.',
    previewSwatches: ['#B85D3B', '#243028', '#F6F3EC'],
    googleFontsQuery: 'family=Cormorant+Garamond:ital,wght@0,500;0,600;0,700;1,400;1,600&family=Inter:wght@400;500;600;700',
    layout: {
      headerVariant: 'transparent_overlay',
      heroVariant: 'fullbleed_heritage',
      cardVariant: 'heritage_sharp',
      sermonVariant: 'featured_grid',
      eventsVariant: 'tabular_rows',
      announcementPosition: 'none',
      fullBleedHero: true,
      overlayHeader: true,
    },
    tokens: {
      bg: '#F6F3EC',
      surface: '#FFFFFF',
      surfaceAlt: '#ECE7DC',
      border: '#DBD3C4',
      text: '#243028',
      muted: '#57645A',
      defaultPrimary: '#B85D3B',
      primaryFg: '#FFFFFF',
      accent: '#243028',
      announcementBg: '#243028',
      announcementFg: '#F6F3EC',
      headerBg: 'dark',
      headerFg: '#FFFFFF',
      footerBg: '#243028',
      footerFg: '#ECE7DC',
      headingFont: '"Cormorant Garamond", Georgia, serif',
      bodyFont: '"Inter", ui-sans-serif, system-ui, sans-serif',
      accentFont: '"Cormorant Garamond", Georgia, serif',
      headingTransform: 'none',
      headingLetterSpacing: '0em',
      cardRadius: '2px',
      buttonRadius: '2px',
    },
  },

  parish: {
    id: 'parish',
    name: 'Parish',
    archetype: 'Classic Steeple-Front Visitor Funnel',
    tagline: 'Warm cream header with refined serif church mark & terracotta Give pill, edge-to-edge daylight hero with bold left-aligned headline & deep pine footer.',
    previewSwatches: ['#C15B3E', '#1E3A2F', '#F9F6F0'],
    googleFontsQuery: 'family=Plus+Jakarta+Sans:wght@400;500;600;700;800&family=Playfair+Display:ital,wght@0,600;0,700;1,500',
    layout: {
      headerVariant: 'parish_cream',
      heroVariant: 'fullbleed_steeple',
      cardVariant: 'parish_clean',
      sermonVariant: 'featured_grid',
      eventsVariant: 'cards',
      announcementPosition: 'none',
      fullBleedHero: true,
    },
    tokens: {
      bg: '#F9F6F0',
      surface: '#FFFFFF',
      surfaceAlt: '#F0EBE1',
      border: '#E2DACB',
      text: '#1C2A24',
      muted: '#59665F',
      defaultPrimary: '#C15B3E',
      primaryFg: '#FFFFFF',
      accent: '#1E3A2F',
      announcementBg: '#1E3A2F',
      announcementFg: '#F9F6F0',
      headerBg: 'bg',
      headerFg: '#1C2A24',
      footerBg: '#1E3A2F',
      footerFg: '#F2EEE6',
      headingFont: '"Plus Jakarta Sans", ui-sans-serif, system-ui, sans-serif',
      bodyFont: '"Plus Jakarta Sans", ui-sans-serif, system-ui, sans-serif',
      accentFont: '"Playfair Display", Georgia, serif',
      headingTransform: 'none',
      headingLetterSpacing: '-0.02em',
      cardRadius: '16px',
      buttonRadius: '9999px',
    },
  },

  commons: {
    id: 'commons',
    name: 'Commons',
    archetype: 'Community Portal & Worship Hub',
    tagline: 'Frosted-glass pill navbar floating over a full-bleed daylight arrival hero, angled welcome ribbon badge, cyan-teal accents & inviting action cards.',
    previewSwatches: ['#189AA7', '#1C242B', '#F8FAFB'],
    googleFontsQuery: 'family=Plus+Jakarta+Sans:wght@500;600;700;800&family=Inter:wght@400;500;600;700',
    layout: {
      headerVariant: 'frosted_overlay_pill',
      heroVariant: 'fullbleed_community',
      cardVariant: 'community_clean',
      sermonVariant: 'featured_grid',
      eventsVariant: 'cards',
      announcementPosition: 'none',
      fullBleedHero: true,
      overlayHeader: true,
    },
    tokens: {
      bg: '#F8FAFB',
      surface: '#FFFFFF',
      surfaceAlt: '#EDF3F5',
      border: '#DCE6E9',
      text: '#1C242B',
      muted: '#52626E',
      defaultPrimary: '#189AA7',
      primaryFg: '#FFFFFF',
      accent: '#2563EB',
      announcementBg: '#1C242B',
      announcementFg: '#FFFFFF',
      headerBg: 'surface',
      headerFg: '#1C242B',
      footerBg: '#1C242B',
      footerFg: '#E6EEF1',
      headingFont: '"Plus Jakarta Sans", ui-sans-serif, system-ui, sans-serif',
      bodyFont: '"Inter", ui-sans-serif, system-ui, sans-serif',
      headingTransform: 'none',
      headingLetterSpacing: '-0.025em',
      cardRadius: '18px',
      buttonRadius: '9999px',
    },
  },

  meridian: {
    id: 'meridian',
    name: 'Meridian',
    archetype: 'Framed Rail & Vertical Editorial',
    tagline: 'Framed 88% sharp hero flanked by a vertical social icon rail and animated SCROLL cue, bold condensed display type, dual-tone gradient CTAs & vertical side section labels on every band.',
    previewSwatches: ['#F15827', '#41ACAF', '#383838'],
    googleFontsQuery: 'family=Barlow+Condensed:wght@600;700;800&family=Plus+Jakarta+Sans:wght@400;500;600;700',
    layout: {
      headerVariant: 'meridian_sharp',
      heroVariant: 'framed_social_rail',
      cardVariant: 'sharp_architectural',
      sermonVariant: 'dark_spotlight',
      eventsVariant: 'cards',
      announcementPosition: 'none',
      fullBleedHero: true,
      darkSermonBand: true,
      verticalSectionRails: true,
    },
    tokens: {
      bg: '#FFFFFF',
      surface: '#FFFFFF',
      surfaceAlt: '#F4F6F5',
      border: '#E4E7E5',
      text: '#383838',
      muted: '#6E716E',
      defaultPrimary: '#F15827',
      primaryFg: '#FFFFFF',
      accent: '#41ACAF',
      announcementBg: '#383838',
      announcementFg: '#FFFFFF',
      headerBg: 'surface',
      headerFg: '#383838',
      footerBg: '#26282A',
      footerFg: '#F5F6F5',
      headingFont: '"Barlow Condensed", ui-sans-serif, system-ui, sans-serif',
      bodyFont: '"Plus Jakarta Sans", ui-sans-serif, system-ui, sans-serif',
      accentFont: '"Barlow Condensed", ui-sans-serif, system-ui, sans-serif',
      headingTransform: 'uppercase',
      headingLetterSpacing: '0.02em',
      cardRadius: '0px',
      buttonRadius: '0px',
    },
  },
};

const LEGACY_THEME_ALIASES: Record<string, CanonicalSiteThemeId> = {
  sanctuary: 'cathedral',
  harbor: 'stillwater',
  evergreen: 'meadow',
  midnight: 'revival',
};

export function resolveSiteThemeId(themeId?: string): CanonicalSiteThemeId {
  if (!themeId) return 'beacon';
  if (themeId in SITE_THEMES) return themeId as CanonicalSiteThemeId;
  if (themeId in LEGACY_THEME_ALIASES) return LEGACY_THEME_ALIASES[themeId];
  return 'beacon';
}

export function getSiteTheme(themeId?: string): SiteThemeDefinition {
  return SITE_THEMES[resolveSiteThemeId(themeId)];
}

export const SITE_THEME_LIST: SiteThemeDefinition[] = Object.values(SITE_THEMES);

export function getThemeGoogleFontsUrl(themeId?: SiteThemeId | string): string {
  const theme = getSiteTheme(themeId);
  return `https://fonts.googleapis.com/css2?${theme.googleFontsQuery}&display=swap`;
}

export interface SiteColorPreset {
  id: string;
  name: string;
  swatches: [string, string, string];
  colors: Required<Pick<SiteColorOverrides, 'primary' | 'accent' | 'background' | 'surface' | 'footerBg'>>;
}

export const SITE_COLOR_PRESETS: SiteColorPreset[] = [
  {
    id: 'navy_gold',
    name: 'Navy & Gold',
    swatches: ['#1B365D', '#C6933A', '#FAF8F3'],
    colors: {
      primary: '#1B365D',
      accent: '#C6933A',
      background: '#FAF8F3',
      surface: '#FFFFFF',
      footerBg: '#14233B',
    },
  },
  {
    id: 'forest_terracotta',
    name: 'Forest & Terracotta',
    swatches: ['#B85D3B', '#2F5D46', '#F6F3EC'],
    colors: {
      primary: '#B85D3B',
      accent: '#2F5D46',
      background: '#F6F3EC',
      surface: '#FFFFFF',
      footerBg: '#1E3228',
    },
  },
  {
    id: 'slate_coral',
    name: 'Slate & Coral',
    swatches: ['#E85D4A', '#1B2A38', '#F7F6F2'],
    colors: {
      primary: '#E85D4A',
      accent: '#1B2A38',
      background: '#F7F6F2',
      surface: '#FFFFFF',
      footerBg: '#1B2A38',
    },
  },
  {
    id: 'royal_clean',
    name: 'Royal Blue',
    swatches: ['#2563EB', '#0EA5E9', '#F8FAFC'],
    colors: {
      primary: '#2563EB',
      accent: '#0EA5E9',
      background: '#F8FAFC',
      surface: '#FFFFFF',
      footerBg: '#0F172A',
    },
  },
  {
    id: 'navy_amber',
    name: 'Navy & Amber',
    swatches: ['#172B3A', '#E2A03F', '#FAF8F3'],
    colors: {
      primary: '#172B3A',
      accent: '#E2A03F',
      background: '#FAF8F3',
      surface: '#FFFFFF',
      footerBg: '#172B3A',
    },
  },
  {
    id: 'coastal_teal',
    name: 'Coastal Teal',
    swatches: ['#189AA7', '#2563EB', '#F8FAFB'],
    colors: {
      primary: '#189AA7',
      accent: '#2563EB',
      background: '#F8FAFB',
      surface: '#FFFFFF',
      footerBg: '#1C242B',
    },
  },
  {
    id: 'burgundy_cream',
    name: 'Burgundy & Cream',
    swatches: ['#8B2635', '#C99A49', '#FAF6F2'],
    colors: {
      primary: '#8B2635',
      accent: '#C99A49',
      background: '#FAF6F2',
      surface: '#FFFFFF',
      footerBg: '#2C181C',
    },
  },
  {
    id: 'midnight_dark',
    name: 'Midnight Dark',
    swatches: ['#3B82F6', '#D4FF2A', '#111216'],
    colors: {
      primary: '#3B82F6',
      accent: '#D4FF2A',
      background: '#111216',
      surface: '#1C1D22',
      footerBg: '#090A0D',
    },
  },
  {
    id: 'berry_teal',
    name: 'Berry & Teal',
    swatches: ['#BA3376', '#1F75A6', '#242862'],
    colors: {
      primary: '#BA3376',
      accent: '#1F75A6',
      background: '#F8F9FB',
      surface: '#FFFFFF',
      footerBg: '#242862',
    },
  },
  {
    id: 'teal_berry',
    name: 'Teal & Berry',
    swatches: ['#1F75A6', '#BA3376', '#1F2D4A'],
    colors: {
      primary: '#1F75A6',
      accent: '#BA3376',
      background: '#F6FAFC',
      surface: '#FFFFFF',
      footerBg: '#1F2D4A',
    },
  },
  {
    id: 'indigo_berry',
    name: 'Indigo & Berry',
    swatches: ['#353990', '#BA3376', '#3B8EA5'],
    colors: {
      primary: '#353990',
      accent: '#BA3376',
      background: '#F7F8FC',
      surface: '#FFFFFF',
      footerBg: '#20235A',
    },
  },
  {
    id: 'indigo_aurora',
    name: 'Indigo Aurora',
    swatches: ['#C43B82', '#3AA0BC', '#181A3A'],
    colors: {
      primary: '#C43B82',
      accent: '#3AA0BC',
      background: '#181A3A',
      surface: '#232550',
      footerBg: '#10112A',
    },
  },
];

function normalizeHex(raw?: string): string | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (/^#[0-9a-fA-F]{6}$/.test(trimmed)) return trimmed.toUpperCase();
  if (/^#[0-9a-fA-F]{3}$/.test(trimmed)) {
    const [, r, g, b] = trimmed;
    return `#${r}${r}${g}${g}${b}${b}`.toUpperCase();
  }
  return null;
}

function hexToRgb(hex: string): [number, number, number] {
  const clean = hex.replace('#', '');
  return [
    parseInt(clean.slice(0, 2), 16),
    parseInt(clean.slice(2, 4), 16),
    parseInt(clean.slice(4, 6), 16),
  ];
}

function relativeLuminance(hex: string): number {
  const [r, g, b] = hexToRgb(hex).map(v => {
    const s = v / 255;
    return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrastRatio(hexA: string, hexB: string): number {
  const lumA = relativeLuminance(hexA);
  const lumB = relativeLuminance(hexB);
  const lighter = Math.max(lumA, lumB);
  const darker = Math.min(lumA, lumB);
  return (lighter + 0.05) / (darker + 0.05);
}

function contrastTextColor(bgHex: string, darkColor = '#111827', lightColor = '#FFFFFF'): string {
  return contrastRatio(bgHex, lightColor) >= contrastRatio(bgHex, darkColor) ? lightColor : darkColor;
}

function mixHex(hexA: string, hexB: string, weightB: number): string {
  const [r1, g1, b1] = hexToRgb(hexA);
  const [r2, g2, b2] = hexToRgb(hexB);
  const w = Math.max(0, Math.min(1, weightB));
  const toHex = (n: number) => Math.round(n).toString(16).padStart(2, '0').toUpperCase();
  return `#${toHex(r1 + (r2 - r1) * w)}${toHex(g1 + (g2 - g1) * w)}${toHex(b1 + (b2 - b1) * w)}`;
}

export interface ResolvedSiteColors {
  bg: string;
  surface: string;
  surfaceAlt: string;
  border: string;
  text: string;
  muted: string;
  primary: string;
  primaryFg: string;
  accent: string;
  accentFg: string;
  announcementBg: string;
  announcementFg: string;
  headerBg: string;
  headerFg: string;
  footerBg: string;
  footerFg: string;
}

export function hasCustomSiteColors(brand?: Partial<SiteBrandConfig>): boolean {
  const ov = brand?.colorOverrides;
  if (!ov) return false;
  return Boolean(
    normalizeHex(ov.primary) ||
      normalizeHex(ov.accent) ||
      normalizeHex(ov.background) ||
      normalizeHex(ov.surface) ||
      normalizeHex(ov.footerBg) ||
      normalizeHex(ov.text)
  );
}

export function resolveSiteThemeColors(
  themeId?: SiteThemeId | string,
  brand?: Partial<SiteBrandConfig>
): ResolvedSiteColors {
  const theme = getSiteTheme(themeId);
  const ov = brand?.colorOverrides;

  const ovPrimary = normalizeHex(ov?.primary);
  const ovAccent = normalizeHex(ov?.accent);
  const ovBg = normalizeHex(ov?.background);
  const ovSurface = normalizeHex(ov?.surface);
  const ovFooterBg = normalizeHex(ov?.footerBg);
  const ovText = normalizeHex(ov?.text);

  const primary =
    ovPrimary ||
    (theme.id === 'beacon' ? normalizeHex(brand?.primaryColor) : null) ||
    theme.tokens.defaultPrimary;
  const primaryFg =
    ovPrimary || (theme.id === 'beacon' && normalizeHex(brand?.primaryColor))
      ? contrastTextColor(primary)
      : theme.tokens.primaryFg;

  const accent = ovAccent || theme.tokens.accent;
  const accentFg = contrastTextColor(accent, '#172B3A', '#FFFFFF');

  const bg = ovBg || theme.tokens.bg;
  const bgIsDark = relativeLuminance(bg) < 0.22;

  const surface =
    ovSurface ||
    (ovBg ? (bgIsDark ? mixHex(bg, '#FFFFFF', 0.07) : '#FFFFFF') : theme.tokens.surface);
  const surfaceAlt = ovBg
    ? bgIsDark
      ? mixHex(bg, '#FFFFFF', 0.045)
      : mixHex(bg, '#000000', 0.045)
    : theme.tokens.surfaceAlt;

  const text =
    ovText || (ovBg ? (bgIsDark ? '#F8FAFC' : '#18212B') : theme.tokens.text);
  const muted = ovText || ovBg ? mixHex(text, bg, 0.36) : theme.tokens.muted;
  const border =
    ovBg || ovSurface || ovText
      ? mixHex(text, bg, bgIsDark ? 0.8 : 0.86)
      : theme.tokens.border;

  const footerBg = ovFooterBg || theme.tokens.footerBg;
  const footerFg = ovFooterBg
    ? contrastTextColor(footerBg, '#111827', '#F8FAFC')
    : theme.tokens.footerFg;

  let announcementBg = theme.tokens.announcementBg;
  if (ovFooterBg && theme.tokens.announcementBg.toUpperCase() === theme.tokens.footerBg.toUpperCase()) {
    announcementBg = footerBg;
  } else if (
    ovPrimary &&
    theme.tokens.announcementBg.toUpperCase() === theme.tokens.defaultPrimary.toUpperCase()
  ) {
    announcementBg = primary;
  }
  const announcementFg =
    announcementBg.toUpperCase() !== theme.tokens.announcementBg.toUpperCase()
      ? contrastTextColor(announcementBg)
      : theme.tokens.announcementFg;

  const headerBg =
    theme.tokens.headerBg === 'primary'
      ? primary
      : theme.tokens.headerBg === 'dark'
      ? footerBg
      : theme.tokens.headerBg === 'bg'
      ? bg
      : surface;

  const headerChanged =
    (theme.tokens.headerBg === 'primary' && primary !== theme.tokens.defaultPrimary) ||
    (theme.tokens.headerBg === 'dark' && Boolean(ovFooterBg)) ||
    (theme.tokens.headerBg === 'bg' && Boolean(ovBg)) ||
    (theme.tokens.headerBg === 'surface' && Boolean(ovSurface || ovBg));
  const headerFg = headerChanged
    ? contrastTextColor(headerBg, '#111827', '#FFFFFF')
    : theme.tokens.headerFg;

  return {
    bg,
    surface,
    surfaceAlt,
    border,
    text,
    muted,
    primary,
    primaryFg,
    accent,
    accentFg,
    announcementBg,
    announcementFg,
    headerBg,
    headerFg,
    footerBg,
    footerFg,
  };
}

export function getSiteThemeCssVars(
  themeId?: SiteThemeId | string,
  brand?: Partial<SiteBrandConfig>
): Record<string, string> {
  const theme = getSiteTheme(themeId);
  const colors = resolveSiteThemeColors(themeId, brand);

  const radiusOverride =
    theme.tokens.cardRadius === '0px'
      ? { card: '0px', btn: '0px' }
      : brand?.borderRadius === 'sharp'
      ? { card: '4px', btn: '4px' }
      : brand?.borderRadius === 'pill'
      ? { card: '24px', btn: '9999px' }
      : null;

  return {
    '--site-bg': colors.bg,
    '--site-surface': colors.surface,
    '--site-surface-alt': colors.surfaceAlt,
    '--site-border': colors.border,
    '--site-text': colors.text,
    '--site-muted': colors.muted,
    '--site-primary': colors.primary,
    '--site-primary-fg': colors.primaryFg,
    '--site-accent': colors.accent,
    '--site-accent-fg': colors.accentFg,
    '--site-ann-bg': colors.announcementBg,
    '--site-ann-fg': colors.announcementFg,
    '--site-header-bg': colors.headerBg,
    '--site-header-fg': colors.headerFg,
    '--site-footer-bg': colors.footerBg,
    '--site-footer-fg': colors.footerFg,
    '--site-font-heading': brand?.headingFont || theme.tokens.headingFont,
    '--site-font-body': brand?.bodyFont || theme.tokens.bodyFont,
    '--site-font-accent': theme.tokens.accentFont || brand?.headingFont || theme.tokens.headingFont,
    '--site-heading-transform': theme.tokens.headingTransform,
    '--site-heading-tracking': theme.tokens.headingLetterSpacing,
    '--site-radius-card': radiusOverride ? radiusOverride.card : theme.tokens.cardRadius,
    '--site-radius-btn': radiusOverride ? radiusOverride.btn : theme.tokens.buttonRadius,
  };
}

export type BarnabasToolGroupId =
  | 'events_groups'
  | 'media_sermons'
  | 'sunday_care'
  | 'forms_connect'
  | 'giving'
  | 'photos_embeds';

export interface BarnabasToolGroupDefinition {
  id: BarnabasToolGroupId;
  label: string;
  description: string;
}

export const BARNABAS_TOOL_GROUPS: BarnabasToolGroupDefinition[] = [
  {
    id: 'events_groups',
    label: 'Events & Groups',
    description: 'Live Planning Center calendars, registrations & small groups',
  },
  {
    id: 'media_sermons',
    label: 'Sermons & Media',
    description: 'Livestream countdown, YouTube sermons, Shorts, playlists & podcast',
  },
  {
    id: 'sunday_care',
    label: 'Sunday, Prayer & Care',
    description: 'Digital bulletin, sermon notes, prayer wall, polls & assessments',
  },
  {
    id: 'forms_connect',
    label: 'Forms & Newsletter',
    description: 'Connect cards, forms directory hub & email signups',
  },
  {
    id: 'giving',
    label: 'Giving & Campaigns',
    description: 'Online giving & interactive pledge campaign trackers',
  },
  {
    id: 'photos_embeds',
    label: 'Photos & Custom Code',
    description: 'Photo galleries, guest photo uploader & custom HTML embeds',
  },
];

export interface SiteBlockCatalogItem {
  type: SiteBlockType;
  category: 'content' | 'barnabas_tool';
  toolGroup?: BarnabasToolGroupId;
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
    description: 'Layout-adaptive photo or video hero section (framed, split, Bento hub, editorial, Swiss poster, etc.).',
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
    label: 'Welcome / Photo & Video Story',
    description: 'Split text with photo collage or welcome video introducing your church story.',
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
        layout: 'split_cards',
        showMap: true,
        mapHeight: 'standard',
        showExpectNote: true,
        primaryCta: { label: 'Plan Your Visit', href: '/visit', style: 'primary' },
        directionsLabel: 'Get Directions',
      },
    }),
  },
  {
    type: 'ministries_grid',
    category: 'content',
    label: 'Ministries & Item Showcase',
    description: 'Display ministries, outreach programs, or any list of items as Alternating Rows, Photo Cards, Spotlight + Grid, Side-by-Side Cards, Minimal Rows, or Interactive Tabs.',
    createDefault: () => ({
      id: makeId('min'),
      type: 'ministries_grid',
      visible: true,
      eyebrow: 'New Here?',
      heading: 'Something for Everyone',
      subheading: 'Explore ministries designed for every age and stage of life.',
      variant: 'default',
      data: {
        layout: 'theme_auto',
        columns: 'auto',
        showImages: true,
        imageRatio: '4:3',
        alternateSides: true,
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
    type: 'history_timeline',
    category: 'content',
    label: 'History Timeline',
    description: 'Milestone timeline with circular year badges, date stamps, photos, and YouTube stories.',
    createDefault: () => ({
      id: makeId('timeline'),
      type: 'history_timeline',
      visible: true,
      eyebrow: 'Our History',
      heading: 'God’s Faithfulness Through the Years',
      subheading: 'Key milestones from our founding to today.',
      variant: 'alt',
      data: {
        layout: 'center_spine',
        sortOrder: 'manual',
        showMedia: true,
        showYearNav: false,
        alternateSingleYears: true,
        items: [
          {
            id: makeId('tl'),
            year: '1986',
            day: '01',
            month: 'JUN',
            title: 'Our Church Is Founded',
            description:
              'Twelve founding families gathered in a local school auditorium with a shared vision to preach the gospel and love our community.',
          },
          {
            id: makeId('tl'),
            year: '1989',
            day: '07',
            month: 'MAY',
            title: 'Weekly Outreach Ministry Launched',
            description:
              'Our church launched its first weekly community outreach and radio broadcast, sharing biblical hope across the city every Sunday morning.',
          },
          {
            id: makeId('tl'),
            year: '1989',
            day: '04',
            month: 'SEP',
            title: 'Next-Generation Ministry Begins',
            subtitle: 'Investing in Families & Students',
            description:
              'Opening dedicated classes for children and teens marked the beginning of decades of discipleship and Christian education for young families.',
          },
          {
            id: makeId('tl'),
            year: '2018',
            day: '14',
            month: 'OCT',
            title: 'New Worship Center Dedicated',
            description:
              'After years of prayer and sacrificial generosity, our church family celebrated the dedication of our expanded sanctuary and fellowship hall.',
          },
        ],
      },
    }),
  },
  {
    type: 'social_links',
    category: 'content',
    label: 'Social Media & Follow Us',
    description: 'Connect visitors to your Facebook, Instagram, YouTube, podcast, and church channels in 6 layouts.',
    createDefault: () => ({
      id: makeId('social'),
      type: 'social_links',
      visible: true,
      eyebrow: 'Stay Connected',
      heading: 'Follow Us Online',
      subheading: 'Watch sermons, see Sunday moments, and stay up to date all week long.',
      variant: 'alt',
      data: {
        layout: 'icon_cards',
        useChurchInfo: true,
        columns: 'auto',
        align: 'center',
        size: 'md',
        useBrandColors: true,
        showLabels: true,
        showHandles: true,
        hiddenPlatforms: [],
        customItems: [],
      },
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
    description: 'Numbered cards, Bento photo mosaic, or First Sunday photo steps.',
    createDefault: () => ({
      id: makeId('steps'),
      type: 'next_steps',
      visible: true,
      eyebrow: 'Get Involved',
      heading: 'Find Your Next Step',
      variant: 'alt',
      data: {
        layout: 'cards',
        steps: [
          { id: makeId('st'), stepNumber: '01', title: 'Plan a Sunday Visit', description: 'Let us know you are coming so we can welcome you.', ctaLabel: 'Plan a Visit', ctaHref: '/visit' },
          { id: makeId('st'), stepNumber: '02', title: 'Join a Group', description: 'Connect in a Bible class or small group during the week.', ctaLabel: 'Browse Groups', ctaHref: '/groups' },
          { id: makeId('st'), stepNumber: '03', title: 'Watch Recent Messages', description: 'Catch up on Sunday sermons anytime online.', ctaLabel: 'Watch Sermons', ctaHref: '/sermons' },
        ],
      },
    }),
  },
  {
    type: 'photo_cards',
    category: 'content',
    label: 'Image Cards & Bento',
    description: 'Bento photo mosaic, 3:4 portrait overlay tiles, 2:3 flip-card carousel, numbered photo steps, or scrolling photo strip.',
    createDefault: () => ({
      id: makeId('cards'),
      type: 'photo_cards',
      visible: true,
      eyebrow: 'Explore',
      heading: 'Not Sure Where to Start? Take Your Next Step.',
      subheading: 'Discover community, purpose, and ways to get connected at your own pace.',
      variant: 'alt',
      data: {
        layout: 'bento_mosaic',
        columns: '3',
        items: [
          {
            id: makeId('pc'),
            title: 'Get Baptized',
            subtitle: 'Take your next step of faith.',
            description: 'Publicly declare your faith in Jesus surrounded by your church family.',
            ctaLabel: 'I’m Ready',
            ctaHref: '/visit',
            cardStyle: 'tall_photo',
            icon: 'sparkles',
            accentColor: '#38BDF8',
          },
          {
            id: makeId('pc'),
            title: 'I’m New',
            subtitle: 'First time? Start here.',
            description: 'Plan your visit, meet our team, and see what to expect this Sunday.',
            ctaLabel: 'Plan Your Visit',
            ctaHref: '/visit',
            cardStyle: 'tinted_card',
            icon: 'compass',
            accentColor: '#DC2626',
          },
          {
            id: makeId('pc'),
            title: 'Get in a Group',
            subtitle: 'Find real community.',
            description: 'Life happens best in circles. Browse small groups meeting this week.',
            ctaLabel: 'Find a Group',
            ctaHref: '/groups',
            cardStyle: 'short_photo',
            icon: 'users',
            accentColor: '#0D9488',
          },
          {
            id: makeId('pc'),
            title: 'Serve on a Team',
            subtitle: 'Use your gifts to make a difference.',
            description: 'Join hospitality, kids, worship, or outreach teams serving every weekend.',
            ctaLabel: 'Join a Team',
            ctaHref: '/ministries',
            cardStyle: 'clean_card',
            icon: 'heart',
            accentColor: '#F97316',
          },
          {
            id: makeId('pc'),
            title: 'Growth Track',
            subtitle: 'Discover your purpose.',
            description: 'A welcoming class designed to help you grow in faith and find your calling.',
            ctaLabel: 'Start the Track',
            ctaHref: '/about',
            cardStyle: 'tall_photo',
            icon: 'zap',
            accentColor: '#4F46E5',
          },
          {
            id: makeId('pc'),
            title: 'Give Generously',
            subtitle: 'Be part of what God is doing.',
            description: 'Support local ministry, outreach, and global missions safely online.',
            ctaLabel: 'Give Online',
            ctaHref: '/give',
            cardStyle: 'clean_card',
            icon: 'star',
            accentColor: '#CA8A04',
          },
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
    type: 'button_links',
    category: 'content',
    label: 'Buttons & Custom Text',
    description: 'Mobile-friendly action buttons and/or custom text — ideal for mobile sites, QR link hubs, or quick actions.',
    createDefault: () => ({
      id: makeId('btns'),
      type: 'button_links',
      visible: true,
      eyebrow: '',
      heading: 'Quick Links',
      subheading: '',
      variant: 'default',
      data: {
        body: '',
        textPosition: 'above',
        layout: 'stack',
        buttonSize: 'comfortable',
        align: 'center',
        containerWidth: 'mobile',
        padding: 'compact',
        showArrows: true,
        buttons: [
          {
            id: makeId('btn'),
            label: 'Plan a Visit',
            subtitle: 'Service times & directions',
            href: '/visit',
            icon: '👋',
            style: 'primary',
            openInNewTab: false,
          },
          {
            id: makeId('btn'),
            label: 'Upcoming Events',
            subtitle: 'See what is happening this week',
            href: '/events',
            icon: '📅',
            style: 'card',
            openInNewTab: false,
          },
          {
            id: makeId('btn'),
            label: 'Watch Sermons',
            subtitle: 'Latest Sunday messages',
            href: '/sermons',
            icon: '🎥',
            style: 'card',
            openInNewTab: false,
          },
        ],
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
    toolGroup: 'events_groups',
    label: 'Live PCO Events & Calendar',
    description: 'Live Planning Center events in Tiles, Poster, Detailed List, Customizable Table, or Month Calendar views.',
    createDefault: () => ({
      id: makeId('tevents'),
      type: 'tool_events',
      visible: true,
      eyebrow: 'Coming Up',
      heading: 'Upcoming Events',
      subheading: 'Stay connected with what is happening in the life of our church.',
      variant: 'default',
      data: {
        source: 'calendar',
        layout: 'cards', // 'cards' | 'poster' | 'list' | 'table' | 'month'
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
        weeklyRhythmText: 'Sundays: 9:00 AM & 11:00 AM | Wednesdays: 6:00 PM',
        planVisitUrl: '/visit',
        tagFilter: '',
        posterCtaText: 'Register',
        posterCtaAccent: false,
        tableStyle: 'clean', // 'clean' | 'striped' | 'bordered' | 'card'
        tableHeaderStyle: 'accent', // 'accent' | 'tinted' | 'minimal' | 'hidden'
        tableDensity: 'comfortable', // 'compact' | 'comfortable' | 'spacious'
        tableDateFormat: 'badge', // 'badge' | 'short' | 'numeric'
        ctaText: 'Details',
        viewAllHref: '/events',
      },
    }),
  },
  {
    type: 'tool_featured_event',
    category: 'barnabas_tool',
    toolGroup: 'events_groups',
    label: 'Featured Single Event',
    description: 'Spotlight one marquee church event in Hero, Card, or Compact style with live countdown and CTA.',
    createDefault: () => ({
      id: makeId('tfeatev'),
      type: 'tool_featured_event',
      visible: true,
      eyebrow: 'Featured Event',
      heading: 'Join Us for Something Special',
      subheading: 'Reserve your spot and invite a friend.',
      variant: 'alt',
      data: {
        source: 'auto', // 'auto' | 'calendar' | 'registrations'
        eventId: '',
        eventStyle: 'card', // 'hero' | 'card' | 'compact'
        imageRatio: '16:9',
        showCountdown: true,
        showLocation: true,
        ctaText: 'Register Now',
      },
    }),
  },
  {
    type: 'tool_registrations',
    category: 'barnabas_tool',
    toolGroup: 'events_groups',
    label: 'Live PCO Registrations',
    description: 'Live Planning Center signups in Tiles, Detailed List, or Simplified List views with date & tag filters.',
    createDefault: () => ({
      id: makeId('tregs'),
      type: 'tool_registrations',
      visible: true,
      eyebrow: 'Sign Up',
      heading: 'Open Registrations',
      subheading: 'Register online for upcoming classes, camps, and special events.',
      variant: 'default',
      data: {
        layout: 'cards', // 'cards' | 'list' | 'simplified_list'
        gridCols: '3',
        imageRatio: '16:9',
        dateFilter: 'future', // 'future' | 'month' | 'all'
        includeArchived: false,
        tagFilter: '',
        maxItems: 6,
        showSearch: true,
        ctaText: 'Register Now',
      },
    }),
  },
  {
    type: 'tool_groups',
    category: 'barnabas_tool',
    toolGroup: 'events_groups',
    label: 'Live PCO Groups Directory',
    description: 'Planning Center small groups & Bible classes in Grid or List view with group photos, tags, and filters.',
    createDefault: () => ({
      id: makeId('tgroups'),
      type: 'tool_groups',
      visible: true,
      eyebrow: 'Community',
      heading: 'Find a Group',
      subheading: 'Grow in faith and friendship through weekly Bible classes and small groups.',
      variant: 'default',
      data: {
        layout: 'grid', // 'grid' | 'list'
        gridCols: '3',
        imageRatio: '16:9',
        groupType: '',
        maxItems: 12,
        showTags: true,
        showSearch: true,
        showSchedule: true,
      },
    }),
  },
  {
    type: 'tool_youtube_live',
    category: 'barnabas_tool',
    toolGroup: 'media_sermons',
    label: 'YouTube Live Player',
    description: 'Automatically embeds whatever video is currently live on your YouTube channel—and hides itself when offline.',
    createDefault: () => ({
      id: makeId('tytlive'),
      type: 'tool_youtube_live',
      visible: true,
      eyebrow: 'Watch Live',
      heading: 'Live Worship Service',
      subheading: 'Join us live directly from our YouTube channel.',
      variant: 'default',
      data: {
        channelUrl: '',
        layout: 'cinema_player', // 'cinema_player' | 'player_with_chat' | 'split_live'
        offlineBehavior: 'hide', // 'hide' | 'latest_sermon' | 'countdown' | 'offline_message'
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
    }),
  },
  {
    type: 'tool_livestream_banner',
    category: 'barnabas_tool',
    toolGroup: 'media_sermons',
    label: 'Livestream & Service Countdown',
    description: 'Counts down to your next weekly service and flips to a pulsing LIVE NOW banner when streaming.',
    createDefault: () => ({
      id: makeId('tlive'),
      type: 'tool_livestream_banner',
      visible: true,
      eyebrow: 'Worship Online',
      heading: 'Join Us Live This Sunday',
      subheading: 'Can’t make it in person? Watch our live service stream from anywhere.',
      variant: 'accent',
      data: {
        streamUrl: '',
        liveLabel: 'Watch Live Now',
        offlineLabel: 'Watch Recent Sermons',
        offlineHref: '/sermons',
        forceLive: false,
        showCountdown: true,
      },
    }),
  },
  {
    type: 'tool_sermons',
    category: 'barnabas_tool',
    toolGroup: 'media_sermons',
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
    toolGroup: 'media_sermons',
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
    toolGroup: 'media_sermons',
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
    toolGroup: 'media_sermons',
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
    type: 'tool_podcast',
    category: 'barnabas_tool',
    toolGroup: 'media_sermons',
    label: 'Sermon Podcast Player',
    description: 'Built-in audio player from your RSS podcast feed plus Spotify & Apple Podcasts subscribe links.',
    createDefault: () => ({
      id: makeId('tpodcast'),
      type: 'tool_podcast',
      visible: true,
      eyebrow: 'Listen Anytime',
      heading: 'Church Sermon Podcast',
      subheading: 'Listen to weekly Bible teaching on your commute or subscribe in your favorite app.',
      variant: 'alt',
      data: {
        rssFeedUrl: '',
        applePodcastsUrl: '',
        spotifyUrl: '',
        maxEpisodes: 8,
      },
    }),
  },
  {
    type: 'tool_bulletin',
    category: 'barnabas_tool',
    toolGroup: 'sunday_care',
    label: 'Live Digital Bulletin',
    description: 'Automatically displays your latest published Barnabas Digital Bulletin (or a pinned issue).',
    createDefault: () => ({
      id: makeId('tbulletin'),
      type: 'tool_bulletin',
      visible: true,
      eyebrow: 'Sunday Guide',
      heading: 'Weekly Digital Bulletin',
      subheading: 'Announcements, service order, and next steps for this Sunday.',
      variant: 'default',
      data: {
        bulletinId: '', // blank = auto-latest published bulletin
        displayMode: 'inline', // 'inline' | 'card_link'
        height: 760,
      },
    }),
  },
  {
    type: 'tool_sermon_notes',
    category: 'barnabas_tool',
    toolGroup: 'sunday_care',
    label: 'Sermon Notes & Study Guide',
    description: 'Displays a published Barnabas Church Note with print/copy and personal takeaway scratchpad.',
    createDefault: () => ({
      id: makeId('tnotes'),
      type: 'tool_sermon_notes',
      visible: true,
      eyebrow: 'Follow Along',
      heading: 'Sunday Sermon Notes',
      subheading: 'Scripture references, outline points, and discussion questions.',
      variant: 'default',
      data: {
        noteId: '', // blank = latest published note
        allowPersonalNotes: true,
      },
    }),
  },
  {
    type: 'tool_prayer_request',
    category: 'barnabas_tool',
    toolGroup: 'sunday_care',
    label: 'Prayer Request & Prayer Wall',
    description: 'Receive private pastoral prayer requests and optionally display an interactive church prayer wall.',
    createDefault: () => ({
      id: makeId('tprayer'),
      type: 'tool_prayer_request',
      visible: true,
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
    }),
  },
  {
    type: 'tool_poll',
    category: 'barnabas_tool',
    toolGroup: 'sunday_care',
    label: 'Live Poll / Survey',
    description: 'Interactive Barnabas poll with instant voting and optional live results chart.',
    createDefault: () => ({
      id: makeId('tpoll'),
      type: 'tool_poll',
      visible: true,
      eyebrow: 'Weigh In',
      heading: 'Church Poll',
      subheading: 'Share your feedback in less than a minute.',
      variant: 'default',
      data: {
        pollId: '',
      },
    }),
  },
  {
    type: 'tool_assessment',
    category: 'barnabas_tool',
    toolGroup: 'sunday_care',
    label: 'Church Assessment (Gifts / DISC / MBTI)',
    description: 'Embed Spiritual Gifts, Faith-Based DISC, Myers-Briggs, or Life Season Check-In assessments.',
    createDefault: () => ({
      id: makeId('tassess'),
      type: 'tool_assessment',
      visible: true,
      eyebrow: 'Discover Your Design',
      heading: 'Spiritual Gifts Assessment',
      subheading: 'Discover how God has uniquely gifted you to serve our church and community.',
      variant: 'alt',
      data: {
        assessmentType: 'gifts', // 'gifts' | 'disc' | 'mbti' | 'life_check'
        displayMode: 'card', // 'card' | 'inline_embed'
        ctaLabel: 'Start Assessment',
        height: 760,
      },
    }),
  },
  {
    type: 'tool_form',
    category: 'barnabas_tool',
    toolGroup: 'forms_connect',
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
        formId: '',
        formPurpose: 'visit',
        submitLabel: 'Submit',
      },
    }),
  },
  {
    type: 'tool_forms_directory',
    category: 'barnabas_tool',
    toolGroup: 'forms_connect',
    label: 'Church Forms Directory Hub',
    description: 'Searchable Grid or List hub of active Barnabas & Planning Center forms with show/hide selection.',
    createDefault: () => ({
      id: makeId('tformsdir'),
      type: 'tool_forms_directory',
      visible: true,
      eyebrow: 'Take Action',
      heading: 'Church Forms & Signups',
      subheading: 'Find volunteer applications, baptism requests, facility forms, and more.',
      variant: 'default',
      data: {
        layout: 'grid', // 'grid' | 'list'
        gridCols: '3',
        showSearch: true,
        openInModal: true,
        visibleFormIds: [], // empty = show all
        maxItems: 12,
        ctaLabel: 'Open Form',
      },
    }),
  },
  {
    type: 'tool_giving',
    category: 'barnabas_tool',
    toolGroup: 'giving',
    label: 'Online Giving Section',
    description: 'Generosity section with 6 designs (Classic Banner, Split Story, Ways to Give, Dark Spotlight, Editorial & Verse, Bento Hub).',
    createDefault: () => ({
      id: makeId('tgiving'),
      type: 'tool_giving',
      visible: true,
      eyebrow: 'Give',
      heading: 'Generosity Changes Things',
      subheading: 'Thank you for partnering with us to share the gospel and serve our community.',
      variant: 'accent',
      data: {
        layout: 'accent_banner',
        ctaLabel: 'Give Online',
        givingUrl: '',
        secondaryNote: 'Safe, secure online giving. One-time or recurring gifts.',
        showTrustBadges: true,
      },
    }),
  },
  {
    type: 'tool_pledge_campaign',
    category: 'barnabas_tool',
    toolGroup: 'giving',
    label: 'Live Pledge Campaign',
    description: 'Interactive capital campaign goal tracker (Designed Campaign Card, Theme-Native, or Exact Embed) with Bar, Thermometer, Radial Gauge, Hero, or Minimal layouts + custom buttons & links.',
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
        viewMode: 'campaign_card', // 'campaign_card' | 'studio_native' | 'embed_widget'
        graphicStyle: 'auto', // 'auto' | 'progress_bar' | 'thermometer' | 'radial_gauge' | 'card_hero' | 'minimal'
        progressBasis: 'auto', // 'auto' | 'both' | 'received' | 'pledged'
        colorTheme: 'auto', // 'auto' | 'site' | 'indigo' | 'blue' | 'emerald' | 'amber' | 'rose' | 'violet'
        themeMode: 'auto', // 'auto' | 'site' | 'light' | 'dark'
        showBanner: true,
        showCountdown: true,
        showDates: true,
        showMilestones: true,
        showGivingButton: true,
        givingButtonUrl: '',
        givingEmbedMode: 'auto', // 'auto' | 'modal' | 'direct_link'
        allowOnlinePledging: true,
        givingButtonText: '',
        pledgeButtonText: '',
        customButtons: [],
        showThermometer: true,
        showRecentPledges: false,
      },
    }),
  },
  {
    type: 'tool_newsletter',
    category: 'barnabas_tool',
    toolGroup: 'forms_connect',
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
    toolGroup: 'photos_embeds',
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
  {
    type: 'tool_photo_upload',
    category: 'barnabas_tool',
    toolGroup: 'photos_embeds',
    label: 'Guest Photo Uploader',
    description: 'Let congregation members upload photos from VBS, camp, or baptisms directly into a church album.',
    createDefault: () => ({
      id: makeId('tupload'),
      type: 'tool_photo_upload',
      visible: true,
      eyebrow: 'Share Your Photos',
      heading: 'Upload Event Photos',
      subheading: 'Snap a great moment at church? Upload your photos for our church gallery.',
      variant: 'alt',
      data: {
        uploadToken: '',
        albumId: '',
      },
    }),
  },
  {
    type: 'tool_custom_html',
    category: 'barnabas_tool',
    toolGroup: 'photos_embeds',
    label: 'Custom HTML / Embed Code',
    description: 'Paste custom HTML, iframes, CSS, or third-party embed scripts (giving widgets, calendars, podcasts, livestreams).',
    createDefault: () => ({
      id: makeId('thtml'),
      type: 'tool_custom_html',
      visible: true,
      eyebrow: '',
      heading: '',
      subheading: '',
      variant: 'default',
      data: {
        html: '',
        renderMode: 'sandboxed',
        containerWidth: 'contained',
        height: 360,
        autoHeight: true,
        framed: false,
        label: 'Custom Embed',
      },
    }),
  },
];

/**
 * Unit tests for the AI Website Reviewer & Automated Builder engine:
 * - Deterministic full-site audit (unused Barnabas tools, broken links, missing SEO, thin & orphan pages)
 * - AI review report normalization (score clamping, invalid widget filtering, targetPageId resolution)
 * - Natural-language & checkbox build planner (#1/#2, top N, high-priority, SEO, announcement bar, pages)
 * - End-to-end build execution (create_page, add_section, configure_floating_widget, configure_announcement_bar,
 *   fix_seo, optimize_navigation, and review built-state tracking)
 */
import assert from 'node:assert/strict';
import {
  analyzeWebsiteAudit,
  buildDeterministicBuildPlan,
  normalizeSiteReviewReport,
  planAndBuildReviewChanges,
  scoreToGrade,
} from './siteReviewer';
import type { BoundBarnabasToolsInventory } from './siteAssembler';
import type { ChurchSiteConfig, SitePage, SiteSermon, SiteYoutubePlaylist } from '../types/siteBuilder';

const mockTools: BoundBarnabasToolsInventory = {
  planVisitFormId: 'f_visit',
  contactFormId: 'f_contact',
  forms: [
    { id: 'f_visit', title: 'Plan a Visit' },
    { id: 'f_contact', title: 'Contact Us' },
  ],
  pcoForms: [{ id: 'pco_serve', title: 'Volunteer Signup' }],
  pledgeCampaigns: [{ id: 'camp_build', title: 'Building For Tomorrow' }],
  newsletterWidgets: [{ id: 'nw_weekly', title: 'Weekly Church Update' }],
  photoAlbums: [{ id: 'alb_easter', title: 'Easter Sunday', publicGalleryToken: 'tok_gal_1' }],
  uploadAlbums: [{ id: 'alb_camp', title: 'Youth Camp', guestUploadToken: 'tok_up_1' }],
  bulletins: [{ id: 'bul_1', title: 'Sunday Bulletin', status: 'published', publishedAt: 1700000000 }],
  polls: [{ id: 'poll_1', title: 'Fall Kickoff Time', status: 'active' }],
  notes: [{ id: 'note_1', title: 'Romans 8 Notes', status: 'published' }],
  featuredEvent: { eventId: 'ev_easter', eventSource: 'calendar' },
  hasPcoConnection: true,
  hasPcoEvents: true,
  hasPcoGroups: true,
  hasPcoRegistrations: true,
  hasPrayerWallActivity: true,
  churchYoutubeChannel: 'https://www.youtube.com/@oakcreekchurch',
  churchGivingUrl: 'https://oakcreek.churchcenter.com/giving',
  churchNameFromDb: 'Oak Creek Church',
};

const mockConfig: ChurchSiteConfig = {
  churchId: 'church_oak',
  status: 'draft',
  subdomain: 'oakcreek',
  themeId: 'beacon',
  brand: {
    churchName: 'Oak Creek Church',
    tagline: 'Love God. Love People.',
    primaryColor: '#4f46e5',
    logoUrl: 'https://cdn.example.com/logo.png',
  },
  churchInfo: {
    address: { street: '123 Main St', city: 'Austin', state: 'TX', zip: '78701' },
    phone: '512-555-0100',
    email: 'hello@oakcreek.org',
    serviceTimes: [{ id: 'st1', day: 'Sundays', time: '9:00 AM & 11:00 AM', label: 'Worship Service' }],
    socialLinks: { youtube: 'https://www.youtube.com/@oakcreekchurch' },
    givingUrl: 'https://oakcreek.churchcenter.com/giving',
    youtubeChannelUrl: 'https://www.youtube.com/@oakcreekchurch',
  },
  navigation: [
    { id: 'nav_visit', label: 'Visit', href: '/visit' },
    { id: 'nav_broken', label: 'Old Page', href: '/does-not-exist' },
  ],
  footerColumns: [
    {
      title: 'Connect',
      links: [
        { label: 'Visit', href: '/visit' },
        { label: 'Broken Footer Link', href: '/missing-footer-page' },
        { label: 'Dynamic Sermon', href: '/sermons/abiding-in-the-vine' },
      ],
    },
  ],
  floatingWidget: {
    enabled: false,
    label: 'New Here?',
    position: 'right',
    fallbackHref: '/visit',
  },
  announcementBar: {
    enabled: false,
    message: '',
    style: 'brand',
  },
  redirects: [],
  domains: [],
  seo: {
    defaultTitle: 'Oak Creek Church',
    defaultDescription: '',
  },
  previewToken: 'prev_tok',
  draftVersion: 2,
  publishedVersion: 1,
  updatedAt: '2026-12-30T10:00:00Z',
};

const mockPages: SitePage[] = [
  {
    id: 'home',
    slug: '/',
    title: 'Oak Creek Church',
    navLabel: 'Home',
    metaDescription: '',
    enabled: true,
    showInNav: false,
    navOrder: 0,
    draftBlocks: [
      {
        id: 'hero_1',
        type: 'hero',
        visible: true,
        heading: 'Welcome to Oak Creek Church',
        subheading: 'Join us this Sunday in Austin.',
        variant: 'default',
        data: {
          images: ['https://cdn.example.com/hero.jpg'],
          primaryCta: { label: 'Plan a Visit', href: '/visit', style: 'primary' },
        },
      },
      {
        id: 'sermons_1',
        type: 'tool_sermons',
        visible: true,
        heading: 'Latest Sermon',
        variant: 'alt',
        data: { layout: 'latest_single', maxItems: 1 },
      },
    ],
    publishedBlocks: [],
    updatedAt: '2026-12-30T10:00:00Z',
  },
  {
    id: 'visit',
    slug: '/visit',
    title: 'Plan a Visit',
    navLabel: 'Visit',
    metaDescription: 'Plan your first Sunday visit at Oak Creek Church in Austin, TX.',
    enabled: true,
    showInNav: true,
    navOrder: 1,
    draftBlocks: [
      {
        id: 'map_1',
        type: 'service_times_map',
        visible: true,
        heading: 'Service Times & Directions',
        variant: 'default',
        data: { showMap: true },
      },
      {
        id: 'form_1',
        type: 'tool_form',
        visible: true,
        heading: 'Let Us Know You Are Coming',
        variant: 'alt',
        data: { formId: 'f_visit', formPurpose: 'visit', submitLabel: 'Plan My Visit' },
      },
    ],
    publishedBlocks: [],
    updatedAt: '2026-12-30T10:00:00Z',
  },
  {
    id: 'about',
    slug: '/about',
    title: 'About Us',
    navLabel: 'About',
    metaDescription: '',
    enabled: true,
    showInNav: false,
    navOrder: 2,
    draftBlocks: [
      {
        id: 'rt_placeholder',
        type: 'rich_text',
        visible: true,
        heading: 'About Us',
        variant: 'default',
        data: { html: '<p>Start writing or add sections from the left panel.</p>' },
      },
    ],
    publishedBlocks: [],
    updatedAt: '2026-12-30T10:00:00Z',
  },
];

const mockSermons: SiteSermon[] = [
  {
    id: 'vid12345678',
    videoId: 'vid12345678',
    title: 'Abiding in the Vine',
    slug: 'abiding-in-the-vine',
    thumbnailUrl: 'https://i.ytimg.com/vi/vid12345678/hqdefault.jpg',
    publishedAt: '2026-12-27T15:00:00Z',
    isShort: false,
    youtubeUrl: 'https://www.youtube.com/watch?v=vid12345678',
  },
];

const mockPlaylists: SiteYoutubePlaylist[] = [
  {
    id: 'PLoak12345678',
    playlistId: 'PLoak12345678',
    title: 'Book of Romans',
    slug: 'book-of-romans',
    itemCount: 8,
    youtubeUrl: 'https://www.youtube.com/playlist?list=PLoak12345678',
    videoIds: ['vid12345678'],
  },
];

async function run() {
  // 1. Deterministic full-site audit detects real gaps accurately
  const audit = analyzeWebsiteAudit({
    config: mockConfig,
    pages: mockPages,
    tools: mockTools,
    sermons: mockSermons,
    playlists: mockPlaylists,
  });

  assert.equal(audit.metrics.enabledPages, 3);
  assert.equal(audit.metrics.liveWidgetsUsed, 2); // tool_sermons + tool_form
  assert.equal(audit.metrics.pagesMissingMeta, 2); // home + about
  assert.equal(audit.metrics.brokenInternalLinks, 2); // /does-not-exist + /missing-footer-page (NOT /sermons/...)
  assert.equal(audit.thinPages.length, 1);
  assert.equal(audit.thinPages[0].id, 'about');
  assert.equal(audit.thinPages[0].hasPlaceholder, true);
  assert.equal(audit.orphanPages.length, 1);
  assert.equal(audit.orphanPages[0].id, 'about');
  assert.ok(audit.unusedTools.some(t => t.type === 'tool_bulletin'));
  assert.ok(audit.unusedTools.some(t => t.type === 'tool_pledge_campaign'));
  assert.ok(audit.unusedTools.some(t => t.type === 'tool_events'));
  assert.equal(audit.categoryScores.length, 5);
  assert.equal(audit.grade, scoreToGrade(audit.overallScore));

  // Deterministic recommendations must cover all 3 kinds: page, feature, improvement
  const detKinds = new Set(audit.deterministicRecommendations.map(r => r.kind));
  assert.ok(detKinds.has('page'), 'Should recommend missing pages');
  assert.ok(detKinds.has('feature'), 'Should recommend live features');
  assert.ok(detKinds.has('improvement'), 'Should recommend improvements');

  // 2. normalizeSiteReviewReport validates/repairs AI output cleanly
  const normalized = normalizeSiteReviewReport({
    raw: {
      overallScore: 145, // out of range -> clamped to 100
      headline: 'Great church site with room to grow',
      executiveSummary: 'Your site welcomes guests well, and connecting your live tools will unlock even more value.',
      strengths: ['Warm hero messaging and clear Sunday service times.'],
      categoryScores: [
        { id: 'visitor_experience', score: 92, summary: 'Strong first-time guest invite.' },
        { id: 'seo_readiness', score: -10, summary: 'Missing descriptions on several pages.' },
      ],
      recommendations: [
        {
          id: 'ai_rec_1',
          kind: 'feature',
          priority: 'high',
          category: 'barnabas_features',
          title: 'Add Upcoming Events to Home',
          summary: 'Showcase live Planning Center events directly on the homepage.',
          actionType: 'add_section',
          targetPageId: 'NON_EXISTENT_ID', // should safely resolve to Home
          recommendedWidgets: ['tool_events', 'invalid_fake_widget'],
          buildPrompt: 'Add PCO events to Home.',
        },
        {
          id: 'ai_rec_2',
          kind: 'page',
          priority: 'high',
          category: 'pages_architecture',
          title: 'Create Sunday Hub Page',
          summary: 'Combine bulletin, sermon notes, and poll on /sunday.',
          actionType: 'create_page',
          suggestedSlug: '/sunday',
          suggestedNavLabel: 'Sunday',
          recommendedWidgets: ['tool_bulletin', 'tool_sermon_notes'],
          buildPrompt: 'Build Sunday Hub page with bulletin and sermon notes.',
        },
        {
          id: 'ai_rec_3',
          kind: 'improvement',
          priority: 'medium',
          category: 'seo_readiness',
          title: 'Fix Missing Page SEO',
          summary: 'Generate unique meta descriptions for Home and About.',
          actionType: 'fix_seo',
          buildPrompt: 'Fill missing SEO metadata.',
        },
      ],
    },
    churchId: 'church_oak',
    audit,
    pages: mockPages,
  });

  assert.equal(normalized.overallScore, 100);
  assert.equal(normalized.grade, 'A');
  assert.equal(normalized.categoryScores.length, 5);
  assert.equal(normalized.categoryScores.find(c => c.id === 'seo_readiness')?.score, 0);
  const rec1 = normalized.recommendations.find(r => r.id === 'ai_rec_1')!;
  assert.equal(rec1.targetPageId, 'home');
  assert.deepEqual(rec1.recommendedWidgets, ['tool_events']);

  // 3. Deterministic build planner parses #1/#2, top N, high-priority, and direct intent
  const planByNums = buildDeterministicBuildPlan({
    instruction: 'Build #1 and #3 please',
    review: normalized,
    pages: mockPages,
  });
  assert.equal(planByNums.length, 2);
  assert.equal(planByNums[0].recommendationId, 'ai_rec_1');
  assert.equal(planByNums[1].recommendationId, 'ai_rec_3');

  const planTop = buildDeterministicBuildPlan({
    instruction: 'Build the top 2 recommendations',
    review: normalized,
    pages: mockPages,
  });
  assert.equal(planTop.length, 2);

  const planDirect = buildDeterministicBuildPlan({
    instruction: 'Fix all missing SEO and enable the floating welcome mat and an announcement bar',
    review: normalized,
    pages: mockPages,
  });
  const directTypes = new Set(planDirect.map(t => t.actionType));
  assert.ok(directTypes.has('fix_seo'));
  assert.ok(directTypes.has('configure_floating_widget'));
  assert.ok(directTypes.has('configure_announcement_bar'));

  // 4. End-to-end planAndBuildReviewChanges executes multi-action builds cleanly without live Gemini
  //    (uses deterministic fallback automatically when no GEMINI_API_KEY is configured in unit test env)
  const fullReview = normalizeSiteReviewReport({
    raw: {
      overallScore: audit.overallScore,
      categoryScores: audit.categoryScores,
      strengths: audit.strengths,
      recommendations: audit.deterministicRecommendations,
    },
    churchId: 'church_oak',
    audit,
    pages: mockPages,
    usedFallback: true,
  });

  const sundayRec = fullReview.recommendations.find(r => r.actionType === 'create_page')!;
  const widgetRec = fullReview.recommendations.find(r => r.actionType === 'configure_floating_widget')!;
  const barRec = fullReview.recommendations.find(r => r.actionType === 'configure_announcement_bar')!;
  const seoRec = fullReview.recommendations.find(r => r.actionType === 'fix_seo')!;
  const navRec = fullReview.recommendations.find(r => r.actionType === 'optimize_navigation')!;
  const featRec = fullReview.recommendations.find(r => r.actionType === 'add_section')!;

  const built = await planAndBuildReviewChanges({
    churchId: 'church_oak',
    config: mockConfig,
    pages: mockPages,
    tools: mockTools,
    sermons: mockSermons,
    playlists: mockPlaylists,
    review: fullReview,
    recommendationIds: [
      sundayRec.id,
      featRec.id,
      widgetRec.id,
      barRec.id,
      seoRec.id,
      navRec.id,
    ],
  });

  assert.equal(built.result.changes.length, 6);
  assert.ok(built.updatedPagesList.length === 4, 'Should have created 1 new page');
  assert.equal(built.mutatedConfig.floatingWidget.enabled, true);
  assert.equal(built.mutatedConfig.floatingWidget.formId, 'f_visit');
  assert.equal(built.mutatedConfig.announcementBar?.enabled, true);
  assert.ok(built.mutatedConfig.seo.defaultDescription.length >= 30);
  assert.equal(built.mutatedConfig.seo.ogImageUrl, 'https://cdn.example.com/hero.jpg');

  // Navigation optimization removed broken links and surfaced /about
  assert.ok(
    !built.mutatedConfig.navigation.some(n => n.href === '/does-not-exist'),
    'Broken nav link should be removed'
  );
  assert.ok(
    built.mutatedConfig.navigation.some(n => n.href === '/about'),
    'Orphan /about page should be added to top nav'
  );
  assert.ok(
    !(built.mutatedConfig.footerColumns || []).some(c =>
      c.links.some(l => l.href === '/missing-footer-page')
    ),
    'Broken footer link should be removed'
  );

  // Pages missing meta now have meta descriptions
  const updatedHome = built.updatedPagesList.find(p => p.id === 'home')!;
  assert.ok((updatedHome.metaDescription || '').length >= 30, 'Home should now have metaDescription');

  // Review recommendations were marked built
  assert.ok(built.updatedReview, 'Updated review should be returned');
  assert.equal(built.result.builtRecommendationIds.length, 6);
  for (const id of [sundayRec.id, featRec.id, widgetRec.id, barRec.id, seoRec.id, navRec.id]) {
    const rec = built.updatedReview!.recommendations.find(r => r.id === id);
    assert.ok(rec?.builtAt, `Recommendation ${id} should have builtAt timestamp`);
  }

  // Re-auditing after build should show a significantly higher score!
  const postAudit = analyzeWebsiteAudit({
    config: built.mutatedConfig,
    pages: built.updatedPagesList,
    tools: mockTools,
    sermons: mockSermons,
    playlists: mockPlaylists,
  });
  assert.equal(postAudit.metrics.brokenInternalLinks, 0);
  assert.equal(postAudit.metrics.pagesMissingMeta, 0);
  assert.ok(
    postAudit.overallScore > audit.overallScore,
    `Expected post-build score (${postAudit.overallScore}) to improve over initial score (${audit.overallScore})`
  );

  console.log(
    `✓ All siteReviewer tests passed! (Audit score jumped from ${audit.overallScore} -> ${postAudit.overallScore})`
  );
}

run().catch(err => {
  console.error(err);
  process.exit(1);
});

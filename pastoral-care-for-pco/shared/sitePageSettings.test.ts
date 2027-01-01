/**
 * Unit tests for page name & URL slug editing, validation, internal link rewriting,
 * menu/footer label synchronization, and 301 redirect chain/loop prevention.
 */
import assert from 'node:assert/strict';
import {
  applyPageNameAndSlugUpdate,
  countPageReferences,
  doesMenuLabelMatchPageName,
  isHomeSitePage,
  rewriteInternalPageHref,
  sanitizeEditablePageSlug,
  slugifyPageName,
  validateEditablePageSlug,
} from './sitePageSettings';
import { normalizePageSlug } from './siteValidation';
import type { ChurchSiteConfig, SitePage } from '../types/siteBuilder';

const now = '2026-12-31T18:00:00.000Z';

function makeFixture(): { config: ChurchSiteConfig; pages: SitePage[] } {
  const pages: SitePage[] = [
    {
      id: 'home',
      slug: '/',
      title: 'Grace Church',
      navLabel: 'Home',
      metaDescription: 'Welcome to Grace Church',
      enabled: true,
      showInNav: true,
      navOrder: 0,
      draftBlocks: [
        {
          id: 'hero_1',
          type: 'hero',
          visible: true,
          heading: 'Welcome Home',
          data: {
            primaryCta: { label: 'Plan a Visit', href: '/visit#times' },
            secondaryCta: { label: 'About Us', href: '/about' },
          },
        },
        {
          id: 'steps_1',
          type: 'next_steps',
          visible: true,
          heading: 'Next Steps',
          data: {
            steps: [
              {
                id: 's1',
                stepNumber: '01',
                title: 'Meet Us',
                description: 'Learn who we are',
                ctaLabel: 'About',
                ctaHref: '/about/',
              },
              {
                id: 's2',
                stepNumber: '02',
                title: 'External Link',
                description: 'Stay untouched',
                ctaLabel: 'Visit External',
                ctaHref: 'https://example.org/about',
              },
            ],
          },
        },
        {
          id: 'btns_1',
          type: 'button_links',
          visible: true,
          heading: 'Quick Links',
          data: {
            buttons: [
              { id: 'b1', label: 'Our Story', href: '/about?ref=home', style: 'primary' },
              { id: 'b2', label: 'Jump', href: '#service-times', style: 'outline' },
            ],
            sectionCta: { label: 'Learn More', href: '/about' },
          },
        },
        {
          id: 'min_1',
          type: 'ministries_grid',
          visible: true,
          heading: 'Ministries',
          data: {
            viewAllHref: '/about',
            items: [
              { id: 'm1', name: 'Youth', description: 'Students', ctaLabel: 'Details', ctaHref: '/about#youth' },
            ],
          },
        },
        {
          id: 'pledge_1',
          type: 'tool_pledge_campaign',
          visible: true,
          heading: 'Building Together',
          data: {
            givingButtonUrl: '/about',
            customButtons: [{ id: 'cb1', label: 'Vision', href: '/about' }],
          },
        },
      ],
      publishedBlocks: [],
      updatedAt: now,
    },
    {
      id: 'visit',
      slug: '/visit',
      title: 'Plan a Visit | Grace Church',
      navLabel: 'Visit',
      metaDescription: 'Plan your Sunday visit',
      enabled: true,
      showInNav: true,
      navOrder: 1,
      draftBlocks: [],
      publishedBlocks: [],
      updatedAt: now,
    },
    {
      id: 'about',
      slug: '/about',
      title: 'About | Grace Church',
      navLabel: 'About',
      metaDescription: 'About Grace Church',
      enabled: true,
      showInNav: true,
      navOrder: 2,
      draftBlocks: [
        {
          id: 'cta_1',
          type: 'cta_banner',
          visible: true,
          heading: 'Join Us Sunday',
          data: { ctaHref: '/visit' },
        },
      ],
      publishedBlocks: [],
      updatedAt: now,
    },
    {
      id: 'hidden_youth',
      slug: '/youth',
      title: 'Youth | Grace Church',
      navLabel: 'Youth',
      enabled: false,
      showInNav: false,
      navOrder: 5,
      draftBlocks: [],
      publishedBlocks: [],
      updatedAt: now,
    },
  ];

  const config: ChurchSiteConfig = {
    churchId: 'ch_1',
    status: 'published',
    subdomain: 'gracechurch',
    themeId: 'beacon',
    brand: { churchName: 'Grace Church', primaryColor: '#2F6FED' },
    churchInfo: {
      address: { street: '100 Main St', city: 'Rowlett', state: 'TX', zip: '75089' },
      serviceTimes: [],
      socialLinks: {},
    },
    navigation: [
      { id: 'nav_home', label: 'Home', href: '/' },
      { id: 'nav_visit', label: 'I am New', href: '/visit' }, // Intentionally custom menu label
      {
        id: 'nav_who',
        label: 'Who We Are',
        href: '',
        isFolder: true,
        children: [
          { id: 'nav_about_child', label: 'About', href: '/about' },
          { id: 'nav_ext_about', label: 'Partner Site', href: 'https://partner.org/about', isExternal: true },
        ],
      },
      { id: 'nav_about_top', label: 'About', href: '/about' },
    ],
    footerColumns: [
      {
        title: 'Explore',
        links: [
          { label: 'About', href: '/about' },
          { label: 'Custom About Wording', href: '/about' },
          { label: 'Plan a Visit', href: '/visit' },
        ],
      },
    ],
    floatingWidget: {
      enabled: true,
      label: 'Plan a Visit',
      position: 'right',
      fallbackHref: '/about',
      quickLinks: [
        { label: 'About', href: '/about', description: 'Who we are' },
        { label: 'Plan a Visit', href: '/visit' },
      ],
    },
    announcementBar: {
      enabled: true,
      message: 'Read our story',
      ctaLabel: 'Read More',
      ctaHref: '/about#story',
      style: 'brand',
    },
    redirects: [
      { id: 'r_old', fromPath: '/who-we-are', toPath: '/about', statusCode: 301 },
      { id: 'r_stale', fromPath: '/our-story', toPath: '/visit', statusCode: 301 },
    ],
    domains: [],
    seo: { defaultTitle: 'Grace Church', defaultDescription: 'Welcome' },
    previewToken: 'tok_test',
    draftVersion: 1,
    publishedVersion: 1,
    updatedAt: now,
  };

  return { config, pages };
}

// 1. Slug sanitization & generation
assert.equal(sanitizeEditablePageSlug('  About Us! '), '/about-us');
assert.equal(sanitizeEditablePageSlug('/Ministries//Kids & Youth/'), '/ministries/kids-youth');
assert.equal(sanitizeEditablePageSlug('https://gracechurch.org/plan-visit/?a=1#top'), '/plan-visit');
assert.equal(slugifyPageName('Kids & Youth Ministry'), '/kids-youth-ministry');
// Sanitized slugs are always idempotent under normalizePageSlug
assert.equal(
  normalizePageSlug(sanitizeEditablePageSlug('/Ministries/Kids & Youth/')),
  sanitizeEditablePageSlug('/Ministries/Kids & Youth/')
);

// 2. Slug validation guards (duplicates, hidden pages, reserved paths, Home rules)
{
  const { pages } = makeFixture();
  const aboutPage = pages.find(p => p.id === 'about')!;
  const homePage = pages.find(p => p.id === 'home')!;

  assert.equal(isHomeSitePage(homePage), true);
  assert.equal(isHomeSitePage(aboutPage), false);

  // Blank rejected
  assert.equal(validateEditablePageSlug('   ', aboutPage, pages).ok, false);
  // Root / and /home rejected for non-home pages
  assert.equal(validateEditablePageSlug('/', aboutPage, pages).ok, false);
  assert.equal(validateEditablePageSlug('/home', aboutPage, pages).ok, false);
  assert.equal(validateEditablePageSlug('home', aboutPage, pages).ok, false);
  // Reserved paths rejected
  assert.equal(validateEditablePageSlug('/robots.txt', aboutPage, pages).ok, false);
  assert.equal(validateEditablePageSlug('/sitemap.xml', aboutPage, pages).ok, false);
  assert.equal(validateEditablePageSlug('/healthz', aboutPage, pages).ok, false);
  assert.equal(validateEditablePageSlug('/s/mychurch', aboutPage, pages).ok, false);
  assert.equal(validateEditablePageSlug('/api/test', aboutPage, pages).ok, false);
  // Duplicate against active page rejected
  assert.equal(validateEditablePageSlug('/visit', aboutPage, pages).ok, false);
  // Duplicate against hidden/disabled page rejected
  assert.equal(validateEditablePageSlug('/youth', aboutPage, pages).ok, false);
  // Same slug on self is allowed
  const selfValid = validateEditablePageSlug('/about', aboutPage, pages);
  assert.equal(selfValid.ok, true);
  assert.equal(selfValid.slug, '/about');
  // Valid new nested slug allowed
  const nestedValid = validateEditablePageSlug('church/our-story/', aboutPage, pages);
  assert.equal(nestedValid.ok, true);
  assert.equal(nestedValid.slug, '/church/our-story');
  // Home page slug always stays '/'
  const homeValid = validateEditablePageSlug('/ignored', homePage, pages);
  assert.equal(homeValid.ok, true);
  assert.equal(homeValid.slug, '/');
}

// 3. Internal href rewriting preserves query strings & hashes and ignores external links
assert.deepEqual(rewriteInternalPageHref('/about#team', '/about', '/our-story'), {
  value: '/our-story#team',
  changed: true,
});
assert.deepEqual(rewriteInternalPageHref('/about/?tab=2', '/about', '/our-story'), {
  value: '/our-story?tab=2',
  changed: true,
});
assert.deepEqual(rewriteInternalPageHref('https://example.org/about', '/about', '/our-story'), {
  value: 'https://example.org/about',
  changed: false,
});
assert.deepEqual(rewriteInternalPageHref('#about', '/about', '/our-story'), {
  value: '#about',
  changed: false,
});

// 4. Reference counting & matching menu label detection
{
  const { config, pages } = makeFixture();
  const aboutPage = pages.find(p => p.id === 'about')!;
  assert.equal(doesMenuLabelMatchPageName('About', aboutPage), true);
  assert.equal(doesMenuLabelMatchPageName('About | Grace Church', aboutPage), true);
  assert.equal(doesMenuLabelMatchPageName('Custom About Wording', aboutPage), false);

  const refs = countPageReferences(config, pages, aboutPage);
  assert.equal(refs.navHrefCount, 2); // top-level + dropdown child (external ignored)
  assert.equal(refs.matchingNavLabels, 2);
  assert.equal(refs.footerHrefCount, 2);
  assert.equal(refs.matchingFooterLabels, 1); // only 'About', not 'Custom About Wording'
  assert.equal(refs.widgetAndBannerHrefCount, 3); // fallbackHref + quickLink + announcementBar
  assert.equal(refs.blockPagesAffected, 1);
  assert.equal(refs.blockHrefCount, 8); // hero + next_steps + button_links(btn + sectionCta) + ministries(viewAll + item) + pledge(givingButtonUrl + customButton)
}

// 5. Full atomic rename + slug change reconciles links, labels, redirects, and avoids loops/chains
{
  const { config, pages } = makeFixture();
  const res = applyPageNameAndSlugUpdate({
    config,
    pages,
    pageId: 'about',
    input: {
      navLabel: 'Our Story',
      title: 'Our Story | Grace Church',
      slug: '/our-story',
      metaDescription: 'Discover the story of Grace Church.',
      updateInternalLinks: true,
      updateMatchingNavLabels: true,
      createRedirect: true,
    },
    now: '2026-12-31T19:00:00.000Z',
    redirectIdFactory: () => 'redir_new',
  });

  assert.equal(res.ok, true);
  if (!res.ok) throw new Error('expected ok');

  // Target page updated while keeping stable document ID
  assert.equal(res.updatedPage.id, 'about');
  assert.equal(res.updatedPage.slug, '/our-story');
  assert.equal(res.updatedPage.navLabel, 'Our Story');
  assert.equal(res.updatedPage.title, 'Our Story | Grace Church');
  assert.equal(res.updatedPage.metaDescription, 'Discover the story of Grace Church.');
  assert.deepEqual(res.touchedPageIds.sort(), ['about', 'home']);

  // Home page blocks had all internal /about links rewritten while preserving suffixes & external URLs
  const home = res.pages.find(p => p.id === 'home')!;
  assert.equal(home.draftBlocks[0].data.secondaryCta.href, '/our-story');
  assert.equal(home.draftBlocks[1].data.steps[0].ctaHref, '/our-story');
  assert.equal(home.draftBlocks[1].data.steps[1].ctaHref, 'https://example.org/about');
  assert.equal(home.draftBlocks[2].data.buttons[0].href, '/our-story?ref=home');
  assert.equal(home.draftBlocks[2].data.buttons[1].href, '#service-times');
  assert.equal(home.draftBlocks[2].data.sectionCta.href, '/our-story');
  assert.equal(home.draftBlocks[3].data.viewAllHref, '/our-story');
  assert.equal(home.draftBlocks[3].data.items[0].ctaHref, '/our-story#youth');
  assert.equal(home.draftBlocks[4].data.givingButtonUrl, '/our-story');
  assert.equal(home.draftBlocks[4].data.customButtons[0].href, '/our-story');

  // Navigation updated both top-level and nested child href + matching label, left external untouched
  const topAbout = res.config.navigation.find(n => n.id === 'nav_about_top')!;
  assert.equal(topAbout.href, '/our-story');
  assert.equal(topAbout.label, 'Our Story');
  const folder = res.config.navigation.find(n => n.id === 'nav_who')!;
  assert.equal(folder.children?.[0].href, '/our-story');
  assert.equal(folder.children?.[0].label, 'Our Story');
  assert.equal(folder.children?.[1].href, 'https://partner.org/about');

  // Footer updated both hrefs, updated matching label, preserved custom label
  const footerLinks = res.config.footerColumns?.[0].links || [];
  assert.equal(footerLinks[0].href, '/our-story');
  assert.equal(footerLinks[0].label, 'Our Story');
  assert.equal(footerLinks[1].href, '/our-story');
  assert.equal(footerLinks[1].label, 'Custom About Wording');

  // Floating widget & announcement bar updated
  assert.equal(res.config.floatingWidget.fallbackHref, '/our-story');
  assert.equal(res.config.floatingWidget.quickLinks?.[0].href, '/our-story');
  assert.equal(res.config.floatingWidget.quickLinks?.[0].label, 'Our Story');
  assert.equal(res.config.announcementBar?.ctaHref, '/our-story#story');

  // Redirects:
  // - stale '/our-story' -> '/visit' removed (prevents hijacking new slug!)
  // - old chain '/who-we-are' -> '/about' collapsed to '/who-we-are' -> '/our-story'
  // - new 301 '/about' -> '/our-story' added
  assert.deepEqual(res.config.redirects, [
    { id: 'r_old', fromPath: '/who-we-are', toPath: '/our-story', statusCode: 301 },
    { id: 'redir_new', fromPath: '/about', toPath: '/our-story', statusCode: 301 },
  ]);

  // 6. Renaming BACK from /our-story -> /about removes /about -> /our-story redirect (no loop!)
  const backRes = applyPageNameAndSlugUpdate({
    config: res.config,
    pages: res.pages,
    pageId: 'about',
    input: {
      navLabel: 'About',
      slug: '/about',
      createRedirect: true,
    },
    redirectIdFactory: () => 'redir_back',
  });
  assert.equal(backRes.ok, true);
  if (!backRes.ok) throw new Error('expected ok');
  assert.equal(
    backRes.config.redirects.some(r => r.fromPath === '/about'),
    false
  );
  assert.deepEqual(backRes.config.redirects, [
    { id: 'r_old', fromPath: '/who-we-are', toPath: '/about', statusCode: 301 },
    { id: 'redir_back', fromPath: '/our-story', toPath: '/about', statusCode: 301 },
  ]);
}

// 7. Editing Home page name updates nav label while keeping slug locked to '/' and creating no redirects
{
  const { config, pages } = makeFixture();
  const homeRes = applyPageNameAndSlugUpdate({
    config,
    pages,
    pageId: 'home',
    input: {
      navLabel: 'Welcome',
      title: 'Welcome to Grace Church',
      slug: '/should-stay-root',
      updateMatchingNavLabels: true,
      createRedirect: true,
    },
  });
  assert.equal(homeRes.ok, true);
  if (!homeRes.ok) throw new Error('expected ok');
  assert.equal(homeRes.updatedPage.slug, '/');
  assert.equal(homeRes.updatedPage.navLabel, 'Welcome');
  assert.equal(homeRes.updatedPage.title, 'Welcome to Grace Church');
  assert.equal(homeRes.summary.slugChanged, false);
  assert.equal(homeRes.summary.redirectCreated, false);
  assert.equal(homeRes.config.navigation[0].label, 'Welcome');
  assert.equal(homeRes.config.navigation[0].href, '/');
}

// 8. Opting out of link rewriting & redirect creation respects user choices
{
  const { config, pages } = makeFixture();
  const optOut = applyPageNameAndSlugUpdate({
    config,
    pages,
    pageId: 'visit',
    input: {
      navLabel: 'Plan a Visit',
      slug: '/plan-a-visit',
      updateInternalLinks: false,
      updateMatchingNavLabels: false,
      createRedirect: false,
    },
  });
  assert.equal(optOut.ok, true);
  if (!optOut.ok) throw new Error('expected ok');
  assert.equal(optOut.updatedPage.slug, '/plan-a-visit');
  assert.equal(optOut.summary.redirectCreated, false);
  assert.equal(optOut.summary.navItemsUpdated, 0);
  // Existing links untouched when opted out
  assert.equal(optOut.config.navigation.find(n => n.id === 'nav_visit')?.href, '/visit');
  assert.equal(optOut.config.navigation.find(n => n.id === 'nav_visit')?.label, 'I am New');
}

console.log('✓ All sitePageSettings tests passed!');

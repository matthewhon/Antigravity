/**
 * Unit tests for shared/siteSections.ts:
 * - Moving a Staff section (with items, photos, focus, layout) removes from source and inserts on target
 * - Copying a section leaves source intact with an independent deep clone and fresh non-colliding ID
 * - Placement options: bottom, top, and after_hero (with and without hero)
 * - Block ID collision handling on move
 * - Max 50 blocks per page guard (prevents silent truncation)
 * - Same-page transfer rejection & missing block rejection
 * - Saved section input validation, sanitization, and fresh instantiation onto a page
 */
import assert from 'node:assert/strict';
import {
  getBlockContentSummary,
  getDefaultSavedSectionName,
  instantiateSavedSectionForPage,
  MAX_BLOCKS_PER_PAGE,
  sanitizeSavedSectionDoc,
  transferSectionBetweenPages,
  validateSavedSectionInput,
} from './siteSections';
import type { SiteBlock, SitePage, SiteSavedSection } from '../types/siteBuilder';

function makeStaffBlock(id = 'staff_1'): SiteBlock {
  return {
    id,
    type: 'staff_grid',
    visible: true,
    eyebrow: 'Our Team',
    heading: 'Meet Our Leadership',
    subheading: 'Pastors and ministry leaders serving our church family.',
    variant: 'alt',
    data: {
      layout: 'portrait_cards',
      columns: '3',
      imageRatio: '3:4',
      items: [
        {
          id: 'st_1',
          name: 'Pastor David Miller',
          role: 'Lead Pastor',
          bio: 'Serving our congregation since 2014.',
          email: 'david@church.org',
          imageUrl: 'https://example.com/david.jpg',
          imageFocus: { x: 50, y: 25, zoom: 1.1 },
        },
        {
          id: 'st_2',
          name: 'Sarah Johnson',
          role: 'Worship Director',
          bio: 'Leads Sunday worship and creative arts.',
          email: 'sarah@church.org',
        },
      ],
    },
  };
}

function makePage(id: string, slug: string, blocks: SiteBlock[]): SitePage {
  return {
    id,
    slug,
    title: id.toUpperCase(),
    navLabel: id,
    showInNav: true,
    navOrder: 1,
    draftBlocks: blocks,
    publishedBlocks: [],
    updatedAt: '2026-01-01T00:00:00.000Z',
  };
}

const heroBlock: SiteBlock = {
  id: 'hero_1',
  type: 'hero',
  visible: true,
  heading: 'Welcome Home',
  variant: 'default',
  data: { images: [] },
};

const richTextBlock: SiteBlock = {
  id: 'text_1',
  type: 'rich_text',
  visible: true,
  heading: 'Our Story',
  variant: 'default',
  data: { html: '<p>Founded in 1986.</p>' },
};

// 1. Move Staff section from Home to About (bottom placement)
{
  const staff = makeStaffBlock('staff_home');
  const home = makePage('home', '/', [heroBlock, staff]);
  const about = makePage('about', '/about', [heroBlock, richTextBlock]);

  const result = transferSectionBetweenPages({
    sourcePage: home,
    targetPage: about,
    blockId: 'staff_home',
    mode: 'move',
    position: 'bottom',
    nowIso: '2027-01-01T12:00:00.000Z',
  });

  assert.equal(result.ok, true);
  if (!result.ok) throw new Error('expected ok');
  assert.equal(result.sourcePageChanged, true);
  assert.equal(result.sourcePage.draftBlocks.length, 1);
  assert.equal(result.sourcePage.draftBlocks[0].id, 'hero_1');
  assert.equal(result.targetPage.draftBlocks.length, 3);
  assert.equal(result.insertedIndex, 2);
  assert.equal(result.targetPage.draftBlocks[2].id, 'staff_home');
  assert.equal(result.targetPage.draftBlocks[2].heading, 'Meet Our Leadership');
  assert.equal(result.targetPage.draftBlocks[2].data.layout, 'portrait_cards');
  assert.equal(result.targetPage.draftBlocks[2].data.items.length, 2);
  assert.equal(result.targetPage.draftBlocks[2].data.items[0].name, 'Pastor David Miller');
  assert.deepEqual(result.targetPage.draftBlocks[2].data.items[0].imageFocus, {
    x: 50,
    y: 25,
    zoom: 1.1,
  });
}

// 2. Placement: after_hero inserts at index 1 when target starts with hero, else 0
{
  const staff = makeStaffBlock('staff_home');
  const home = makePage('home', '/', [staff]);
  const aboutWithHero = makePage('about', '/about', [heroBlock, richTextBlock]);
  const plainPage = makePage('team', '/team', [richTextBlock]);

  const res1 = transferSectionBetweenPages({
    sourcePage: home,
    targetPage: aboutWithHero,
    blockId: 'staff_home',
    mode: 'copy',
    position: 'after_hero',
    idFactory: () => 'staff_copied_1',
  });
  assert.equal(res1.ok, true);
  if (!res1.ok) throw new Error('expected ok');
  assert.equal(res1.insertedIndex, 1);
  assert.deepEqual(
    res1.targetPage.draftBlocks.map(b => b.id),
    ['hero_1', 'staff_copied_1', 'text_1']
  );

  const res2 = transferSectionBetweenPages({
    sourcePage: home,
    targetPage: plainPage,
    blockId: 'staff_home',
    mode: 'copy',
    position: 'after_hero',
    idFactory: () => 'staff_copied_2',
  });
  assert.equal(res2.ok, true);
  if (!res2.ok) throw new Error('expected ok');
  assert.equal(res2.insertedIndex, 0);
  assert.deepEqual(
    res2.targetPage.draftBlocks.map(b => b.id),
    ['staff_copied_2', 'text_1']
  );
}

// 3. Placement: top always inserts at index 0
{
  const staff = makeStaffBlock('staff_home');
  const home = makePage('home', '/', [staff]);
  const about = makePage('about', '/about', [heroBlock, richTextBlock]);

  const res = transferSectionBetweenPages({
    sourcePage: home,
    targetPage: about,
    blockId: 'staff_home',
    mode: 'move',
    position: 'top',
  });
  assert.equal(res.ok, true);
  if (!res.ok) throw new Error('expected ok');
  assert.equal(res.insertedIndex, 0);
  assert.equal(res.targetPage.draftBlocks[0].id, 'staff_home');
}

// 4. Copy keeps source intact, generates fresh ID, and deep-clones nested data
{
  const staff = makeStaffBlock('staff_home');
  const home = makePage('home', '/', [staff]);
  const staffPage = makePage('staff', '/staff', []);

  const res = transferSectionBetweenPages({
    sourcePage: home,
    targetPage: staffPage,
    blockId: 'staff_home',
    mode: 'copy',
    idFactory: () => 'staff_new_copy',
  });
  assert.equal(res.ok, true);
  if (!res.ok) throw new Error('expected ok');
  assert.equal(res.sourcePageChanged, false);
  assert.equal(res.sourcePage.draftBlocks.length, 1);
  assert.equal(res.transferredBlock.id, 'staff_new_copy');

  // Mutating transferred copy must not affect source
  res.transferredBlock.data.items[0].name = 'Modified Name';
  assert.equal(home.draftBlocks[0].data.items[0].name, 'Pastor David Miller');
}

// 5. Move regenerates ID if destination already has a block with the same ID
{
  const staff = makeStaffBlock('dup_id');
  const home = makePage('home', '/', [staff]);
  const about = makePage('about', '/about', [{ ...richTextBlock, id: 'dup_id' }]);

  const res = transferSectionBetweenPages({
    sourcePage: home,
    targetPage: about,
    blockId: 'dup_id',
    mode: 'move',
    idFactory: () => 'resolved_unique_id',
  });
  assert.equal(res.ok, true);
  if (!res.ok) throw new Error('expected ok');
  assert.equal(res.transferredBlock.id, 'resolved_unique_id');
  assert.deepEqual(
    res.targetPage.draftBlocks.map(b => b.id),
    ['dup_id', 'resolved_unique_id']
  );
}

// 6. Rejects same-page transfer, missing block, and full destination page (50 blocks)
{
  const staff = makeStaffBlock('staff_1');
  const home = makePage('home', '/', [staff]);

  const samePageRes = transferSectionBetweenPages({
    sourcePage: home,
    targetPage: home,
    blockId: 'staff_1',
    mode: 'move',
  });
  assert.equal(samePageRes.ok, false);

  const otherPage = makePage('about', '/about', []);
  const missingRes = transferSectionBetweenPages({
    sourcePage: home,
    targetPage: otherPage,
    blockId: 'nonexistent',
    mode: 'move',
  });
  assert.equal(missingRes.ok, false);

  const fullBlocks: SiteBlock[] = Array.from({ length: MAX_BLOCKS_PER_PAGE }, (_, i) => ({
    ...richTextBlock,
    id: `blk_${i}`,
  }));
  const fullPage = makePage('full', '/full', fullBlocks);
  const fullRes = transferSectionBetweenPages({
    sourcePage: home,
    targetPage: fullPage,
    blockId: 'staff_1',
    mode: 'move',
  });
  assert.equal(fullRes.ok, false);
  assert.match(fullRes.error, /maximum/i);
}

// 7. validateSavedSectionInput & sanitizeSavedSectionDoc & instantiateSavedSectionForPage
{
  const emptyName = validateSavedSectionInput({ name: '   ', block: makeStaffBlock() });
  assert.equal(emptyName.ok, false);
  assert.equal(emptyName.field, 'name');

  const invalidBlock = validateSavedSectionInput({
    name: 'Bad Block',
    block: { id: 'x', type: 'not_a_real_type', visible: true, data: {} },
  });
  assert.equal(invalidBlock.ok, false);
  assert.equal(invalidBlock.field, 'block');

  const valid = validateSavedSectionInput({
    name: '  Leadership Team  ',
    description: '  Main pastoral staff cards  ',
    block: makeStaffBlock('staff_orig'),
  });
  assert.equal(valid.ok, true);
  if (!valid.ok) throw new Error('expected valid');
  assert.equal(valid.name, 'Leadership Team');
  assert.equal(valid.description, 'Main pastoral staff cards');
  assert.equal(valid.block.type, 'staff_grid');

  const savedDoc: SiteSavedSection | null = sanitizeSavedSectionDoc({
    id: 'sec_123',
    name: valid.name,
    description: valid.description,
    block: valid.block,
    sourcePageId: 'home',
    sourcePageTitle: 'Home',
    sourcePageSlug: '/',
    createdAt: '2027-01-01T10:00:00.000Z',
    updatedAt: '2027-01-01T10:00:00.000Z',
  });
  assert.ok(savedDoc);
  assert.equal(savedDoc!.blockType, 'staff_grid');

  const instantiated = instantiateSavedSectionForPage(
    savedDoc!,
    [makeStaffBlock('staff_orig')],
    () => 'staff_instantiated_1'
  );
  assert.equal(instantiated.ok, true);
  if (!instantiated.ok) throw new Error('expected ok');
  assert.equal(instantiated.block.id, 'staff_instantiated_1');
  assert.equal(instantiated.block.data.items.length, 2);
}

// 8. Summaries and default names
{
  const staff = makeStaffBlock();
  assert.equal(getBlockContentSummary(staff), '2 staff members');
  assert.equal(getDefaultSavedSectionName(staff, 'Leadership & Staff'), 'Meet Our Leadership');
  assert.equal(
    getDefaultSavedSectionName({ ...staff, heading: '' }, 'Leadership & Staff'),
    'Leadership & Staff'
  );
}

console.log('✓ All siteSections tests passed!');

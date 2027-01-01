/**
 * Pure helpers for saving reusable website sections and moving/copying
 * sections between pages in Website Studio (shared by UI and Express API).
 */
import { sanitizeSiteBlocks } from './siteValidation';
import type {
  SiteBlock,
  SiteBlockType,
  SitePage,
  SiteSavedSection,
  SiteSectionInsertPosition,
  SiteSectionTransferMode,
} from '../types/siteBuilder';

export const MAX_SAVED_SECTIONS_PER_CHURCH = 100;
export const MAX_BLOCKS_PER_PAGE = 50;
export const MAX_SAVED_SECTION_NAME_LENGTH = 100;
export const MAX_SAVED_SECTION_DESCRIPTION_LENGTH = 240;

const defaultBlockIdFactory = (type: SiteBlockType): string => {
  const prefix = type.replace(/^tool_/, '').replace(/[^a-z0-9]/gi, '').slice(0, 12) || 'blk';
  const rand = Math.random().toString(36).slice(2, 8);
  return `${prefix}_${Date.now().toString(36)}_${rand}`;
};

function deepClone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value));
}

/**
 * Generates a unique block ID that does not collide with `existingIds`.
 */
export function generateUniqueBlockId(
  type: SiteBlockType,
  existingIds: Set<string>,
  idFactory: (type: SiteBlockType) => string = defaultBlockIdFactory
): string {
  for (let attempt = 0; attempt < 20; attempt++) {
    const candidate = idFactory(type);
    if (candidate && !existingIds.has(candidate)) {
      return candidate;
    }
  }
  let suffix = 1;
  while (existingIds.has(`${type}_${Date.now()}_${suffix}`)) suffix += 1;
  return `${type}_${Date.now()}_${suffix}`;
}

/**
 * Deep-clones a SiteBlock and assigns a guaranteed fresh unique ID.
 */
export function cloneSiteBlockWithFreshId(
  block: SiteBlock,
  existingIds: Iterable<string> = [],
  idFactory: (type: SiteBlockType) => string = defaultBlockIdFactory
): SiteBlock {
  const forbidden = new Set<string>(existingIds);
  if (block.id) forbidden.add(block.id);
  const cloned = deepClone(block);
  cloned.id = generateUniqueBlockId(cloned.type, forbidden, idFactory);
  return cloned;
}

/**
 * Computes a short, user-facing summary of a section's contents for library cards & modals.
 */
export function getBlockContentSummary(block: SiteBlock): string {
  const items = Array.isArray(block.data?.items) ? block.data.items : null;
  if (block.type === 'staff_grid') {
    const count = items?.length ?? 0;
    return count === 0 ? 'No staff added yet' : `${count} staff ${count === 1 ? 'member' : 'members'}`;
  }
  if (block.type === 'ministries_grid') {
    const count = items?.length ?? 0;
    return count === 0 ? 'No items yet' : `${count} ${count === 1 ? 'ministry' : 'ministries'}`;
  }
  if (block.type === 'photo_cards') {
    const count = items?.length ?? 0;
    return count === 0 ? 'No cards yet' : `${count} ${count === 1 ? 'card' : 'cards'}`;
  }
  if (block.type === 'history_timeline') {
    const count = items?.length ?? 0;
    return count === 0 ? 'No milestones yet' : `${count} ${count === 1 ? 'milestone' : 'milestones'}`;
  }
  if (block.type === 'beliefs_accordion') {
    const count = items?.length ?? 0;
    return count === 0 ? 'No beliefs yet' : `${count} ${count === 1 ? 'belief' : 'beliefs'}`;
  }
  if (block.type === 'next_steps') {
    const count = items?.length ?? 0;
    return count === 0 ? 'No steps yet' : `${count} ${count === 1 ? 'step' : 'steps'}`;
  }
  if (block.type === 'button_links') {
    const links = Array.isArray(block.data?.links) ? block.data.links : items || [];
    const count = links.length;
    return count === 0 ? 'No links yet' : `${count} ${count === 1 ? 'link' : 'links'}`;
  }
  if (block.type === 'social_links') {
    return block.data?.source === 'custom' ? 'Custom social links' : 'Synced church social links';
  }
  return '';
}

/**
 * Computes a helpful default name when saving a section to the library.
 */
export function getDefaultSavedSectionName(block: SiteBlock, fallbackTypeLabel: string): string {
  const raw = String(block.heading || '').trim() || String(fallbackTypeLabel || '').trim() || 'Saved Section';
  return raw.slice(0, MAX_SAVED_SECTION_NAME_LENGTH);
}

export type SavedSectionValidationResult =
  | {
      ok: true;
      name: string;
      description: string;
      block: SiteBlock;
      error?: undefined;
      field?: undefined;
    }
  | {
      ok: false;
      error: string;
      field: 'name' | 'block';
    };

/**
 * Validates and sanitizes payload when saving a section to the church's Saved Sections library.
 */
export function validateSavedSectionInput(input: {
  name?: unknown;
  description?: unknown;
  block?: unknown;
}): SavedSectionValidationResult {
  const name = String(input.name ?? '').trim();
  if (!name) {
    return {
      ok: false,
      field: 'name',
      error: 'Enter a name for this saved section.',
    };
  }
  const cleanName = name.slice(0, MAX_SAVED_SECTION_NAME_LENGTH);
  const cleanDescription =
    typeof input.description === 'string'
      ? input.description.trim().slice(0, MAX_SAVED_SECTION_DESCRIPTION_LENGTH)
      : '';

  const sanitized = sanitizeSiteBlocks(input.block ? [input.block] : []);
  if (sanitized.length === 0) {
    return {
      ok: false,
      field: 'block',
      error: 'Invalid or unsupported section data.',
    };
  }

  return {
    ok: true,
    name: cleanName,
    description: cleanDescription,
    block: deepClone(sanitized[0]),
  };
}

/**
 * Normalizes a persisted saved section document into a safe SiteSavedSection shape.
 */
export function sanitizeSavedSectionDoc(raw: any): SiteSavedSection | null {
  if (!raw || typeof raw !== 'object') return null;
  const id = String(raw.id || '').trim();
  const name = String(raw.name || '').trim().slice(0, MAX_SAVED_SECTION_NAME_LENGTH);
  if (!id || !name) return null;

  const sanitizedBlocks = sanitizeSiteBlocks(raw.block ? [raw.block] : []);
  if (sanitizedBlocks.length === 0) return null;

  const block = sanitizedBlocks[0];
  const createdAt = typeof raw.createdAt === 'string' && raw.createdAt ? raw.createdAt : new Date().toISOString();
  const updatedAt = typeof raw.updatedAt === 'string' && raw.updatedAt ? raw.updatedAt : createdAt;

  return {
    id,
    name,
    ...(typeof raw.description === 'string' && raw.description.trim()
      ? { description: raw.description.trim().slice(0, MAX_SAVED_SECTION_DESCRIPTION_LENGTH) }
      : {}),
    blockType: block.type,
    block,
    ...(typeof raw.sourcePageId === 'string' && raw.sourcePageId.trim()
      ? { sourcePageId: raw.sourcePageId.trim().slice(0, 80) }
      : {}),
    ...(typeof raw.sourcePageTitle === 'string' && raw.sourcePageTitle.trim()
      ? { sourcePageTitle: raw.sourcePageTitle.trim().slice(0, 100) }
      : {}),
    ...(typeof raw.sourcePageSlug === 'string' && raw.sourcePageSlug.trim()
      ? { sourcePageSlug: raw.sourcePageSlug.trim().slice(0, 120) }
      : {}),
    createdAt,
    updatedAt,
  };
}

/**
 * Resolves the insertion index on a destination page for top, after_hero, or bottom placement.
 */
export function resolveSectionInsertIndex(
  targetBlocks: SiteBlock[],
  position: SiteSectionInsertPosition = 'bottom'
): number {
  if (position === 'top') return 0;
  if (position === 'after_hero') {
    return targetBlocks.length > 0 && targetBlocks[0]?.type === 'hero' ? 1 : 0;
  }
  return targetBlocks.length;
}

export type TransferSectionResult =
  | {
      ok: true;
      sourcePage: SitePage;
      targetPage: SitePage;
      transferredBlock: SiteBlock;
      sourcePageChanged: boolean;
      insertedIndex: number;
      error?: undefined;
    }
  | {
      ok: false;
      error: string;
    };

/**
 * Atomically computes the resulting source and target pages when moving or copying a section
 * from `sourcePage` to `targetPage`.
 */
export function transferSectionBetweenPages(params: {
  sourcePage: SitePage;
  targetPage: SitePage;
  blockId: string;
  mode: SiteSectionTransferMode;
  position?: SiteSectionInsertPosition;
  nowIso?: string;
  idFactory?: (type: SiteBlockType) => string;
}): TransferSectionResult {
  const {
    sourcePage,
    targetPage,
    blockId,
    mode,
    position = 'bottom',
    nowIso = new Date().toISOString(),
    idFactory = defaultBlockIdFactory,
  } = params;

  if (!sourcePage || !targetPage) {
    return { ok: false, error: 'Source and destination pages are required.' };
  }
  if (sourcePage.id === targetPage.id) {
    return { ok: false, error: 'Choose a different destination page.' };
  }

  const sourceBlocks = Array.isArray(sourcePage.draftBlocks) ? sourcePage.draftBlocks : [];
  const sourceIdx = sourceBlocks.findIndex(b => b.id === blockId);
  if (sourceIdx < 0) {
    return { ok: false, error: 'That section could not be found on the current page.' };
  }

  const targetBlocks = Array.isArray(targetPage.draftBlocks) ? targetPage.draftBlocks : [];
  if (targetBlocks.length >= MAX_BLOCKS_PER_PAGE) {
    return {
      ok: false,
      error: `Destination page already has the maximum of ${MAX_BLOCKS_PER_PAGE} sections. Remove a section before adding another.`,
    };
  }

  const sanitizedList = sanitizeSiteBlocks([sourceBlocks[sourceIdx]]);
  if (sanitizedList.length === 0) {
    return { ok: false, error: 'Section data is invalid and cannot be transferred.' };
  }

  const existingTargetIds = new Set(targetBlocks.map(b => b.id));
  const sanitizedBlock = deepClone(sanitizedList[0]);

  let transferredBlock: SiteBlock;
  if (mode === 'copy') {
    transferredBlock = cloneSiteBlockWithFreshId(sanitizedBlock, existingTargetIds, idFactory);
  } else {
    transferredBlock = deepClone(sanitizedBlock);
    if (!transferredBlock.id || existingTargetIds.has(transferredBlock.id)) {
      transferredBlock.id = generateUniqueBlockId(transferredBlock.type, existingTargetIds, idFactory);
    }
  }

  const insertedIndex = resolveSectionInsertIndex(targetBlocks, position);
  const nextTargetBlocks = [...targetBlocks];
  nextTargetBlocks.splice(insertedIndex, 0, transferredBlock);

  const nextTargetPage: SitePage = {
    ...targetPage,
    draftBlocks: nextTargetBlocks,
    updatedAt: nowIso,
  };

  const sourcePageChanged = mode === 'move';
  const nextSourcePage: SitePage = sourcePageChanged
    ? {
        ...sourcePage,
        draftBlocks: sourceBlocks.filter((_, idx) => idx !== sourceIdx),
        updatedAt: nowIso,
      }
    : sourcePage;

  return {
    ok: true,
    sourcePage: nextSourcePage,
    targetPage: nextTargetPage,
    transferredBlock,
    sourcePageChanged,
    insertedIndex,
  };
}

/**
 * Instantiates a fresh, sanitized copy of a saved section ready to insert onto a page.
 */
export function instantiateSavedSectionForPage(
  saved: SiteSavedSection,
  targetBlocks: SiteBlock[],
  idFactory: (type: SiteBlockType) => string = defaultBlockIdFactory
): { ok: true; block: SiteBlock; error?: undefined } | { ok: false; error: string } {
  if (targetBlocks.length >= MAX_BLOCKS_PER_PAGE) {
    return {
      ok: false,
      error: `This page already has the maximum of ${MAX_BLOCKS_PER_PAGE} sections. Remove a section first.`,
    };
  }
  const sanitized = sanitizeSiteBlocks([saved.block]);
  if (sanitized.length === 0) {
    return { ok: false, error: 'Saved section data is invalid.' };
  }
  const existingIds = new Set(targetBlocks.map(b => b.id));
  const block = cloneSiteBlockWithFreshId(sanitized[0], existingIds, idFactory);
  return { ok: true, block };
}

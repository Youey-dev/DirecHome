import { readFileSync } from 'fs';
import { filtersFromSearch, filtersToSearch, PROPERTY_TYPE_OPTIONS, type BrowseFilters } from '../src/lib/browseFilters';
import { draftHasContent, draftStep, guestDraftWins, resumeStep, STEP_ORDER } from '../src/lib/listingDraft';
import { readGuestSaved, writeGuestSaved } from '../src/lib/guestSaved';
import { similarHomes } from '../src/lib/similarHomes';
import { photoCaption } from '../src/lib/photoCaption';
import type { Listing } from '../src/types/listing';

export function runBrowseTests() {
  console.log('🧪 Testing browse filters, drafts and similar homes...');
  const ok = (cond: boolean, what: string) => {
    if (!cond) throw new Error(`Browse: ${what}`);
  };
  const codes = ['BC', 'AB', 'ON'];

  // Filters survive a trip through the page address
  const full: BrowseFilters = {
    query: 'Fort St. John & area', province: 'BC', propertyType: 'Condo / Apartment', minPrice: 100000, maxPrice: 500000,
    minBeds: 2, minBaths: 1.5, agentsOnly: true, sort: 'price_asc', view: 'list',
  };
  ok(JSON.stringify(filtersFromSearch(filtersToSearch(full), codes)) === JSON.stringify(full), 'filters come back from the address unchanged');
  ok(filtersToSearch({}) === '' && filtersToSearch({ sort: 'newest', view: 'split' }) === '', 'no filters leaves a clean address');
  const bad = filtersFromSearch('?province=ZZ&type=castle&min=abc&max=-5&beds=999&sort=x&view=y&agents=no', codes);
  ok(Object.values(bad).every((v) => v === undefined), 'unknown values are ignored');

  // Every type a seller can pick in the listing form must be findable by buyers (Condo and Acreage once were not)
  const wizard = readFileSync(new URL('../src/pages/WizardPage.tsx', import.meta.url), 'utf8');
  for (const { value } of PROPERTY_TYPE_OPTIONS) {
    ok(wizard.includes(`'${value}'`), `the listing form offers "${value}"`);
    ok(filtersFromSearch(filtersToSearch({ propertyType: value }), codes).propertyType === value, `"${value}" can be filtered`);
  }

  // Opening the form isn't a draft
  ok(!draftHasContent(null) && !draftHasContent({}), 'nothing is not a draft');
  ok(!draftHasContent({ bedrooms: 3, bathrooms: 2, parkingSpaces: 1, price: 0, city: ' ', photos: [] }), 'starting values are not a draft');
  ok(draftHasContent({ city: 'Langley' }) && draftHasContent({ price: 500000 }), 'typed fields are a draft');

  // Similar homes
  const home = (id: string, city: string, province: string, price: number, extra: Partial<Listing> = {}) =>
    ({ id, city, province, price, status: 'live', ...extra }) as Listing;
  const me = home('me', 'Langley', 'BC', 800000);
  const ids = similarHomes(me, [
    me, home('far', 'Kelowna', 'BC', 800000), home('near', 'langley', 'BC', 1200000), home('nearer', 'Langley', 'BC', 850000),
    home('ab', 'Calgary', 'AB', 800000), home('sold', 'Langley', 'BC', 800000, { status: 'sold' }),
    home('sample', 'Langley', 'BC', 800000, { isExample: true }),
  ]).map((l) => l.id);
  ok(ids.join() === 'nearer,near,far', `same city first, then closest in price (got ${ids.join()})`);

  // File names never show as captions
  for (const c of ['IMG_2231', 'DSC01234', '20261103_142210', 'PXL_20261103', 'a8f3e9c1b2', '', null]) ok(photoCaption(c) === null, `"${c}" is hidden`);
  ok(photoCaption('Kitchen with island') === 'Kitchen with island', 'real captions stay');
  // Signing in keeps the newest draft
  ok(guestDraftWins({ city: 'Langley', savedAt: 2 }, null), 'a signed-out draft follows the person into their account');
  ok(guestDraftWins({ city: 'Langley', savedAt: 2 }, { city: 'Surrey' }), 'an old account draft never replaces the one just written');
  ok(!guestDraftWins({ city: 'Langley', savedAt: 1 }, { city: 'Surrey', savedAt: 2 }), 'a newer account draft is kept');
  ok(!guestDraftWins({ bedrooms: 3 }, { city: 'Surrey' }), 'an empty form never replaces a draft');

  // Coming back to a draft reopens the step it was left on
  ok(resumeStep(6, 2) === 6 && resumeStep(2, 0) === 2, 'the saved step reopens');
  ok(resumeStep(6, 0) === 2 && resumeStep(4, 0) === 4, 'missing photos reopen the photo step, only at the end');
  ok(draftStep({ step: 3 }) === 2 && draftStep({ step: 4 }) === 4, 'drafts from the old step order reopen on the right step');
  ok(draftStep({ step: 3, stepOrder: STEP_ORDER }) === 3 && draftStep({}) === 1, 'new drafts keep their step');
  ok(resumeStep(undefined, 5) === 1 && resumeStep(99, 5) === 6, 'odd values are handled');

  // Homes saved without an account: kept on the device, and never a crash when storage is blocked or damaged
  const g = globalThis as { localStorage?: unknown };
  const before = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  const use = (value: unknown) => Object.defineProperty(g, 'localStorage', { value, configurable: true, writable: true });
  try {
    const kept = new Map<string, string>();
    use({ getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => void kept.set(k, v), removeItem: (k: string) => void kept.delete(k) });
    ok(writeGuestSaved(['a', 'b', 'a']) && readGuestSaved().join() === 'a,b', 'saved homes are read back once each');
    ok(writeGuestSaved([]) && kept.size === 0, 'removing the last saved home clears the device');
    kept.set('om-guest-saved', '{broken');
    ok(readGuestSaved().length === 0, 'damaged saved homes read as none');
    use({ getItem: () => { throw new Error('blocked'); }, setItem: () => { throw new Error('blocked'); } });
    ok(readGuestSaved().length === 0 && !writeGuestSaved(['a']), 'blocked storage is reported, not a crash');
  } finally {
    if (before) Object.defineProperty(globalThis, 'localStorage', before);
    else delete g.localStorage;
  }

  console.log('   ✓ Browse filters, drafts, similar homes and captions passed\n');
}

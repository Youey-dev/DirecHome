/** Small helpers for the listing form's saved draft. */

/** Fields a person has to fill in themselves (the rest have starting values, like 3 bedrooms). */
const TYPED_FIELDS = [
  'streetAddress', 'unitNumber', 'city', 'province', 'postalCode', 'neighborhood', 'price', 'sqft', 'lotSqft', 'lotAcres',
  'yearBuilt', 'propertyTaxesAnnual', 'headline', 'description', 'neighborhoodHighlights', 'upgradesInput', 'inclusionsInput',
  'ownerFirstName', 'ownerLoves',
] as const;

/**
 * True once the person has actually entered something. Just opening the form isn't a draft, so
 * the menu shouldn't offer to "Resume" it.
 */
export function draftHasContent(draft: Record<string, unknown> | null | undefined): boolean {
  if (!draft) return false;
  if (draft.id) return true;
  if (Array.isArray(draft.photos) && draft.photos.length > 0) return true;
  return TYPED_FIELDS.some((k) => {
    const v = draft[k];
    return typeof v === 'string' ? v.trim() !== '' : typeof v === 'number' && v > 0;
  });
}

/**
 * Which draft to keep when someone signs in and both they and the signed-out visitor have one:
 * the most recently saved. Drafts from before we stored the time count as older.
 */
export function guestDraftWins(guest: Record<string, unknown> | null, own: Record<string, unknown> | null): boolean {
  if (!draftHasContent(guest)) return false;
  if (!draftHasContent(own)) return true;
  return (Number(guest?.savedAt) || 0) >= (Number(own?.savedAt) || 0);
}

/** The order of the form's steps. Goes up when they move, so older drafts reopen in the right place. */
export const STEP_ORDER = 2;

/**
 * The step a draft was left on, in today's order. The first order was address, details, photos,
 * then the rest; now it's the home, photos, details, and the street address near the end.
 */
export function draftStep(draft: Record<string, unknown>): number {
  const step = Math.trunc(Number(draft.step)) || 1;
  return draft.stepOrder !== STEP_ORDER && step === 3 ? 2 : step;
}

/** The step to reopen a draft at. The review step needs photos, which can be missing (storage blocked). */
export function resumeStep(savedStep: unknown, photoCount: number): number {
  const step = Math.min(6, Math.max(1, Math.trunc(Number(savedStep)) || 1));
  return step === 6 && photoCount < 2 ? 2 : step;
}

const PREFILL_KEY = 'om-listing-prefill';

export interface ListingPrefill {
  price?: number;
  province?: string;
}

/** Numbers from the savings estimator, handed to the listing form ("Start my listing at this price"). */
export function savePrefill(p: ListingPrefill): void {
  try {
    sessionStorage.setItem(PREFILL_KEY, JSON.stringify(p));
  } catch {
    /* storage blocked: the form just starts empty */
  }
}

/** Reads the numbers once, then forgets them. */
export function takePrefill(): ListingPrefill | null {
  try {
    const raw = sessionStorage.getItem(PREFILL_KEY);
    if (!raw) return null;
    sessionStorage.removeItem(PREFILL_KEY);
    const p = JSON.parse(raw) as ListingPrefill;
    return {
      price: typeof p.price === 'number' && p.price > 0 ? p.price : undefined,
      province: typeof p.province === 'string' ? p.province : undefined,
    };
  } catch {
    return null;
  }
}

/** Small helpers for the listing form's saved draft. */

/** Fields a person has to fill in themselves (the rest have starting values, like 3 bedrooms). */
const TYPED_FIELDS = [
  'streetAddress', 'unitNumber', 'city', 'province', 'postalCode', 'neighborhood', 'price', 'sqft', 'lotSqft', 'lotAcres',
  'yearBuilt', 'propertyTaxesAnnual', 'headline', 'description', 'neighborhoodHighlights', 'upgradesInput', 'inclusionsInput',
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

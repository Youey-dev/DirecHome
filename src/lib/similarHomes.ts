import type { Listing } from '../types/listing';

/**
 * Other homes a buyer looking at this one may like: same city first, then same province,
 * closest in price. Homes from other provinces are never shown.
 */
export function similarHomes(listing: Listing, all: Listing[], max = 3): Listing[] {
  const city = listing.city.trim().toLowerCase();
  const gap = (l: Listing) => Math.abs(l.price - listing.price);
  const elsewhere = (l: Listing) => Number(l.city.trim().toLowerCase() !== city);
  return all
    .filter((l) => l.id !== listing.id && l.status === 'live' && !l.isExample && l.province === listing.province)
    .sort((a, b) => elsewhere(a) - elsewhere(b) || gap(a) - gap(b))
    .slice(0, max);
}

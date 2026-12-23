/**
 * The browse page's filters, and how they read in the page address
 * (/browse?province=AB&type=condo&max=500000). Keeping them in the address means the Back
 * button, a refresh and a shared link all bring the same search back.
 */
import type { PropertyType } from '../types/listing';

/** Every home type a seller can choose, with the words buyers see. The one list for every filter. */
export const PROPERTY_TYPE_OPTIONS: { value: PropertyType; slug: string; label: string }[] = [
  { value: 'Single Family Detached', slug: 'house', label: 'Detached house' },
  { value: 'Townhouse', slug: 'townhouse', label: 'Townhouse' },
  { value: 'Condo / Apartment', slug: 'condo', label: 'Condo or apartment' },
  { value: 'Duplex / Half-Duplex', slug: 'duplex', label: 'Duplex or half-duplex' },
  { value: 'Acreage / Farm', slug: 'acreage', label: 'Acreage or farm' },
];

export type BrowseSort = 'newest' | 'price_asc' | 'price_desc';
export type BrowseView = 'split' | 'list' | 'map';

export interface BrowseFilters {
  query?: string;
  province?: string;
  propertyType?: string;
  minPrice?: number;
  maxPrice?: number;
  minBeds?: number;
  minBaths?: number;
  agentsOnly?: boolean;
  sort?: BrowseSort;
  view?: BrowseView;
}

/** "?province=AB&type=condo", or '' when nothing is filtered. */
export function filtersToSearch(f: BrowseFilters): string {
  const p = new URLSearchParams();
  if (f.query?.trim()) p.set('q', f.query.trim());
  if (f.province) p.set('province', f.province);
  const type = PROPERTY_TYPE_OPTIONS.find((o) => o.value === f.propertyType);
  if (type) p.set('type', type.slug);
  if (f.minPrice) p.set('min', String(f.minPrice));
  if (f.maxPrice) p.set('max', String(f.maxPrice));
  if (f.minBeds) p.set('beds', String(f.minBeds));
  if (f.minBaths) p.set('baths', String(f.minBaths));
  if (f.agentsOnly) p.set('agents', '1');
  if (f.sort && f.sort !== 'newest') p.set('sort', f.sort);
  if (f.view && f.view !== 'split') p.set('view', f.view);
  const s = p.toString();
  return s ? `?${s}` : '';
}

/** Reads the filters back. Anything unknown or malformed is ignored, never an error. */
export function filtersFromSearch(search: string, provinceCodes: readonly string[]): BrowseFilters {
  const p = new URLSearchParams(search);
  const positive = (key: string, max: number): number | undefined => {
    const n = Number(p.get(key));
    return Number.isFinite(n) && n > 0 && n <= max ? n : undefined;
  };
  const province = p.get('province')?.toUpperCase();
  const sort = p.get('sort');
  const view = p.get('view');
  return {
    query: p.get('q')?.slice(0, 100) || undefined,
    province: province && provinceCodes.includes(province) ? province : undefined,
    propertyType: PROPERTY_TYPE_OPTIONS.find((o) => o.slug === p.get('type'))?.value,
    minPrice: positive('min', 100_000_000),
    maxPrice: positive('max', 100_000_000),
    minBeds: positive('beds', 20),
    minBaths: positive('baths', 20),
    agentsOnly: p.get('agents') === '1' || undefined,
    sort: sort === 'price_asc' || sort === 'price_desc' ? sort : undefined,
    view: view === 'list' || view === 'map' ? view : undefined,
  };
}

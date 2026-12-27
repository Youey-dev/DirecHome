/**
 * Homes saved by visitors without an account. Kept on this device only; when they sign in or
 * sign up, the homes move to their account (see DataStore.adoptGuestSaved).
 */
const KEY = 'om-guest-saved';
const MAX = 200;

export function readGuestSaved(): string[] {
  try {
    const list = JSON.parse(localStorage.getItem(KEY) ?? '[]');
    return Array.isArray(list) ? [...new Set(list.filter((x): x is string => typeof x === 'string' && x !== ''))] : [];
  } catch {
    return [];
  }
}

/** False when the browser blocks storage, so the caller can say the home wasn't kept. */
export function writeGuestSaved(ids: string[]): boolean {
  try {
    if (ids.length) localStorage.setItem(KEY, JSON.stringify(ids.slice(-MAX)));
    else localStorage.removeItem(KEY);
    return true;
  } catch {
    return false;
  }
}

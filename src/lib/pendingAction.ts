/**
 * What a visitor was about to do when we asked them to sign in (request a viewing, make an
 * offer, save a home...). Kept on this device for an hour, because confirming an email address
 * opens the site again in a new tab. Once they're signed in, it carries on by itself.
 */
export type PendingActionKind = 'viewing' | 'offer' | 'report' | 'save';
interface PendingAction {
  listingId: string;
  action: PendingActionKind;
  savedAt: number;
}

const KEY = 'om-pending-action';
const MAX_AGE_MS = 60 * 60 * 1000;

export function savePendingAction(listingId: string, action: PendingActionKind): void {
  try {
    localStorage.setItem(KEY, JSON.stringify({ listingId, action, savedAt: Date.now() }));
  } catch {
    /* storage blocked: they'll need to press the button again */
  }
}

/** Reads the waiting action and forgets it, if `matches` says it's the caller's to handle. */
export function takePendingAction(matches: (a: PendingAction) => boolean): PendingAction | null {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return null;
    const p = JSON.parse(raw) as PendingAction;
    if (!p?.listingId || Date.now() - p.savedAt > MAX_AGE_MS) {
      localStorage.removeItem(KEY);
      return null;
    }
    if (!matches(p)) return null;
    localStorage.removeItem(KEY);
    return p;
  } catch {
    return null;
  }
}

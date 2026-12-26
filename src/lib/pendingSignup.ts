/**
 * Remembers, on this device, that someone created an account and still has to confirm their email.
 * If they close the window or the page reloads while they fetch the code, we can ask for it again.
 */
const KEY = 'om-pending-signup';
const MAX_AGE_MS = 24 * 60 * 60 * 1000;

export function savePendingSignup(email: string): void {
  try {
    localStorage.setItem(KEY, JSON.stringify({ email: email.trim().toLowerCase(), savedAt: Date.now() }));
  } catch {
    /* storage blocked: they can still sign in to get a new code */
  }
}

/** The email waiting to be confirmed, or null. */
export function readPendingSignup(): string | null {
  try {
    const p = JSON.parse(localStorage.getItem(KEY) ?? 'null') as { email?: unknown; savedAt?: unknown } | null;
    if (!p || typeof p.email !== 'string' || typeof p.savedAt !== 'number') return null;
    return Date.now() - p.savedAt < MAX_AGE_MS ? p.email : null;
  } catch {
    return null;
  }
}

export function clearPendingSignup(): void {
  try {
    localStorage.removeItem(KEY);
  } catch {
    /* nothing to clear */
  }
}

/**
 * True when this page was opened from the confirmation link in the sign-up email. Read once as the
 * app loads, because the sign-in library removes these details from the address right away.
 */
export const openedFromConfirmLink =
  typeof window !== 'undefined' && new URLSearchParams(window.location.hash.slice(1)).get('type') === 'signup';

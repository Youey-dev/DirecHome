import { useEffect, useRef } from 'react';

const FOCUSABLE = 'a[href], button:not([disabled]), input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

/** Open windows, innermost last: only the top one answers Escape and keeps the focus. */
const stack: symbol[] = [];
let pageOverflow = '';

/**
 * What every pop-up window needs: Escape closes it, Tab stays inside it, the page behind it
 * doesn't scroll, and focus returns to where it was afterwards.
 * Put the returned ref on the window's own element and give it role="dialog" and tabIndex={-1}.
 */
export function useDialog<T extends HTMLElement>(open: boolean, onClose: () => void) {
  const ref = useRef<T>(null);
  const close = useRef(onClose);
  close.current = onClose;

  useEffect(() => {
    if (!open) return;
    const me = Symbol('dialog');
    const before = document.activeElement as HTMLElement | null;
    if (stack.length === 0) {
      pageOverflow = document.body.style.overflow;
      document.body.style.overflow = 'hidden';
    }
    stack.push(me);
    // Focus the window itself, not a field: on phones that would pop the keyboard up
    if (!ref.current?.contains(document.activeElement)) ref.current?.focus({ preventScroll: true });

    const onKey = (e: KeyboardEvent) => {
      if (stack[stack.length - 1] !== me) return;
      if (e.key === 'Escape') {
        e.preventDefault();
        close.current();
        return;
      }
      if (e.key !== 'Tab' || !ref.current) return;
      const items = [...ref.current.querySelectorAll<HTMLElement>(FOCUSABLE)].filter((el) => el.getClientRects().length > 0);
      if (!items.length) {
        e.preventDefault();
        return;
      }
      const at = document.activeElement as HTMLElement | null;
      const first = items[0];
      const last = items[items.length - 1];
      const outside = !at || !ref.current.contains(at) || at === ref.current;
      if (e.shiftKey && (at === first || outside)) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && (at === last || outside)) {
        e.preventDefault();
        first.focus();
      }
    };
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('keydown', onKey);
      stack.splice(stack.indexOf(me), 1);
      if (stack.length === 0) document.body.style.overflow = pageOverflow;
      if (before?.isConnected) before.focus({ preventScroll: true });
    };
  }, [open]);

  return ref;
}

import React, { useState, useEffect } from 'react';
import { analyticsAllowed, analyticsAvailable, onOpenCookieSettings, readConsent, saveConsent } from '../lib/analytics';

interface CookieConsentBannerProps {
  onNavigateLegal: (tab: string) => void;
  /** The page has a button bar at the bottom on phones: sit above it. */
  aboveBar?: boolean;
}

export const CookieConsentBanner: React.FC<CookieConsentBannerProps> = ({ onNavigateLegal, aboveBar = false }) => {
  const [isVisible, setIsVisible] = useState(false);

  useEffect(() => {
    const unsub = onOpenCookieSettings(() => setIsVisible(true));
    if (!readConsent()) {
      // Show banner after brief delay
      const timer = setTimeout(() => setIsVisible(true), 1200);
      return () => { clearTimeout(timer); unsub(); };
    }
    return unsub;
  }, []);

  const choose = (analytics: boolean) => {
    saveConsent(analytics);
    setIsVisible(false);
  };

  if (!isVisible) return null;

  const allowed = analyticsAllowed();
  const quiet = 'px-3.5 bg-white hover:bg-mist border-[1.5px] border-slate-900 text-slate-900 text-[14px] font-semibold rounded-[10px] cursor-pointer min-h-[44px]';

  // Kept short, so it never hides the page. On a phone's listing page it sits above the
  // "Request a viewing" bar instead of covering it.
  return (
    <aside
      aria-label="Cookies and privacy"
      className={`fixed left-3 right-3 sm:left-6 sm:right-auto sm:max-w-[400px] z-40 bg-white text-slate-900 border border-hairline rounded-2xl px-4 py-3 shadow-xl animate-fade-in ${
        aboveBar ? 'bottom-[84px] lg:bottom-6' : 'bottom-3 sm:bottom-6'
      }`}
    >
      <p className="text-[14px] leading-snug text-slate-700">
        {analyticsAvailable
          ? 'We count visits with Google Analytics, never for ads.'
          : 'We only store what the site needs to work. No tracking.'}{' '}
        <button
          onClick={() => onNavigateLegal('privacy')}
          className="text-emerald-700 hover:text-slate-900 underline underline-offset-2 cursor-pointer"
        >
          Privacy policy
        </button>
      </p>
      <div className="flex items-center gap-2 mt-2">
        {analyticsAvailable ? (
          <>
            <button onClick={() => choose(allowed)} className={quiet}>
              {readConsent()?.analytics === false ? 'Keep it off' : 'OK'}
            </button>
            <button onClick={() => choose(!allowed)} className={quiet}>
              {allowed ? 'Turn it off' : 'Turn it on'}
            </button>
          </>
        ) : (
          <button onClick={() => choose(false)} className={quiet}>
            OK
          </button>
        )}
      </div>
    </aside>
  );
};

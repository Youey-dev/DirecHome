import React from 'react';

/**
 * The small logo: the same roof as the full mark (public/logo.png, used on printed signs), with
 * one tree so it stays readable at 16 to 40 pixels. Icons in public/ are drawn from this shape.
 */
export const LogoMark: React.FC<{ className?: string }> = ({ className = 'w-[36px] h-[30px]' }) => (
  <svg viewBox="0 0 72 58" className={className} aria-hidden="true" focusable="false">
    <path d="M36 1L71 30H61V57H11V30H1Z" fill="#0F5A40" />
    <path d="M36 17L49 34H44L53 46H39.5V57H32.5V46H19L28 34H23Z" fill="#fff" />
  </svg>
);

/** Logo and name, in the lettering of the lawn sign. */
export const Wordmark: React.FC<{ small?: boolean }> = ({ small = false }) => (
  <>
    <LogoMark className={small ? 'w-[31px] h-[25px]' : 'w-[36px] h-[29px]'} />
    <span className={`om-sign text-emerald-700 leading-none ${small ? 'text-[23px]' : 'text-[27px]'}`}>OwnersMarket</span>
  </>
);

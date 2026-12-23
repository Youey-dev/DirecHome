import React, { useEffect, useRef, useState } from 'react';
import { PhotoItem } from '../types/listing';
import { Camera, ChevronLeft, ChevronRight, X } from 'lucide-react';
import { useDialog } from '../hooks/useDialog';
import { photoCaption } from '../lib/photoCaption';

interface ListingGalleryProps {
  photos: PhotoItem[];
  title: string;
}

/**
 * Photos in a row that people swipe through, one at a time (the browser's own scrolling, so it
 * feels right on phones). Only the photos next to the one on screen are downloaded.
 */
const PhotoStrip: React.FC<{
  photos: PhotoItem[];
  title: string;
  index: number;
  onIndex: (i: number) => void;
  fit: 'cover' | 'contain';
  onOpen?: (i: number) => void;
}> = ({ photos, title, index, onIndex, fit, onOpen }) => {
  const ref = useRef<HTMLDivElement>(null);
  // The photo the strip is scrolled to, or on its way to
  const shown = useRef(-1);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  useEffect(() => {
    const el = ref.current;
    if (!el || shown.current === index) return;
    const near = shown.current >= 0 && Math.abs(shown.current - index) === 1;
    const calm = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    shown.current = index;
    el.scrollTo({ left: index * el.clientWidth, behavior: near && !calm ? 'smooth' : 'instant' });
  }, [index]);

  // Turning the phone changes the width: stay on the same photo
  useEffect(() => {
    const onResize = () => ref.current?.scrollTo({ left: shown.current * ref.current.clientWidth, behavior: 'instant' });
    window.addEventListener('resize', onResize);
    return () => {
      window.removeEventListener('resize', onResize);
      clearTimeout(timer.current);
    };
  }, []);

  const onScroll = () => {
    clearTimeout(timer.current);
    timer.current = setTimeout(() => {
      const el = ref.current;
      if (!el || !el.clientWidth) return;
      const i = Math.min(photos.length - 1, Math.max(0, Math.round(el.scrollLeft / el.clientWidth)));
      shown.current = i;
      onIndex(i);
    }, 90);
  };

  return (
    <div ref={ref} onScroll={onScroll} className="no-scrollbar flex h-full w-full overflow-x-auto overscroll-x-contain snap-x snap-mandatory">
      {photos.map((photo, i) => {
        const close = Math.abs(i - index) <= 1;
        const img = (
          <img
            src={close ? photo.url : undefined}
            alt={photoCaption(photo.caption) ?? `${title}, photo ${i + 1} of ${photos.length}`}
            referrerPolicy="no-referrer"
            decoding="async"
            fetchPriority={i === index ? 'high' : 'auto'}
            draggable={false}
            className={fit === 'cover' ? 'w-full h-full object-cover' : 'max-w-full max-h-full object-contain'}
          />
        );
        return (
          <div key={photo.id || i} aria-hidden={i !== index} className="w-full h-full shrink-0 snap-center snap-always flex items-center justify-center">
            {onOpen ? (
              <button type="button" tabIndex={i === index ? 0 : -1} onClick={() => onOpen(i)} aria-label={`Open photo ${i + 1} of ${photos.length}`} className="w-full h-full cursor-pointer">
                {img}
              </button>
            ) : (
              img
            )}
          </div>
        );
      })}
    </div>
  );
};

export const ListingGallery: React.FC<ListingGalleryProps> = ({ photos, title }) => {
  const [mobileIndex, setMobileIndex] = useState(0);
  const [modalOpen, setModalOpen] = useState(false);

  if (!photos || photos.length === 0) {
    return (
      <div className="w-full aspect-[16/9] bg-fern rounded-2xl flex items-center justify-center text-slate-600">
        <Camera className="w-8 h-8 mr-2" aria-hidden="true" />
        <span>No photos available</span>
      </div>
    );
  }

  const openLightbox = (index: number) => {
    setMobileIndex(index);
    setModalOpen(true);
  };

  return (
    <>
      {/* Phones: swipe through the photos, tap one to see it full screen */}
      <div className="md:hidden relative w-full aspect-[4/3] overflow-hidden rounded-2xl bg-fern">
        <PhotoStrip photos={photos} title={title} index={mobileIndex} onIndex={setMobileIndex} fit="cover" onOpen={openLightbox} />

        <div className="pointer-events-none absolute bottom-3 right-3 bg-white/90 text-slate-900 text-[13px] font-medium px-2.5 py-1 rounded-full tabular-nums">
          {mobileIndex + 1} / {photos.length}
        </div>

        {mobileIndex > 0 && (
          <button
            onClick={() => setMobileIndex(mobileIndex - 1)}
            className="absolute left-2 top-1/2 -translate-y-1/2 w-11 h-11 rounded-full bg-white/90 text-slate-900 flex items-center justify-center active:scale-90"
            aria-label="Previous photo"
          >
            <ChevronLeft className="w-5 h-5" aria-hidden="true" />
          </button>
        )}
        {mobileIndex < photos.length - 1 && (
          <button
            onClick={() => setMobileIndex(mobileIndex + 1)}
            className="absolute right-2 top-1/2 -translate-y-1/2 w-11 h-11 rounded-full bg-white/90 text-slate-900 flex items-center justify-center active:scale-90"
            aria-label="Next photo"
          >
            <ChevronRight className="w-5 h-5" aria-hidden="true" />
          </button>
        )}
      </div>

      {/* Desktop: one large photo and up to two smaller ones (>= md) */}
      <div className="hidden md:flex relative gap-3 h-[clamp(320px,38vw,500px)]">
        <button
          type="button"
          onClick={() => openLightbox(0)}
          aria-label={`Open photo 1 of ${photos.length}`}
          className={`${photos.length > 1 ? 'flex-[2]' : 'flex-1'} min-w-0 h-full cursor-pointer relative group overflow-hidden rounded-2xl bg-fern`}
        >
          <img
            src={photos[0].url}
            alt={`${title}, main photo`}
            referrerPolicy="no-referrer"
            fetchPriority="high"
            className="w-full h-full object-cover transition-transform duration-300 group-hover:scale-[1.02]"
          />
        </button>

        {photos.length > 1 && (
          <div className="flex-1 min-w-0 flex flex-col gap-3 h-full">
            {photos.slice(1, 3).map((photo, idx) => (
              <button
                type="button"
                key={photo.id || idx}
                onClick={() => openLightbox(idx + 1)}
                aria-label={`Open photo ${idx + 2} of ${photos.length}`}
                className="relative flex-1 min-h-0 cursor-pointer group overflow-hidden rounded-2xl bg-fern"
              >
                <img
                  src={photo.url}
                  alt={`${title}, photo ${idx + 2}`}
                  referrerPolicy="no-referrer"
                  className="w-full h-full object-cover transition-transform duration-300 group-hover:scale-[1.03]"
                />
              </button>
            ))}
          </div>
        )}

        {photos.length > 1 && (
          <button
            type="button"
            onClick={() => openLightbox(0)}
            className="absolute bottom-4 right-4 inline-flex items-center gap-2 min-h-[44px] px-4 rounded-full bg-white text-slate-900 text-[15px] font-semibold hover:bg-mist cursor-pointer"
          >
            <Camera className="w-4 h-4" aria-hidden="true" />
            See all {photos.length} photos
          </button>
        )}
      </div>

      {modalOpen && <Lightbox photos={photos} title={title} start={mobileIndex} onIndex={setMobileIndex} onClose={() => setModalOpen(false)} />}
    </>
  );
};

/** Full-screen photos: swipe, arrow keys, or the thumbnails; Escape closes. */
const Lightbox: React.FC<{ photos: PhotoItem[]; title: string; start: number; onIndex: (i: number) => void; onClose: () => void }> = ({
  photos,
  title,
  start,
  onIndex,
  onClose,
}) => {
  const [index, setIndex] = useState(start);
  const dialogRef = useDialog<HTMLDivElement>(true, onClose);
  const thumbs = useRef<HTMLDivElement>(null);
  const caption = photoCaption(photos[index]?.caption);
  const step = (by: number) => setIndex((i) => (i + by + photos.length) % photos.length);

  useEffect(() => {
    onIndex(index);
    const row = thumbs.current;
    const thumb = row?.children[index] as HTMLElement | undefined;
    if (row && thumb) row.scrollTo({ left: thumb.offsetLeft - row.clientWidth / 2 + thumb.clientWidth / 2, behavior: 'smooth' });
  }, [index]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'ArrowRight') step(1);
      else if (e.key === 'ArrowLeft') step(-1);
      else return;
      e.preventDefault();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, []);

  const arrow =
    'absolute top-1/2 -translate-y-1/2 w-12 h-12 rounded-full bg-black/50 hover:bg-black/75 text-white hidden sm:flex items-center justify-center cursor-pointer';

  return (
    <div
      ref={dialogRef}
      tabIndex={-1}
      role="dialog"
      aria-modal="true"
      aria-label={`Photos of ${title}`}
      className="fixed inset-0 z-50 bg-black flex flex-col outline-none animate-fadeIn [&_:focus-visible]:outline-white"
    >
      <div className="px-4 py-2 flex items-center justify-between gap-4 text-white">
        <div className="min-w-0 text-[15px] flex gap-3">
          <span className="tabular-nums font-semibold shrink-0" aria-live="polite">
            {index + 1} / {photos.length}
          </span>
          <span className="truncate text-white/80 hidden sm:block">{title}</span>
        </div>
        <button onClick={onClose} className="shrink-0 rounded-full hover:bg-white/10 h-11 w-11 flex items-center justify-center cursor-pointer" aria-label="Close photos">
          <X className="w-6 h-6" aria-hidden="true" />
        </button>
      </div>

      <div className="flex-1 min-h-0 relative">
        <PhotoStrip photos={photos} title={title} index={index} onIndex={setIndex} fit="contain" />
        {photos.length > 1 && (
          <>
            <button onClick={() => step(-1)} className={`${arrow} left-4`} aria-label="Previous photo">
              <ChevronLeft className="w-6 h-6" aria-hidden="true" />
            </button>
            <button onClick={() => step(1)} className={`${arrow} right-4`} aria-label="Next photo">
              <ChevronRight className="w-6 h-6" aria-hidden="true" />
            </button>
          </>
        )}
      </div>

      <div className="px-4 pt-3 pb-4">
        {caption && <p className="text-[14px] text-white/85 text-center mb-3">{caption}</p>}
        {photos.length > 1 && (
          <div ref={thumbs} className="no-scrollbar relative flex gap-2 overflow-x-auto w-fit max-w-full mx-auto p-1">
            {photos.map((p, i) => (
              <button
                key={p.id || i}
                onClick={() => setIndex(i)}
                aria-label={`Photo ${i + 1}`}
                aria-current={i === index}
                className={`w-16 h-12 rounded-md overflow-hidden shrink-0 cursor-pointer ${i === index ? 'ring-2 ring-white' : 'opacity-55 hover:opacity-100'}`}
              >
                <img src={p.thumbnailUrl || p.url} alt="" loading="lazy" referrerPolicy="no-referrer" className="w-full h-full object-cover" />
              </button>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};

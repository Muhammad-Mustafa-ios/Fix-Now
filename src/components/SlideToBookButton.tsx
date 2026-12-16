import React, { useEffect, useRef, useState } from 'react';
import { AlertCircle, Check, ChevronsRight, Loader2 } from 'lucide-react';

interface SlideToBookButtonProps {
  label?: string;
  onComplete: () => Promise<void> | void;
  disabled?: boolean;
}

type SlideStatus = 'idle' | 'submitting' | 'confirmed';

const TRACK_HEIGHT_PX = 56;
const HANDLE_SIZE_PX = 48;
const TRACK_PADDING_PX = 4;
const MOVE_COMPLETE_RATIO = 0.92;
const RELEASE_COMPLETE_RATIO = 0.84;

export const SlideToBookButton: React.FC<SlideToBookButtonProps> = ({
  label = 'Swipe to Book This Service',
  onComplete,
  disabled = false,
}) => {
  const trackRef = useRef<HTMLDivElement>(null);
  const isDraggingRef = useRef(false);
  const activePointerIdRef = useRef<number | null>(null);
  const startClientXRef = useRef(0);
  const dragXRef = useRef(0);
  const maxOffsetRef = useRef(0);
  const triggeredRef = useRef(false);
  const isMountedRef = useRef(true);
  const timersRef = useRef<number[]>([]);

  const [dragX, setDragX] = useState(0);
  const [maxOffset, setMaxOffset] = useState(0);
  const [isDragging, setIsDragging] = useState(false);
  const [status, setStatus] = useState<SlideStatus>('idle');
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const scheduleTimeout = (ms: number) =>
    new Promise<void>((resolve) => {
      const id = window.setTimeout(resolve, ms);
      timersRef.current.push(id);
    });

  useEffect(() => {
    isMountedRef.current = true;
    const measureTrack = () => {
      const el = trackRef.current;
      if (!el) return;
      const nextMax = Math.max(1, el.clientWidth - HANDLE_SIZE_PX - TRACK_PADDING_PX * 2);
      maxOffsetRef.current = nextMax;
      setMaxOffset(nextMax);
      if (triggeredRef.current) {
        dragXRef.current = nextMax;
        setDragX(nextMax);
      }
    };

    measureTrack();

    let observer: ResizeObserver | null = null;
    if (typeof ResizeObserver !== 'undefined' && trackRef.current) {
      observer = new ResizeObserver(measureTrack);
      observer.observe(trackRef.current);
    } else {
      window.addEventListener('resize', measureTrack);
    }

    return () => {
      isMountedRef.current = false;
      timersRef.current.forEach((id) => window.clearTimeout(id));
      timersRef.current = [];
      if (observer) {
        observer.disconnect();
      } else {
        window.removeEventListener('resize', measureTrack);
      }
    };
  }, []);

  const resetSlider = (nextError: string | null = null) => {
    if (!isMountedRef.current) return;
    triggeredRef.current = false;
    isDraggingRef.current = false;
    activePointerIdRef.current = null;
    dragXRef.current = 0;
    setDragX(0);
    setIsDragging(false);
    setStatus('idle');
    setErrorMessage(nextError);
  };

  const completeSlide = async () => {
    if (triggeredRef.current || disabled) return;
    triggeredRef.current = true;
    isDraggingRef.current = false;
    activePointerIdRef.current = null;
    setIsDragging(false);
    setErrorMessage(null);

    const targetEnd = maxOffsetRef.current;
    dragXRef.current = targetEnd;
    setDragX(targetEnd);
    setStatus('submitting');

    try {
      await Promise.resolve(onComplete());
      if (!isMountedRef.current) return;

      setStatus('confirmed');
      await scheduleTimeout(650);
      if (!isMountedRef.current) return;
      resetSlider(null);
    } catch (err) {
      const fallback = 'Could not start booking. Please try again.';
      const msg = err instanceof Error && err.message ? err.message : fallback;
      resetSlider(msg);
    }
  };

  const updateDragPosition = (clientX: number) => {
    if (!isDraggingRef.current || status !== 'idle' || triggeredRef.current) return;
    const clampedX = Math.min(
      maxOffsetRef.current,
      Math.max(0, clientX - startClientXRef.current)
    );
    dragXRef.current = clampedX;
    setDragX(clampedX);

    if (maxOffsetRef.current > 0 && clampedX / maxOffsetRef.current >= MOVE_COMPLETE_RATIO) {
      void completeSlide();
    }
  };

  const endDragInteraction = () => {
    if (!isDraggingRef.current) return;
    isDraggingRef.current = false;
    activePointerIdRef.current = null;
    setIsDragging(false);

    if (triggeredRef.current || status !== 'idle') return;

    const ratio = maxOffsetRef.current > 0 ? dragXRef.current / maxOffsetRef.current : 0;
    if (ratio >= RELEASE_COMPLETE_RATIO) {
      void completeSlide();
    } else {
      dragXRef.current = 0;
      setDragX(0);
    }
  };

  const updateDragPositionRef = useRef(updateDragPosition);
  updateDragPositionRef.current = updateDragPosition;
  const endDragInteractionRef = useRef(endDragInteraction);
  endDragInteractionRef.current = endDragInteraction;

  // Window-level pointer listeners guarantee smooth touch/mouse tracking even outside the handle
  useEffect(() => {
    if (!isDragging) return;

    const handleWindowPointerMove = (e: PointerEvent) => {
      if (activePointerIdRef.current !== null && e.pointerId !== activePointerIdRef.current) {
        return;
      }
      updateDragPositionRef.current(e.clientX);
    };

    const handleWindowPointerEnd = (e: PointerEvent) => {
      if (activePointerIdRef.current !== null && e.pointerId !== activePointerIdRef.current) {
        return;
      }
      endDragInteractionRef.current();
    };

    window.addEventListener('pointermove', handleWindowPointerMove);
    window.addEventListener('pointerup', handleWindowPointerEnd);
    window.addEventListener('pointercancel', handleWindowPointerEnd);

    return () => {
      window.removeEventListener('pointermove', handleWindowPointerMove);
      window.removeEventListener('pointerup', handleWindowPointerEnd);
      window.removeEventListener('pointercancel', handleWindowPointerEnd);
    };
  }, [isDragging]);

  const handlePointerDown = (e: React.PointerEvent<HTMLButtonElement>) => {
    if (disabled || status !== 'idle' || triggeredRef.current) return;
    if (e.pointerType === 'mouse' && e.button !== 0) return;

    const el = trackRef.current;
    const measuredMax = el
      ? Math.max(1, el.clientWidth - HANDLE_SIZE_PX - TRACK_PADDING_PX * 2)
      : maxOffsetRef.current;
    maxOffsetRef.current = measuredMax;
    setMaxOffset(measuredMax);

    activePointerIdRef.current = e.pointerId;
    startClientXRef.current = e.clientX - dragXRef.current;
    isDraggingRef.current = true;
    setIsDragging(true);
    setErrorMessage(null);

    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // Window listeners handle tracking if pointer capture is unavailable
    }
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLButtonElement>) => {
    if (activePointerIdRef.current !== null && e.pointerId !== activePointerIdRef.current) {
      return;
    }
    updateDragPosition(e.clientX);
  };

  const finishDrag = (e: React.PointerEvent<HTMLButtonElement>) => {
    if (activePointerIdRef.current !== null && e.pointerId !== activePointerIdRef.current) {
      return;
    }
    try {
      if (e.currentTarget.hasPointerCapture(e.pointerId)) {
        e.currentTarget.releasePointerCapture(e.pointerId);
      }
    } catch {
      // Ignore
    }
    endDragInteraction();
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLButtonElement>) => {
    if (disabled || status !== 'idle' || triggeredRef.current) return;
    if (e.key === 'ArrowRight') {
      e.preventDefault();
      const step = Math.max(24, maxOffsetRef.current * 0.25);
      const nextX = Math.min(maxOffsetRef.current, dragXRef.current + step);
      dragXRef.current = nextX;
      setDragX(nextX);
      if (maxOffsetRef.current > 0 && nextX / maxOffsetRef.current >= RELEASE_COMPLETE_RATIO) {
        void completeSlide();
      }
    } else if (e.key === 'ArrowLeft') {
      e.preventDefault();
      dragXRef.current = 0;
      setDragX(0);
    }
  };

  const progress = maxOffset > 0 ? Math.min(1, Math.max(0, dragX / maxOffset)) : 0;
  const labelOpacity =
    status === 'idle' ? Math.max(0, 1 - progress * 1.45) : 1;

  const isLocked = disabled || status !== 'idle';

  return (
    <div className="w-full space-y-2">
      <div
        ref={trackRef}
        className={`relative w-full h-14 rounded-full overflow-hidden select-none shadow-xs transition-colors duration-200 ${
          status === 'confirmed'
            ? 'bg-[#22B14C]'
            : disabled
              ? 'bg-[#16803C]/60 cursor-not-allowed'
              : 'bg-[#16803C]'
        }`}
      >
        {/* Subtle progress sweep behind handle */}
        <div
          aria-hidden="true"
          style={{
            transform: `translateX(calc(-100% + ${dragX + HANDLE_SIZE_PX / 2 + TRACK_PADDING_PX}px))`,
          }}
          className={`absolute inset-y-0 left-0 w-full rounded-full bg-[#22B14C]/75 pointer-events-none ${
            isDragging
              ? 'transition-none'
              : 'transition-transform duration-300 ease-[cubic-bezier(0.16,1,0.3,1)]'
          }`}
        />

        {/* Centered instruction / status text */}
        <div
          aria-live="polite"
          style={{ opacity: labelOpacity }}
          className="absolute inset-0 flex items-center justify-center pl-14 pr-6 pointer-events-none transition-opacity duration-150"
        >
          <span className="text-white text-[13px] min-[380px]:text-sm sm:text-[15px] font-semibold tracking-tight whitespace-nowrap truncate">
            {status === 'submitting'
              ? 'Starting Booking...'
              : status === 'confirmed'
                ? 'Booking Confirmed'
                : label}
          </span>
        </div>

        {/* Circular white draggable handle */}
        <button
          type="button"
          role="slider"
          aria-label={label}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={Math.round(progress * 100)}
          aria-disabled={isLocked}
          disabled={isLocked}
          draggable={false}
          onDragStart={(e) => e.preventDefault()}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={finishDrag}
          onPointerCancel={finishDrag}
          onKeyDown={handleKeyDown}
          style={{
            transform: `translate3d(${dragX}px, 0, 0)`,
          }}
          className={`absolute top-1 left-1 z-10 w-12 h-12 rounded-full bg-white text-[#16803C] shadow-sm flex items-center justify-center touch-none select-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/90 focus-visible:ring-offset-2 focus-visible:ring-offset-[#16803C] ${
            isDragging
              ? 'transition-none cursor-grabbing scale-[1.03]'
              : 'transition-transform duration-300 ease-[cubic-bezier(0.16,1,0.3,1)]'
          } ${isLocked ? 'cursor-default' : 'cursor-grab active:cursor-grabbing'}`}
        >
          {status === 'submitting' ? (
            <Loader2 className="w-5 h-5 text-[#16803C] animate-spin" />
          ) : status === 'confirmed' ? (
            <Check className="w-5 h-5 text-[#22B14C] stroke-[2.75]" />
          ) : (
            <ChevronsRight className="w-5 h-5 sm:w-[22px] sm:h-[22px] text-[#16803C] stroke-[2.5]" />
          )}
        </button>
      </div>

      {errorMessage && (
        <div
          role="alert"
          className="px-3.5 py-2 rounded-xl bg-red-50 border border-red-200 text-xs font-medium text-red-700 flex items-center gap-2"
        >
          <AlertCircle className="w-4 h-4 text-red-600 shrink-0" />
          <span>{errorMessage}</span>
        </div>
      )}
    </div>
  );
};

'use client';

import { useEffect, useRef, useState } from 'react';

interface NavbarScrollVisibilityOptions {
  /** Keep navbar visible while a menu/drawer is open. */
  forceVisible?: boolean;
  /** Scroll offset (px) from top below which the navbar always stays visible. */
  topThreshold?: number;
  /** Minimum scroll delta (px) before toggling direction to avoid jitter. */
  deltaThreshold?: number;
}

export function useNavbarScrollVisibility({
  forceVisible = false,
  topThreshold = 20,
  deltaThreshold = 6,
}: NavbarScrollVisibilityOptions = {}): boolean {
  const [visible, setVisible] = useState(true);
  const lastScrollYRef = useRef(0);
  const rafIdRef = useRef<number | null>(null);

  useEffect(() => {
    lastScrollYRef.current = Math.max(0, window.scrollY || window.pageYOffset || 0);

    const evaluateScroll = () => {
      rafIdRef.current = null;
      const currentY = Math.max(0, window.scrollY || window.pageYOffset || 0);
      const prevY = lastScrollYRef.current;
      const delta = currentY - prevY;

      if (currentY <= topThreshold) {
        setVisible(true);
        lastScrollYRef.current = currentY;
        return;
      }

      if (Math.abs(delta) < deltaThreshold) {
        return;
      }

      if (delta > 0) {
        setVisible(false);
      } else {
        setVisible(true);
      }
      lastScrollYRef.current = currentY;
    };

    const onScroll = () => {
      if (rafIdRef.current !== null) return;
      rafIdRef.current = window.requestAnimationFrame(evaluateScroll);
    };

    window.addEventListener('scroll', onScroll, { passive: true });
    return () => {
      window.removeEventListener('scroll', onScroll);
      if (rafIdRef.current !== null) {
        window.cancelAnimationFrame(rafIdRef.current);
      }
    };
  }, [topThreshold, deltaThreshold]);

  return forceVisible || visible;
}

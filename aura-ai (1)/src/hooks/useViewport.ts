import { useEffect, useState } from 'react';

export interface ViewportState {
  width: number;
  viewportHeight: number;
  isMobile: boolean;
  isTablet: boolean;
  isDesktop: boolean;
  isKeyboardOpen: boolean;
}

function readViewport(): ViewportState {
  if (typeof window === 'undefined') {
    return {
      width: 1280,
      viewportHeight: 800,
      isMobile: false,
      isTablet: false,
      isDesktop: true,
      isKeyboardOpen: false,
    };
  }

  const width = window.innerWidth;
  const vv = window.visualViewport;
  const viewportHeight = vv ? vv.height : window.innerHeight;
  const isMobile = width < 768;
  const isTablet = width >= 768 && width < 1200;
  const isDesktop = width >= 1200;
  // Detect mobile soft keyboard: visualViewport shrinks significantly compared to layout innerHeight
  const isKeyboardOpen = isMobile && vv ? window.innerHeight - vv.height > 140 : false;

  return {
    width,
    viewportHeight,
    isMobile,
    isTablet,
    isDesktop,
    isKeyboardOpen,
  };
}

export function useViewport(): ViewportState {
  const [state, setState] = useState<ViewportState>(() => readViewport());

  useEffect(() => {
    const update = () => {
      setState(readViewport());
    };

    window.addEventListener('resize', update);
    window.addEventListener('orientationchange', update);
    window.visualViewport?.addEventListener('resize', update);
    window.visualViewport?.addEventListener('scroll', update);

    return () => {
      window.removeEventListener('resize', update);
      window.removeEventListener('orientationchange', update);
      window.visualViewport?.removeEventListener('resize', update);
      window.visualViewport?.removeEventListener('scroll', update);
    };
  }, []);

  return state;
}

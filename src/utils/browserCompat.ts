/**
 * Cross-browser compatibility helpers for Fullscreen, Picture-in-Picture,
 * and AbortSignal timeouts across Chrome, Edge, Firefox, and Safari.
 */

interface VendorDocument extends Document {
  webkitFullscreenElement?: Element | null;
  mozFullScreenElement?: Element | null;
  msFullscreenElement?: Element | null;
  webkitExitFullscreen?: () => Promise<void> | void;
  mozCancelFullScreen?: () => Promise<void> | void;
  msExitFullscreen?: () => Promise<void> | void;
  webkitFullscreenEnabled?: boolean;
  mozFullScreenEnabled?: boolean;
  msFullscreenEnabled?: boolean;
}

interface VendorElement extends HTMLElement {
  webkitRequestFullscreen?: () => Promise<void> | void;
  mozRequestFullScreen?: () => Promise<void> | void;
  msRequestFullscreen?: () => Promise<void> | void;
}

interface VendorVideoElement extends HTMLVideoElement {
  webkitEnterFullscreen?: () => void;
  webkitExitFullscreen?: () => void;
  webkitDisplayingFullscreen?: boolean;
  webkitSupportsPresentationMode?: (mode: string) => boolean;
  webkitSetPresentationMode?: (mode: 'inline' | 'picture-in-picture' | 'fullscreen') => void;
  webkitPresentationMode?: string;
}

export function getFullscreenElement(doc: Document = document): Element | null {
  const d = doc as VendorDocument;
  return (
    d.fullscreenElement ||
    d.webkitFullscreenElement ||
    d.mozFullScreenElement ||
    d.msFullscreenElement ||
    null
  );
}

export function isFullscreenActive(
  doc: Document = document,
  video?: HTMLVideoElement | null,
): boolean {
  if (getFullscreenElement(doc)) return true;
  const v = video as VendorVideoElement | null | undefined;
  return Boolean(v?.webkitDisplayingFullscreen);
}

export async function requestElementFullscreen(
  container: HTMLElement | null,
  video?: HTMLVideoElement | null,
): Promise<boolean> {
  const el = container as VendorElement | null;
  if (el) {
    try {
      if (typeof el.requestFullscreen === 'function') {
        await el.requestFullscreen();
        return true;
      }
      if (typeof el.webkitRequestFullscreen === 'function') {
        await el.webkitRequestFullscreen();
        return true;
      }
      if (typeof el.mozRequestFullScreen === 'function') {
        await el.mozRequestFullScreen();
        return true;
      }
      if (typeof el.msRequestFullscreen === 'function') {
        await el.msRequestFullscreen();
        return true;
      }
    } catch {
      // Fall through to native video fullscreen (iOS Safari fallback)
    }
  }

  const v = video as VendorVideoElement | null | undefined;
  if (v && typeof v.webkitEnterFullscreen === 'function') {
    try {
      v.webkitEnterFullscreen();
      return true;
    } catch {
      return false;
    }
  }
  return false;
}

export async function exitDocumentFullscreen(
  doc: Document = document,
  video?: HTMLVideoElement | null,
): Promise<boolean> {
  const d = doc as VendorDocument;
  try {
    if (d.fullscreenElement && typeof d.exitFullscreen === 'function') {
      await d.exitFullscreen();
      return true;
    }
    if (d.webkitFullscreenElement && typeof d.webkitExitFullscreen === 'function') {
      await d.webkitExitFullscreen();
      return true;
    }
    if (d.mozFullScreenElement && typeof d.mozCancelFullScreen === 'function') {
      await d.mozCancelFullScreen();
      return true;
    }
    if (d.msFullscreenElement && typeof d.msExitFullscreen === 'function') {
      await d.msExitFullscreen();
      return true;
    }
  } catch {
    // Fall through to video exit
  }

  const v = video as VendorVideoElement | null | undefined;
  if (v?.webkitDisplayingFullscreen && typeof v.webkitExitFullscreen === 'function') {
    try {
      v.webkitExitFullscreen();
      return true;
    } catch {
      return false;
    }
  }
  return false;
}

export function onFullscreenChange(
  handler: () => void,
  doc: Document = document,
): () => void {
  const events = [
    'fullscreenchange',
    'webkitfullscreenchange',
    'mozfullscreenchange',
    'MSFullscreenChange',
  ] as const;
  events.forEach((evt) => doc.addEventListener(evt, handler));
  return () => {
    events.forEach((evt) => doc.removeEventListener(evt, handler));
  };
}

export function isPipSupported(video?: HTMLVideoElement | null): boolean {
  if (typeof document === 'undefined') return false;
  const standardSupported =
    'pictureInPictureEnabled' in document &&
    Boolean((document as Document & { pictureInPictureEnabled?: boolean }).pictureInPictureEnabled);
  const v = video as VendorVideoElement | null | undefined;
  if (v) {
    if (v.disablePictureInPicture) return false;
    if (typeof v.webkitSupportsPresentationMode === 'function') {
      try {
        if (v.webkitSupportsPresentationMode('picture-in-picture')) return true;
      } catch {
        // ignore
      }
    }
    return standardSupported && typeof v.requestPictureInPicture === 'function';
  }
  return standardSupported;
}

export function isPipActive(video?: HTMLVideoElement | null): boolean {
  if (typeof document === 'undefined') return false;
  const d = document as VendorDocument;
  if (d.pictureInPictureElement) {
    return !video || d.pictureInPictureElement === video;
  }
  const v = video as VendorVideoElement | null | undefined;
  return v?.webkitPresentationMode === 'picture-in-picture';
}

export async function togglePictureInPicture(
  video: HTMLVideoElement | null,
): Promise<boolean> {
  if (!video || typeof document === 'undefined') return false;
  const d = document as VendorDocument;
  const v = video as VendorVideoElement;

  try {
    if (d.pictureInPictureElement && typeof d.exitPictureInPicture === 'function') {
      await d.exitPictureInPicture();
      return false;
    }
    if (
      typeof v.webkitSetPresentationMode === 'function' &&
      typeof v.webkitSupportsPresentationMode === 'function' &&
      v.webkitSupportsPresentationMode('picture-in-picture')
    ) {
      const nextMode = v.webkitPresentationMode === 'picture-in-picture' ? 'inline' : 'picture-in-picture';
      v.webkitSetPresentationMode(nextMode);
      return nextMode === 'picture-in-picture';
    }
    if (typeof v.requestPictureInPicture === 'function') {
      await v.requestPictureInPicture();
      return true;
    }
  } catch {
    return false;
  }
  return false;
}

/**
 * Safe replacement for `AbortSignal.timeout()` which is missing in older
 * Safari/Firefox releases.
 */
export function createTimeoutSignal(ms: number): {
  signal: AbortSignal;
  cleanup: () => void;
} {
  const controller = new AbortController();
  const timer = setTimeout(() => {
    try {
      controller.abort();
    } catch {
      // ignore
    }
  }, ms);
  return {
    signal: controller.signal,
    cleanup: () => clearTimeout(timer),
  };
}

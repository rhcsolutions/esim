'use client';

import { useEffect, useImperativeHandle, useRef, useState, type Ref } from 'react';

interface TurnstileWidget {
  render: (element: HTMLElement | string, options: Record<string, unknown>) => string;
  reset: (widgetId?: string) => void;
  remove: (widgetId?: string) => void;
}

declare global {
  interface Window {
    turnstile?: TurnstileWidget;
    turnstileScriptLoaded?: boolean;
  }
}

/** Imperative handle: forms call `reset()` after every submit outcome. */
export interface CloudflareTurnstileHandle {
  /** Clears the current token and runs a fresh challenge (tokens are single-use). */
  reset: () => void;
}

interface CloudflareTurnstileProps {
  /** The widget's site key (a setting, handed over by the page). */
  siteKey: string;
  onVerify: (token: string) => void;
  /** Challenge failed or the script could not load. The token, if any, is no longer valid. */
  onError?: () => void;
  /** The token expired (after ~5 min) or an interactive challenge timed out. A new token
   *  arrives through `onVerify` once the widget refreshes. */
  onExpire?: () => void;
  theme?: 'light' | 'dark';
  /** 'flexible' is as wide as the form, 300px at least; it falls back to 'compact' when its container is narrower. */
  size?: 'normal' | 'compact' | 'flexible';
  ref?: Ref<CloudflareTurnstileHandle>;
}

const SCRIPT_SRC = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';

export default function CloudflareTurnstile({ siteKey, onVerify, onError, onExpire, theme = 'dark', size = 'flexible', ref }: CloudflareTurnstileProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const widgetIdRef = useRef<string | null>(null);
  const [isScriptLoaded, setIsScriptLoaded] = useState(false);

  // Latest callbacks in a ref, so a parent re-render (a new inline arrow on every
  // keystroke) never tears down and re-renders the widget, which used to throw away
  // a solved challenge.
  const callbacks = useRef({ onVerify, onError, onExpire });
  useEffect(() => {
    callbacks.current = { onVerify, onError, onExpire };
  });

  useImperativeHandle(ref, () => ({
    reset: () => {
      if (!widgetIdRef.current || !window.turnstile) return;
      try {
        window.turnstile.reset(widgetIdRef.current);
      } catch (error) {
        console.error('[Turnstile] Reset error:', error);
      }
    },
  }), []);

  // Load the script once per page; it persists for reuse by later widgets.
  useEffect(() => {
    if (window.turnstile) {
      window.turnstileScriptLoaded = true;
      setIsScriptLoaded(true);
      return;
    }

    const onLoad = () => {
      window.turnstileScriptLoaded = true;
      setIsScriptLoaded(true);
    };
    const onFail = () => {
      console.error('[Turnstile] Failed to load script');
      callbacks.current.onError?.();
    };

    let script = document.querySelector<HTMLScriptElement>('script[src*="challenges.cloudflare.com/turnstile"]');
    if (!script) {
      script = document.createElement('script');
      script.src = SCRIPT_SRC;
      script.async = true;
      script.defer = true;
      document.head.appendChild(script);
    }
    script.addEventListener('load', onLoad);
    script.addEventListener('error', onFail);
    return () => {
      script?.removeEventListener('load', onLoad);
      script?.removeEventListener('error', onFail);
    };
  }, []);

  // Render the widget once the script is ready; remove it on unmount.
  useEffect(() => {
    const container = containerRef.current;
    if (!isScriptLoaded || !container || !window.turnstile || widgetIdRef.current) return;

    if (!siteKey || typeof siteKey !== 'string') {
      console.error('[Turnstile] Site key not configured or invalid type');
      return;
    }

    // The widget is an iframe of 300px or more; on a narrow phone card it would
    // overflow the form (and the page), so use the compact one there.
    const available = container.parentElement?.clientWidth ?? 300;
    const effectiveSize = size !== 'compact' && available > 0 && available < 300 ? 'compact' : size;

    try {
      widgetIdRef.current = window.turnstile.render(container, {
        sitekey: siteKey,
        theme,
        size: effectiveSize,
        callback: (token: string) => callbacks.current.onVerify(token),
        'error-callback': () => {
          callbacks.current.onError?.();
        },
        'expired-callback': () => callbacks.current.onExpire?.(),
        'timeout-callback': () => callbacks.current.onExpire?.(),
      });
    } catch (error) {
      console.error('[Turnstile] Render error:', error);
      callbacks.current.onError?.();
    }

    return () => {
      if (widgetIdRef.current && window.turnstile) {
        try {
          window.turnstile.remove(widgetIdRef.current);
        } catch (error) {
          console.error('[Turnstile] Cleanup error:', error);
        }
      }
      widgetIdRef.current = null;
    };
  }, [isScriptLoaded, theme, size, siteKey]);

  return <div ref={containerRef} className="cf-turnstile" />;
}

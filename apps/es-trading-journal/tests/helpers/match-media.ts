import { vi } from 'vitest';

type ChangeListener = (event: MediaQueryListEvent) => void;

export interface MatchMediaController {
  setDark(value: boolean): void;
  get dark(): boolean;
}

export function installMatchMedia(initialDark = false): MatchMediaController {
  let dark = initialDark;
  const listeners = new Set<ChangeListener>();

  const media = (query: string): MediaQueryList => {
    const isDarkQuery = query.includes('prefers-color-scheme: dark');
    return {
      get matches() {
        return isDarkQuery ? dark : false;
      },
      media: query,
      onchange: null,
      addEventListener: (_type: string, listener: EventListenerOrEventListenerObject) => {
        if (typeof listener === 'function') listeners.add(listener as ChangeListener);
      },
      removeEventListener: (_type: string, listener: EventListenerOrEventListenerObject) => {
        if (typeof listener === 'function') listeners.delete(listener as ChangeListener);
      },
      addListener: (listener: ChangeListener) => listeners.add(listener),
      removeListener: (listener: ChangeListener) => listeners.delete(listener),
      dispatchEvent: () => true,
    } as unknown as MediaQueryList;
  };

  window.matchMedia = vi.fn(media) as unknown as typeof window.matchMedia;

  return {
    setDark(value: boolean) {
      dark = value;
      const event = {
        matches: value,
        media: '(prefers-color-scheme: dark)',
      } as MediaQueryListEvent;
      for (const listener of listeners) listener(event);
    },
    get dark() {
      return dark;
    },
  };
}

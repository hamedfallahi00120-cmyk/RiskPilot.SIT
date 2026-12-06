import type { ScreenId } from '@domain/settings/preferences';

export interface ScreenDefinition {
  id: ScreenId;
  labelKey: string;
  icon: string;
  group: 'workspace' | 'system';
}

export const SCREENS: ScreenDefinition[] = [
  { id: 'dashboard', labelKey: 'nav.dashboard', icon: '▦', group: 'workspace' },
  { id: 'preparation', labelKey: 'nav.preparation', icon: '◷', group: 'workspace' },
  { id: 'journal', labelKey: 'nav.journal', icon: '▤', group: 'workspace' },
  { id: 'evidence', labelKey: 'nav.evidence', icon: '▧', group: 'workspace' },
  { id: 'psychology', labelKey: 'nav.psychology', icon: '◉', group: 'workspace' },
  { id: 'analytics', labelKey: 'nav.analytics', icon: '⌁', group: 'workspace' },
  { id: 'integration', labelKey: 'nav.integration', icon: '⌘', group: 'system' },
  { id: 'data', labelKey: 'nav.data', icon: '⇅', group: 'system' },
  { id: 'settings', labelKey: 'nav.settings', icon: '⚙', group: 'system' },
];

export function screenById(id: ScreenId): ScreenDefinition {
  return SCREENS.find((screen) => screen.id === id) ?? SCREENS[0]!;
}

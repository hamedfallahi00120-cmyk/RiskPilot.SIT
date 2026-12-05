import type { ReactNode } from 'react';

type BadgeTone = 'neutral' | 'success' | 'danger' | 'warning' | 'accent' | 'muted';

export function Badge({ children, tone = 'neutral' }: { children: ReactNode; tone?: BadgeTone }) {
  return <span className={`badge badge-${tone}`}>{children}</span>;
}

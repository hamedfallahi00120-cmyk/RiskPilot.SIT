import type { ReactNode } from 'react';

export function EmptyState({
  title,
  body,
  action,
  icon = '◇',
}: {
  title: string;
  body: string;
  action?: ReactNode;
  icon?: string;
}) {
  return (
    <div className="empty-state">
      <div className="empty-icon" aria-hidden="true">
        {icon}
      </div>
      <div>
        <strong>{title}</strong>
        <p>{body}</p>
      </div>
      {action ? <div className="empty-action">{action}</div> : null}
    </div>
  );
}

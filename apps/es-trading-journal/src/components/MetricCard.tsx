import type { ReactNode } from 'react';
import { Ltr } from './Ltr';

export function MetricCard({
  label,
  value,
  valueLtr = true,
  foot,
  icon,
  testId,
}: {
  label: string;
  value: string;
  valueLtr?: boolean;
  foot?: ReactNode;
  icon?: ReactNode;
  testId?: string;
}) {
  return (
    <div className="metric-card" data-testid={testId}>
      <div className="metric-head">
        <span>{label}</span>
        {icon ? (
          <span className="metric-icon" aria-hidden="true">
            {icon}
          </span>
        ) : null}
      </div>
      <div className="metric-value">{valueLtr ? <Ltr>{value}</Ltr> : value}</div>
      {foot ? <div className="metric-foot">{foot}</div> : null}
    </div>
  );
}

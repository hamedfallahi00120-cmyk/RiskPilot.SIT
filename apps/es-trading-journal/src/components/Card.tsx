import type { HTMLAttributes, ReactNode } from 'react';

interface CardProps extends Omit<HTMLAttributes<HTMLDivElement>, 'title'> {
  title?: ReactNode;
  subtitle?: ReactNode;
  action?: ReactNode;
  children: ReactNode;
  tone?: 'default' | 'warning' | 'success';
}

export function Card({
  title,
  subtitle,
  action,
  children,
  tone = 'default',
  className = '',
  ...rest
}: CardProps) {
  return (
    <section className={`card card-${tone} ${className}`.trim()} {...rest}>
      {title || subtitle || action ? (
        <header className="card-head">
          <div>
            {title ? <h2 className="card-title">{title}</h2> : null}
            {subtitle ? <p className="card-subtitle">{subtitle}</p> : null}
          </div>
          {action ? <div className="card-action">{action}</div> : null}
        </header>
      ) : null}
      {children}
    </section>
  );
}

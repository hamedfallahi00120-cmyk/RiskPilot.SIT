import type { ElementType, HTMLAttributes, ReactNode } from 'react';

interface LtrProps extends HTMLAttributes<HTMLElement> {
  as?: ElementType;
  children: ReactNode;
}

export function Ltr({ as: Tag = 'span', className = '', children, ...rest }: LtrProps) {
  return (
    <Tag className={`ltr ${className}`.trim()} dir="ltr" {...rest}>
      {children}
    </Tag>
  );
}

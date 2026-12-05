import { useId } from 'react';

export function InfoTip({ label, text }: { label: string; text: string }) {
  const id = useId();
  return (
    <span className="info-tip">
      <button type="button" className="info-tip-button" aria-label={label} aria-describedby={id}>
        i
      </button>
      <span className="info-tip-bubble" role="tooltip" id={id}>
        {text}
      </span>
    </span>
  );
}

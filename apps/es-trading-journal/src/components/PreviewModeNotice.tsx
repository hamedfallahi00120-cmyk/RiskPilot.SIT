import { useTranslation } from 'react-i18next';
import { Badge } from './Badge';

export function PreviewModeNotice({ compact = false }: { compact?: boolean }) {
  const { t } = useTranslation();

  return (
    <div
      className={`preview-mode-notice${compact ? ' compact' : ''}`}
      role="note"
      data-testid={compact ? 'preview-mode-trade-form' : 'preview-mode-banner'}
    >
      <Badge tone="warning">{t('previewMode.badge')}</Badge>
      {compact ? (
        <p>{t('previewMode.formWarning')}</p>
      ) : (
        <div className="preview-mode-copy">
          <strong>{t('previewMode.title')}</strong>
          <p>{t('previewMode.body')}</p>
          <p className="preview-mode-hint">{t('previewMode.desktopHint')}</p>
        </div>
      )}
    </div>
  );
}

import { useTranslation } from 'react-i18next';
import { Badge } from './Badge';
import { Card } from './Card';
import { PageHeader } from './PageHeader';

export function PagePlaceholder({
  eyebrow,
  title,
  description,
  phaseTitle,
  phaseBody,
  plannedTitle,
  planned,
  note,
}: {
  eyebrow: string;
  title: string;
  description: string;
  phaseTitle: string;
  phaseBody: string;
  plannedTitle: string;
  planned: readonly string[];
  note?: string;
}) {
  const { t } = useTranslation();
  return (
    <>
      <PageHeader
        eyebrow={eyebrow}
        title={title}
        description={description}
        actions={<Badge tone="muted">{t('common.phase2')}</Badge>}
      />
      <Card tone="warning" className="phase-card">
        <div className="phase-card-head">
          <Badge tone="warning">{t('common.notImplemented')}</Badge>
          <h2>{phaseTitle}</h2>
        </div>
        <p>{phaseBody}</p>
      </Card>
      <Card title={plannedTitle}>
        <ul className="planned-list">
          {planned.map((item) => (
            <li key={item}>
              <span className="planned-dot" aria-hidden="true">
                ○
              </span>
              <span>{item}</span>
            </li>
          ))}
        </ul>
        {note ? <p className="note">{note}</p> : null}
      </Card>
    </>
  );
}

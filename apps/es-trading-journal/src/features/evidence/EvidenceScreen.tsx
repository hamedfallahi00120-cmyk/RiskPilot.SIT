import { useTranslation } from 'react-i18next';
import type { ScreenProps } from '@/app/AppShell';
import { PagePlaceholder } from '@/components/PagePlaceholder';

export function EvidenceScreen(_props: ScreenProps) {
  const { t } = useTranslation();
  return (
    <PagePlaceholder
      eyebrow={t('evidence.eyebrow')}
      title={t('evidence.title')}
      description={t('evidence.description')}
      phaseTitle={t('evidence.phaseTitle')}
      phaseBody={t('evidence.phaseBody')}
      plannedTitle={t('evidence.plannedTitle')}
      planned={t('evidence.planned', { returnObjects: true }) as unknown as string[]}
    />
  );
}

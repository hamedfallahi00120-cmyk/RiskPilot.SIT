import { useTranslation } from 'react-i18next';
import type { ScreenProps } from '@/app/AppShell';
import { PagePlaceholder } from '@/components/PagePlaceholder';

export function AnalyticsScreen(_props: ScreenProps) {
  const { t } = useTranslation();
  return (
    <PagePlaceholder
      eyebrow={t('analytics.eyebrow')}
      title={t('analytics.title')}
      description={t('analytics.description')}
      phaseTitle={t('analytics.phaseTitle')}
      phaseBody={t('analytics.phaseBody')}
      plannedTitle={t('analytics.plannedTitle')}
      planned={t('analytics.planned', { returnObjects: true }) as unknown as string[]}
    />
  );
}

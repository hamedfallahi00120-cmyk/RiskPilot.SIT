import { useTranslation } from 'react-i18next';
import type { ScreenProps } from '@/app/AppShell';
import { PagePlaceholder } from '@/components/PagePlaceholder';

export function PsychologyScreen(_props: ScreenProps) {
  const { t } = useTranslation();
  return (
    <PagePlaceholder
      eyebrow={t('psychology.eyebrow')}
      title={t('psychology.title')}
      description={t('psychology.description')}
      phaseTitle={t('psychology.phaseTitle')}
      phaseBody={t('psychology.phaseBody')}
      plannedTitle={t('psychology.plannedTitle')}
      planned={t('psychology.planned', { returnObjects: true }) as unknown as string[]}
    />
  );
}

import { useTranslation } from 'react-i18next';
import type { ScreenProps } from '@/app/AppShell';
import { PagePlaceholder } from '@/components/PagePlaceholder';

export function PreparationScreen(_props: ScreenProps) {
  const { t } = useTranslation();
  return (
    <PagePlaceholder
      eyebrow={t('preparation.eyebrow')}
      title={t('preparation.title')}
      description={t('preparation.description')}
      phaseTitle={t('preparation.phaseTitle')}
      phaseBody={t('preparation.phaseBody')}
      plannedTitle={t('preparation.plannedTitle')}
      planned={t('preparation.planned', { returnObjects: true }) as unknown as string[]}
      note={t('preparation.note')}
    />
  );
}

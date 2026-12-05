import { useTranslation } from 'react-i18next';
import type { ScreenProps } from '@/app/AppShell';
import { Badge } from '@/components/Badge';
import { Card } from '@/components/Card';
import { PageHeader } from '@/components/PageHeader';

const EVENT_CONTRACT = `{
  "schema_version": "1.0",
  "event_id": "uuid-generated-at-source",
  "event_type": "position.closed",
  "source": "MetaTrader5",
  "account": { "account_alias": "My-Demo" },
  "instrument": { "symbol": "US500.i", "asset_class": "index_cfd" },
  "position": { "position_id": "ext-pos", "volume": 0.10, "realized_pnl": 8.00 },
  "occurred_at": "2026-12-05T08:30:00Z",
  "idempotency_key": "broker-server-account-deal-id"
}`;

export function IntegrationScreen(_props: ScreenProps) {
  const { t } = useTranslation();
  const layers = [
    ['renderer', 'rendererBody'],
    ['bridge', 'bridgeBody'],
    ['application', 'applicationBody'],
    ['domain', 'domainBody'],
    ['data', 'dataBody'],
  ] as const;

  return (
    <>
      <PageHeader
        eyebrow={t('integration.eyebrow')}
        title={t('integration.title')}
        description={t('integration.description')}
      />

      <div className="integration-grid">
        <Card
          title={t('integration.statusTitle')}
          action={<Badge tone="warning">{t('integration.statusDisabled')}</Badge>}
        >
          <p>{t('integration.statusBody')}</p>
        </Card>

        <Card title={t('integration.separationTitle')} tone="warning">
          <p>{t('integration.separationBody')}</p>
        </Card>
      </div>

      <Card title={t('integration.architectureTitle')}>
        <div className="layer-flow" role="list">
          {layers.map(([title, body], index) => (
            <div className="layer-node" role="listitem" key={title}>
              <span className="layer-index" aria-hidden="true">
                {String(index + 1).padStart(2, '0')}
              </span>
              <strong>{t(`integration.layers.${title}` as never)}</strong>
              <small>{t(`integration.layers.${body}` as never)}</small>
            </div>
          ))}
        </div>
      </Card>

      <div className="integration-grid">
        <Card title={t('integration.securityTitle')}>
          <ul className="check-list">
            {(
              t('integration.security', {
                returnObjects: true,
              }) as unknown as string[]
            ).map((item) => (
              <li key={item}>
                <span className="check-mark" aria-hidden="true">
                  ✓
                </span>
                {item}
              </li>
            ))}
          </ul>
        </Card>
        <Card title={t('integration.exclusionsTitle')} tone="warning">
          <p>{t('integration.exclusionsBody')}</p>
        </Card>
      </div>

      <Card title={t('integration.contractTitle')} subtitle={t('integration.contractNote')}>
        <pre className="code-block" dir="ltr" aria-label={t('integration.contractTitle')}>
          {EVENT_CONTRACT}
        </pre>
      </Card>
    </>
  );
}

import type { ReactNode } from 'react';
import { getFormatter, getTranslations } from 'next-intl/server';
import { Container } from '@/components/layout/Container';
import { Alert } from '@/components/ui/Alert';
import { Card, CardBody } from '@/components/ui/Card';
import { Heading } from '@/components/ui/Heading';
import { Text } from '@/components/ui/Text';
import { DISABLED_LOCALES_KEY } from '../../languages/schemas/languages';
import type { SettingChange } from '../queries/get-settings';
import { SETTING_KEYS, type SettingKey } from '../schemas/platform-settings';

const LABELS: Record<SettingKey, 'radiusTitle' | 'photosTitle' | 'remindersTitle'> = {
  'sponsored.radius_km': 'radiusTitle',
  'photos.max_per_restaurant': 'photosTitle',
  'reminders.days_before': 'remindersTitle',
};

/** Page des paramètres : les formulaires, puis les derniers changements (qui les a faits est au journal d'audit). */
export async function SettingsView({ forms, history }: { forms: ReactNode; history: SettingChange[] }) {
  const t = await getTranslations('admin.settings');
  const format = await getFormatter();
  // Les changements de langues (page « Langues ») figurent aussi dans cet historique.
  const name = (key: string) => {
    if (key === DISABLED_LOCALES_KEY) return t('languagesTitle');
    return (SETTING_KEYS as string[]).includes(key) ? t(LABELS[key as SettingKey]) : key;
  };

  return (
    <main className="py-8">
      <Container className="flex flex-col gap-6">
        <div className="flex flex-col gap-2">
          <Heading level={1}>{t('title')}</Heading>
          <Text>{t('intro')}</Text>
        </div>
        {forms}
        <section className="flex flex-col gap-3">
          <Heading level={2}>{t('historyTitle')}</Heading>
          {history.length === 0 ? <Alert tone="info">{t('historyEmpty')}</Alert> : null}
          <ul aria-label={t('historyTitle')} className="flex flex-col gap-2">
            {history.map((change) => (
              <li key={change.id}>
                <Card>
                  <CardBody>
                    <span className="font-bold">{name(change.key)}</span>
                    <span>
                      {change.before === null
                        ? t('historyCreated', { after: change.after ?? '' })
                        : t('historyChange', { before: change.before, after: change.after ?? '' })}
                    </span>
                    <span className="text-sm text-ink-muted">
                      {format.dateTime(new Date(change.occurredAt), { dateStyle: 'medium', timeStyle: 'short', timeZone: 'UTC' })}
                    </span>
                  </CardBody>
                </Card>
              </li>
            ))}
          </ul>
        </section>
      </Container>
    </main>
  );
}

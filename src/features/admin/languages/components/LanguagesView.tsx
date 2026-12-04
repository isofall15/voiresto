import { getTranslations } from 'next-intl/server';
import { Container } from '@/components/layout/Container';
import { Badge } from '@/components/ui/Badge';
import { Card, CardBody } from '@/components/ui/Card';
import { Heading } from '@/components/ui/Heading';
import { Text } from '@/components/ui/Text';
import { localeLabels } from '@/i18n/config';
import type { AdminLanguage } from '../queries/get-languages';
import { LanguageToggle } from './LanguageToggle';

/** Nombre de textes manquants montrés par langue (le contrôle en ligne de commande les liste tous). */
export const MISSING_PREVIEW = 10;

/** Les cinq langues : état, avancement des traductions et commande d'activation (jamais pour le français). */
export async function LanguagesView({ languages }: { languages: AdminLanguage[] }) {
  const t = await getTranslations('admin.languages');

  return (
    <main className="py-8">
      <Container className="flex flex-col gap-6">
        <div className="flex flex-col gap-2">
          <Heading level={1}>{t('title')}</Heading>
          <Text>{t('intro')}</Text>
        </div>
        <ul aria-label={t('listLabel')} className="grid gap-4 md:grid-cols-2">
          {languages.map((language) => (
            <li key={language.locale}>
              <Card>
                <CardBody>
                  <Heading level={2}>
                    <span lang={language.locale}>{localeLabels[language.locale]}</span>
                  </Heading>
                  <span className="flex flex-wrap gap-2">
                    <Badge tone={language.enabled ? 'success' : 'warning'}>
                      {language.enabled ? t('enabled') : t('disabled')}
                    </Badge>
                  </span>
                  <span>
                    {t('progress', {
                      done: language.translated,
                      total: language.total,
                      percent: language.percent,
                    })}
                  </span>
                  {language.missing.length === 0 ? (
                    <Badge tone="success">{t('complete')}</Badge>
                  ) : (
                    <>
                      <span>{t('missing', { count: language.missing.length })}</span>
                      <ul dir="ltr" className="flex flex-col gap-1 text-sm break-all text-ink-muted">
                        {language.missing.slice(0, MISSING_PREVIEW).map((key) => (
                          <li key={key}>{key}</li>
                        ))}
                      </ul>
                    </>
                  )}
                  {language.locale === 'fr' ? (
                    <Text tone="muted">{t('base')}</Text>
                  ) : (
                    <LanguageToggle locale={language.locale} enabled={language.enabled} />
                  )}
                </CardBody>
              </Card>
            </li>
          ))}
        </ul>
      </Container>
    </main>
  );
}

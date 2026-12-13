import { getTranslations } from 'next-intl/server';
import { Container } from '@/components/layout/Container';
import { Heading } from '@/components/ui/Heading';
import { Text } from '@/components/ui/Text';
import type { Locale } from '@/i18n/config';
import { LEGAL_DOCUMENTS, type LegalDocumentId } from '../documents';
import { LEGAL_UPDATED, PUBLISHER } from '../publisher';

type LegalDocumentProps = {
  document: LegalDocumentId;
  locale: Locale;
};

/**
 * Une page légale (confidentialité, conditions ou mentions) : titre, date de révision, sections, puis l'adresse de contact.
 * Composant serveur, sans lecture de la base ni des cookies : la page reste statique.
 */
export async function LegalDocument({ document, locale }: LegalDocumentProps) {
  // Les clés suivent le plan des pages (documents.ts), ce que le typage des messages ne sait pas exprimer : un test vérifie
  // que chaque clé existe dans les cinq langues et qu'aucun texte n'est orphelin.
  const t = (await getTranslations(`legal.${document}`)) as unknown as (key: string, values?: Record<string, string>) => string;
  const common = await getTranslations('legal.common');
  const values = {
    name: PUBLISHER.name,
    address: PUBLISHER.address,
    country: new Intl.DisplayNames([locale], { type: 'region' }).of(PUBLISHER.countryCode) ?? PUBLISHER.countryCode,
    email: PUBLISHER.email,
  };
  const date = new Intl.DateTimeFormat(locale, { dateStyle: 'long', timeZone: 'UTC' }).format(
    new Date(`${LEGAL_UPDATED}T00:00:00Z`),
  );
  const line = (section: string, key: string) => t(`${section}.${key}`, values);

  return (
    <main className="flex-1 py-8">
      <Container>
        <article className="mx-auto flex w-full max-w-2xl flex-col gap-8">
          <div className="flex flex-col gap-2">
            <Heading level={1}>{t('title')}</Heading>
            <Text tone="muted">{common('updated', { date })}</Text>
            <Text>{t('intro')}</Text>
          </div>
          {LEGAL_DOCUMENTS[document].map((section) => (
            <section key={section.id} aria-labelledby={`legal-${section.id}`} className="flex flex-col gap-3">
              <Heading level={2} id={`legal-${section.id}`}>
                {t(`${section.id}.title`)}
              </Heading>
              {section.paragraphs?.map((key) => (
                <Text key={key}>{line(section.id, key)}</Text>
              ))}
              {section.items ? (
                <ul className="flex list-disc flex-col gap-2 ps-6 text-base leading-relaxed text-ink">
                  {section.items.map((key) => (
                    <li key={key}>{line(section.id, key)}</li>
                  ))}
                </ul>
              ) : null}
              {section.closing?.map((key) => (
                <Text key={key}>{line(section.id, key)}</Text>
              ))}
            </section>
          ))}
          <Text>
            {common('contact')}{' '}
            <a
              href={`mailto:${PUBLISHER.email}`}
              className="inline-flex min-h-12 items-center rounded-lg font-bold break-all text-green-800 underline"
            >
              {PUBLISHER.email}
            </a>
          </Text>
        </article>
      </Container>
    </main>
  );
}

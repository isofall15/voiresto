import { getFormatter, getTranslations } from 'next-intl/server';
import { Container } from '@/components/layout/Container';
import { Alert } from '@/components/ui/Alert';
import { Card, CardBody } from '@/components/ui/Card';
import { Heading } from '@/components/ui/Heading';
import { Icon } from '@/components/ui/Icon';
import { Text } from '@/components/ui/Text';
import { currentVersion, type PricingOverview, type PriceVersion } from '../queries/list-pricing';
import { PLAN_CODES, type PlanCode } from '../schemas/pricing';
import { CountryMethodsEditor } from './CountryMethodsEditor';
import { NewPriceForm } from './NewPriceForm';

const HISTORY_LIMIT = 20;

/** Tarifs en vigueur et passés par produit, puis moyens de paiement de chaque pays actif. */
export async function PricingView({ overview, now }: { overview: PricingOverview; now: Date }) {
  const t = await getTranslations('admin.pricing');
  const format = await getFormatter();
  const decimalsOf = new Map(overview.currencies.map((currency) => [currency.code, currency.decimals]));

  const money = (version: PriceVersion) => {
    const decimals = decimalsOf.get(version.currencyCode) ?? 0;
    return format.number(version.amountMinor / 10 ** decimals, {
      style: 'currency',
      currency: version.currencyCode,
      minimumFractionDigits: 0,
      maximumFractionDigits: decimals,
    });
  };
  const date = (value: string) => format.dateTime(new Date(value), { dateStyle: 'medium', timeZone: 'UTC' });

  const plan = (planCode: PlanCode) => {
    const versions = overview.versions.filter((version) => version.planCode === planCode);
    return (
      <section key={planCode} className="flex flex-col gap-3" aria-labelledby={`plan-${planCode}`}>
        <Heading level={2} id={`plan-${planCode}`}>
          {t(`plans.${planCode}`)}
        </Heading>
        <Text>{t(`planHints.${planCode}`)}</Text>
        <ul aria-label={t('currentLabel', { plan: t(`plans.${planCode}`) })} className="grid gap-2 md:grid-cols-3">
          {overview.currencies.map((currency) => {
            const current = currentVersion(versions, planCode, currency.code, now);
            return (
              <li key={currency.code}>
                <Card>
                  <CardBody>
                    <span className="font-bold">{currency.code}</span>
                    {current ? (
                      <>
                        <span className="text-lg font-bold text-green-800">{money(current)}</span>
                        <span className="text-sm text-ink-muted">{t('since', { date: date(current.effectiveFrom) })}</span>
                      </>
                    ) : (
                      <span className="flex items-center gap-2">
                        <Icon name="alert" size="sm" />
                        {t('noPrice')}
                      </span>
                    )}
                  </CardBody>
                </Card>
              </li>
            );
          })}
        </ul>
        <Card>
          <CardBody>
            <Heading level={3}>{t('newTitle')}</Heading>
            <NewPriceForm planCode={planCode} currencies={overview.currencies} />
          </CardBody>
        </Card>
        {versions.length > 0 ? (
          <details>
            <summary className="flex min-h-12 cursor-pointer items-center font-bold text-green-800 underline">
              {t('history')}
            </summary>
            <ul className="flex flex-col gap-1 py-2">
              {versions.slice(0, HISTORY_LIMIT).map((version) => (
                <li key={version.id}>
                  {version.effectiveTo
                    ? t('versionClosed', {
                        amount: money(version),
                        from: date(version.effectiveFrom),
                        to: date(version.effectiveTo),
                      })
                    : t('versionOpen', { amount: money(version), from: date(version.effectiveFrom) })}
                </li>
              ))}
            </ul>
          </details>
        ) : null}
      </section>
    );
  };

  return (
    <main className="py-8">
      <Container className="flex flex-col gap-8">
        <div className="flex flex-col gap-2">
          <Heading level={1}>{t('title')}</Heading>
          <Text>{t('intro')}</Text>
        </div>
        {overview.currencies.length === 0 ? <Alert tone="info">{t('noCountry')}</Alert> : null}
        {PLAN_CODES.map(plan)}
        <section className="flex flex-col gap-3" aria-labelledby="methods-title">
          <Heading level={2} id="methods-title">
            {t('methodsTitle')}
          </Heading>
          <Text>{t('methodsIntro')}</Text>
          <ul className="grid gap-2 md:grid-cols-2">
            {overview.countries.map((country) => (
              <li key={country.id}>
                <Card>
                  <details className="px-4">
                    <summary className="flex min-h-12 cursor-pointer items-center justify-between gap-2 font-bold">
                      <span>{country.name}</span>
                      <span className="text-sm text-ink-muted">{t('methodCount', { count: country.active.length })}</span>
                    </summary>
                    <div className="pb-4">
                      <CountryMethodsEditor countryId={country.id} countryName={country.name} active={country.active} />
                    </div>
                  </details>
                </Card>
              </li>
            ))}
          </ul>
        </section>
      </Container>
    </main>
  );
}

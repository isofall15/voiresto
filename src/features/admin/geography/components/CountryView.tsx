import { getTranslations } from 'next-intl/server';
import { Container } from '@/components/layout/Container';
import { Alert } from '@/components/ui/Alert';
import { Badge } from '@/components/ui/Badge';
import { Card, CardBody } from '@/components/ui/Card';
import { Heading } from '@/components/ui/Heading';
import { Input } from '@/components/ui/Input';
import { Select } from '@/components/ui/Select';
import { Text } from '@/components/ui/Text';
import { localizedLevelLabel } from '@/features/geography/services/localize';
import type { Locale } from '@/i18n/config';
import { Link } from '@/i18n/navigation';
import { BackLink } from '../../components/BackLink';
import { FilterButtons } from '../../components/FilterButtons';
import { Pagination } from '../../components/Pagination';
import { queryOf } from '../../schemas/list-params';
import type { AdminCountry, AdminLevel, AdminUnit, AdminUnitPage } from '../queries/get-geography';
import type { UnitFilters } from '../schemas/geography';
import { CountryNamesForm, LevelForm } from './CountryForms';
import { CountryStatus } from './CountryStatus';
import { NewUnitForm, UnitForm } from './UnitForms';

type CountryViewProps = {
  locale: Locale;
  country: AdminCountry;
  levels: AdminLevel[];
  filters: UnitFilters;
  result: AdminUnitPage;
  /** Zone dont on montre les zones rattachées ; nulle au premier niveau. */
  parent: AdminUnit | null;
};

/** Fiche d'un pays : ouverture, noms, niveaux administratifs et zones. */
export async function CountryView({ locale, country, levels, filters, result, parent }: CountryViewProps) {
  const t = await getTranslations('admin.geography');
  const pathname = `/admin/geography/${country.id}`;
  const levelName = (level: AdminLevel) => localizedLevelLabel(level.labels, locale, locale) || level.code;
  const byId = new Map(levels.map((level) => [level.id, level]));
  const deepest = Math.max(0, ...levels.map((level) => level.depth));
  const parentDepth = parent ? (byId.get(parent.levelId)?.depth ?? deepest) : 0;
  // Sans zone parente, seul le premier niveau ; sinon tout niveau plus bas que celui de la zone parente.
  const newLevels = levels
    .filter((level) => (parent ? level.depth > parentDepth : level.depth === 1))
    .map((level) => ({ id: level.id, name: levelName(level) }));
  const { page, ...criteria } = filters;

  return (
    <main className="py-8">
      <Container className="flex flex-col gap-6">
        <BackLink href="/admin/geography">{t('back')}</BackLink>
        <div className="flex flex-wrap items-center gap-3">
          <Heading level={1}>{country.name}</Heading>
          <Badge tone={country.isActive ? 'success' : 'neutral'} icon={country.isActive ? 'eye' : 'eyeOff'}>
            {country.isActive ? t('open') : t('closed')}
          </Badge>
        </div>

        <section className="flex flex-col gap-3">
          <Heading level={2}>{t('statusTitle')}</Heading>
          <CountryStatus countryId={country.id} name={country.name} active={country.isActive} />
        </section>

        <section className="flex flex-col gap-3">
          <Heading level={2}>{t('namesTitle')}</Heading>
          <CountryNamesForm countryId={country.id} names={country.names} />
        </section>

        <section className="flex flex-col gap-3">
          <Heading level={2}>{t('levelsTitle')}</Heading>
          <Text>{t('levelsIntro')}</Text>
          {levels.length === 0 ? <Alert tone="info">{t('noLevels')}</Alert> : null}
          {levels.map((level) => (
            <LevelForm key={level.id} countryId={country.id} level={level} />
          ))}
        </section>

        <section className="flex flex-col gap-3">
          <Heading level={2}>{t('unitsTitle')}</Heading>

          {/* Formulaire ordinaire (adresse de la page) ; la clé le reconstruit quand les filtres changent. */}
          <form key={JSON.stringify(criteria)} method="get" aria-label={t('filtersLabel')} className="grid gap-4 md:grid-cols-3">
            {filters.parent ? <input type="hidden" name="parent" value={filters.parent} /> : null}
            <Input id="q" name="q" type="search" label={t('searchLabel')} defaultValue={filters.q ?? ''} maxLength={100} />
            <Select id="level" name="level" label={t('levelFilter')} defaultValue={filters.level ?? ''}>
              <option value="">{t('allLevels')}</option>
              {levels.map((level) => (
                <option key={level.id} value={level.id}>
                  {levelName(level)}
                </option>
              ))}
            </Select>
            <FilterButtons href={pathname} submit={t('filter')} reset={t('reset')} />
          </form>

          {parent ? (
            <div className="flex flex-col gap-2">
              <Text className="font-bold">{t('under', { name: parent.name })}</Text>
              <BackLink href={parent.parentId ? `${pathname}?parent=${parent.parentId}` : pathname}>{t('up')}</BackLink>
            </div>
          ) : null}

          <Text className="font-bold">{t('count', { count: result.total })}</Text>
          {result.units.length === 0 ? <Alert tone="info">{t('empty')}</Alert> : null}
          <ul aria-label={t('unitsListLabel')} className="flex flex-col gap-3">
            {result.units.map((unit) => {
              const level = byId.get(unit.levelId);
              return (
                <li key={unit.id}>
                  <Card>
                    <CardBody>
                      <span className="flex flex-wrap gap-2">
                        {level ? <Badge tone="info" icon="location">{t('levelName', { level: levelName(level) })}</Badge> : null}
                      </span>
                      <UnitForm countryId={country.id} unit={unit} />
                      {level && level.depth < deepest ? (
                        <Link
                          href={`${pathname}?parent=${unit.id}`}
                          prefetch={false}
                          className="inline-flex min-h-12 items-center font-bold text-green-700 underline"
                        >
                          {t('children')}
                        </Link>
                      ) : null}
                    </CardBody>
                  </Card>
                </li>
              );
            })}
          </ul>
          <Pagination pathname={pathname} query={queryOf(criteria)} page={page} pageCount={result.pageCount} />
        </section>

        {levels.length > 0 ? (
          <section className="flex flex-col gap-3">
            <Heading level={2}>{t('addTitle')}</Heading>
            {newLevels.length === 0 ? (
              <Alert tone="info">{t('noDeeper')}</Alert>
            ) : (
              <>
                <Text>{parent ? t('addUnder', { name: parent.name }) : t('addTop')}</Text>
                <NewUnitForm key={parent?.id ?? 'top'} countryId={country.id} parentId={parent?.id ?? null} levels={newLevels} />
              </>
            )}
          </section>
        ) : null}
      </Container>
    </main>
  );
}

import { getTranslations } from 'next-intl/server';
import { Container } from '@/components/layout/Container';
import { Alert } from '@/components/ui/Alert';
import { AppImage } from '@/components/ui/AppImage';
import { Badge } from '@/components/ui/Badge';
import { Card, CardBody } from '@/components/ui/Card';
import { Heading } from '@/components/ui/Heading';
import { Text } from '@/components/ui/Text';
import { BackLink } from '../../components/BackLink';
import type { AdminRestaurantMenus } from '../types/restaurant';
import { ContentBlockControl } from './ContentBlockControl';

type MenuModerationProps = {
  restaurantId: string;
  data: AdminRestaurantMenus;
  canModerate: boolean;
};

/** Menus d'un restaurant, par service : consultation et, avec « menus:moderate », désactivation. */
export async function MenuModeration({ restaurantId, data, canModerate }: MenuModerationProps) {
  const t = await getTranslations('admin.menus');
  const kinds = await getTranslations('menus.categories');

  const state = (item: { active: boolean; blocked: boolean }) =>
    item.blocked ? (
      <Badge tone="error">{t('blocked')}</Badge>
    ) : item.active ? (
      <Badge tone="success">{t('online')}</Badge>
    ) : (
      <Badge tone="neutral" icon="eyeOff">
        {t('inactive')}
      </Badge>
    );

  return (
    <main className="py-8">
      <Container className="flex max-w-2xl flex-col gap-6">
        <BackLink href={`/admin/restaurants/${restaurantId}`}>{t('back')}</BackLink>
        <div className="flex flex-col gap-2">
          <Heading level={1}>{t('title')}</Heading>
          {data.restaurantName ? <Text className="font-bold">{data.restaurantName}</Text> : null}
        </div>
        {data.categories.length === 0 ? <Alert tone="info">{t('empty')}</Alert> : null}

        {data.categories.map((category) => (
          <section key={category.id} aria-label={kinds(category.kind)} className="flex flex-col gap-3">
            <Heading level={2}>{kinds(category.kind)}</Heading>
            <span className="flex flex-wrap gap-2">{state(category)}</span>
            {canModerate ? (
              <ContentBlockControl
                kind="category"
                id={category.id}
                name={kinds(category.kind)}
                blocked={category.blocked}
              />
            ) : null}
            {category.menus.length === 0 ? <Text>{t('categoryEmpty')}</Text> : null}
            <ul className="flex flex-col gap-3">
              {category.menus.map((menu) => (
                <li key={menu.id}>
                  <Card>
                    <CardBody className="flex flex-col gap-3">
                      {menu.photo ? (
                        <div className="w-32">
                          <AppImage src={menu.photo} alt={menu.name} ratio="dish" sizes="128px" unoptimized />
                        </div>
                      ) : null}
                      <p className="text-lg font-bold break-words text-ink">{menu.name}</p>
                      {menu.description ? (
                        <p className="text-base break-words whitespace-pre-line text-ink">{menu.description}</p>
                      ) : null}
                      <span className="flex flex-wrap gap-2">{state(menu)}</span>
                      {canModerate ? (
                        <ContentBlockControl kind="menu" id={menu.id} name={menu.name} blocked={menu.blocked} />
                      ) : null}
                    </CardBody>
                  </Card>
                </li>
              ))}
            </ul>
          </section>
        ))}
      </Container>
    </main>
  );
}

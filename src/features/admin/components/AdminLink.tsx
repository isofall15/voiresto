import { getTranslations } from 'next-intl/server';
import { buttonClasses } from '@/components/ui/Button';
import { Icon } from '@/components/ui/Icon';
import { Link } from '@/i18n/navigation';

/** Accès à l'espace d'administration depuis l'espace privé, proposé aux seuls comptes d'administration. */
export async function AdminLink() {
  const t = await getTranslations('admin');

  return (
    <Link href="/admin" prefetch={false} className={buttonClasses({ variant: 'outline', fullWidth: true })}>
      <Icon name="settings" />
      {t('title')}
    </Link>
  );
}

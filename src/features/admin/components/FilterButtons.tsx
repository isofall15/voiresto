import { Button, buttonClasses } from '@/components/ui/Button';
import { Icon } from '@/components/ui/Icon';
import { Link } from '@/i18n/navigation';

/** Boutons d'un formulaire de filtres : appliquer, ou tout effacer. */
export function FilterButtons({ href, submit, reset }: { href: string; submit: string; reset: string }) {
  return (
    <div className="flex flex-col justify-end gap-2">
      <Button type="submit" icon="search" fullWidth>
        {submit}
      </Button>
      <Link href={href} className={buttonClasses({ variant: 'outline', fullWidth: true })}>
        <Icon name="close" />
        {reset}
      </Link>
    </div>
  );
}

import { useTranslations } from 'next-intl';
import { ButtonLink } from '@/components/ui/Button';
import { contactLinks } from '../services/contact';

type ContactButtonsProps = {
  name: string;
  phoneCountryCode: string;
  phoneNumber: string;
};

/**
 * Boutons de contact d'un restaurant : WhatsApp (fond vert 700, texte blanc en gras, pictogramme blanc) et appel (`tel:`).
 *
 * Les liens sont construits par `contactLinks` (chiffres seulement, norme E.164) : aucun texte venant d'une donnée n'entre dans une
 * adresse. WhatsApp s'ouvre dans un nouvel onglet avec `rel="noopener noreferrer"`. Un numéro inutilisable n'affiche aucun bouton
 * (jamais de lien cassé) ; le numéro lisible reste affiché s'il existe, pour qu'on puisse le recopier.
 */
export function ContactButtons({ name, phoneCountryCode, phoneNumber }: ContactButtonsProps) {
  const t = useTranslations('publicPages.restaurant.contact');
  const links = contactLinks(phoneCountryCode, phoneNumber);
  if (!links.whatsapp && !links.tel) return null;

  return (
    <div className="flex flex-col gap-3" data-testid="contact-buttons">
      <div className="flex flex-col gap-3 sm:flex-row">
        {links.whatsapp ? (
          <ButtonLink
            variant="whatsapp"
            href={links.whatsapp}
            target="_blank"
            rel="noopener noreferrer"
            aria-label={t('whatsappLabel', { name })}
            className="sm:flex-1"
          >
            {t('whatsapp')}
          </ButtonLink>
        ) : null}
        {links.tel ? (
          <ButtonLink
            variant="outline"
            icon="phone"
            href={links.tel}
            aria-label={t('callLabel', { name })}
            className="sm:flex-1"
          >
            {t('call')}
          </ButtonLink>
        ) : null}
      </div>
      <p className="text-base text-ink">
        <span className="font-bold">{t('number')}</span>{' '}
        <span dir="ltr">{links.display}</span>
      </p>
    </div>
  );
}

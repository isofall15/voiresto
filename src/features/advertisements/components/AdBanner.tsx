'use client';

import { useEffect, useState } from 'react';
import Image from 'next/image';
import { AD_IMAGE, type AdPlacement, type PublicAd } from '../services/placements';

type AdBannerProps = {
  placement: AdPlacement;
  locale: string;
  /** Le mot « Publicité », traduit par le serveur : aucune donnée publicitaire n'est jamais présentée comme un contenu. */
  label: string;
};

/**
 * Bannière discrète, demandée APRÈS l'affichage de la page : elle ne retarde rien et son absence ne se voit pas (aucun
 * emplacement vide, aucun message d'erreur). Une seule à la fois, sans script tiers.
 */
export function AdBanner({ placement, locale, label }: AdBannerProps) {
  const [ad, setAd] = useState<PublicAd | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    fetch(`/api/ads?placement=${placement}&locale=${locale}`, { signal: controller.signal })
      .then((response) => (response.ok ? (response.json() as Promise<{ ad: PublicAd | null }>) : null))
      .then((body) => setAd(body?.ad ?? null))
      // Réseau coupé ou page quittée : pas de publicité, rien d'autre.
      .catch(() => undefined);
    return () => controller.abort();
  }, [placement, locale]);

  if (!ad) return null;

  return (
    <aside aria-label={label} className="flex flex-col gap-1">
      <p className="text-sm text-ink-muted">{label}</p>
      <a
        href={ad.href}
        target="_blank"
        rel="noopener noreferrer sponsored"
        className="block overflow-hidden rounded-lg border border-line"
      >
        {/* Servie telle quelle : adresse signée d'un seau privé, image déjà préparée. */}
        <Image
          src={ad.imageUrl}
          alt={ad.advertiser}
          width={AD_IMAGE.width}
          height={AD_IMAGE.height}
          unoptimized
          className="h-auto w-full"
        />
      </a>
    </aside>
  );
}

// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { expectNoA11yViolations } from '@/components/ui/__tests__/axe';
import ar from '@/messages/ar.json';
import en from '@/messages/en.json';
import es from '@/messages/es.json';
import fr from '@/messages/fr.json';
import pt from '@/messages/pt.json';
import { LegalDocument } from '../components/LegalDocument';
import { SignUpLegalNote } from '../components/SignUpLegalNote';
import { LEGAL_DOCUMENT_IDS, LEGAL_DOCUMENTS } from '../documents';
import { PUBLISHER } from '../publisher';

vi.mock('next-intl/server', async () => {
  const { createTranslator } = await import('next-intl');
  const messages = (await import('@/messages/fr.json')).default;
  return {
    getTranslations: async (namespace?: string) =>
      createTranslator({ locale: 'fr', messages, namespace: namespace as 'legal' }),
  };
});
vi.mock('@/i18n/navigation', async () => {
  const { FakeLink } = await import('@/components/layout/__tests__/layout-mocks');
  return { Link: FakeLink };
});

afterEach(cleanup);

const catalogues = { fr, en, es, pt, ar };

describe('Pages légales : textes', () => {
  it.each(Object.entries(catalogues))('%s : chaque bloc du plan a son texte, et aucun texte n’est orphelin', (_, messages) => {
    for (const id of LEGAL_DOCUMENT_IDS) {
      const document = messages.legal[id] as unknown as Record<string, string | Record<string, string>>;
      const sections = LEGAL_DOCUMENTS[id];

      expect(Object.keys(document).sort()).toEqual(['description', 'intro', 'title', ...sections.map((s) => s.id)].sort());
      for (const section of sections) {
        const blocks = [...(section.paragraphs ?? []), ...(section.items ?? []), ...(section.closing ?? [])];
        const texts = document[section.id] as Record<string, string>;
        expect(Object.keys(texts).sort()).toEqual(['title', ...blocks].sort());
        for (const text of Object.values(texts)) expect(text.trim()).not.toBe('');
      }
    }
  });

  it('en français, garde les espaces insécables devant « : ; ? ! »', () => {
    expect(JSON.stringify(fr.legal)).not.toMatch(/ [:;?!»]/);
    expect(JSON.stringify(fr.legal)).not.toMatch(/« /);
  });
});

describe('Pages légales : affichage', () => {
  it.each(LEGAL_DOCUMENT_IDS)('%s : un seul titre principal, des sections, l’adresse de contact, aucun paramètre oublié', async (id) => {
    const { container } = render(await LegalDocument({ document: id, locale: 'fr' }));

    expect(screen.getAllByRole('heading', { level: 1 })).toHaveLength(1);
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe(fr.legal[id].title);
    expect(screen.getAllByRole('heading', { level: 2 })).toHaveLength(LEGAL_DOCUMENTS[id].length);
    expect(screen.getByRole('link', { name: PUBLISHER.email }).getAttribute('href')).toBe(`mailto:${PUBLISHER.email}`);
    expect(container.textContent).not.toMatch(/[{}<]/);
    await expectNoA11yViolations(container);
  });

  it('les mentions légales nomment l’éditeur, son adresse et son pays', async () => {
    const { container } = render(await LegalDocument({ document: 'legalNotice', locale: 'fr' }));

    expect(container.textContent).toContain(PUBLISHER.name);
    expect(container.textContent).toContain(PUBLISHER.address);
    expect(container.textContent).toContain('Sénégal');
  });

  it('les mentions légales citent la source et la licence des données géographiques (attribution exigée)', async () => {
    const { container } = render(await LegalDocument({ document: 'legalNotice', locale: 'fr' }));

    for (const credit of ['COD-AB', 'OCHA', 'data.humdata.org', 'Creative Commons Attribution 3.0 IGO']) {
      expect(container.textContent).toContain(credit);
    }
  });

  it('la confidentialité nomme les prestataires, ce qui est transmis à SasPay, les sauvegardes et la CDP', async () => {
    const { container } = render(await LegalDocument({ document: 'privacy', locale: 'fr' }));
    const text = container.textContent ?? '';

    for (const name of ['Supabase', 'Vercel', 'Upstash', 'Brevo', 'SasPay', 'GitHub', 'Cloudflare', 'WhatsApp', 'CDP']) {
      expect(text).toContain(name);
    }
    expect(text).toContain('votre nom et votre adresse e-mail sont transmis à SasPay');
    expect(text).toContain('12 mois');
  });

  it('les conditions annoncent les frais à la charge du restaurateur et l’absence de remboursement', async () => {
    const { container } = render(await LegalDocument({ document: 'terms', locale: 'fr' }));

    expect(container.textContent).toContain('Les frais de paiement s’ajoutent à ce prix');
    expect(container.textContent).toContain('ne sont pas remboursées');
  });

  it('sous l’inscription, renvoie vers les conditions et la confidentialité sans faire perdre la saisie', async () => {
    const { container } = render(await SignUpLegalNote());

    const links = screen.getAllByRole('link');
    expect(links.map((link) => link.getAttribute('href'))).toEqual(['/fr/terms', '/fr/privacy']);
    for (const link of links) expect(link.getAttribute('target')).toBe('_blank');
    await expectNoA11yViolations(container);
  });
});

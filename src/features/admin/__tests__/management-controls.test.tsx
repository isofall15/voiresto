// @vitest-environment jsdom
import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { expectNoA11yViolations } from '@/components/ui/__tests__/axe';
import fr from '@/messages/fr.json';

// Commandes de la phase 21 : motif obligatoire, double confirmation, résultat affiché, et export CSV.
const refresh = vi.fn();
vi.mock('@/i18n/navigation', () => ({ useRouter: () => ({ refresh }) }));

const { ReasonedAction } = await import('../components/ReasonedAction');
const { ExportButton } = await import('../components/ExportButton');

const t = fr.admin.action;
const done = { ok: true as const, data: { outcome: 'done' as const } };
/** Testing Library remplace les espaces insécables du texte affiché : le texte cherché doit faire de même. */
const shown = (value: string) => value.replace(/\s+/g, ' ');

beforeAll(() => {
  // jsdom n'implémente pas la fenêtre modale.
  HTMLDialogElement.prototype.showModal = function showModal(this: HTMLDialogElement) {
    this.setAttribute('open', '');
  };
  HTMLDialogElement.prototype.close = function close(this: HTMLDialogElement) {
    this.removeAttribute('open');
    this.dispatchEvent(new Event('close'));
  };
});

beforeEach(() => refresh.mockReset());
afterEach(cleanup);

function intl(children: React.ReactNode) {
  return (
    <NextIntlClientProvider locale="fr" messages={fr} timeZone="UTC">
      {children}
    </NextIntlClientProvider>
  );
}

const base = {
  label: 'Suspendre',
  icon: 'close' as const,
  title: 'Suspendre ce restaurant ?',
  text: 'Il disparaît du site.',
  doneMessage: 'Restaurant suspendu.',
};

async function openDialog() {
  await userEvent.click(screen.getByRole('button', { name: 'Suspendre' }));
  return within(screen.getByRole('dialog'));
}

describe('commande avec motif', () => {
  it('sans motif, rien n’est envoyé et le champ dit pourquoi', async () => {
    const run = vi.fn(async () => done);
    const view = render(intl(<ReasonedAction {...base} run={run} />));
    const dialog = await openDialog();

    await userEvent.click(dialog.getByRole('button', { name: t.confirm }));

    expect(run).not.toHaveBeenCalled();
    expect(dialog.getByText(/au moins 5 caractères/)).toBeTruthy();
    await expectNoA11yViolations(view.container);
  });

  it('envoie le motif, affiche la réussite et relit la page', async () => {
    const run = vi.fn(async () => done);
    render(intl(<ReasonedAction {...base} run={run} />));
    const dialog = await openDialog();

    await userEvent.type(dialog.getByLabelText(t.reasonLabel), '  Photos trompeuses  ');
    await userEvent.click(dialog.getByRole('button', { name: t.confirm }));

    expect(run).toHaveBeenCalledWith({ reason: 'Photos trompeuses', days: null });
    expect(await screen.findByText('Restaurant suspendu.')).toBeTruthy();
    expect(refresh).toHaveBeenCalledOnce();
  });

  it('action sensible : une seconde confirmation est exigée', async () => {
    const run = vi.fn(async () => done);
    render(intl(<ReasonedAction {...base} double run={run} />));
    const dialog = await openDialog();

    await userEvent.type(dialog.getByLabelText(t.reasonLabel), 'Photos trompeuses');
    await userEvent.click(dialog.getByRole('button', { name: t.continue }));
    expect(run).not.toHaveBeenCalled();
    expect(dialog.getByText(shown(t.finalWarning))).toBeTruthy();

    await userEvent.click(dialog.getByRole('button', { name: t.finalConfirm }));
    await waitFor(() => expect(run).toHaveBeenCalledOnce());
  });

  it('annuler n’envoie rien et oublie la seconde confirmation', async () => {
    const run = vi.fn(async () => done);
    render(intl(<ReasonedAction {...base} double run={run} />));
    let dialog = await openDialog();
    await userEvent.type(dialog.getByLabelText(t.reasonLabel), 'Photos trompeuses');
    await userEvent.click(dialog.getByRole('button', { name: t.continue }));
    await userEvent.click(dialog.getAllByRole('button', { name: t.cancel })[1]!);

    dialog = await openDialog();

    expect(dialog.getByLabelText(t.reasonLabel)).toBeTruthy();
    expect(run).not.toHaveBeenCalled();
  });

  it('prolongation : un nombre de jours entre 1 et 365 est exigé', async () => {
    const run = vi.fn(async () => done);
    render(intl(<ReasonedAction {...base} needsDays run={run} />));
    const dialog = await openDialog();
    await userEvent.type(dialog.getByLabelText(t.reasonLabel), 'Geste commercial');
    await userEvent.type(dialog.getByLabelText(t.daysLabel), '400');
    await userEvent.click(dialog.getByRole('button', { name: t.confirm }));
    expect(run).not.toHaveBeenCalled();

    await userEvent.clear(dialog.getByLabelText(t.daysLabel));
    await userEvent.type(dialog.getByLabelText(t.daysLabel), '30');
    await userEvent.click(dialog.getByRole('button', { name: t.confirm }));

    await waitFor(() => expect(run).toHaveBeenCalledWith({ reason: 'Geste commercial', days: 30 }));
  });

  it('champ propre à l’action non rempli : la confirmation est retenue', async () => {
    const run = vi.fn(async () => done);
    render(intl(<ReasonedAction {...base} needsReason={false} missing="Choisissez une zone." run={run} />));
    const dialog = await openDialog();

    await userEvent.click(dialog.getByRole('button', { name: t.confirm }));

    expect(dialog.getByText('Choisissez une zone.')).toBeTruthy();
    expect(run).not.toHaveBeenCalled();
  });

  it('refus de la base : le message traduit, jamais la réussite', async () => {
    const run = vi.fn(async () => ({ ok: true as const, data: { outcome: 'subscription_expired' as const } }));
    render(intl(<ReasonedAction {...base} needsReason={false} run={run} />));
    const dialog = await openDialog();

    await userEvent.click(dialog.getByRole('button', { name: t.confirm }));

    expect(await screen.findByText(shown(fr.admin.outcome.subscription_expired))).toBeTruthy();
    expect(screen.queryByText('Restaurant suspendu.')).toBeNull();
  });

  it('erreur et coupure réseau : message générique', async () => {
    const run = vi
      .fn()
      .mockResolvedValueOnce({ ok: false, error: { code: 'FORBIDDEN', errorId: 'e' } })
      .mockRejectedValueOnce(new Error('réseau'));
    render(intl(<ReasonedAction {...base} needsReason={false} run={run} />));

    await userEvent.click((await openDialog()).getByRole('button', { name: t.confirm }));
    expect(await screen.findByText(shown(fr.errors.codes.FORBIDDEN))).toBeTruthy();

    await userEvent.click((await openDialog()).getByRole('button', { name: t.confirm }));
    expect(await screen.findByText(shown(fr.auth.errors.form.offline))).toBeTruthy();
  });

  it('commande masquée après réussite : le message reste, le bouton disparaît', async () => {
    const run = vi.fn(async () => done);
    const view = render(intl(<ReasonedAction {...base} needsReason={false} run={run} />));
    await userEvent.click((await openDialog()).getByRole('button', { name: t.confirm }));
    await screen.findByText('Restaurant suspendu.');

    view.rerender(intl(<ReasonedAction {...base} needsReason={false} hidden run={run} />));

    expect(screen.getByText('Restaurant suspendu.')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Suspendre' })).toBeNull();
  });
});

describe('export CSV', () => {
  it('fait enregistrer le fichier, annonce le nombre de lignes et le plafond', async () => {
    const createObjectURL = vi.fn(() => 'blob:essai');
    URL.createObjectURL = createObjectURL;
    URL.revokeObjectURL = vi.fn();
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
    const run = vi.fn(async () => ({
      ok: true as const,
      data: { filename: 'voiresto-restaurants-2026-12-03.csv', content: 'a;b\r\n', rows: 5000, capped: true },
    }));
    render(intl(<ExportButton run={run} />));

    await userEvent.click(screen.getByRole('button', { name: fr.admin.export.button }));

    expect(await screen.findByText(/Limité aux/)).toBeTruthy();
    expect(screen.getByText(/Fichier prêt/)).toBeTruthy();
    expect(createObjectURL).toHaveBeenCalledOnce();
    expect(click).toHaveBeenCalledOnce();
    click.mockRestore();
  });

  it('refus : aucun fichier, message générique', async () => {
    const createObjectURL = vi.fn(() => 'blob:essai');
    URL.createObjectURL = createObjectURL;
    const run = vi.fn(async () => ({ ok: false as const, error: { code: 'FORBIDDEN' as const, errorId: 'e' } }));
    render(intl(<ExportButton run={run} />));

    await userEvent.click(screen.getByRole('button', { name: fr.admin.export.button }));

    expect(await screen.findByText(shown(fr.errors.codes.FORBIDDEN))).toBeTruthy();
    expect(createObjectURL).not.toHaveBeenCalled();
  });
});

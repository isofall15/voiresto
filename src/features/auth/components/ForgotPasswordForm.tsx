'use client';

import { useRef, useState, type ChangeEvent, type FormEvent } from 'react';
import { useTranslations } from 'next-intl';
import { Alert } from '@/components/ui/Alert';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Input';
import { Text } from '@/components/ui/Text';
import { TurnstileChallenge } from '@/components/ui/TurnstileChallenge';
import type { Locale } from '@/i18n/config';
import { Link, useRouter } from '@/i18n/navigation';
import { useIsHydrated } from '@/lib/utils/use-is-hydrated';
import { requestPasswordResetAction } from '../actions/request-password-reset';
import { feedbackFor, type FormFeedback } from '../services/action-feedback';
import { validateEmail, type FieldProblem } from '../services/client-rules';
import { fieldMessageKey } from '../services/field-messages';
import { FormFeedbackAlert } from './FormFeedbackAlert';

const EMAIL_ID = 'forgot-email';

/** Défi demandé par le serveur : clé du widget, numéro du tour (change à chaque nouveau défi) et échec du jeton précédent. */
type Challenge = { siteKey: string; round: number; failed: boolean };

type ForgotPasswordFormProps = {
  /** Langue de la page : celle du widget du défi. */
  locale: Locale;
};

/**
 * Formulaire « mot de passe oublié » : UN champ (l'adresse e-mail), un grand bouton. Même protections que les autres
 * formulaires : verrou posé de façon SYNCHRONE contre le double clic, bouton inactif tant que la page n'est pas hydratée, message
 * clair si la connexion est perdue (la saisie est conservée).
 *
 * Réponse UNIFORME : que le compte existe ou non, le navigateur ouvre la page de saisie du code (la confirmation s'y affiche).
 * Le serveur décide seul du défi : après des demandes répétées il répond « défi requis » ; le script de Cloudflare n'est alors
 * chargé qu'à cet instant (composant `TurnstileChallenge`), et le formulaire est renvoyé tout seul avec le jeton obtenu.
 *
 * Champ piège (« honeypot ») : un champ invisible, hors de l'ordre de tabulation et caché des lecteurs d'écran, que seul un
 * robot remplit. Sa valeur part avec la demande ; le serveur ne dit pas ce qu'il en fait.
 */
export function ForgotPasswordForm({ locale }: ForgotPasswordFormProps) {
  const t = useTranslations('auth.forgot');
  const te = useTranslations('auth.errors');
  const router = useRouter();

  const [email, setEmail] = useState('');
  const [touched, setTouched] = useState(false);
  const [feedback, setFeedback] = useState<FormFeedback | null>(null);
  const [challenge, setChallenge] = useState<Challenge | null>(null);
  const [token, setToken] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const submitLock = useRef(false);
  const honeypot = useRef<HTMLInputElement>(null);
  const hydrated = useIsHydrated();

  const emailProblem: FieldProblem | undefined = validateEmail(email);
  const emailMessage =
    touched && emailProblem ? te(`field.${fieldMessageKey('email', emailProblem)}`) : undefined;

  async function send(captchaToken?: string) {
    // Double clic : le verrou est posé avant tout `await` et avant le prochain rendu.
    if (submitLock.current) return;

    if (emailProblem) {
      setTouched(true);
      document.getElementById(EMAIL_ID)?.focus();
      return;
    }

    submitLock.current = true;
    setSubmitting(true);
    setFeedback(null);

    try {
      const result = await requestPasswordResetAction({
        email,
        website: honeypot.current?.value ?? '',
        ...(captchaToken ? { captchaToken } : {}),
      });

      if (result.ok) {
        if (result.data.status === 'sent') {
          // Réponse uniforme : la page de saisie du code. Le verrou reste posé jusqu'au changement de page.
          router.push('/reset-password');
          return;
        }
        // Défi exigé (ou jeton refusé) : un nouveau widget remplace l'ancien, l'ancien jeton est oublié.
        const { siteKey, status } = result.data;
        setToken(null);
        setChallenge((current) => ({
          siteKey,
          round: (current?.round ?? 0) + 1,
          failed: status === 'challenge_failed',
        }));
      } else {
        setFeedback(feedbackFor(result.error));
      }
    } catch {
      // Connexion perdue pendant l'envoi : la saisie est conservée, l'utilisateur peut réessayer.
      setFeedback({ kind: 'offline' });
    }
    submitLock.current = false;
    setSubmitting(false);
  }

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    void send(token ?? undefined);
  }

  function handleToken(received: string) {
    setToken(received);
    // Le défi réussi renvoie la demande tout seul : une action de moins pour l'utilisateur.
    void send(received);
  }

  return (
    <form onSubmit={handleSubmit} method="post" noValidate className="flex flex-col gap-5">
      {feedback ? <FormFeedbackAlert feedback={feedback} /> : null}

      <Input
        id={EMAIL_ID}
        type="email"
        inputMode="email"
        icon="mail"
        label={t('email.label')}
        placeholder={t('email.placeholder')}
        autoComplete="email"
        autoCapitalize="none"
        spellCheck={false}
        required
        value={email}
        onChange={(event: ChangeEvent<HTMLInputElement>) => setEmail(event.target.value)}
        onBlur={() => setTouched(true)}
        {...(emailMessage ? { error: emailMessage } : {})}
      />

      {/* Champ piège : invisible, hors de l'ordre de tabulation, caché des lecteurs d'écran. Une personne ne le voit jamais. */}
      <div aria-hidden="true" className="sr-only">
        <input
          ref={honeypot}
          type="text"
          name="website"
          tabIndex={-1}
          autoComplete="off"
          defaultValue=""
        />
      </div>

      {challenge ? (
        <div className="flex flex-col gap-3">
          <Alert tone={challenge.failed ? 'error' : 'info'}>
            {challenge.failed ? t('challenge.failed') : t('challenge.intro')}
          </Alert>
          <TurnstileChallenge
            key={challenge.round}
            siteKey={challenge.siteKey}
            language={locale}
            onToken={handleToken}
            onExpire={() => setToken(null)}
            loadingLabel={t('challenge.loading')}
            errorLabel={t('challenge.error')}
          />
        </div>
      ) : null}

      <Button
        type="submit"
        fullWidth
        icon="check"
        disabled={!hydrated || (challenge !== null && token === null)}
        loading={submitting}
        loadingLabel={t('submitting')}
      >
        {submitting ? t('submitting') : t('submit')}
      </Button>

      <Text className="text-center">
        <Link href="/login" className="font-bold text-green-700 underline">
          {t('back')}
        </Link>
      </Text>
    </form>
  );
}

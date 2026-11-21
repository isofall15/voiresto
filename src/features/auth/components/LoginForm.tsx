'use client';

import { useRef, useState, type ChangeEvent, type FormEvent } from 'react';
import { useTranslations } from 'next-intl';
import { Alert } from '@/components/ui/Alert';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Input';
import { PasswordInput } from '@/components/ui/PasswordInput';
import { Text } from '@/components/ui/Text';
import type { Locale } from '@/i18n/config';
import { Link, useRouter } from '@/i18n/navigation';
import { hardNavigate } from '@/lib/utils/hard-navigate';
import { useIsHydrated } from '@/lib/utils/use-is-hydrated';
import { useSearchParam } from '@/lib/utils/use-search-param';
import { signInAction } from '../actions/sign-in';
import { feedbackFor, type FormFeedback } from '../services/action-feedback';
import { validateEmail, type FieldProblem } from '../services/client-rules';
import { fieldMessageKey } from '../services/field-messages';
import { FormFeedbackAlert } from './FormFeedbackAlert';

const EMAIL_ID = 'login-email';
const PASSWORD_ID = 'login-password';

/** Issue de la connexion qui s'affiche sous forme de message (les autres issues changent de page). */
type LoginProblem = 'invalid_credentials' | 'suspended';

type LoginFormProps = {
  /** Langue de la page : destination par défaut (« /{langue}/dashboard ») et page de vérification. */
  locale: Locale;
};

/**
 * Formulaire de connexion : adresse e-mail et mot de passe (avec bouton afficher/masquer), une seule colonne, de grands
 * champs. Même protections que l'inscription : verrou posé de façon SYNCHRONE contre le double clic, bouton inactif tant que
 * la page n'est pas hydratée (un envoi natif du navigateur enverrait le mot de passe dans l'adresse), message clair si la
 * connexion est perdue (la saisie est conservée).
 *
 * `returnTo` (destination après la connexion) et `reason=expired` (session expirée) viennent de l'adresse de la page : la page
 * est STATIQUE (aucun cookie, mise en cache), elle les lit dans le navigateur. Le serveur ne suit JAMAIS `returnTo` tel quel :
 * il le revalide contre la liste blanche et renvoie la destination à suivre.
 *
 * Erreurs : un message unique pour une adresse inconnue ou un mot de passe incorrect (rien ne révèle l'existence d'un compte) ;
 * le délai restant quand la limite de tentatives est atteinte ; adresse non vérifiée : la page de vérification s'ouvre.
 */
export function LoginForm({ locale }: LoginFormProps) {
  const t = useTranslations('auth.login');
  const te = useTranslations('auth.errors');
  const router = useRouter();
  const returnTo = useSearchParam('returnTo');
  const expired = useSearchParam('reason') === 'expired';

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [touched, setTouched] = useState<{ email?: boolean; password?: boolean }>({});
  const [feedback, setFeedback] = useState<FormFeedback | null>(null);
  const [problem, setProblem] = useState<LoginProblem | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const submitLock = useRef(false);
  const hydrated = useIsHydrated();

  const emailProblem: FieldProblem | undefined = validateEmail(email);
  const passwordProblem: FieldProblem | undefined = password.length === 0 ? 'required' : undefined;

  function messageFor(field: 'email' | 'password', code: FieldProblem | undefined) {
    return code ? te(`field.${fieldMessageKey(field, code)}`) : undefined;
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    // Double clic : le verrou est posé avant tout `await` et avant le prochain rendu.
    if (submitLock.current) return;

    if (emailProblem || passwordProblem) {
      setTouched({ email: true, password: true });
      document.getElementById(emailProblem ? EMAIL_ID : PASSWORD_ID)?.focus();
      return;
    }

    submitLock.current = true;
    setSubmitting(true);
    setFeedback(null);
    setProblem(null);

    try {
      const result = await signInAction({
        email,
        password,
        locale,
        ...(returnTo ? { returnTo } : {}),
      });

      if (result.ok) {
        const outcome = result.data;
        if (outcome.status === 'signed_in') {
          // Navigation COMPLÈTE vers la destination validée par le serveur : le cache de navigation du navigateur repart de
          // zéro et la page privée est rendue avec la session qui vient de s'ouvrir. Le verrou reste posé jusqu'au changement
          // de page.
          hardNavigate(outcome.redirectTo);
          return;
        }
        if (outcome.status === 'email_not_confirmed') {
          router.push('/verify-email?from=login');
          return;
        }
        setProblem(outcome.status);
        if (outcome.status === 'invalid_credentials') {
          setPassword('');
          document.getElementById(PASSWORD_ID)?.focus();
        }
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

  function handleEmailChange(event: ChangeEvent<HTMLInputElement>) {
    setEmail(event.target.value);
    setProblem(null);
  }

  return (
    <form onSubmit={handleSubmit} method="post" noValidate className="flex flex-col gap-5">
      {expired ? <Alert tone="info">{t('expired')}</Alert> : null}
      {problem === 'invalid_credentials' ? (
        <Alert tone="error">{t('invalidCredentials')}</Alert>
      ) : null}
      {problem === 'suspended' ? <Alert tone="warning">{t('suspended')}</Alert> : null}
      {feedback ? <FormFeedbackAlert feedback={feedback} /> : null}

      <Input
        id={EMAIL_ID}
        type="email"
        inputMode="email"
        icon="mail"
        label={t('email.label')}
        placeholder={t('email.placeholder')}
        autoComplete="username"
        autoCapitalize="none"
        spellCheck={false}
        required
        value={email}
        onChange={handleEmailChange}
        onBlur={() => setTouched((current) => ({ ...current, email: true }))}
        {...errorProps(touched.email ? messageFor('email', emailProblem) : undefined)}
      />

      <PasswordInput
        id={PASSWORD_ID}
        icon="lock"
        label={t('password.label')}
        showLabel={t('password.show')}
        hideLabel={t('password.hide')}
        autoComplete="current-password"
        required
        value={password}
        onChange={(event) => {
          setPassword(event.target.value);
          setProblem(null);
        }}
        onBlur={() => setTouched((current) => ({ ...current, password: true }))}
        {...errorProps(touched.password ? messageFor('password', passwordProblem) : undefined)}
      />

      <Button
        type="submit"
        fullWidth
        icon="check"
        disabled={!hydrated}
        loading={submitting}
        loadingLabel={t('submitting')}
      >
        {submitting ? t('submitting') : t('submit')}
      </Button>

      <Link href="/forgot-password" className="text-center font-bold text-green-700 underline">
        {t('forgotPassword')}
      </Link>

      <Text tone="muted" className="text-center">
        {t('noAccount')}{' '}
        <Link href="/signup" className="font-bold text-green-700 underline">
          {t('signUp')}
        </Link>
      </Text>
    </form>
  );
}

/** Propriété `error` d'un champ, présente seulement s'il y a un message (exactOptionalPropertyTypes). */
function errorProps(message: string | undefined): { error?: string } {
  return message ? { error: message } : {};
}

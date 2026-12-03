'use client';

import { useRef, useState, type FormEvent } from 'react';
import { useTranslations } from 'next-intl';
import { Alert } from '@/components/ui/Alert';
import { Button } from '@/components/ui/Button';
import { Checkbox } from '@/components/ui/Checkbox';
import { useRouter } from '@/i18n/navigation';
import type { PermissionCode } from '@/lib/security/permissions';
import { useIsHydrated } from '@/lib/utils/use-is-hydrated';
import { ActionProblem, type Problem } from '../../components/ActionProblem';
import { permissionKey } from '../../services/permission-key';
import { setUserPermissionsAction } from '../actions/set-user-permissions';

type PermissionsFormProps = {
  userId: string;
  grantable: PermissionCode[];
  held: PermissionCode[];
};

/** Cases à cocher des permissions d'un administrateur, enregistrées ensemble. */
export function PermissionsForm({ userId, grantable, held }: PermissionsFormProps) {
  const t = useTranslations('admin.roles');
  const names = useTranslations('admin.permissionNames');
  const router = useRouter();
  const [selected, setSelected] = useState<PermissionCode[]>(held);
  const [pending, setPending] = useState(false);
  const [saved, setSaved] = useState(false);
  const [problem, setProblem] = useState<Problem | null>(null);
  const lock = useRef(false);
  const hydrated = useIsHydrated();

  function toggle(code: PermissionCode, checked: boolean) {
    setSaved(false);
    setSelected((current) =>
      checked ? [...current, code] : current.filter((item) => item !== code),
    );
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (lock.current) return;
    lock.current = true;
    setPending(true);
    setProblem(null);
    setSaved(false);
    try {
      const result = await setUserPermissionsAction({ userId, permissions: selected });
      if (result.ok) {
        setSaved(true);
        router.refresh();
      } else {
        setProblem(result.error.code);
      }
    } catch {
      setProblem('OFFLINE');
    }
    setPending(false);
    lock.current = false;
  }

  return (
    <form className="flex flex-col gap-3" onSubmit={submit}>
      <fieldset className="flex flex-col">
        <legend className="pb-2 text-base text-ink">{t('permissionsIntro')}</legend>
        {grantable.map((code) => (
          <Checkbox
            key={code}
            id={`permission-${permissionKey(code)}`}
            label={names(permissionKey(code))}
            checked={selected.includes(code)}
            onChange={(event) => toggle(code, event.target.checked)}
          />
        ))}
      </fieldset>
      {saved ? <Alert tone="success">{t('saved')}</Alert> : null}
      {problem ? <ActionProblem problem={problem} /> : null}
      <Button type="submit" icon="check" fullWidth disabled={!hydrated} loading={pending} loadingLabel={t('saving')}>
        {pending ? t('saving') : t('save')}
      </Button>
    </form>
  );
}

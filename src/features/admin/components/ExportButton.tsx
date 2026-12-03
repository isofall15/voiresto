'use client';

import { useRef, useState } from 'react';
import { useTranslations } from 'next-intl';
import { Alert } from '@/components/ui/Alert';
import { Button } from '@/components/ui/Button';
import type { ActionResult } from '@/lib/security/safe-action';
import { useIsHydrated } from '@/lib/utils/use-is-hydrated';
import { EXPORT_MAX_ROWS, type ExportFile } from '../schemas/outcomes';
import { ActionProblem, type Problem } from './ActionProblem';

type ExportButtonProps = {
  /** Action serveur d'export, déjà liée aux filtres de la page. */
  run: () => Promise<ActionResult<ExportFile>>;
};

/** Fait enregistrer le fichier par le navigateur. */
function download(file: ExportFile) {
  const url = URL.createObjectURL(new Blob([file.content], { type: 'text/csv;charset=utf-8' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = file.filename;
  document.body.append(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}

/** Export CSV de la liste affichée : le serveur vérifie la permission, plafonne et inscrit l'export au journal. */
export function ExportButton({ run }: ExportButtonProps) {
  const t = useTranslations('admin.export');
  const hydrated = useIsHydrated();
  const [pending, setPending] = useState(false);
  const [file, setFile] = useState<{ rows: number; capped: boolean } | null>(null);
  const [problem, setProblem] = useState<Problem | null>(null);
  const lock = useRef(false);

  async function start() {
    if (lock.current) return;
    lock.current = true;
    setPending(true);
    setProblem(null);
    setFile(null);
    try {
      const result = await run();
      if (!result.ok) {
        setProblem(result.error.code);
      } else {
        download(result.data);
        setFile({ rows: result.data.rows, capped: result.data.capped });
      }
    } catch {
      setProblem('OFFLINE');
    }
    setPending(false);
    lock.current = false;
  }

  return (
    <div className="flex max-w-md flex-col gap-2">
      {file ? <Alert tone="success">{t('done', { count: file.rows })}</Alert> : null}
      {file?.capped ? <Alert tone="warning">{t('capped', { max: EXPORT_MAX_ROWS })}</Alert> : null}
      {problem ? <ActionProblem problem={problem} /> : null}
      <Button variant="outline" icon="arrowForward" loading={pending} loadingLabel={t('preparing')} disabled={!hydrated} onClick={start}>
        {t('button')}
      </Button>
    </div>
  );
}

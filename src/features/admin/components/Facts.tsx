import type { ReactNode } from 'react';
import { Card, CardBody } from '@/components/ui/Card';

/** Liste « libellé / valeur » d'une fiche de l'administration. */
export function Facts({ rows }: { rows: readonly (readonly [string, ReactNode])[] }) {
  return (
    <Card>
      <CardBody>
        <dl className="flex flex-col gap-3">
          {rows.map(([label, value]) => (
            <div key={label} className="flex flex-col gap-1">
              <dt className="text-sm font-bold text-ink-muted">{label}</dt>
              <dd className="text-base break-words text-ink">{value}</dd>
            </div>
          ))}
        </dl>
      </CardBody>
    </Card>
  );
}

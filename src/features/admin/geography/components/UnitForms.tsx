'use client';

import { useId, useState, type FormEvent } from 'react';
import { useTranslations } from 'next-intl';
import { Button } from '@/components/ui/Button';
import { Checkbox } from '@/components/ui/Checkbox';
import { Input } from '@/components/ui/Input';
import { Select } from '@/components/ui/Select';
import { SubmitFeedback } from '../../components/SubmitFeedback';
import { useAdminSubmit } from '../../components/use-admin-submit';
import { createUnitAction, saveUnitAction } from '../actions/update-areas';
import { NAME_MAX, newUnitSchema, unitSchema } from '../schemas/geography';

type UnitFormProps = {
  countryId: string;
  unit: { id: string; name: string; isActive: boolean };
};

/** Corriger le nom d'une zone ou la retirer des listes. */
export function UnitForm({ countryId, unit }: UnitFormProps) {
  const t = useTranslations('admin.geography');
  const id = useId();
  const [name, setName] = useState(unit.name);
  const [active, setActive] = useState(unit.isActive);
  const [invalid, setInvalid] = useState(false);
  const { state, submit } = useAdminSubmit();

  function save(event: FormEvent) {
    event.preventDefault();
    const input = { countryId, unitId: unit.id, name, active };
    const valid = unitSchema.safeParse(input).success;
    setInvalid(!valid);
    if (valid) void submit(() => saveUnitAction(input));
  }

  return (
    <form onSubmit={save} noValidate aria-label={unit.name} className="flex flex-col gap-3">
      <Input
        id={`${id}-name`}
        label={t('unitName')}
        maxLength={NAME_MAX.unit}
        value={name}
        error={invalid ? t('unitNameError') : undefined}
        onChange={(event) => setName(event.target.value)}
      />
      <Checkbox
        id={`${id}-active`}
        label={t('unitActive')}
        checked={active}
        onChange={(event) => setActive(event.target.checked)}
      />
      <SubmitFeedback state={state} doneMessage={t('saved')} />
      <Button type="submit" variant="outline" icon="check" fullWidth disabled={!state.hydrated} loading={state.pending} loadingLabel={t('saveUnit')}>
        {t('saveUnit')}
      </Button>
    </form>
  );
}

type NewUnitFormProps = {
  countryId: string;
  parentId: string | null;
  /** Niveaux possibles : le premier sans zone parente, les niveaux plus bas sinon. */
  levels: { id: string; name: string }[];
};

/** Ajouter une zone au premier niveau, ou sous la zone affichée. */
export function NewUnitForm({ countryId, parentId, levels }: NewUnitFormProps) {
  const t = useTranslations('admin.geography');
  const id = useId();
  const [name, setName] = useState('');
  const [levelId, setLevelId] = useState(levels[0]?.id ?? '');
  const [invalid, setInvalid] = useState(false);
  const { state, submit } = useAdminSubmit();

  async function add(event: FormEvent) {
    event.preventDefault();
    const input = { countryId, parentId, levelId, name };
    const valid = newUnitSchema.safeParse(input).success;
    setInvalid(!valid);
    if (valid && (await submit(() => createUnitAction(input)))) setName('');
  }

  return (
    <form onSubmit={add} noValidate aria-label={t('addTitle')} className="flex flex-col gap-3">
      <Select id={`${id}-level`} label={t('levelChoice')} value={levelId} onChange={(event) => setLevelId(event.target.value)}>
        {levels.map((level) => (
          <option key={level.id} value={level.id}>
            {level.name}
          </option>
        ))}
      </Select>
      <Input
        id={`${id}-name`}
        label={t('unitName')}
        maxLength={NAME_MAX.unit}
        value={name}
        error={invalid ? t('unitNameError') : undefined}
        onChange={(event) => setName(event.target.value)}
      />
      <SubmitFeedback state={state} doneMessage={t('added')} />
      <Button type="submit" icon="plus" fullWidth disabled={!state.hydrated} loading={state.pending} loadingLabel={t('add')}>
        {t('add')}
      </Button>
    </form>
  );
}

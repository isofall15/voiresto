'use client';

import { useRef, useState } from 'react';
import { useTranslations } from 'next-intl';
import { Alert } from '@/components/ui/Alert';
import { AppImage } from '@/components/ui/AppImage';
import { Badge } from '@/components/ui/Badge';
import { Button, buttonClasses } from '@/components/ui/Button';
import { Heading } from '@/components/ui/Heading';
import { Icon } from '@/components/ui/Icon';
import { Modal } from '@/components/ui/Modal';
import { RichDescription } from '@/components/ui/RichDescription';
import { Select } from '@/components/ui/Select';
import { Text } from '@/components/ui/Text';
import { Link } from '@/i18n/navigation';
import { useIsHydrated } from '@/lib/utils/use-is-hydrated';
import { useServerRefresh } from '@/lib/utils/use-server-refresh';
import { updateMenuCategoryAction } from '../actions/menu-category';
import { deleteMenuAction, reorderMenusAction, setMenuActiveAction } from '../actions/menu-crud';
import { HOURS, MINUTE_STEPS, endsNextDay, joinTime, splitTime } from '../services/times';
import { MAX_MENUS_PER_CATEGORY, type CategoryView, type MenuView } from '../types/menu';
import { CATEGORY_ICONS } from './category-icons';
import { HourRange } from './HourRange';

type CategoryBlockProps = {
  restaurantId: string;
  category: CategoryView;
  /** Faux si la fiche n'est plus modifiable (suspendue ou archivée) : les menus restent visibles, sans commande. */
  canEdit: boolean;
};

type MessageKey = 'sameTimes' | 'hoursInvalid' | 'limitReached' | 'rateLimited' | 'generic' | 'saved' | 'needHours';
type FailureShape = { code: string; fieldErrors?: Record<string, string[]> | undefined };

/** Message pour une erreur du serveur : un code de champ connu, la limite de débit, ou une erreur générique. */
function messageForFailure(error: FailureShape): MessageKey {
  const codes = Object.values(error.fieldErrors ?? {}).flat();
  if (codes.includes('same_times')) return 'sameTimes';
  if (codes.includes('limit_reached')) return 'limitReached';
  if (codes.some((code) => ['invalid_format', 'times_pair', 'invalid_hours', 'hours_required'].includes(code))) return 'hoursInvalid';
  if (error.code === 'RATE_LIMITED') return 'rateLimited';
  return 'generic';
}

/**
 * Un service de repas : pictogramme et nom, interrupteur d'activation, horaires (début et fin par deux sélecteurs simples, heure puis
 * minutes), compteur « 12/15 », bouton d'ajout (inactif à quinze menus) et liste des menus (activer ou désactiver, monter,
 * descendre, modifier, supprimer après confirmation).
 *
 * Une heure de fin antérieure au début signifie LE LENDEMAIN : un pictogramme (lever de soleil) et un libellé court l'expliquent.
 * Aucune règle du navigateur ne fait foi : le serveur revalide les horaires et la limite de quinze menus, la base les garantit.
 */
export function CategoryBlock({ restaurantId, category, canEdit }: CategoryBlockProps) {
  const t = useTranslations('menus');
  const { refreshing, refresh } = useServerRefresh();
  const hydrated = useIsHydrated();
  const lock = useRef(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ tone: 'error' | 'success'; key: MessageKey } | null>(null);
  const [startHour, setStartHour] = useState(splitTime(category.startTime).hour);
  const [startMinute, setStartMinute] = useState(splitTime(category.startTime).minute);
  const [endHour, setEndHour] = useState(splitTime(category.endTime).hour);
  const [endMinute, setEndMinute] = useState(splitTime(category.endTime).minute);
  const [toDelete, setToDelete] = useState<MenuView | null>(null);
  // Les commandes attendent la fin de l'opération ET l'affichage du nouvel état.
  const waiting = busy || refreshing;

  const start = joinTime(startHour, startMinute);
  const end = joinTime(endHour, endMinute);
  const nextDay = endsNextDay(start, end);
  const savedHours = category.startTime !== null && category.endTime !== null;
  const dirty = start !== category.startTime || end !== category.endTime;
  const count = category.menus.length;
  const full = count >= MAX_MENUS_PER_CATEGORY;
  const counter = `${count}/${MAX_MENUS_PER_CATEGORY}`;
  const name = t(`categories.${category.kind}`);
  const titleId = `category-${category.kind}`;

  /** Une opération à la fois : verrou posé avant tout `await` (double clic). */
  async function run(task: () => Promise<void>) {
    if (lock.current) return;
    lock.current = true;
    setBusy(true);
    setMessage(null);
    try {
      await task();
    } catch {
      // Connexion perdue pendant l'opération.
      setMessage({ tone: 'error', key: 'generic' });
    }
    lock.current = false;
    setBusy(false);
  }

  async function act(action: () => Promise<{ ok: true } | { ok: false; error: FailureShape }>) {
    await run(async () => {
      const result = await action();
      if (result.ok) refresh();
      else setMessage({ tone: 'error', key: messageForFailure(result.error) });
    });
  }

  function saveHours() {
    if (start === null || end === null) {
      setMessage({ tone: 'error', key: 'needHours' });
      return;
    }
    if (start === end) {
      setMessage({ tone: 'error', key: 'sameTimes' });
      return;
    }
    void run(async () => {
      const result = await updateMenuCategoryAction({
        restaurantId,
        categoryId: category.id,
        startTime: start,
        endTime: end,
        isActive: category.isActive,
      });
      if (result.ok) {
        setMessage({ tone: 'success', key: 'saved' });
        refresh();
      } else {
        setMessage({ tone: 'error', key: messageForFailure(result.error) });
      }
    });
  }

  function toggleCategory() {
    if (!savedHours) {
      setMessage({ tone: 'error', key: 'needHours' });
      return;
    }
    void act(() =>
      updateMenuCategoryAction({
        restaurantId,
        categoryId: category.id,
        startTime: category.startTime,
        endTime: category.endTime,
        isActive: !category.isActive,
      }),
    );
  }

  function move(menu: MenuView, offset: -1 | 1) {
    const ids = category.menus.map((item) => item.id);
    const from = ids.indexOf(menu.id);
    const to = from + offset;
    if (from < 0 || to < 0 || to >= ids.length) return;
    [ids[from], ids[to]] = [ids[to] as string, ids[from] as string];
    void act(() => reorderMenusAction({ restaurantId, categoryId: category.id, menuIds: ids }));
  }

  return (
    <section
      aria-labelledby={titleId}
      className="flex flex-col gap-4 rounded-xl border border-line bg-white p-4"
      data-category={category.kind}
    >
      <div className="flex flex-wrap items-center gap-3">
        <span
          aria-hidden="true"
          className="flex size-14 shrink-0 items-center justify-center rounded-full bg-green-50 text-green-700"
        >
          <Icon name={CATEGORY_ICONS[category.kind]} size="xl" />
        </span>
        <Heading level={2} id={titleId} className="flex-1">
          {name}
        </Heading>
        <Badge tone={full ? 'warning' : 'info'} aria-label={t('category.countLabel', { count, max: MAX_MENUS_PER_CATEGORY })} data-counter>
          {counter}
        </Badge>
      </div>

      {message ? (
        <Alert tone={message.tone === 'success' ? 'success' : 'error'}>
          {message.key === 'saved' ? t('category.saved') : message.key === 'needHours' ? t('category.needHours') : t(`errors.${message.key}`)}
        </Alert>
      ) : null}

      {category.blocked ? <Alert tone="error">{t('adminBlocked')}</Alert> : null}

      {canEdit ? (
        <div className="flex flex-col gap-3 rounded-lg bg-surface p-3">
          <Button
            role="switch"
            aria-checked={category.isActive}
            aria-label={t('actionFor', { name, action: t('category.switchLabel') })}
            variant={category.isActive ? 'primary' : 'outline'}
            icon={category.isActive ? 'check' : 'eyeOff'}
            disabled={!hydrated || waiting || !savedHours}
            onClick={toggleCategory}
          >
            {category.isActive ? t('category.stateOn') : t('category.stateOff')}
          </Button>
          {!savedHours ? <Text tone="muted">{t('category.needHours')}</Text> : null}

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <TimeFields
              legend={t('category.start')}
              idPrefix={`${category.kind}-start`}
              hour={startHour}
              minute={startMinute}
              onHour={setStartHour}
              onMinute={setStartMinute}
            />
            <TimeFields
              legend={t('category.end')}
              idPrefix={`${category.kind}-end`}
              hour={endHour}
              minute={endMinute}
              onHour={setEndHour}
              onMinute={setEndMinute}
            />
          </div>
          {nextDay ? (
            <p className="flex items-center gap-2 font-bold text-green-800" data-next-day>
              <Icon name="sunrise" />
              <span>{t('category.nextDay')}</span>
              <span className="sr-only">{t('category.nextDayHint')}</span>
            </p>
          ) : null}
          <Button
            variant="outline"
            icon="clock"
            disabled={!hydrated || waiting || !dirty}
            loading={waiting}
            loadingLabel={t('category.saving')}
            onClick={saveHours}
          >
            {t('category.save')}
          </Button>
        </div>
      ) : savedHours ? (
        <p className="flex items-center gap-2 font-bold text-ink">
          <Icon name="clock" className="text-green-700" />
          <HourRange start={category.startTime ?? ''} end={category.endTime ?? ''} withLabel={false} />
          {nextDay ? <Icon name="sunrise" label={t('category.nextDay')} /> : null}
        </p>
      ) : null}

      {category.menus.length === 0 ? (
        <Text tone="muted">{t('category.empty')}</Text>
      ) : (
        <ul className="flex flex-col gap-3">
          {category.menus.map((menu, index) => (
            <li
              key={menu.id}
              className="flex flex-col gap-3 rounded-lg border border-line p-3 sm:flex-row sm:items-start"
              data-menu-id={menu.id}
              data-menu-active={menu.isActive}
            >
              <div className="w-24 shrink-0">
                {menu.photo ? (
                  <AppImage src={menu.photo.url} alt={menu.photo.alt} ratio="dish" sizes="96px" unoptimized />
                ) : (
                  <div
                    role="img"
                    aria-label={t('menu.noPhoto')}
                    className="flex aspect-square w-full items-center justify-center rounded-lg bg-surface text-green-700"
                  >
                    <Icon name="cutlery" size="lg" />
                  </div>
                )}
              </div>
              <div className="flex min-w-0 flex-1 flex-col gap-2">
                <div className="flex flex-wrap items-center gap-2">
                  <Heading level={3}>{menu.name}</Heading>
                  {menu.blocked ? <Badge tone="error">{t('adminBlocked')}</Badge> : null}
                  {menu.isActive ? null : (
                    <Badge tone="info" icon="eyeOff">
                      {t('menu.hidden')}
                    </Badge>
                  )}
                </div>
                {menu.description ? <RichDescription text={menu.description} className="text-sm" /> : null}
                {canEdit ? (
                  <div className="flex flex-wrap gap-2">
                    <Button
                      role="switch"
                      aria-checked={menu.isActive}
                      aria-label={t('actionFor', { name: menu.name, action: t('menu.toggleLabel') })}
                      variant={menu.isActive ? 'primary' : 'outline'}
                      icon={menu.isActive ? 'eye' : 'eyeOff'}
                      disabled={!hydrated || waiting}
                      onClick={() =>
                        void act(() => setMenuActiveAction({ restaurantId, menuId: menu.id, isActive: !menu.isActive }))
                      }
                    >
                      {menu.isActive ? t('menu.visible') : t('menu.hidden')}
                    </Button>
                    <Button
                      variant="outline"
                      icon="arrowUp"
                      aria-label={t('actionFor', { name: menu.name, action: t('menu.moveEarlier') })}
                      disabled={!hydrated || waiting || index === 0}
                      onClick={() => move(menu, -1)}
                    />
                    <Button
                      variant="outline"
                      icon="arrowDown"
                      aria-label={t('actionFor', { name: menu.name, action: t('menu.moveLater') })}
                      disabled={!hydrated || waiting || index === category.menus.length - 1}
                      onClick={() => move(menu, 1)}
                    />
                    <Link
                      href={`/dashboard/restaurants/${restaurantId}/menus/${menu.id}/edit`}
                      className={buttonClasses({ variant: 'outline' })}
                      aria-label={t('actionFor', { name: menu.name, action: t('menu.edit') })}
                    >
                      <Icon name="pencil" />
                      {t('menu.edit')}
                    </Link>
                    <Button
                      variant="danger"
                      icon="trash"
                      aria-label={t('actionFor', { name: menu.name, action: t('menu.delete') })}
                      disabled={!hydrated || waiting}
                      onClick={() => setToDelete(menu)}
                    />
                  </div>
                ) : null}
              </div>
            </li>
          ))}
        </ul>
      )}

      {canEdit ? (
        <div className="flex flex-col gap-2">
          {full ? (
            <>
              <Button icon="plus" disabled data-testid="add-menu">
                {t('category.add')}
              </Button>
              <Text tone="muted">{t('category.limit', { max: MAX_MENUS_PER_CATEGORY })}</Text>
            </>
          ) : (
            <Link
              href={`/dashboard/restaurants/${restaurantId}/menus/new?category=${category.kind}`}
              className={buttonClasses({ variant: 'primary' })}
              data-testid="add-menu"
            >
              <Icon name="plus" />
              {t('category.add')}
            </Link>
          )}
        </div>
      ) : null}

      <Modal
        open={toDelete !== null}
        onClose={() => setToDelete(null)}
        title={t('delete.title')}
        closeLabel={t('delete.close')}
      >
        <div className="flex flex-col gap-3">
          <Text>{toDelete ? `${toDelete.name} — ${t('delete.text')}` : t('delete.text')}</Text>
          <Button
            variant="danger"
            icon="trash"
            disabled={waiting}
            onClick={() => {
              const target = toDelete;
              setToDelete(null);
              if (target) void act(() => deleteMenuAction({ restaurantId, menuId: target.id }));
            }}
          >
            {t('delete.confirm')}
          </Button>
          <Button variant="outline" onClick={() => setToDelete(null)}>
            {t('delete.cancel')}
          </Button>
        </div>
      </Modal>
    </section>
  );
}

type TimeFieldsProps = {
  legend: string;
  idPrefix: string;
  hour: string;
  minute: string;
  onHour: (value: string) => void;
  onMinute: (value: string) => void;
};

/** Heure de début ou de fin : deux listes simples (heure, minutes). Une minute hors des quarts d'heure (réglée autrement) reste proposée. */
function TimeFields({ legend, idPrefix, hour, minute, onHour, onMinute }: TimeFieldsProps) {
  const t = useTranslations('menus.category');
  const minutes = minute !== '' && !(MINUTE_STEPS as readonly string[]).includes(minute) ? [...MINUTE_STEPS, minute].sort() : [...MINUTE_STEPS];

  return (
    <fieldset className="flex flex-col gap-2">
      <legend className="text-base font-bold text-ink">{legend}</legend>
      <div className="grid grid-cols-2 gap-2">
        <Select id={`${idPrefix}-hour`} label={t('hour')} value={hour} onChange={(event) => onHour(event.target.value)}>
          <option value="" />
          {HOURS.map((value) => (
            <option key={value} value={value}>
              {value}
            </option>
          ))}
        </Select>
        <Select id={`${idPrefix}-minute`} label={t('minute')} value={minute} onChange={(event) => onMinute(event.target.value)}>
          <option value="" />
          {minutes.map((value) => (
            <option key={value} value={value}>
              {value}
            </option>
          ))}
        </Select>
      </div>
    </fieldset>
  );
}

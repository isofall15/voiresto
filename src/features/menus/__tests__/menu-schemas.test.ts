import { describe, expect, it } from 'vitest';
import {
  createMenuSchema,
  prepareMenuPhotoSchema,
  registerMenuPhotoSchema,
  reorderMenusSchema,
  setMenuActiveSchema,
  updateCategorySchema,
  updateMenuSchema,
} from '../schemas/menu';
import {
  HOURS,
  MINUTE_STEPS,
  endsNextDay,
  isServiceOpenAt,
  joinTime,
  normalizeDbTime,
  serviceDuration,
  splitTime,
  toMinutes,
} from '../services/times';

const RESTAURANT = '33333333-3333-4333-8333-333333333333';
const CATEGORY = '44444444-4444-4444-8444-444444444444';
const MENU = '55555555-5555-4555-8555-555555555555';

function issues(schema: { safeParse: (value: unknown) => { success: boolean; error?: { issues: { path: PropertyKey[]; code: string; message: string }[] } } }, input: unknown) {
  const parsed = schema.safeParse(input);
  const result: Record<string, string[]> = {};
  if (!parsed.success) {
    for (const issue of parsed.error?.issues ?? []) {
      (result[issue.path.join('.') || '_'] ??= []).push(issue.code === 'custom' ? issue.message : issue.code);
    }
  }
  return result;
}

describe('horaires : l’heure de fin antérieure au début signifie le lendemain', () => {
  it('endsNextDay : vrai seulement si la fin précède strictement le début', () => {
    expect(endsNextDay('22:00', '02:00')).toBe(true);
    expect(endsNextDay('18:30', '18:29')).toBe(true);
    expect(endsNextDay('11:00', '15:00')).toBe(false);
    expect(endsNextDay('11:00', '11:00')).toBe(false);
    expect(endsNextDay(null, '15:00')).toBe(false);
    expect(endsNextDay('11:00', null)).toBe(false);
    expect(endsNextDay('25:00', '02:00')).toBe(false);
  });

  it('durée du service, au lendemain comprise', () => {
    expect(serviceDuration('11:00', '15:00')).toBe(240);
    expect(serviceDuration('22:00', '02:00')).toBe(240);
    expect(serviceDuration('23:59', '00:00')).toBe(1);
    expect(serviceDuration('11:00', '11:00')).toBeNull();
    expect(serviceDuration(null, null)).toBeNull();
  });

  it('service ouvert à une heure donnée, y compris un service qui passe minuit', () => {
    expect(isServiceOpenAt('11:00', '15:00', '12:00')).toBe(true);
    expect(isServiceOpenAt('11:00', '15:00', '15:00')).toBe(false);
    expect(isServiceOpenAt('11:00', '15:00', '10:59')).toBe(false);
    expect(isServiceOpenAt('22:00', '02:00', '23:30')).toBe(true);
    expect(isServiceOpenAt('22:00', '02:00', '01:59')).toBe(true);
    expect(isServiceOpenAt('22:00', '02:00', '02:00')).toBe(false);
    expect(isServiceOpenAt('22:00', '02:00', '12:00')).toBe(false);
    expect(isServiceOpenAt(null, null, '12:00')).toBe(false);
  });

  it('formats : base (« 11:00:00 »), minutes, découpe pour les sélecteurs', () => {
    expect(normalizeDbTime('11:00:00')).toBe('11:00');
    expect(normalizeDbTime('02:05:30')).toBe('02:05');
    expect(normalizeDbTime(null)).toBeNull();
    expect(normalizeDbTime('n’importe quoi')).toBeNull();
    expect(toMinutes('01:30')).toBe(90);
    expect(Number.isNaN(toMinutes('24:00'))).toBe(true);
    expect(splitTime('07:45')).toEqual({ hour: '07', minute: '45' });
    expect(splitTime(null)).toEqual({ hour: '', minute: '' });
    expect(joinTime('07', '45')).toBe('07:45');
    expect(joinTime('', '45')).toBeNull();
    expect(joinTime('24', '00')).toBeNull();
    expect(HOURS).toHaveLength(24);
    expect(MINUTE_STEPS).toEqual(['00', '15', '30', '45']);
  });
});

describe('updateCategorySchema : horaires et activation côté serveur', () => {
  const valid = { restaurantId: RESTAURANT, categoryId: CATEGORY, startTime: '11:00', endTime: '15:00', isActive: true };

  it('accepte des horaires valables', () => {
    expect(updateCategorySchema.parse(valid)).toEqual(valid);
  });

  it('accepte une fin antérieure au début (service jusqu’au lendemain)', () => {
    expect(issues(updateCategorySchema, { ...valid, startTime: '22:00', endTime: '02:00' })).toEqual({});
    expect(issues(updateCategorySchema, { ...valid, startTime: '18:00', endTime: '17:59' })).toEqual({});
  });

  it('refuse un début et une fin égaux', () => {
    expect(issues(updateCategorySchema, { ...valid, startTime: '11:00', endTime: '11:00' })).toEqual({ endTime: ['same_times'] });
  });

  it.each(['24:00', '11:60', '1:00', '11h00', '11:00:00', '', ' 11:00', '11-00'])('refuse l’heure « %s »', (time) => {
    expect(issues(updateCategorySchema, { ...valid, startTime: time }).startTime).toEqual(['invalid_format']);
  });

  it('début et fin vont ensemble', () => {
    expect(issues(updateCategorySchema, { ...valid, startTime: null, isActive: false }).startTime).toEqual(['times_pair']);
    expect(issues(updateCategorySchema, { ...valid, endTime: null, isActive: false }).endTime).toEqual(['times_pair']);
    expect(issues(updateCategorySchema, { ...valid, startTime: null, endTime: null, isActive: false })).toEqual({});
  });

  it('une catégorie active a ses horaires', () => {
    expect(issues(updateCategorySchema, { ...valid, startTime: null, endTime: null })).toEqual({ isActive: ['hours_required'] });
  });

  it.each(['status', 'kind', 'restaurant_id', 'position', 'ownerId'])('un champ « %s » envoyé par le navigateur est refusé', (name) => {
    expect(updateCategorySchema.safeParse({ ...valid, [name]: 'x' }).success).toBe(false);
  });

  it('exige des identifiants valables', () => {
    expect(updateCategorySchema.safeParse({ ...valid, categoryId: 'pas-un-uuid' }).success).toBe(false);
    expect(updateCategorySchema.safeParse({ ...valid, restaurantId: '' }).success).toBe(false);
  });
});

describe('menus : champs, texte brut et limites', () => {
  const valid = { restaurantId: RESTAURANT, categoryId: CATEGORY, name: 'Thiéboudienne', description: 'Riz\n- poisson', isActive: true };

  it('accepte un menu complet et normalise le nom et la description', () => {
    const parsed = createMenuSchema.parse({ ...valid, name: '  Thiéboudienne   rouge ', description: 'a  \r\n\n\n\nb' });

    expect(parsed).toMatchObject({ name: 'Thiéboudienne rouge', description: 'a\n\nb', isActive: true });
  });

  it('le nom est obligatoire (1 à 120 caractères) ; la description est facultative (1 000 au plus)', () => {
    expect(issues(createMenuSchema, { ...valid, name: '  ' }).name).toBeDefined();
    expect(issues(createMenuSchema, { ...valid, name: 'a'.repeat(121) }).name).toBeDefined();
    expect(issues(createMenuSchema, { ...valid, name: 'a'.repeat(120) }).name).toBeUndefined();
    expect(createMenuSchema.parse({ ...valid, description: '' }).description).toBeNull();
    expect(createMenuSchema.parse({ ...valid, description: undefined }).description).toBeNull();
    expect(issues(createMenuSchema, { ...valid, description: 'a'.repeat(1001) }).description).toBeDefined();
    expect(issues(createMenuSchema, { ...valid, description: 'a'.repeat(1000) }).description).toBeUndefined();
  });

  it.each(['<script>alert(1)</script>', '<b>gras</b>', 'a > b', 'x\u0000y'])('refuse le HTML et les caractères de contrôle (« %s »)', (text) => {
    expect(issues(createMenuSchema, { ...valid, name: text }).name).toEqual(['invalid_characters']);
    expect(issues(createMenuSchema, { ...valid, description: text }).description).toEqual(['invalid_characters']);
  });

  it('la catégorie est obligatoire ; l’état actif est obligatoire', () => {
    const without = (key: string) => Object.fromEntries(Object.entries(valid).filter(([name]) => name !== key));
    expect(Object.keys(issues(createMenuSchema, without('categoryId')))).toContain('categoryId');
    expect(Object.keys(issues(createMenuSchema, without('isActive')))).toContain('isActive');
  });

  it.each(['restaurant_id', 'position', 'photo_path', 'photoPath', 'thumbnailPath', 'id', 'ownerId'])('un champ « %s » est refusé (création et modification)', (name) => {
    expect(createMenuSchema.safeParse({ ...valid, [name]: 'x' }).success).toBe(false);
    expect(updateMenuSchema.safeParse({ ...valid, menuId: MENU, [name]: 'x' }).success).toBe(false);
  });

  it('la modification exige l’identifiant du menu', () => {
    expect(updateMenuSchema.safeParse({ ...valid, menuId: MENU }).success).toBe(true);
    expect(updateMenuSchema.safeParse(valid).success).toBe(false);
  });

  it('activer ou désactiver un menu : booléen obligatoire', () => {
    expect(setMenuActiveSchema.safeParse({ restaurantId: RESTAURANT, menuId: MENU, isActive: false }).success).toBe(true);
    expect(setMenuActiveSchema.safeParse({ restaurantId: RESTAURANT, menuId: MENU, isActive: 'false' }).success).toBe(false);
  });

  it('réordonnancement : de 1 à 15 identifiants, sans doublon', () => {
    const ids = Array.from({ length: 15 }, (_, index) => `66666666-6666-4666-8666-6666666666${String(index).padStart(2, '0')}`);
    expect(reorderMenusSchema.safeParse({ restaurantId: RESTAURANT, categoryId: CATEGORY, menuIds: ids }).success).toBe(true);
    expect(reorderMenusSchema.safeParse({ restaurantId: RESTAURANT, categoryId: CATEGORY, menuIds: [...ids, MENU] }).success).toBe(false);
    expect(reorderMenusSchema.safeParse({ restaurantId: RESTAURANT, categoryId: CATEGORY, menuIds: [] }).success).toBe(false);
    expect(reorderMenusSchema.safeParse({ restaurantId: RESTAURANT, categoryId: CATEGORY, menuIds: [MENU, MENU] }).success).toBe(false);
  });

  it('photo : le navigateur n’annonce que le format ; aucun nom ni chemin', () => {
    expect(prepareMenuPhotoSchema.safeParse({ restaurantId: RESTAURANT, menuId: MENU, format: 'webp' }).success).toBe(true);
    expect(prepareMenuPhotoSchema.safeParse({ restaurantId: RESTAURANT, menuId: MENU, format: 'png' }).success).toBe(false);
    expect(prepareMenuPhotoSchema.safeParse({ restaurantId: RESTAURANT, menuId: MENU, format: 'webp', path: 'x' }).success).toBe(false);
    expect(registerMenuPhotoSchema.safeParse({ restaurantId: RESTAURANT, menuId: MENU, slot: 'x.y' }).success).toBe(true);
    expect(registerMenuPhotoSchema.safeParse({ restaurantId: RESTAURANT, menuId: MENU, slot: 'x.y', photoPath: 'z' }).success).toBe(false);
  });
});

import { describe, expect, it } from 'vitest';
import { localTimeIn, openStateAt, openStateNow, type TimedService } from '../services/open-now';

const lunch: TimedService = { kind: 'lunch', startTime: '11:00', endTime: '15:00' };
const dinner: TimedService = { kind: 'dinner', startTime: '18:00', endTime: '23:30' };
const night: TimedService = { kind: 'dinner', startTime: '22:00', endTime: '02:00' };

describe('indicateur « ouvert maintenant » (calcul pur)', () => {
  it('ouvert pendant un service, avec l’heure de fermeture', () => {
    expect(openStateAt([lunch, dinner], '12:30')).toEqual({ status: 'open', kind: 'lunch', closesAt: '15:00' });
    expect(openStateAt([lunch, dinner], '11:00')).toMatchObject({ status: 'open', kind: 'lunch' });
  });

  it('l’heure de fin est exclue : fermé à 15:00 pile', () => {
    expect(openStateAt([lunch, dinner], '15:00')).toMatchObject({ status: 'closed' });
  });

  it('fermé entre deux services : le prochain service du jour est annoncé', () => {
    expect(openStateAt([lunch, dinner], '16:00')).toEqual({ status: 'closed', next: { kind: 'dinner', opensAt: '18:00' } });
  });

  it('fermé après le dernier service : le prochain est celui de demain matin', () => {
    expect(openStateAt([lunch, dinner], '23:45')).toEqual({ status: 'closed', next: { kind: 'lunch', opensAt: '11:00' } });
    expect(openStateAt([lunch, dinner], '03:00')).toEqual({ status: 'closed', next: { kind: 'lunch', opensAt: '11:00' } });
  });

  it('un service qui passe minuit reste ouvert jusqu’à sa fin, le lendemain compris', () => {
    expect(openStateAt([lunch, night], '23:30')).toMatchObject({ status: 'open', kind: 'dinner', closesAt: '02:00' });
    expect(openStateAt([lunch, night], '00:30')).toMatchObject({ status: 'open', kind: 'dinner' });
    expect(openStateAt([lunch, night], '02:00')).toMatchObject({ status: 'closed' });
  });

  it('sans service horodaté : aucun état (on n’affiche rien plutôt qu’un « fermé » inexact)', () => {
    expect(openStateAt([], '12:00')).toBeNull();
    expect(openStateAt([{ kind: 'lunch', startTime: null, endTime: null }], '12:00')).toBeNull();
    // Horaires identiques (jamais valables) : ignorés.
    expect(openStateAt([{ kind: 'lunch', startTime: '11:00', endTime: '11:00' }], '12:00')).toBeNull();
  });

  it('un service sans horaires est ignoré, les autres comptent', () => {
    expect(openStateAt([{ kind: 'breakfast', startTime: null, endTime: null }, lunch], '12:00')).toMatchObject({ status: 'open', kind: 'lunch' });
  });
});

describe('heure locale d’un restaurant', () => {
  const instant = new Date('2026-11-24T12:30:00Z');

  it('lit l’heure dans le fuseau du restaurant (et non celle du visiteur)', () => {
    expect(localTimeIn('Africa/Dakar', instant)).toBe('12:30'); // UTC+0
    expect(localTimeIn('Africa/Lagos', instant)).toBe('13:30'); // UTC+1
    expect(localTimeIn('Africa/Nairobi', instant)).toBe('15:30'); // UTC+3
    expect(localTimeIn('UTC', new Date('2026-11-24T00:05:00Z'))).toBe('00:05');
  });

  it('un fuseau inconnu ne casse rien : pas d’heure, donc pas d’état', () => {
    expect(localTimeIn('Mars/Olympus', instant)).toBeNull();
    expect(openStateNow([lunch], 'Mars/Olympus', instant)).toBeNull();
  });

  it('le même instant donne des états différents selon le fuseau', () => {
    // 15:30 à Nairobi (déjeuner terminé), 12:30 à Dakar (déjeuner en cours).
    expect(openStateNow([lunch, dinner], 'Africa/Dakar', instant)).toMatchObject({ status: 'open', kind: 'lunch' });
    expect(openStateNow([lunch, dinner], 'Africa/Nairobi', instant)).toMatchObject({ status: 'closed' });
  });
});

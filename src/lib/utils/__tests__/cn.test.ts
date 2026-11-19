import { describe, expect, it } from 'vitest';
import { cn } from '../cn';

describe('cn', () => {
  it('assemble les classes dans l’ordre', () => {
    expect(cn('a', 'b', 'c')).toBe('a b c');
  });

  it('ignore les valeurs vides, fausses ou absentes', () => {
    expect(cn('a', false, null, undefined, '', 'b')).toBe('a b');
    expect(cn(false, null, undefined)).toBe('');
  });

  it('permet les classes conditionnelles', () => {
    const active = true;
    const disabled = false;
    expect(cn('base', active && 'is-active', disabled && 'is-disabled')).toBe('base is-active');
  });
});

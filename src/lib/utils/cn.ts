/** Assemble des classes CSS en ignorant les valeurs vides : cn('a', false, 'b') donne « a b ». */
export function cn(...parts: Array<string | false | null | undefined>): string {
  return parts.filter(Boolean).join(' ');
}

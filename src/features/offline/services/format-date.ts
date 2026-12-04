/** Date d'une copie enregistrée, dans la langue de la page ; chaîne vide si la date est absente ou illisible. */
export function formatSavedDate(iso: string, locale: string): string {
  const date = new Date(iso);
  if (!iso || Number.isNaN(date.getTime())) return '';
  return new Intl.DateTimeFormat(locale, { dateStyle: 'long', timeStyle: 'short' }).format(date);
}

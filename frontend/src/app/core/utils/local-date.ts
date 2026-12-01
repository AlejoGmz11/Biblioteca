/** La fecha de hoy (o la de `date`) en el calendario de este dispositivo, como `AAAA-MM-DD`. */
export function localDay(date: Date = new Date()): string {
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${date.getFullYear()}-${month}-${day}`;
}

/** El día local de una fecha `AAAA-MM-DD` (con `new Date(texto)` sería el de UTC). */
export function dayOf(date: string): Date {
  const [year, month, day] = date.split('-').map(Number);
  return new Date(year, month - 1, day);
}

/** Una fecha `AAAA-MM-DD` para escribir en una frase: «3 de enero», con el año si no es este. */
export function spanishDate(date: string): string {
  const day = dayOf(date);
  const thisYear = day.getFullYear() === new Date().getFullYear();
  return day.toLocaleDateString('es', { day: 'numeric', month: 'long', year: thisYear ? undefined : 'numeric' });
}

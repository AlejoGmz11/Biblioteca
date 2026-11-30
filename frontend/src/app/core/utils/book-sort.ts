import { BookSort, BookSortField, SortDirection } from '../models';

/** Opciones de orden del listado, con el sentido que se usa al elegir cada una. */
export const BOOK_SORT_OPTIONS: readonly { field: BookSortField; label: string; direction: SortDirection }[] = [
  { field: 'createdAt', label: 'Fecha de alta', direction: 'desc' },
  { field: 'title', label: 'Título', direction: 'asc' },
  { field: 'author', label: 'Autor', direction: 'asc' },
  { field: 'pages', label: 'Páginas', direction: 'desc' },
  { field: 'rating', label: 'Valoración', direction: 'desc' },
  { field: 'finished', label: 'Fecha de fin', direction: 'desc' }
];

export const DEFAULT_BOOK_SORT: BookSort = { field: 'createdAt', direction: 'desc' };

/** Orden por un campo en su sentido habitual: A→Z o de mayor a menor. */
export function sortByField(field: BookSortField): BookSort {
  const option = BOOK_SORT_OPTIONS.find((o) => o.field === field);
  return { field, direction: option?.direction ?? 'asc' };
}

/** Al pulsar una cabecera: la que ya ordena cambia de sentido; otra empieza en el suyo. */
export function toggleSort(current: BookSort, field: BookSortField): BookSort {
  if (current.field !== field) return sortByField(field);
  return { field, direction: current.direction === 'asc' ? 'desc' : 'asc' };
}

/** Forma que entiende la API y que va en la URL: «title,asc». */
export function formatSort(sort: BookSort): string {
  return `${sort.field},${sort.direction}`;
}

/** null si no es un orden conocido (URL escrita a mano o preferencia antigua). */
export function parseSort(value: string | null): BookSort | null {
  const [field, direction] = (value ?? '').split(',');
  const option = BOOK_SORT_OPTIONS.find((o) => o.field === field);
  if (!option || (direction !== 'asc' && direction !== 'desc')) return null;
  return { field: option.field, direction };
}

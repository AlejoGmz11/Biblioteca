export type BookType = 'PHYSICAL' | 'DIGITAL' | 'AUDIOBOOK';
export type ReadingStatus = 'PENDING' | 'READING' | 'FINISHED';
export type EbookFormat = 'PDF' | 'EPUB';

export interface ApiResponse<T> {
  success: boolean;
  message: string;
  data: T;
  timestamp: string;
}

export interface PageResponse<T> {
  content: T[];
  page: number;
  size: number;
  totalElements: number;
  totalPages: number;
  first: boolean;
  last: boolean;
}

export interface User {
  id: number;
  username: string;
  email: string;
  avatarUrl: string | null;
  readingGoal: number | null;
  createdAt: string;
}

export interface AuthResponse {
  accessToken: string;
  refreshToken: string;
  user: User;
}

export interface Category {
  id: number;
  name: string;
  predefined: boolean;
  color: string | null;
  bookCount: number;
}

/** La portada de uno de los primeros libros de una saga. */
export interface SagaCover {
  bookId: number;
  imageUrl?: string | null;
  imagePath?: string | null;
}

/** Qué se le propone al lector: seguir con el que lee, el primero sin leer o un libro que falta. */
export type NextReadKind = 'CONTINUE' | 'NEXT' | 'MISSING';

export interface NextRead {
  kind: NextReadKind;
  /** Con CONTINUE y NEXT: el libro. */
  bookId?: number;
  title?: string;
  order?: number | null;
  /** Con MISSING: el número que falta. */
  missingOrder?: number;
}

export interface Saga {
  id: number;
  name: string;
  /** Libros que hay en la saga; cada edición cuenta. */
  bookCount: number;
  /** Libros que se tienen, una vez por número. */
  ownedCount: number;
  /** Cuántos libros tiene la saga, si se indicó. */
  totalBooks?: number | null;
  /** Con alguna lectura completada, aunque se estén releyendo. */
  finishedCount: number;
  readingCount: number;
  covers: SagaCover[];
  /** Falta algo por leer o por conseguir; sin él, la saga está completa. */
  nextBook?: NextRead | null;
}

export interface SagaBook {
  id: number;
  title: string;
  author: string;
  /** Número dentro de la saga; los que no lo tienen van al final. */
  order?: number | null;
  status: ReadingStatus;
  /** Lecturas completadas, la actual incluida si está terminada. */
  timesRead: number;
  imageUrl?: string | null;
  imagePath?: string | null;
  rating?: number | null;
  progress?: number | null;
}

export interface SagaDetail extends Saga {
  books: SagaBook[];
}

/** Se reemplaza entera: sin total, deja de indicarse. */
export interface SagaUpdate {
  name: string;
  totalBooks: number | null;
}

export interface ReadingSession {
  id: number;
  bookId: number;
  status: ReadingStatus;
  startDate: string | null;
  endDate: string | null;
  rating: number | null;
  notes: string | null;
  currentPage: number | null;
  /** Ubicación de lectura EPUB (CFI). */
  ebookLocation: string | null;
  /** Cuándo se leyó la posición guardada; falta o es null en datos anteriores. */
  positionUpdatedAt?: string | null;
  /** Número de la lectura actual (1, 2…); falta en respuestas guardadas por versiones anteriores. */
  readNumber?: number;
  /** Avance de la lectura actual, de 0 a 1. */
  progress?: number | null;
  createdAt: string;
}

export interface Book {
  id: number;
  title: string;
  author: string;
  isbn: string | null;
  pages: number | null;
  categories: Category[];
  sagaId: number | null;
  sagaName: string | null;
  sagaOrder: number | null;
  type: BookType;
  imageUrl: string | null;
  imagePath: string | null;
  description: string | null;
  /** null si el libro no tiene ebook adjunto. */
  ebookFormat: EbookFormat | null;
  ebookSize: number | null;
  createdAt: string;
  updatedAt: string;
  session: ReadingSession | null;
}

/** Libro leído alguna vez, con lo justo para dibujarlo en la biblioteca 3D. */
export interface ShelfBook {
  id: number;
  title: string;
  author: string;
  pages: number | null;
  categories: { name: string; color: string | null }[];
  sagaName: string | null;
  sagaOrder: number | null;
  imageUrl: string | null;
  imagePath: string | null;
  rating: number | null;
  endDate: string | null;
}

export interface BookPayload {
  title: string;
  author: string;
  isbn?: string | null;
  pages?: number | null;
  categoryIds?: number[] | null;
  saga?: string | null;
  sagaOrder?: number | null;
  type: BookType;
  imageUrl?: string | null;
  imagePath?: string | null;
  description?: string | null;
}

export interface SessionPatch {
  status?: ReadingStatus;
  startDate?: string | null;
  endDate?: string | null;
  rating?: number | null;
  notes?: string | null;
  currentPage?: number | null;
  ebookLocation?: string | null;
  /** Antigüedad de la posición al enviarla: si llega tarde, no pisa una más nueva. */
  positionAgeMs?: number;
  /** Avance de 0 a 1; sin él se deduce de la página cuando el libro tiene páginas. */
  progress?: number;
  /** Lectura a la que pertenece la posición: la de una lectura ya cerrada se ignora. */
  readNumber?: number;
  /** Día local de este dispositivo, para fechas y avances. */
  localDate?: string;
  /** Avance cargado a mano: contarlo como leído (o corregir lo anotado ese día). */
  countPages?: boolean;
}

/** Una lectura completada. La actual, si está terminada, no tiene id propio. */
export interface Read {
  id: number | null;
  current: boolean;
  startDate: string | null;
  endDate: string | null;
  rating: number | null;
  notes: string | null;
}

export interface BookHistory {
  currentReadNumber: number;
  /** De la más reciente a la más antigua. */
  reads: Read[];
}

/** Lectura anterior que se carga o corrige a mano. */
export interface ReadPayload {
  startDate: string | null;
  endDate: string;
  rating: number | null;
  notes: string | null;
}

export type ReadingEventSource = 'READER' | 'MANUAL';

/** Un tramo leído que se envía al servidor; las posiciones van de 0 a 1. */
export interface ReadingEventDraft {
  /** Reenviarlo con el mismo identificador no lo duplica. */
  clientId: string;
  bookId: number;
  readNumber?: number;
  day: string;
  from: number;
  to: number;
  source: ReadingEventSource;
  /** Páginas del archivo, por si el libro no las tiene. */
  sourcePages?: number;
}

export interface ReadingEvent {
  id: number;
  bookId: number;
  readNumber: number;
  day: string;
  from: number;
  to: number;
  /** Páginas nuevas de esa lectura; null si no se sabe cuántas tiene el libro. */
  pages: number | null;
  source: ReadingEventSource;
}

export interface ReadingEventsResult {
  accepted: string[];
  rejected: { clientId: string | null; reason: string }[];
}

export interface ActivityDay {
  date: string;
  pages: number;
  /** Hubo lectura ese día (aunque no se sepan las páginas). */
  read: boolean;
  /** Libros terminados ese día. */
  finished: number;
}

export interface Activity {
  /** Desde cuándo hay avances registrados. */
  since: string | null;
  /** Solo los días con algo, de los últimos 365. */
  days: ActivityDay[];
  currentStreak: number;
  longestStreak: number;
  paces: { bookId: number; estimatedFinish: string }[];
}

export interface Stats {
  totalBooks: number;
  booksByStatus: Record<ReadingStatus, number>;
  totalPagesRead: number;
  booksPerMonth: { month: string; count: number }[];
  pagesPerMonth: { month: string; count: number }[];
  avgDaysPerBook: number;
  ratingDistribution: Record<string, number>;
  activityDays: { date: string; count: number }[];
  booksFinishedThisYear: number;
  /** Últimos libros terminados, del más reciente al más antiguo. */
  recentlyFinished: RecentFinishedBook[];
}

export interface RecentFinishedBook {
  bookId: number;
  title: string;
  author: string;
  imageUrl: string | null;
  imagePath: string | null;
  endDate: string | null;
  rating: number | null;
}

/** Una acepción de una palabra del diccionario. */
export interface DictionarySense {
  /** Numeración: «1», «1.a»… (vacía si el diccionario no la da). */
  number: string;
  /** Clase gramatical («sustantivo masculino»), vacía si no consta. */
  category: string;
  /** Marca de uso («desusado»), vacía si no consta. */
  usage: string;
  definition: string;
  examples: string[];
}

/** Entrada de un lema: «faroles» devuelve la de «farol»; «habían», las de «haber». */
export interface DictionaryLemma {
  lemma: string;
  /** 1, 2… cuando hay varias entradas del mismo lema; si no, null. */
  homonym: number | null;
  etymology: string;
  senses: DictionarySense[];
}

export interface DictionaryEntry {
  word: string;
  found: boolean;
  lemmas: DictionaryLemma[];
}

/**
 * Lo que se sabe de un libro por su ISBN (GET /api/isbn/{isbn}). Con found = false solo vienen el
 * ISBN y, si ya lo tiene el usuario, existingBookId. Lo demás es opcional.
 */
export interface IsbnLookup {
  /** El ISBN normalizado: ISBN-13 sin guiones. */
  isbn13: string;
  found: boolean;
  title?: string | null;
  author?: string | null;
  pages?: number | null;
  imageUrl?: string | null;
  description?: string | null;
  /** De dónde vienen los datos («Open Library») y el enlace a su ficha. */
  source?: string | null;
  sourceUrl?: string | null;
  /** Un libro del usuario con el mismo ISBN (el más antiguo): para avisar de duplicados. */
  existingBookId?: number | null;
}

/** Campos por los que la API permite ordenar el listado. */
export type BookSortField = 'createdAt' | 'title' | 'author' | 'pages' | 'rating' | 'finished';
export type SortDirection = 'asc' | 'desc';

export interface BookSort {
  field: BookSortField;
  direction: SortDirection;
}

export interface BookFilters {
  sort?: BookSort;
  status?: ReadingStatus | '';
  category?: number | '';
  type?: BookType | '';
  author?: string;
  search?: string;
  /** id de saga, 'none' para autoconclusivos, o vacío. */
  saga?: string;
  /** Estrellas (1–5); las medias redondean hacia arriba, igual que en el panel. */
  rating?: number | '';
  page?: number;
  size?: number;
}

export const READING_STATUS_LABELS: Record<ReadingStatus, string> = {
  PENDING: 'Pendiente',
  READING: 'Leyendo',
  FINISHED: 'Terminado'
};

export const BOOK_TYPE_LABELS: Record<BookType, string> = {
  PHYSICAL: 'Físico',
  DIGITAL: 'Digital',
  AUDIOBOOK: 'Audiolibro'
};

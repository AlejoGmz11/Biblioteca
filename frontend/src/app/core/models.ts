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

export interface Saga {
  id: number;
  name: string;
  bookCount: number;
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

/** Libro terminado, con lo justo para dibujarlo en la biblioteca 3D. */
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

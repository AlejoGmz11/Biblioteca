import { Injectable, inject } from '@angular/core';
import { HttpClient, HttpParams } from '@angular/common/http';
import { Observable, map } from 'rxjs';
import { environment } from '../../../environments/environment';
import {
  Activity,
  ApiResponse,
  BookHistory,
  Read,
  ReadPayload,
  ReadingEvent,
  ReadingEventDraft,
  ReadingEventsResult,
  ReadingSession
} from '../models';
import { localDay } from '../utils/local-date';

/** Lecturas anteriores, volver a leer, tramos leídos y actividad. */
@Injectable({ providedIn: 'root' })
export class ReadingHistoryService {
  private readonly http = inject(HttpClient);
  private readonly api = environment.apiUrl;

  history(bookId: number): Observable<BookHistory> {
    return this.http
      .get<ApiResponse<BookHistory>>(`${this.api}/books/${bookId}/reads`)
      .pipe(map((res) => res.data));
  }

  addRead(bookId: number, read: ReadPayload): Observable<Read> {
    return this.http
      .post<ApiResponse<Read>>(`${this.api}/books/${bookId}/reads`, read)
      .pipe(map((res) => res.data));
  }

  updateRead(bookId: number, readId: number, read: ReadPayload): Observable<Read> {
    return this.http
      .put<ApiResponse<Read>>(`${this.api}/books/${bookId}/reads/${readId}`, read)
      .pipe(map((res) => res.data));
  }

  deleteRead(bookId: number, readId: number): Observable<void> {
    return this.http
      .delete<ApiResponse<void>>(`${this.api}/books/${bookId}/reads/${readId}`)
      .pipe(map(() => undefined));
  }

  /** Archiva la lectura terminada y empieza otra desde el principio. */
  restart(bookId: number): Observable<ReadingSession> {
    return this.http
      .post<ApiResponse<ReadingSession>>(`${this.api}/books/${bookId}/reads/restart`, { localDate: localDay() })
      .pipe(map((res) => res.data));
  }

  events(bookId: number): Observable<ReadingEvent[]> {
    return this.http
      .get<ApiResponse<ReadingEvent[]>>(`${this.api}/books/${bookId}/reading-events`)
      .pipe(map((res) => res.data));
  }

  sendEvents(events: ReadingEventDraft[]): Observable<ReadingEventsResult> {
    return this.http
      .post<ApiResponse<ReadingEventsResult>>(`${this.api}/reading-events`, { events })
      .pipe(map((res) => res.data));
  }

  deleteEvent(eventId: number): Observable<void> {
    return this.http
      .delete<ApiResponse<void>>(`${this.api}/reading-events/${eventId}`)
      .pipe(map(() => undefined));
  }

  activity(): Observable<Activity> {
    const params = new HttpParams().set('today', localDay());
    return this.http
      .get<ApiResponse<Activity>>(`${this.api}/stats/activity`, { params })
      .pipe(map((res) => res.data));
  }
}

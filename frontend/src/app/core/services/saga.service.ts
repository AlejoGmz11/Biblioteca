import { Injectable, inject } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { Observable, map } from 'rxjs';
import { environment } from '../../../environments/environment';
import { ApiResponse, Saga, SagaDetail, SagaUpdate } from '../models';

@Injectable({ providedIn: 'root' })
export class SagaService {
  private readonly http = inject(HttpClient);
  private readonly base = `${environment.apiUrl}/sagas`;

  list(): Observable<Saga[]> {
    return this.http.get<ApiResponse<Saga[]>>(this.base).pipe(map((res) => res.data));
  }

  get(id: number): Observable<SagaDetail> {
    return this.http.get<ApiResponse<SagaDetail>>(`${this.base}/${id}`).pipe(map((res) => res.data));
  }

  update(id: number, saga: SagaUpdate): Observable<SagaDetail> {
    return this.http.put<ApiResponse<SagaDetail>>(`${this.base}/${id}`, saga).pipe(map((res) => res.data));
  }

  /** Los libros reciben los números 1, 2, 3… según la lista. */
  reorder(id: number, bookIds: number[]): Observable<SagaDetail> {
    return this.http
      .put<ApiResponse<SagaDetail>>(`${this.base}/${id}/order`, { bookIds })
      .pipe(map((res) => res.data));
  }

  /** Pasa los libros de la otra saga a esta y la elimina. */
  merge(id: number, otherId: number): Observable<SagaDetail> {
    return this.http
      .post<ApiResponse<SagaDetail>>(`${this.base}/${id}/merge`, { sagaId: otherId })
      .pipe(map((res) => res.data));
  }

  /** Los libros pasan a ser autoconclusivos. */
  remove(id: number): Observable<void> {
    return this.http.delete<ApiResponse<void>>(`${this.base}/${id}`).pipe(map(() => undefined));
  }
}

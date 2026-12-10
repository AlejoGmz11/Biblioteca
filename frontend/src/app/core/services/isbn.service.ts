import { Injectable, inject } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { Observable, map } from 'rxjs';
import { environment } from '../../../environments/environment';
import { ApiResponse, IsbnLookup } from '../models';

/** Datos de un libro por su ISBN. El servidor ya cachea y valida; aquí solo se pregunta. */
@Injectable({ providedIn: 'root' })
export class IsbnService {
  private readonly http = inject(HttpClient);

  lookup(isbn: string): Observable<IsbnLookup> {
    return this.http
      .get<ApiResponse<IsbnLookup>>(`${environment.apiUrl}/isbn/${encodeURIComponent(isbn)}`)
      .pipe(map((res) => res.data));
  }
}

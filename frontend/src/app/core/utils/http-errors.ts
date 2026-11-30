import { HttpErrorResponse } from '@angular/common/http';

/**
 * No hubo respuesta útil del servidor: sin red (0) o caído (5xx; sin conexión, el
 * service worker contesta 504). Un 401, 403 o 404 es una respuesta, no esto.
 */
export function isUnreachable(error: unknown): boolean {
  return error instanceof HttpErrorResponse && (error.status === 0 || error.status >= 500);
}

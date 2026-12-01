/** Dispara la descarga de un Blob en el navegador con el nombre indicado. */
export function saveBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  anchor.click();
  URL.revokeObjectURL(url);
}

/** Tamaño legible: 1,5 MB, 820 KB… */
export function formatBytes(bytes: number | null | undefined): string {
  if (bytes == null || bytes < 0) {
    return '';
  }
  if (bytes < 1024) {
    return `${bytes} B`;
  }
  if (bytes < 1024 * 1024) {
    return `${(bytes / 1024).toFixed(0)} KB`;
  }
  const megabytes = bytes / (1024 * 1024);
  return `${megabytes.toLocaleString('es', { minimumFractionDigits: 1, maximumFractionDigits: 1 })} MB`;
}

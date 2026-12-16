/** Escribe un texto como cadena literal de PDF: solo ASCII, con el resto en octal (WinAnsi = Latin-1 para las tildes y la ñ). */
function literal(text: string): string {
  return text
    .replace(/[()\\]/g, '\\$&')
    .replace(/[^\x20-\x7e]/g, (char) => '\\' + char.charCodeAt(0).toString(8).padStart(3, '0'));
}

/**
 * Un PDF mínimo con texto: una página por entrada y un renglón por cada texto de la página
 * (Helvetica, sin incrustar). Una página sin renglones queda en blanco, como una imagen escaneada
 * sin texto. Solo admite caracteres Latin-1.
 */
export function buildPdf(pages: string[][]): ArrayBuffer {
  const objects: string[] = [];
  const pageIds = pages.map((_, i) => 4 + i * 2);
  objects[1] = '<< /Type /Catalog /Pages 2 0 R >>';
  objects[2] = `<< /Type /Pages /Kids [${pageIds.map((id) => `${id} 0 R`).join(' ')}] /Count ${pages.length} >>`;
  objects[3] = '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>';
  pages.forEach((lines, i) => {
    const pageId = 4 + i * 2;
    const stream = 'BT /F1 14 Tf 72 720 Td 20 TL ' + lines.map((line) => `(${literal(line)}) Tj T*`).join(' ') + ' ET';
    objects[pageId] =
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 3 0 R >> >> /Contents ${pageId + 1} 0 R >>`;
    objects[pageId + 1] = `<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`;
  });

  let pdf = '%PDF-1.4\n';
  const offsets: number[] = [];
  for (let id = 1; id < objects.length; id++) {
    offsets[id] = pdf.length;
    pdf += `${id} 0 obj\n${objects[id]}\nendobj\n`;
  }
  const xref = pdf.length;
  pdf += `xref\n0 ${objects.length}\n0000000000 65535 f \n`;
  pdf += offsets
    .slice(1)
    .map((offset) => `${String(offset).padStart(10, '0')} 00000 n \n`)
    .join('');
  pdf += `trailer\n<< /Size ${objects.length} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF`;
  return new TextEncoder().encode(pdf).buffer as ArrayBuffer;
}

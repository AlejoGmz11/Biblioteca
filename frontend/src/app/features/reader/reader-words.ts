/**
 * Palabra suelta de lo seleccionado en el libro, sin espacios ni signos alrededor
 * (un doble clic en Windows selecciona también el espacio final). Devuelve null si
 * es otra cosa: varias palabras, números o un trozo demasiado largo.
 */
export function extractWord(selection: string): string | null {
  const word = selection.trim().replace(/^[^\p{L}]+|[^\p{L}]+$/gu, '');
  return /^\p{L}[\p{L}'’-]{0,59}$/u.test(word) ? word : null;
}

/** Guion de fin de renglón: normal, de los que no se rompen o blando. */
const LINE_END_HYPHEN = /[-‐‑­]$/;
const ONLY_HYPHEN = /^[-‐‑­]$/;

/** El trozo de texto del PDF (un `<span>` de su capa de texto) que contiene el nodo. */
function textSpanOf(node: Node): HTMLElement | null {
  const element = node.nodeType === Node.TEXT_NODE ? node.parentElement : (node as Element);
  const span = element?.closest('span:not(.markedContent)') as HTMLElement | null;
  return span?.closest('.textLayer') ? span : null;
}

/** Hay un salto de renglón justo después del trozo: pdf.js lo marca con un `<br>`. */
function endsLine(span: HTMLElement): boolean {
  return span.nextElementSibling?.tagName === 'BR';
}

/**
 * La palabra seleccionada en la capa de texto de un PDF. Las palabras partidas con guion al final
 * del renglón («pala-» / «bra») se unen: el doble clic en una mitad da «palabra», no la mitad.
 * Devuelve null si la selección no es una palabra suelta.
 */
export function wordFromSelection(selection: Selection): string | null {
  if (selection.rangeCount === 0 || selection.isCollapsed) return null;
  const word = extractWord(selection.toString());
  if (!word) return null;

  const range = selection.getRangeAt(0);
  const first = textSpanOf(range.startContainer);
  const last = textSpanOf(range.endContainer);
  if (!first || !last) return word;
  const spans = Array.from(first.closest('.textLayer')!.querySelectorAll<HTMLElement>('span:not(.markedContent)'));

  let joined = word;
  // «pala-» al final del renglón: lo que sigue es el resto de la palabra
  const tail = range.endContainer.nodeType === Node.TEXT_NODE ? (range.endContainer.textContent ?? '').slice(range.endOffset) : '';
  if (ONLY_HYPHEN.test(tail.trim()) && endsLine(last)) {
    const next = spans[spans.indexOf(last) + 1];
    joined += /^\p{L}+/u.exec(next?.textContent ?? '')?.[0] ?? '';
  }
  // «bra» al principio del renglón: lo anterior, el comienzo de la palabra
  const head = range.startContainer.nodeType === Node.TEXT_NODE ? (range.startContainer.textContent ?? '').slice(0, range.startOffset) : '';
  if (head.trim() === '') {
    const before = spans[spans.indexOf(first) - 1];
    const text = before?.textContent ?? '';
    if (before && endsLine(before) && LINE_END_HYPHEN.test(text)) {
      joined = (/\p{L}+$/u.exec(text.replace(LINE_END_HYPHEN, ''))?.[0] ?? '') + joined;
    }
  }
  return extractWord(joined);
}

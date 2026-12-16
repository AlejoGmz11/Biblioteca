import type { PDFPageProxy, RenderTask, TextLayer } from 'pdfjs-dist';
import type { ItemRange } from './pdf-search';

type PdfJs = typeof import('pdfjs-dist');

/** Si el error es de una tarea de pdf.js que se canceló a propósito (pasar de página rápido). */
function isCancellation(error: unknown): boolean {
  return error instanceof Error && (error.name === 'RenderingCancelledException' || error.name === 'AbortException');
}

/**
 * Una página del PDF en pantalla: el lienzo con lo dibujado, encima la capa de texto (invisible, pero
 * seleccionable y buscable) y, sobre todo, las marcas de la búsqueda. Dibuja la página que se le
 * pida (cancelando lo que quedara a medias) y se vacía por completo con {@link release}: el modo
 * de desplazamiento libera las páginas lejanas para no gastar memoria en un libro largo.
 */
export class PdfPageView {
  private canvas: HTMLCanvasElement | null = null;
  private textLayerBox: HTMLDivElement | null = null;
  private marksBox: HTMLDivElement | null = null;
  private renderTask: RenderTask | null = null;
  private textLayer: TextLayer | null = null;
  /** Número de la última orden de dibujar: lo que termine de una anterior se descarta. */
  private generation = 0;
  private marks: ItemRange[] = [];
  private page: number | null = null;

  /** La página ya está dibujada, con su texto. */
  ready = false;
  /** La página tiene texto (algún trozo que no sea solo espacios). */
  hasText = false;

  constructor(
    /** El recuadro de la página: tiene el tamaño de la página dibujada y es donde se apilan las capas. */
    readonly box: HTMLElement,
    private readonly pdfjs: PdfJs
  ) {}

  get pageNumber(): number | null {
    return this.page;
  }

  /** Dibuja la página a esa escala: primero el recuadro con su tamaño, luego el lienzo y el texto. */
  async render(page: PDFPageProxy, pageNumber: number, scale: number): Promise<void> {
    const generation = ++this.generation;
    this.cancelWork();
    this.ready = false;
    this.page = pageNumber;

    const viewport = page.getViewport({ scale });
    const { box } = this;
    // pdf.js dimensiona su capa de texto con estas variables, que en su visor pone la hoja de estilos
    box.style.setProperty('--total-scale-factor', String(scale));
    box.style.width = `${Math.floor(viewport.width)}px`;
    box.style.height = `${Math.floor(viewport.height)}px`;

    const canvas = this.canvas ?? this.addLayer('canvas', box, 'pdf-canvas');
    const dpr = window.devicePixelRatio || 1;
    canvas.width = Math.floor(viewport.width * dpr);
    canvas.height = Math.floor(viewport.height * dpr);
    canvas.style.width = `${Math.floor(viewport.width)}px`;
    canvas.style.height = `${Math.floor(viewport.height)}px`;
    const context = canvas.getContext('2d');
    if (!context) return;
    context.setTransform(dpr, 0, 0, dpr, 0, 0);
    const task = page.render({ canvas, canvasContext: context, viewport });
    this.renderTask = task;

    const layerBox = this.textLayerBox ?? this.addLayer('div', box, 'textLayer');
    layerBox.replaceChildren();
    const textLayer = new this.pdfjs.TextLayer({
      textContentSource: page.streamTextContent({ includeMarkedContent: true }),
      container: layerBox,
      viewport
    });
    this.textLayer = textLayer;

    const outcome = await Promise.allSettled([task.promise, textLayer.render()]);
    if (generation !== this.generation) return;
    for (const result of outcome) {
      if (result.status === 'rejected' && !isCancellation(result.reason)) console.error(result.reason);
    }
    this.hasText = textLayer.textContentItemsStr.some((text) => text.trim() !== '');
    this.addEndOfContent(layerBox);
    this.ready = true;
    this.drawMarks();
  }

  /** Marca esos trozos de texto de la página; sustituye lo marcado antes. */
  mark(ranges: ItemRange[]): void {
    this.marks = ranges;
    this.drawMarks();
  }

  clearMarks(): void {
    this.mark([]);
  }

  /** Vacía la página y cancela lo que estuviera dibujándose. El recuadro conserva su tamaño. */
  release(): void {
    this.generation++;
    this.cancelWork();
    if (this.canvas) {
      // Soltar el lienzo libera su memoria sin esperar al recolector
      this.canvas.width = 0;
      this.canvas.height = 0;
    }
    this.box.replaceChildren();
    this.canvas = this.textLayerBox = this.marksBox = null;
    this.marks = [];
    this.ready = false;
    this.hasText = false;
    this.page = null;
  }

  private cancelWork(): void {
    this.renderTask?.cancel();
    this.textLayer?.cancel();
    this.renderTask = this.textLayer = null;
  }

  private addLayer<T extends keyof HTMLElementTagNameMap>(tag: T, parent: HTMLElement, className: string): HTMLElementTagNameMap[T] {
    const element = document.createElement(tag);
    element.className = className;
    parent.appendChild(element);
    if (tag === 'canvas') this.canvas = element as HTMLCanvasElement;
    else if (className === 'textLayer') this.textLayerBox = element as HTMLDivElement;
    else this.marksBox = element as HTMLDivElement;
    return element;
  }

  /**
   * Lo que pone el visor de pdf.js al final de la capa: mientras se arrastra para seleccionar, evita
   * que la selección salte por los huecos entre renglones.
   */
  private addEndOfContent(layer: HTMLElement): void {
    const end = document.createElement('div');
    end.className = 'endOfContent';
    layer.appendChild(end);
    layer.onpointerdown = () => {
      layer.classList.add('selecting');
      document.addEventListener('pointerup', () => layer.classList.remove('selecting'), { once: true });
    };
  }

  /** Dibuja un rectángulo sobre cada parte marcada, con las medidas que tiene el texto en pantalla. */
  private drawMarks(): void {
    this.marksBox?.replaceChildren();
    if (!this.marks.length || !this.ready || !this.textLayer) return;
    const marksBox = this.marksBox ?? this.addLayer('div', this.box, 'pdf-marks');
    const origin = this.box.getBoundingClientRect();
    const spans = this.textLayer.textDivs;
    for (const mark of this.marks) {
      const node = spans[mark.item]?.firstChild;
      if (!node || node.nodeType !== Node.TEXT_NODE) continue;
      const range = document.createRange();
      range.setStart(node, mark.from);
      range.setEnd(node, mark.to);
      for (const rect of Array.from(range.getClientRects())) {
        const element = document.createElement('div');
        element.className = 'pdf-mark';
        element.style.left = `${rect.left - origin.left}px`;
        element.style.top = `${rect.top - origin.top}px`;
        element.style.width = `${rect.width}px`;
        element.style.height = `${rect.height}px`;
        marksBox.appendChild(element);
      }
    }
  }
}

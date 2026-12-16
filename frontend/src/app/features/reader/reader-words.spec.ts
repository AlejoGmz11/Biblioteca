import { wordFromSelection } from './reader-words';

/** Una capa de texto como la de pdf.js: un `<span>` por trozo y un `<br>` al final de cada renglón. */
describe('wordFromSelection', () => {
  let host: HTMLElement;

  beforeEach(() => {
    host = document.createElement('div');
    host.innerHTML =
      '<div class="textLayer">' +
      '<span id="a">una pala-</span><br role="presentation">' +
      '<span id="b">bra larga y otra</span><br role="presentation">' +
      '<span id="c">cosa</span><br role="presentation">' +
      '<span id="d">el hispano-americano</span><br role="presentation">' +
      '<span id="e">fin de línea-</span>' +
      '<span id="f">sin salto</span>' +
      '</div>';
    document.body.appendChild(host);
  });

  afterEach(() => {
    window.getSelection()?.removeAllRanges();
    host.remove();
  });

  /** Selecciona `text` dentro del trozo `id`. */
  function select(id: string, text: string): Selection {
    const node = host.querySelector(`#${id}`)!.firstChild!;
    const start = node.textContent!.indexOf(text);
    const range = document.createRange();
    range.setStart(node, start);
    range.setEnd(node, start + text.length);
    const selection = window.getSelection()!;
    selection.removeAllRanges();
    selection.addRange(range);
    return selection;
  }

  it('gives the word that was selected, trimming the space a double click takes along', () => {
    expect(wordFromSelection(select('b', 'larga'))).toBe('larga');
    expect(wordFromSelection(select('b', 'larga '))).toBe('larga');
  });

  it('joins a word split by a hyphen at the end of the line: the first half', () => {
    expect(wordFromSelection(select('a', 'pala'))).toBe('palabra');
  });

  it('joins it also from the second half', () => {
    expect(wordFromSelection(select('b', 'bra'))).toBe('palabra');
  });

  it('does not join a hyphen that is inside a word of the same line', () => {
    expect(wordFromSelection(select('d', 'hispano'))).toBe('hispano');
    expect(wordFromSelection(select('d', 'americano'))).toBe('americano');
  });

  it('does not join the last word of a line when it has no hyphen', () => {
    expect(wordFromSelection(select('b', 'otra'))).toBe('otra');
    expect(wordFromSelection(select('c', 'cosa'))).toBe('cosa');
  });

  it('only joins when there really is a line break after the hyphen', () => {
    expect(wordFromSelection(select('e', 'línea'))).toBe('línea');
  });

  it('is nothing when several words are selected, or the selection is empty', () => {
    expect(wordFromSelection(select('b', 'larga y'))).toBeNull();
    const collapsed = window.getSelection()!;
    collapsed.removeAllRanges();
    expect(wordFromSelection(collapsed)).toBeNull();
  });

  it('also gives the word from outside a text layer, without joining anything', () => {
    host.insertAdjacentHTML('beforeend', '<p id="p">palabra suelta</p>');

    expect(wordFromSelection(select('p', 'suelta'))).toBe('suelta');
  });

  it('knows the other kinds of hyphen', () => {
    host.querySelector('#a')!.firstChild!.textContent = 'una pala‐';

    expect(wordFromSelection(select('a', 'pala'))).toBe('palabra');
  });
});

import JSZip from 'jszip';

export interface FixtureChapter {
  title: string;
  /** Lo que va dentro del `<body>`, en XHTML. */
  body: string;
}

const xhtml = (title: string, body: string) =>
  '<?xml version="1.0" encoding="UTF-8"?><html xmlns="http://www.w3.org/1999/xhtml" ' +
  `xmlns:epub="http://www.idpf.org/2007/ops"><head><title>${title}</title></head><body>${body}</body></html>`;

/** Un EPUB mínimo con un capítulo por entrada, con su índice. Jszip viene con epub.js. */
export function buildEpub(chapters: FixtureChapter[], title = 'Libro de prueba'): Promise<ArrayBuffer> {
  const zip = new JSZip();
  zip.file('mimetype', 'application/epub+zip', { compression: 'STORE' });
  zip.file(
    'META-INF/container.xml',
    '<?xml version="1.0"?><container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container">' +
      '<rootfiles><rootfile full-path="content.opf" media-type="application/oebps-package+xml"/></rootfiles></container>'
  );
  const items = chapters
    .map((_, i) => `<item id="c${i + 1}" href="c${i + 1}.xhtml" media-type="application/xhtml+xml"/>`)
    .join('');
  const spine = chapters.map((_, i) => `<itemref idref="c${i + 1}"/>`).join('');
  zip.file(
    'content.opf',
    '<?xml version="1.0" encoding="UTF-8"?><package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="id">' +
      `<metadata xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:identifier id="id">urn:uuid:prueba</dc:identifier>` +
      `<dc:title>${title}</dc:title><dc:language>es</dc:language></metadata><manifest>` +
      '<item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav"/>' +
      `${items}</manifest><spine>${spine}</spine></package>`
  );
  const toc = chapters.map((c, i) => `<li><a href="c${i + 1}.xhtml">${c.title}</a></li>`).join('');
  zip.file('nav.xhtml', xhtml('Índice', `<nav epub:type="toc"><ol>${toc}</ol></nav>`));
  chapters.forEach((chapter, i) => zip.file(`c${i + 1}.xhtml`, xhtml(chapter.title, chapter.body)));
  return zip.generateAsync({ type: 'arraybuffer' });
}

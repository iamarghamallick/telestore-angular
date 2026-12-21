import type { PDFDocumentLoadingTask, PDFDocumentProxy, PDFPageProxy } from 'pdfjs-dist';
import { Observable } from 'rxjs';

// Keep the PDF engine out of the initial bundle and load its assets from this app.
export function openPdf(blob: Blob): Observable<PDFDocumentProxy> {
  return new Observable((subscriber) => {
    let task: PDFDocumentLoadingTask | undefined;
    Promise.all([import('pdfjs-dist'), blob.arrayBuffer()])
      .then(([pdf, data]) => {
        if (subscriber.closed) return;
        const base = new URL('pdfjs/', document.baseURI).href;
        pdf.GlobalWorkerOptions.workerSrc = base + 'build/pdf.worker.min.mjs';
        task = pdf.getDocument({
          data,
          cMapUrl: base + 'cmaps/',
          standardFontDataUrl: base + 'standard_fonts/',
          wasmUrl: base + 'wasm/',
          iccUrl: base + 'iccs/',
        });
        return task.promise.then((doc) => subscriber.next(doc));
      })
      .catch((error) => subscriber.error(error));

    // The subscription owns the worker for as long as the document is visible.
    return () => void task?.destroy();
  });
}

export function renderPage(
  page: PDFPageProxy,
  canvas: HTMLCanvasElement,
  scale: number,
  pixelRatio = window.devicePixelRatio || 1,
) {
  const viewport = page.getViewport({ scale });
  // Bound canvas memory for large page sizes and high-DPI screens.
  const ratio = Math.min(
    pixelRatio,
    8192 / Math.max(viewport.width, viewport.height),
    Math.sqrt(12_000_000 / (viewport.width * viewport.height)),
  );
  canvas.width = Math.ceil(viewport.width * ratio);
  canvas.height = Math.ceil(viewport.height * ratio);
  return page.render({ canvas, viewport, transform: [ratio, 0, 0, ratio, 0, 0] });
}

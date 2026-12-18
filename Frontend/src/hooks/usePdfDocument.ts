import { useEffect, useRef, useState } from 'react';
import type { PDFDocumentProxy } from 'pdfjs-dist';

/**
 * Loading PDFs with pdf.js. pdf.js loads only when a PDF is opened, so other pages stay light.
 */

type PdfJsModule = typeof import('pdfjs-dist');
let pdfJsLoader: Promise<PdfJsModule> | null = null;

const loadPdfJs = (): Promise<PdfJsModule> => {
  if (!pdfJsLoader) {
    pdfJsLoader = Promise.all([
      import('pdfjs-dist/legacy/build/pdf.mjs'),
      import('pdfjs-dist/legacy/build/pdf.worker.min.mjs?url'),
    ])
      .then(([pdfjs, worker]) => {
        pdfjs.GlobalWorkerOptions.workerSrc = worker.default;
        return pdfjs as unknown as PdfJsModule;
      })
      .catch((err) => {
        pdfJsLoader = null;
        throw err;
      });
  }
  return pdfJsLoader;
};

export type PdfLoadState =
  | { status: 'loading' }
  | { status: 'ready'; doc: PDFDocumentProxy; numPages: number }
  | { status: 'error'; message: string };

/**
 * Loads a PDF from `fetchData`. `sourceKey` names the file, so a new key loads a new document.
 */
export function usePdfDocument(
  sourceKey: string,
  fetchData: () => Promise<ArrayBuffer>
): PdfLoadState {
  const [state, setState] = useState<PdfLoadState>({ status: 'loading' });
  const fetchRef = useRef(fetchData);
  fetchRef.current = fetchData;

  useEffect(() => {
    let cancelled = false;
    let loaded: PDFDocumentProxy | null = null;
    setState({ status: 'loading' });
    (async () => {
      try {
        const [pdfjs, data] = await Promise.all([loadPdfJs(), fetchRef.current()]);
        if (cancelled) return;
        // Fonts are drawn without eval, so a crafted PDF cannot run script
        loaded = await pdfjs.getDocument({ data: new Uint8Array(data), isEvalSupported: false })
          .promise;
        if (cancelled) {
          void loaded.destroy();
          return;
        }
        setState({ status: 'ready', doc: loaded, numPages: loaded.numPages });
      } catch (err) {
        if (cancelled) return;
        setState({
          status: 'error',
          message:
            err instanceof Error && err.message
              ? err.message
              : 'This file could not be opened. Try downloading it instead.',
        });
      }
    })();
    return () => {
      cancelled = true;
      if (loaded) void loaded.destroy();
    };
  }, [sourceKey]);

  return state;
}

/** Width available inside `ref`, kept current as the layout changes. */
export function useElementWidth<T extends HTMLElement>(): [React.RefObject<T>, number] {
  const ref = useRef<T>(null);
  const [width, setWidth] = useState(0);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const update = () => setWidth(el.clientWidth);
    update();
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(update);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);
  return [ref, width];
}

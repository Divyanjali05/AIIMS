import React, { useEffect, useRef, useState } from 'react';
import type { PDFDocumentProxy, RenderTask } from 'pdfjs-dist';

/**
 * Page-by-page PDF rendering with pdf.js, used for uploaded PDFs and for the PDF copy of
 * PPTX/DOCX/XLSX materials. Documents are loaded with usePdfDocument.
 */

/**
 * Draws one page on a canvas `width` CSS pixels wide, sharp on high-density screens.
 */
export const PdfPageCanvas: React.FC<{
  doc: PDFDocumentProxy;
  pageNumber: number;
  width: number;
  label: string;
  className?: string;
  onRendered?: () => void;
}> = ({ doc, pageNumber, width, label, className, onRendered }) => {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [failed, setFailed] = useState(false);
  const onRenderedRef = useRef(onRendered);
  onRenderedRef.current = onRendered;

  useEffect(() => {
    if (width <= 0) return;
    let task: RenderTask | null = null;
    let cancelled = false;
    setFailed(false);
    (async () => {
      try {
        const page = await doc.getPage(pageNumber);
        if (cancelled) return;
        const base = page.getViewport({ scale: 1 });
        const viewport = page.getViewport({ scale: width / base.width });
        const ratio = Math.min(window.devicePixelRatio || 1, 2);
        const canvas = canvasRef.current;
        const context = canvas?.getContext('2d');
        if (!canvas || !context) return;
        canvas.width = Math.floor(viewport.width * ratio);
        canvas.height = Math.floor(viewport.height * ratio);
        canvas.style.width = `${Math.floor(viewport.width)}px`;
        canvas.style.height = `${Math.floor(viewport.height)}px`;
        task = page.render({
          canvasContext: context,
          viewport,
          transform: ratio !== 1 ? [ratio, 0, 0, ratio, 0, 0] : undefined,
        });
        await task.promise;
        if (!cancelled) onRenderedRef.current?.();
      } catch (err) {
        const name = (err as { name?: string })?.name;
        if (!cancelled && name !== 'RenderingCancelledException') setFailed(true);
      }
    })();
    return () => {
      cancelled = true;
      task?.cancel();
    };
  }, [doc, pageNumber, width]);

  if (failed) {
    return (
      <div className="aiims-pdf-page-error" role="img" aria-label={label}>
        This page could not be drawn.
      </div>
    );
  }
  return <canvas ref={canvasRef} className={className} role="img" aria-label={label} />;
};

import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Download,
  ExternalLink,
  FileSpreadsheet,
  FileText,
  Maximize2,
  Minimize2,
  PlayCircle,
  Presentation,
  Search,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { ClarityCourseMaterialItem } from '../../types';
import { FormattedText, renderInline } from '../common/FormattedText';
import { sanitizeExternalNavigationUrl, sanitizeInternalOrHttpUrl } from '../../utils/urlSecurity';
import {
  getYouTubeId,
  parseCsvRows,
  splitColumnBlocks,
  splitSlides,
} from '../../utils/materialContent';
import { PdfPageCanvas } from './PdfViewer';
import { useElementWidth, usePdfDocument } from '../../hooks/usePdfDocument';

/** Material text, with columns that were lined up by spaces shown as a real table. */
const MaterialText: React.FC<{ text?: string | null }> = ({ text }) => (
  <>
    {splitColumnBlocks(text).map((block, i) =>
      'rows' in block ? (
        <div key={i} style={{ overflowX: 'auto', margin: '6px 0' }}>
          <table className="aiims-viewer-table" style={{ fontSize: 'inherit' }}>
            <tbody>
              {block.rows.map((row, r) => (
                <tr key={r}>
                  {row.map((cell, c) => (
                    <td key={c}>{renderInline(cell)}</td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <FormattedText key={i} text={block.text} />
      )
    )}
  </>
);

export interface ResourceGroupInfo {
  type: string;
  title: string;
  tone: string;
  icon: React.ReactNode;
}

export interface ClarityResourceViewerProps {
  material: ClarityCourseMaterialItem;
  /** Every published item of the same category, in the order the admin set */
  items: ClarityCourseMaterialItem[];
  group: ResourceGroupInfo;
  streamTitle: string;
  courseTitle: string;
  formatLabel: string;
  onSelect: (material: ClarityCourseMaterialItem) => void;
  onBack: () => void;
  onMarkComplete: (material: ClarityCourseMaterialItem) => void;
  isMarking: boolean;
  isDownloading: boolean;
  onDownload: (material: ClarityCourseMaterialItem) => void;
  fileError: string | null;
  /** Bytes of the uploaded file, or of its PDF copy */
  fetchFile: (material: ClarityCourseMaterialItem, variant?: 'preview') => Promise<Blob>;
  formatSize: (bytes?: number | null) => string;
}

const VIDEO_FORMATS = new Set(['MP4', 'WEBM']);
const TEXT_FORMATS = new Set(['TXT', 'CSV']);
const PLAYBACK_RATES = [0.75, 1, 1.25, 1.5, 2];
/** Share of a video watched before it counts as completed */
const VIDEO_COMPLETE_SHARE = 0.9;
const LIST_SEARCH_THRESHOLD = 8;

const hasUploadedFile = (m: ClarityCourseMaterialItem) =>
  Boolean(m.fileUrl && sanitizeInternalOrHttpUrl(m.fileUrl));

const fileFormatOf = (m: ClarityCourseMaterialItem) => (m.fileFormat || '').trim().toUpperCase();

const isPdfFile = (m: ClarityCourseMaterialItem) =>
  m.mimeType?.toLowerCase() === 'application/pdf' || fileFormatOf(m) === 'PDF';

const isUploadedVideo = (m: ClarityCourseMaterialItem) =>
  hasUploadedFile(m) &&
  (VIDEO_FORMATS.has(fileFormatOf(m)) || (m.mimeType || '').toLowerCase().startsWith('video/'));

const isTypingTarget = (target: EventTarget | null) =>
  target instanceof HTMLElement &&
  (target.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName));

/** Runs `onKey` for arrow and page keys pressed outside text fields. */
function usePagingKeys(onPrev: () => void, onNext: () => void) {
  const handlers = useRef({ onPrev, onNext });
  handlers.current = { onPrev, onNext };
  useEffect(() => {
    const listener = (e: KeyboardEvent) => {
      if (isTypingTarget(e.target) || e.altKey || e.ctrlKey || e.metaKey) return;
      if (e.key === 'ArrowRight' || e.key === 'PageDown') handlers.current.onNext();
      else if (e.key === 'ArrowLeft' || e.key === 'PageUp') handlers.current.onPrev();
      else return;
      e.preventDefault();
    };
    window.addEventListener('keydown', listener);
    return () => window.removeEventListener('keydown', listener);
  }, []);
}

/** Fullscreen for one element, with the state kept in sync when the user presses Escape. */
function useFullscreen<T extends HTMLElement>(): [React.RefObject<T>, boolean, () => void] {
  const ref = useRef<T>(null);
  const [active, setActive] = useState(false);
  useEffect(() => {
    const sync = () => setActive(document.fullscreenElement === ref.current);
    document.addEventListener('fullscreenchange', sync);
    return () => document.removeEventListener('fullscreenchange', sync);
  }, []);
  const toggle = () => {
    if (document.fullscreenElement) void document.exitFullscreen();
    else void ref.current?.requestFullscreen?.();
  };
  return [ref, active, toggle];
}

/** Loads a file as an object URL for the life of the component. */
function useObjectUrl(key: string, load: () => Promise<Blob>) {
  const [state, setState] = useState<{ url?: string; error?: string }>({});
  const loadRef = useRef(load);
  loadRef.current = load;
  useEffect(() => {
    let cancelled = false;
    let url: string | undefined;
    setState({});
    loadRef
      .current()
      .then((blob) => {
        if (cancelled) return;
        url = URL.createObjectURL(blob);
        setState({ url });
      })
      .catch((err: unknown) => {
        if (!cancelled)
          setState({
            error: err instanceof Error ? err.message : 'This file could not be loaded.',
          });
      });
    return () => {
      cancelled = true;
      if (url) URL.revokeObjectURL(url);
    };
  }, [key]);
  return state;
}

const ViewerBody: React.FC<{ main: React.ReactNode; side: React.ReactNode; sideLabel: string }> = ({
  main,
  side,
  sideLabel,
}) => (
  <div className="aiims-viewer-body">
    <div className="aiims-viewer-main">{main}</div>
    <aside className="aiims-viewer-side" aria-label={sideLabel}>
      {side}
    </aside>
  </div>
);

const StatusPanel: React.FC<{ children: React.ReactNode; role?: string }> = ({
  children,
  role,
}) => (
  <div className="aiims-viewer-status" role={role}>
    {children}
  </div>
);

const describeItem = (
  m: ClarityCourseMaterialItem,
  formatSize: (bytes?: number | null) => string
): string => {
  const parts = [fileFormatOf(m) || 'Notes'];
  const size = formatSize(m.fileSizeBytes);
  if (size) parts.push(size);
  if (m.durationLabel) parts.push(m.durationLabel);
  return parts.join(' · ');
};

/** List of every item in the category, for the side panel. */
const ResourceList: React.FC<{
  items: ClarityCourseMaterialItem[];
  activeId: string;
  group: ResourceGroupInfo;
  onSelect: (m: ClarityCourseMaterialItem) => void;
  formatSize: (bytes?: number | null) => string;
}> = ({ items, activeId, group, onSelect, formatSize }) => {
  const [query, setQuery] = useState('');
  const shown = useMemo(() => {
    const q = query.trim().toLowerCase();
    return q ? items.filter((m) => m.title.toLowerCase().includes(q)) : items;
  }, [items, query]);
  const isVideo = group.type === 'VIDEO';

  return (
    <div className="aiims-viewer-side-inner">
      <div className="aiims-viewer-side-heading">
        <span>{group.title}</span>
        <span className="aiims-material-count">{items.length}</span>
      </div>
      {items.length > LIST_SEARCH_THRESHOLD && (
        <label className="aiims-viewer-search">
          <Search size={14} aria-hidden="true" />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={`Search ${group.title.toLowerCase()}`}
            aria-label={`Search ${group.title.toLowerCase()}`}
          />
        </label>
      )}
      <ol className="aiims-viewer-list">
        {shown.map((m) => {
          const active = m.id === activeId;
          const youTubeId = isVideo ? getYouTubeId(m.externalUrl) : null;
          const format = fileFormatOf(m);
          return (
            <li key={m.id}>
              <button
                type="button"
                className="aiims-viewer-item"
                aria-current={active ? 'true' : undefined}
                onClick={() => !active && onSelect(m)}
              >
                {isVideo ? (
                  <span className="aiims-viewer-item-thumb">
                    {youTubeId ? (
                      <img
                        src={`https://i.ytimg.com/vi/${youTubeId}/mqdefault.jpg`}
                        alt=""
                        loading="lazy"
                        decoding="async"
                      />
                    ) : (
                      <PlayCircle size={22} />
                    )}
                  </span>
                ) : (
                  <span className="aiims-material-icon aiims-viewer-item-icon">
                    {['XLS', 'XLSX', 'CSV'].includes(format) ? (
                      <FileSpreadsheet size={16} />
                    ) : group.type === 'PPT' ? (
                      <Presentation size={16} />
                    ) : (
                      <FileText size={16} />
                    )}
                  </span>
                )}
                <span style={{ minWidth: 0, flex: 1 }}>
                  <span className="aiims-reader-list-title" title={m.title}>
                    {m.title}
                  </span>
                  <span className="aiims-reader-list-meta">
                    {isVideo
                      ? m.durationLabel || (youTubeId ? 'YouTube' : format)
                      : describeItem(m, formatSize)}
                  </span>
                </span>
                <span className="aiims-viewer-item-action">
                  {m.isCompleted && <CheckCircle2 size={14} aria-label="Completed" />}
                  {active ? 'Viewing' : isVideo ? 'Watch' : 'Open'}
                </span>
              </button>
            </li>
          );
        })}
        {shown.length === 0 && (
          <li className="aiims-reader-list-meta" style={{ padding: '12px' }}>
            Nothing matches "{query}".
          </li>
        )}
      </ol>
    </div>
  );
};

/**
 * A PDF page by page: the file itself, or the PDF copy of a PPTX/DOCX/XLSX. Slide or page
 * navigation lives in the toolbar; the side panel lists the other files of the category.
 */
const PdfResourceView: React.FC<{
  material: ClarityCourseMaterialItem;
  variant?: 'preview';
  isSlides: boolean;
  side: React.ReactNode;
  sideLabel: string;
  fetchFile: ClarityResourceViewerProps['fetchFile'];
  onLastPage: () => void;
}> = ({ material, variant, isSlides, side, sideLabel, fetchFile, onLastPage }) => {
  const pdf = usePdfDocument(`${material.id}:${variant || 'original'}`, () =>
    fetchFile(material, variant).then((b) => b.arrayBuffer())
  );
  const [page, setPage] = useState(1);
  const [zoom, setZoom] = useState(1);
  const [stageRef, stageWidth] = useElementWidth<HTMLDivElement>();
  const [fullRef, isFull, toggleFull] = useFullscreen<HTMLDivElement>();
  const numPages = pdf.status === 'ready' ? pdf.numPages : 0;
  const unit = isSlides ? 'Slide' : 'Page';

  const go = (n: number) => numPages && setPage(Math.min(Math.max(1, n), numPages));
  usePagingKeys(
    () => go(page - 1),
    () => go(page + 1)
  );

  const lastPageRef = useRef(onLastPage);
  lastPageRef.current = onLastPage;
  // Reaching the last slide by navigating counts; a one-slide file only opened does not
  useEffect(() => {
    if (numPages > 1 && page === numPages) lastPageRef.current();
  }, [page, numPages]);

  const canvasWidth = Math.max(0, Math.floor((stageWidth - 32) * zoom));

  const main = (
    <div ref={fullRef} className="aiims-pdf-viewer" data-fullscreen={isFull}>
      <div className="aiims-viewer-toolbar" role="toolbar" aria-label={`${unit} controls`}>
        <div className="aiims-viewer-toolbar-group">
          <button
            type="button"
            className="aiims-material-action"
            onClick={() => go(page - 1)}
            disabled={page <= 1 || !numPages}
            aria-label={`Previous ${unit.toLowerCase()}`}
          >
            <ChevronLeft size={16} />
          </button>
          <span className="aiims-viewer-page-label">
            {unit}{' '}
            <input
              type="number"
              min={1}
              max={numPages || 1}
              value={page}
              disabled={!numPages}
              onChange={(e) => go(Number(e.target.value))}
              aria-label={`${unit} number`}
            />{' '}
            / {numPages || '–'}
          </span>
          <button
            type="button"
            className="aiims-material-action"
            onClick={() => go(page + 1)}
            disabled={!numPages || page >= numPages}
            aria-label={`Next ${unit.toLowerCase()}`}
          >
            <ChevronRight size={16} />
          </button>
        </div>
        <div className="aiims-viewer-toolbar-group">
          <button
            type="button"
            className="aiims-material-action"
            onClick={() => setZoom((z) => Math.max(0.5, +(z - 0.25).toFixed(2)))}
            disabled={zoom <= 0.5}
            aria-label="Zoom out"
          >
            <ZoomOut size={15} />
          </button>
          <button
            type="button"
            className="aiims-material-action"
            onClick={() => setZoom(1)}
            aria-label="Fit to width"
            title="Fit to width"
          >
            {Math.round(zoom * 100)}%
          </button>
          <button
            type="button"
            className="aiims-material-action"
            onClick={() => setZoom((z) => Math.min(3, +(z + 0.25).toFixed(2)))}
            disabled={zoom >= 3}
            aria-label="Zoom in"
          >
            <ZoomIn size={15} />
          </button>
          <button
            type="button"
            className="aiims-material-action"
            onClick={toggleFull}
            aria-label={isFull ? 'Exit full screen' : 'Full screen'}
            title={isFull ? 'Exit full screen' : 'Full screen'}
          >
            {isFull ? <Minimize2 size={15} /> : <Maximize2 size={15} />}
          </button>
        </div>
      </div>
      <div
        ref={stageRef}
        className="aiims-pdf-stage"
        data-slides={isSlides}
        aria-live="polite"
        aria-busy={pdf.status === 'loading'}
      >
        {pdf.status === 'loading' && <StatusPanel>Loading {unit.toLowerCase()}s…</StatusPanel>}
        {pdf.status === 'error' && (
          <StatusPanel role="alert">
            This file could not be shown here ({pdf.message}). Use Download to open it on your
            device.
          </StatusPanel>
        )}
        {pdf.status === 'ready' && canvasWidth > 0 && (
          <PdfPageCanvas
            doc={pdf.doc}
            pageNumber={page}
            width={canvasWidth}
            label={`${unit} ${page} of ${numPages}`}
            className="aiims-pdf-canvas"
          />
        )}
      </div>
    </div>
  );

  return <ViewerBody main={main} side={side} sideLabel={sideLabel} />;
};

/** Slide notes typed by the admin ("SLIDE 1 - Title" blocks), one slide at a time. */
const SlideNotesView: React.FC<{
  slides: ReturnType<typeof splitSlides>;
  side: React.ReactNode;
  sideLabel: string;
  onLastPage: () => void;
}> = ({ slides, side, sideLabel, onLastPage }) => {
  const [index, setIndex] = useState(0);
  const go = (i: number) => setIndex(Math.min(Math.max(0, i), slides.length - 1));
  usePagingKeys(
    () => go(index - 1),
    () => go(index + 1)
  );
  const lastPageRef = useRef(onLastPage);
  lastPageRef.current = onLastPage;
  useEffect(() => {
    if (index === slides.length - 1) lastPageRef.current();
  }, [index, slides.length]);
  const slide = slides[index];

  const main = (
    <div className="aiims-pdf-viewer">
      <div className="aiims-viewer-toolbar" role="toolbar" aria-label="Slide controls">
        <div className="aiims-viewer-toolbar-group">
          <button
            type="button"
            className="aiims-material-action"
            onClick={() => go(index - 1)}
            disabled={index === 0}
            aria-label="Previous slide"
          >
            <ChevronLeft size={16} />
          </button>
          <span className="aiims-viewer-page-label">
            Slide {index + 1} / {slides.length}
          </span>
          <button
            type="button"
            className="aiims-material-action"
            onClick={() => go(index + 1)}
            disabled={index === slides.length - 1}
            aria-label="Next slide"
          >
            <ChevronRight size={16} />
          </button>
        </div>
      </div>
      <div className="aiims-slide-stage" aria-live="polite">
        <div className="aiims-slide-number">
          Slide {index + 1} of {slides.length}
        </div>
        <h4 className="aiims-slide-title">{slide.title}</h4>
        <div className="aiims-slide-body">
          <MaterialText text={slide.body} />
        </div>
      </div>
    </div>
  );

  return <ViewerBody main={main} side={side} sideLabel={sideLabel} />;
};

/** Uploaded MP4/WebM with speed control; watching most of it marks it completed. */
const VideoStage: React.FC<{
  material: ClarityCourseMaterialItem;
  fetchFile: ClarityResourceViewerProps['fetchFile'];
  onWatched: () => void;
}> = ({ material, fetchFile, onWatched }) => {
  const video = useObjectUrl(material.id, () => fetchFile(material));
  const [rate, setRate] = useState(1);
  const ref = useRef<HTMLVideoElement>(null);
  const watchedRef = useRef(onWatched);
  watchedRef.current = onWatched;

  useEffect(() => {
    if (ref.current) ref.current.playbackRate = rate;
  }, [rate, video.url]);

  if (video.error) {
    return (
      <StatusPanel role="alert">
        This video could not be loaded ({video.error}). Use Download to watch it on your device.
      </StatusPanel>
    );
  }
  if (!video.url) return <StatusPanel>Loading video…</StatusPanel>;
  return (
    <div className="aiims-pdf-viewer">
      <div className="aiims-reader-video">
        <video
          ref={ref}
          src={video.url}
          controls
          playsInline
          preload="metadata"
          controlsList="nodownload"
          onTimeUpdate={(e) => {
            const v = e.currentTarget;
            if (v.duration > 0 && v.currentTime / v.duration >= VIDEO_COMPLETE_SHARE) {
              watchedRef.current();
            }
          }}
          // Some WebM files only learn their length at the end, so finishing also counts
          onEnded={() => watchedRef.current()}
        />
      </div>
      <div className="aiims-viewer-toolbar">
        <span className="aiims-reader-list-meta">
          Watch at least 90% to complete it automatically.
        </span>
        <label className="aiims-viewer-page-label">
          Speed{' '}
          <select value={rate} onChange={(e) => setRate(Number(e.target.value))}>
            {PLAYBACK_RATES.map((r) => (
              <option key={r} value={r}>
                {r}x
              </option>
            ))}
          </select>
        </label>
      </div>
    </div>
  );
};

/** TXT shown as text, CSV as a table (first 500 rows). */
const TextFileStage: React.FC<{
  material: ClarityCourseMaterialItem;
  fetchFile: ClarityResourceViewerProps['fetchFile'];
}> = ({ material, fetchFile }) => {
  const [state, setState] = useState<{ text?: string; error?: string }>({});
  const loadRef = useRef(() => fetchFile(material));
  loadRef.current = () => fetchFile(material);
  useEffect(() => {
    let cancelled = false;
    setState({});
    loadRef
      .current()
      .then((b) => b.text())
      .then((text) => !cancelled && setState({ text }))
      .catch((err: unknown) => {
        if (!cancelled)
          setState({ error: err instanceof Error ? err.message : 'This file could not be read.' });
      });
    return () => {
      cancelled = true;
    };
  }, [material.id]);

  if (state.error) return <StatusPanel role="alert">{state.error}</StatusPanel>;
  if (state.text === undefined) return <StatusPanel>Loading…</StatusPanel>;
  if (fileFormatOf(material) === 'CSV') {
    const rows = parseCsvRows(state.text, 500);
    return (
      <div className="aiims-reader-page" style={{ overflowX: 'auto' }}>
        <table className="aiims-viewer-table">
          <tbody>
            {rows.map((cells, i) => (
              <tr key={i}>
                {cells.map((c, j) => (i === 0 ? <th key={j}>{c}</th> : <td key={j}>{c}</td>))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    );
  }
  return (
    <div className="aiims-reader-page" style={{ whiteSpace: 'pre-wrap' }}>
      {state.text}
    </div>
  );
};

export const ClarityResourceViewer: React.FC<ClarityResourceViewerProps> = ({
  material,
  items,
  group,
  streamTitle,
  courseTitle,
  formatLabel,
  onSelect,
  onBack,
  onMarkComplete,
  isMarking,
  isDownloading,
  onDownload,
  fileError,
  fetchFile,
  formatSize,
}) => {
  const rootRef = useRef<HTMLDivElement>(null);
  const position = items.findIndex((m) => m.id === material.id);
  const previous = position > 0 ? items[position - 1] : null;
  const next = position >= 0 && position < items.length - 1 ? items[position + 1] : null;
  const isPresentation = group.type === 'PPT';
  const hasFile = hasUploadedFile(material);
  const externalUrl = sanitizeExternalNavigationUrl(material.externalUrl);
  const youTubeId = group.type === 'VIDEO' ? getYouTubeId(externalUrl) : null;
  const slides = splitSlides(material.contentBody);
  const pdfVariant: 'preview' | 'original' | null = material.previewUrl
    ? 'preview'
    : hasFile && isPdfFile(material)
      ? 'original'
      : null;

  useEffect(() => {
    rootRef.current?.scrollIntoView({ block: 'start' });
  }, [material.id]);

  // Completed once per opening, from slide navigation or video playback
  const autoCompletedRef = useRef<string | null>(null);
  const completeAutomatically = () => {
    if (material.isCompleted || isMarking || autoCompletedRef.current === material.id) return;
    autoCompletedRef.current = material.id;
    onMarkComplete(material);
  };

  const list = (
    <ResourceList
      items={items}
      activeId={material.id}
      group={group}
      onSelect={onSelect}
      formatSize={formatSize}
    />
  );

  // Every viewer lists the files of the open category on the right, never one file's pages
  const sideLabel = `All ${group.title.toLowerCase()}`;

  let body: React.ReactNode;
  if (pdfVariant) {
    body = (
      <PdfResourceView
        key={`${material.id}:${pdfVariant}`}
        material={material}
        variant={pdfVariant === 'preview' ? 'preview' : undefined}
        isSlides={isPresentation}
        side={list}
        sideLabel={sideLabel}
        fetchFile={fetchFile}
        onLastPage={isPresentation ? completeAutomatically : () => undefined}
      />
    );
  } else if (isPresentation && slides.length > 0) {
    body = (
      <SlideNotesView
        key={material.id}
        slides={slides}
        side={list}
        sideLabel={sideLabel}
        onLastPage={completeAutomatically}
      />
    );
  } else {
    let main: React.ReactNode;
    if (isUploadedVideo(material)) {
      main = (
        <VideoStage
          key={material.id}
          material={material}
          fetchFile={fetchFile}
          onWatched={completeAutomatically}
        />
      );
    } else if (youTubeId) {
      main = (
        <div className="aiims-reader-video">
          <iframe
            title={material.title}
            src={`https://www.youtube-nocookie.com/embed/${youTubeId}?rel=0`}
            allow="accelerometer; encrypted-media; gyroscope; picture-in-picture; fullscreen"
            allowFullScreen
            referrerPolicy="strict-origin-when-cross-origin"
          />
        </div>
      );
    } else if (hasFile && TEXT_FORMATS.has(fileFormatOf(material))) {
      main = <TextFileStage key={material.id} material={material} fetchFile={fetchFile} />;
    } else if (material.contentBody) {
      main = (
        <div className="aiims-reader-page">
          <MaterialText text={material.contentBody} />
        </div>
      );
    } else if (hasFile) {
      main = (
        <StatusPanel>
          <strong>{fileFormatOf(material)} files can't be shown in the browser yet.</strong>
          <span>
            Download the file to open it. Your course team can add a PDF copy to show it here.
          </span>
          <button
            type="button"
            className="aiims-material-action"
            data-primary="true"
            onClick={() => onDownload(material)}
            disabled={isDownloading}
          >
            <Download size={14} /> {isDownloading ? 'Downloading…' : 'Download'}
          </button>
        </StatusPanel>
      );
    } else if (externalUrl) {
      main = (
        <StatusPanel>
          <span>This resource is hosted on another website.</span>
          <a
            className="aiims-reader-external"
            href={externalUrl}
            target="_blank"
            rel="noopener noreferrer"
          >
            <ExternalLink size={16} /> Open the resource
          </a>
        </StatusPanel>
      );
    } else {
      main = <StatusPanel>This item has no content yet. Please check back later.</StatusPanel>;
    }
    body = <ViewerBody main={main} side={list} sideLabel={sideLabel} />;
  }

  const uploaded = material.uploadedAt ? new Date(material.uploadedAt) : null;
  const meta = [
    group.title,
    formatLabel,
    formatSize(material.fileSizeBytes),
    material.durationLabel,
    uploaded && !Number.isNaN(uploaded.getTime())
      ? `Added ${uploaded.toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' })}`
      : '',
  ].filter(Boolean);

  return (
    <section
      ref={rootRef}
      className="aiims-viewer"
      data-tone={group.tone}
      aria-label={`${group.title}: ${material.title}`}
    >
      <header className="aiims-viewer-header">
        <nav className="aiims-viewer-breadcrumb" aria-label="Breadcrumb">
          <span>Clarity</span>
          <ChevronRight size={12} aria-hidden="true" />
          <span>{streamTitle}</span>
          <ChevronRight size={12} aria-hidden="true" />
          <span>{courseTitle}</span>
          <ChevronRight size={12} aria-hidden="true" />
          <span aria-current="page">{group.title}</span>
        </nav>
        <div className="aiims-viewer-title-row">
          <div className="aiims-material-icon">{group.icon}</div>
          <div style={{ minWidth: 0, flex: 1 }}>
            <h2 className="aiims-reader-title">{material.title}</h2>
            <div className="aiims-reader-kicker">{meta.join(' · ')}</div>
          </div>
          <div className="aiims-viewer-header-actions">
            <button type="button" className="aiims-material-action" onClick={onBack}>
              <ArrowLeft size={14} /> Back to resources
            </button>
            {hasFile && (
              <button
                type="button"
                className="aiims-material-action"
                data-primary="true"
                onClick={() => onDownload(material)}
                disabled={isDownloading}
              >
                <Download size={14} /> {isDownloading ? 'Downloading…' : 'Download'}
              </button>
            )}
            {externalUrl && (
              <a
                className="aiims-material-action"
                href={externalUrl}
                target="_blank"
                rel="noopener noreferrer"
                style={{ textDecoration: 'none' }}
              >
                <ExternalLink size={14} /> {youTubeId ? 'YouTube' : 'Open link'}
              </a>
            )}
          </div>
        </div>
        {material.description && <p className="aiims-reader-description">{material.description}</p>}
        {fileError && (
          <div role="alert" className="aiims-viewer-error">
            {fileError}
          </div>
        )}
      </header>

      {body}

      <footer className="aiims-reader-footer">
        <div style={{ display: 'flex', alignItems: 'center', gap: '6px', minWidth: 0 }}>
          {items.length > 1 && (
            <>
              <button
                type="button"
                className="aiims-material-action"
                disabled={!previous}
                onClick={() => previous && onSelect(previous)}
                aria-label={previous ? `Previous: ${previous.title}` : 'No previous item'}
              >
                <ArrowLeft size={14} />
              </button>
              <span className="aiims-reader-list-meta" style={{ whiteSpace: 'nowrap' }}>
                {group.title} {position + 1} of {items.length}
              </span>
              <button
                type="button"
                className="aiims-material-action"
                disabled={!next}
                onClick={() => next && onSelect(next)}
                aria-label={next ? `Next: ${next.title}` : 'No next item'}
              >
                <ChevronRight size={14} />
              </button>
            </>
          )}
        </div>
        {material.isCompleted ? (
          <span className="aiims-material-status" data-done="true">
            <CheckCircle2 size={15} /> Completed
          </span>
        ) : (
          <button
            type="button"
            className="aiims-reader-complete"
            disabled={isMarking}
            onClick={() => onMarkComplete(material)}
          >
            <CheckCircle2 size={15} /> {isMarking ? 'Saving…' : 'Mark as completed'}
          </button>
        )}
      </footer>
    </section>
  );
};

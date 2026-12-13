import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { OptionSegments } from '../../components/OptionSegments';
import {
  ChevronDownIcon,
  ChevronUpIcon,
  TrashIcon,
  UploadIcon,
} from '../../components/icons';
import { DerivativeResultActions } from '../pdf-heavy-tools/DerivativeResultActions';
import { PdfToolDialog } from '../pdf-heavy-tools/PdfToolDialog';
import { useDerivative } from '../pdf-heavy-tools/usePdfDerivative';
import type { StandaloneToolProps } from '../pdf-tools/types';
import { buildImagesPdf, type ImageSource } from './buildImagesPdf';
import {
  SNIFF_BYTES,
  sniffImageType,
  type SupportedImageType,
} from './imageFormat';
import {
  MAX_IMAGES,
  MAX_TOTAL_BYTES,
  admitImages,
  imagesPdfName,
  moveItem,
} from './imageSelection';
import type {
  ImagesToPdfOptions,
  MarginOption,
  OrientationOption,
  PageSizeOption,
} from './pageLayout';

interface SelectedImage {
  readonly id: number;
  readonly file: File;
  readonly type: SupportedImageType;
  /** Object URL for the thumbnail; revoked when the image is removed. */
  readonly previewUrl: string;
}

interface BuildRequest {
  readonly images: readonly ImageSource[];
  readonly options: ImagesToPdfOptions;
}

function formatMegabytes(bytes: number): string {
  return bytes < 1024 * 1024
    ? `${(bytes / 1024).toFixed(1)} KiB`
    : `${(bytes / 1024 / 1024).toFixed(1)} MiB`;
}

async function sniffFile(file: File) {
  try {
    const head = new Uint8Array(await file.slice(0, SNIFF_BYTES).arrayBuffer());
    return sniffImageType(head);
  } catch {
    return null;
  }
}

export function ImagesToPdfDialog({
  onClose,
  onOpenInWorkspace,
}: StandaloneToolProps) {
  const [images, setImages] = useState<readonly SelectedImage[]>([]);
  const [rejections, setRejections] = useState<readonly string[]>([]);
  const [announcement, setAnnouncement] = useState('');
  const [dragging, setDragging] = useState(false);
  const [pageSize, setPageSize] = useState<PageSizeOption>('a4');
  const [orientation, setOrientation] = useState<OrientationOption>('auto');
  const [margin, setMargin] = useState<MarginOption>('small');
  const [progress, setProgress] = useState<{
    current: number;
    total: number;
  } | null>(null);
  const nextId = useRef(1);
  const imagesRef = useRef(images);
  const formRef = useRef<HTMLFormElement>(null);
  /** Control to focus after the list re-renders (see `data-focus-key`). */
  const pendingFocus = useRef<string | null>(null);

  const build = useDerivative<BuildRequest, { pages: number }>(
    async (request, signal, onProcessing) => {
      onProcessing();
      const bytes = await buildImagesPdf(
        request.images,
        request.options,
        signal,
        (current, total) => {
          if (!signal.aborted) setProgress({ current, total });
        },
      );
      return {
        bytes,
        metadata: { pages: request.images.length },
        fileName: imagesPdfName(request.images.map((image) => image.file.name)),
      };
    },
  );
  const state = build.state;
  const busy = state.status === 'preparing' || state.status === 'processing';
  const totalBytes = images.reduce((sum, image) => sum + image.file.size, 0);

  useEffect(() => {
    imagesRef.current = images;
  }, [images]);
  useEffect(
    () => () => {
      for (const image of imagesRef.current)
        URL.revokeObjectURL(image.previewUrl);
    },
    [],
  );
  useLayoutEffect(() => {
    const key = pendingFocus.current;
    if (!key) return;
    pendingFocus.current = null;
    formRef.current
      ?.querySelector<HTMLElement>(`[data-focus-key="${key}"]`)
      ?.focus();
  });

  /** Any change to the inputs makes a previous result stale. */
  const invalidate = () => {
    if (state.status !== 'idle') build.reset();
    setProgress(null);
  };

  const addFiles = async (files: readonly File[]) => {
    if (busy || files.length === 0) return;
    invalidate();
    const sniffed = await Promise.all(files.map(sniffFile));
    const current = imagesRef.current;
    const { admitted, rejections: rejected } = admitImages(
      {
        count: current.length,
        bytes: current.reduce((sum, image) => sum + image.file.size, 0),
      },
      files.map((file, index) => ({
        name: file.name,
        size: file.size,
        sniffed: sniffed[index] ?? null,
      })),
    );
    const added = admitted.flatMap(({ index, type }) => {
      const file = files[index];
      if (!file) return [];
      return [
        {
          id: nextId.current++,
          file,
          type,
          previewUrl: URL.createObjectURL(file),
        },
      ];
    });
    setImages([...current, ...added]);
    setRejections(rejected);
    if (added.length > 0)
      setAnnouncement(
        `${added.length} ${added.length === 1 ? 'image' : 'images'} added. ${current.length + added.length} in total.`,
      );
  };

  const remove = (index: number) => {
    const image = images[index];
    if (!image || busy) return;
    invalidate();
    URL.revokeObjectURL(image.previewUrl);
    const next = images.filter((_, position) => position !== index);
    setImages(next);
    setRejections([]);
    setAnnouncement(`${image.file.name} removed.`);
    const neighbour = next[Math.min(index, next.length - 1)];
    pendingFocus.current = neighbour ? `remove-${neighbour.id}` : 'add-images';
  };

  const move = (index: number, offset: -1 | 1) => {
    const image = images[index];
    if (!image || busy) return;
    invalidate();
    const next = moveItem(images, index, offset);
    const position = next.indexOf(image);
    setImages(next);
    setAnnouncement(
      `${image.file.name} moved to position ${position + 1} of ${next.length}.`,
    );
    // Keep focus on the control that moved; at an end, use its opposite.
    const atEdge = offset < 0 ? position === 0 : position === next.length - 1;
    pendingFocus.current = `${atEdge ? (offset < 0 ? 'down' : 'up') : offset < 0 ? 'up' : 'down'}-${image.id}`;
  };

  const close = () => {
    build.cancel();
    onClose();
  };

  const options: ImagesToPdfOptions = { pageSize, orientation, margin };
  const setOption =
    <T,>(set: (value: T) => void) =>
    (value: T) => {
      set(value);
      invalidate();
    };

  return (
    <PdfToolDialog
      id="images-to-pdf"
      title="Images to PDF"
      onClose={close}
      className="extract-dialog compress-dialog images-to-pdf-dialog"
    >
      <div id="images-to-pdf-privacy" className="compression-privacy">
        <p>Your images are combined into a PDF entirely in your browser.</p>
        <p>
          Nothing is uploaded. JPG and PNG images are embedded without
          re-compression; WebP images are converted to PNG.
        </p>
      </div>
      <form
        ref={formRef}
        onSubmit={(event) => {
          event.preventDefault();
          if (images.length > 0)
            void build.start({
              images: images.map(({ file, type }) => ({ file, type })),
              options,
            });
        }}
      >
        <label
          className="image-dropzone"
          data-dragging={dragging || undefined}
          data-disabled={busy || undefined}
          onDragEnter={(event) => {
            event.preventDefault();
            if (!busy) setDragging(true);
          }}
          onDragOver={(event) => {
            event.preventDefault();
            event.dataTransfer.dropEffect = busy ? 'none' : 'copy';
          }}
          onDragLeave={(event) => {
            const next = event.relatedTarget;
            if (!(next instanceof Node && event.currentTarget.contains(next)))
              setDragging(false);
          }}
          onDrop={(event) => {
            event.preventDefault();
            setDragging(false);
            void addFiles(Array.from(event.dataTransfer.files));
          }}
        >
          <input
            id="images-to-pdf-files"
            // The file input takes focus after the last image is removed.
            data-focus-key="add-images"
            type="file"
            multiple
            accept="image/jpeg,image/png,image/webp,.jpg,.jpeg,.png,.webp"
            disabled={busy}
            aria-describedby="images-to-pdf-files-hint"
            onChange={(event) => {
              const files = Array.from(event.target.files ?? []);
              event.target.value = '';
              void addFiles(files);
            }}
          />
          <UploadIcon className="size-5" />
          <span>
            <strong>
              {images.length ? 'Add more images' : 'Choose images'}
            </strong>{' '}
            or drop them here
          </span>
          <small id="images-to-pdf-files-hint">
            JPG, PNG or WebP · up to {MAX_IMAGES} images,{' '}
            {MAX_TOTAL_BYTES / 1024 / 1024} MB in total
          </small>
        </label>
        {rejections.length > 0 ? (
          <ul className="image-rejections" role="alert">
            {rejections.map((message) => (
              <li key={message}>{message}</li>
            ))}
          </ul>
        ) : null}
        {images.length > 0 ? (
          <>
            <p className="image-list-summary">
              {images.length} {images.length === 1 ? 'image' : 'images'} ·{' '}
              {formatMegabytes(totalBytes)} · one page each, in this order
            </p>
            <ol className="image-list" aria-label="Images, in page order">
              {images.map((image, index) => (
                <li key={image.id} className="image-list-item">
                  <img
                    src={image.previewUrl}
                    alt=""
                    loading="lazy"
                    decoding="async"
                  />
                  <span className="image-list-name">
                    <strong>{image.file.name}</strong>
                    <small>
                      Page {index + 1} · {image.type.toUpperCase()} ·{' '}
                      {formatMegabytes(image.file.size)}
                    </small>
                  </span>
                  <span className="image-list-actions">
                    <button
                      data-focus-key={`up-${image.id}`}
                      type="button"
                      className="icon-button"
                      aria-label={`Move ${image.file.name} up`}
                      disabled={busy || index === 0}
                      onClick={() => move(index, -1)}
                    >
                      <ChevronUpIcon className="size-4" />
                    </button>
                    <button
                      data-focus-key={`down-${image.id}`}
                      type="button"
                      className="icon-button"
                      aria-label={`Move ${image.file.name} down`}
                      disabled={busy || index === images.length - 1}
                      onClick={() => move(index, 1)}
                    >
                      <ChevronDownIcon className="size-4" />
                    </button>
                    <button
                      data-focus-key={`remove-${image.id}`}
                      type="button"
                      className="icon-button"
                      aria-label={`Remove ${image.file.name}`}
                      disabled={busy}
                      onClick={() => remove(index)}
                    >
                      <TrashIcon className="size-4" />
                    </button>
                  </span>
                </li>
              ))}
            </ol>
          </>
        ) : null}
        <p className="visually-hidden" aria-live="polite">
          {announcement}
        </p>
        <OptionSegments
          name="images-to-pdf-size"
          legend="Page size"
          value={pageSize}
          onChange={setOption(setPageSize)}
          disabled={busy}
          options={[
            { value: 'fit', label: 'Fit image' },
            { value: 'a4', label: 'A4' },
            { value: 'letter', label: 'US Letter' },
          ]}
        />
        <OptionSegments
          name="images-to-pdf-orientation"
          legend="Orientation"
          value={orientation}
          onChange={setOption(setOrientation)}
          disabled={busy || pageSize === 'fit'}
          hint={
            pageSize === 'fit'
              ? 'Each page takes the shape of its image.'
              : 'Auto turns pages for wide images. Images shrink to fit and are centred.'
          }
          options={[
            { value: 'auto', label: 'Auto' },
            { value: 'portrait', label: 'Portrait' },
            { value: 'landscape', label: 'Landscape' },
          ]}
        />
        <OptionSegments
          name="images-to-pdf-margin"
          legend="Margin"
          value={margin}
          onChange={setOption(setMargin)}
          disabled={busy}
          options={[
            { value: 'none', label: 'None' },
            { value: 'small', label: 'Small', detail: '0.25 in' },
            { value: 'large', label: 'Large', detail: '0.5 in' },
          ]}
        />
        <div aria-live="polite" aria-atomic="true" aria-busy={busy}>
          {busy ? (
            <div className="tool-progress" role="status">
              <p className="compression-progress">
                <span className="export-status-dot" aria-hidden="true" />
                {progress
                  ? `Adding image ${progress.current} of ${progress.total}`
                  : 'Starting…'}
              </p>
              {progress ? (
                <progress
                  value={progress.current - 1}
                  max={progress.total}
                  aria-hidden="true"
                />
              ) : null}
            </div>
          ) : null}
          {state.status === 'cancelled' ? (
            <p className="compression-copy">PDF creation cancelled.</p>
          ) : null}
          {state.status === 'error' ? (
            <p className="extract-dialog-error" role="alert">
              {state.message}
            </p>
          ) : null}
          {state.status === 'success' ? (
            <div className="compression-result">
              <p>
                PDF ready · {state.metadata.pages}{' '}
                {state.metadata.pages === 1 ? 'page' : 'pages'}
              </p>
            </div>
          ) : null}
        </div>
        {onOpenInWorkspace ? (
          <p className="compression-copy">
            Download the PDF, or open it in Kagaz to keep editing.
          </p>
        ) : null}
        <div className="extract-dialog-actions">
          <button
            type="button"
            className="text-button"
            onClick={busy ? build.cancel : close}
          >
            {busy ? 'Cancel' : 'Close'}
          </button>
          {state.status === 'success' ? (
            <DerivativeResultActions
              downloadLabel="Download PDF"
              onDownload={build.download}
              onOpenInWorkspace={
                onOpenInWorkspace
                  ? () => build.openInWorkspace(onOpenInWorkspace)
                  : undefined
              }
            />
          ) : (
            <button
              type="submit"
              className="primary-button"
              disabled={busy || images.length === 0}
            >
              {busy
                ? 'Working…'
                : state.status === 'error' || state.status === 'cancelled'
                  ? 'Try again'
                  : 'Create PDF'}
            </button>
          )}
        </div>
      </form>
    </PdfToolDialog>
  );
}

# Phase 7A — OCR modes and annotation-preserving OCR

## Phase status

**PARTIAL — implemented and verified locally against the real engine
(OCRmyPDF 15.2, Tesseract, pikepdf on Ubuntu 24.04); CI on the merged SHA and
production deployment are pending.** The implementation is commit
`ae3cc1421fc60323ccba8c8159312efdab27e444` ("feat: add OCR modes, page cleanup
and local annotation preservation"), on top of `main` commit
`f972f6d7a9ff1ce756d360fe063868e328e9d94a`. No GitHub Actions run exists for
that SHA at the time of writing. The real-engine OCR suite needs OCRmyPDF,
Tesseract and pikepdf, which the documentation environment does not have. See
[Validation](#validation) for exactly what was run. The work has not been merged
or deployed.

## Implemented

- **Three OCR modes** sent as the optional multipart field `mode` on
  `POST /tools/ocr`:
  - `skip` (default): OCRmyPDF `--skip-text`. Recognizes pages with no text and
    some image or vector content. This is the previous behavior.
  - `redo`: `--redo-ocr`. Also recognizes pages with images, including pages
    that mix digital text with scanned regions, and replaces earlier OCR
    layers. Visible digital text is kept.
  - `force`: `--force-ocr`. Rasterizes and recognizes every page that has text,
    images or vector content.
- **Page cleanup switches**: `deskew=true` maps to `--deskew`; `rotate=true`
  maps to `--rotate-pages --rotate-pages-threshold 6`. Both default to `false`
  and accept only `true` or `false`.
- **Strict field parsing** in `apps/api/src/tools/upload.ts`: each optional OCR
  field may appear at most once, with a value from its fixed set, and no
  truncated name or value. Anything else, and `mode=redo` with `deskew=true`,
  returns `400 invalid-request`. `ocrEngineArguments()` in
  `apps/api/src/tools/ocr.ts` repeats the redo/deskew refusal before any native
  process starts. Request values are never passed to a process as free text;
  they select fixed argument vectors.
- **Response headers** `X-Kagaz-Ocr-Mode`, `X-Kagaz-Ocr-Deskew` and
  `X-Kagaz-Ocr-Rotate`, added to the exposed CORS header list next to the
  existing OCR headers. The browser rejects a response whose values differ from
  its request. Missing option headers are read as the default skip mode, since
  older API versions only ran that mode.
- **Mode-aware page counts**: `X-Kagaz-Pages-Ocred` counts the pages the selected
  mode recognizes, from the bounded pikepdf inventory. `no-ocr-needed` is
  returned when that count is zero.
- **Mode-aware verification** in `apps/api/native/inspect_ocr.py` (`retained()`):
  - Page boxes (MediaBox, CropBox, UserUnit) and links must always match.
  - Pages the mode leaves untouched keep the strict retention contract:
    original image bytes and content streams must survive in order, and
    existing text must remain identical.
  - Rasterized pages (any recognized page in force mode, or a recognized page
    with deskew on) skip the image and content-stream retention checks.
  - Redo pages that already had text skip only the content-stream check; their
    images must still match.
  - `/Rotate` may change only on recognized pages with `rotate` on, and only to
    a multiple of 90.
  - Recognized pages that needed OCR or had meaningful text must have
    meaningful text afterward.
- **Local annotation preservation** in
  `apps/web/src/features/pdf-ocr/annotationTransfer.ts`. Before upload,
  `detachAnnotations()` removes page `/Annots` and `/AA` from a copy of the
  prepared PDF. After the verified result returns, `reattachAnnotations()`
  deep-copies them from the original onto the matching OCR pages, remapping
  page references and dropping references to page objects outside the page
  tree. URI links, notes with popups and internal links now survive OCR.
  Annotation data never reaches the server.
- **OCR dialog** (`apps/web/src/features/pdf-ocr/OcrDialog.tsx`): mode radios
  ("Scanned pages only", "Redo OCR", "Force OCR") and a "Page cleanup" group
  with **Straighten tilted scans** and **Fix page orientation** checkboxes.
  Straighten is disabled, with an explanation, while Redo OCR is selected. The
  success message reports how many annotations were restored. The
  `no-ocr-needed` message now points users to Redo or Force OCR.
- **Shared contracts** in `packages/shared-types/src/index.ts`: `OcrMode`,
  `OcrOptions`, and `mode`, `deskew` and `rotate` on `OcrMetadata`.

## Architecture decisions

### Annotations are handled in the browser, not by relaxing server policy

The server's input policy (`apps/api/native/pdf_safety.py`) rejects source
annotations, external links and page actions that it cannot verify after
OCRmyPDF rewrites a page. That policy is unchanged. Allowing those structures
on the server would mean accepting untrusted annotation dictionaries, actions
and appearance streams into a native pipeline, and then trusting the output to
carry them intact. Kagaz instead keeps them on the device: the upload contains
no page annotations or page actions, and the browser restores the original annotation objects on
the result after server verification. This keeps with the project rule that
work that can be done safely in the browser stays there, sends less data to the
server, and keeps the native attack surface the same.

The approach relies on OCR preserving each page's box geometry, which
`inspect_ocr.py` already enforces, so annotation rectangles stay valid. The copy
is bounded to 50,000 objects and fails with a visible error if the page count
differs, if an annotation uses an unsupported (non-raw) stream, or if the object
graph exceeds the bound. It never returns a partially restored file.

### Redo OCR cannot be combined with deskew

Redo OCR keeps each page as it is and replaces only the invisible text layer.
Deskew replaces the page image with a straightened raster. OCRmyPDF does not
support both at once. Rather than silently dropping one switch, Kagaz refuses
the combination at three layers: the dialog disables the checkbox, the browser
client throws before upload, and the API returns `invalid-request` before any
native process starts.

### Verification relaxes only what the selected mode must change

Force OCR and deskew necessarily replace page images and content streams, so
the old "every original image and stream survives" check cannot apply to those
pages. Instead of disabling verification for the whole document, `retained()`
relaxes only the checks the selected mode must break, and only on pages that
mode recognizes. Geometry and link checks stay unconditional, and untouched
pages keep the original contract.

## Files changed

- `apps/api/src/tools/upload.ts`: OCR option fields and fixed-value parsing.
- `apps/api/src/tools/ocr.ts`: `DEFAULT_OCR_OPTIONS`, `ocrEngineArguments()`,
  inspector arguments and metadata.
- `apps/api/src/tools/service.ts`: new exposed response headers.
- `apps/api/native/inspect_ocr.py`: argument parsing, `processed()` and
  `retained()`.
- `apps/api/src/tools/ocr.test.ts`, `ocr.integration.test.ts`,
  `fixtures/createScan.ts`: unit and real-engine coverage for modes, deskew,
  rotation and the redo/deskew refusal.
- `packages/shared-types/src/index.ts`: `OcrMode`, `OcrOptions`, metadata fields.
- `apps/web/src/features/pdf-ocr/annotationTransfer.ts` and its test: detach and
  reattach.
- `apps/web/src/features/pdf-ocr/ocrClient.ts` and its test: option fields,
  header checks, annotation round trip and messages.
- `apps/web/src/features/pdf-ocr/OcrDialog.tsx` and its test, `apps/web/src/styles.css`:
  mode and cleanup controls.
- `apps/web/src/features/pdf-heavy-tools/uploadHeavyPdf.ts` and its test:
  `extraFields` for fixed additional form fields.

## Design compliance

The dialog reuses the existing `compression-presets` fieldset and
`compression-preset` option styles, so it keeps `design.md`'s surfaces,
typography and focus states. No new motion was added. This documentation pass
did not run a browser, so no visual verification is recorded here. Whether
gptTaste was used for the UI change is not recorded in the implementation
commit.

## Validation

Run on 2026-12-13 in the documentation environment (Linux, no OCRmyPDF,
Tesseract or pikepdf installed), against `ae3cc14`:

- `vitest run src/features/pdf-ocr src/features/pdf-heavy-tools` in `apps/web`:
  **62 passed across 4 files**, including the annotation transfer, OCR client,
  dialog and shared upload tests.
- `vitest run src/tools/ocr.test.ts` in `apps/api`: **39 passed**.
- `vitest run src/tools/ocr.integration.test.ts` in `apps/api`: **15 failed**
  in the documentation container, which lacks the native toolchain.
- Implementation session (Ubuntu 24.04, OCRmyPDF 15.2.0, pikepdf 8.7.1 under
  Python 3.12): the full API suite passed (**446 passed, 13 skipped** for
  missing LibreOffice), including every real-engine OCR case: redo, force with
  deskew, deskew, upside-down rotation and the redo/deskew refusal. The web
  suite passed (**919**). Lint, typecheck and build passed per package.
- A one-off real-engine check confirmed that an annotated PDF (URI link,
  note, internal link) is rejected unchanged without local detachment, and
  succeeds with deskew and rotation enabled when detached, with all three
  annotations restored. The production image uses a newer OCRmyPDF (Debian
  trixie). The container CI job must still pass before this phase is marked
  PASS.
- No GitHub Actions run was found for `ae3cc14`.
- Full `pnpm lint`, `pnpm typecheck`, `pnpm build` and `pnpm test` were not run
  in this pass.

## Known limitations

- **Force OCR rasterizes digital text.** Every recognized page becomes an image
  with an OCR text layer. Digital text becomes OCR text and may lose sharpness
  and exact characters.
- **Deskew replaces page images.** The original scan on a recognized page is
  replaced by the straightened raster.
- **pdf-lib re-save after reattach.** When annotations were detached, the browser
  re-saves the OCR result with pdf-lib to restore them. Object numbering, stream
  layout and file size can change. `X-Kagaz-Output-Bytes` describes the server
  output; the dialog's output size is the restored file's size.
- **Annotation streams must be raw streams.** An annotation that pdf-lib exposes
  as a non-raw stream fails restoration with a visible error.
- **English only.** `language=eng` is still the only accepted language, with no
  automatic language detection.
- Orientation correction uses a fixed confidence threshold of 6 and may leave
  some pages unrotated.

## Acceptance checklist

- [x] `mode`, `deskew` and `rotate` accepted as optional fixed-value multipart
      fields, mapped to fixed OCRmyPDF arguments.
- [x] Redo with deskew refused with `invalid-request` before native work.
- [x] `X-Kagaz-Ocr-Mode`, `X-Kagaz-Ocr-Deskew`, `X-Kagaz-Ocr-Rotate` returned and
      exposed; the browser checks them against its request.
- [x] Mode-aware verification keeps the strict contract for untouched pages and
      always checks page boxes and links.
- [x] Annotations and page actions detached before upload and restored locally;
      `pdf_safety.py` unchanged.
- [x] OCR dialog offers modes and both cleanup switches, with redo/deskew
      disabled in the UI.
- [x] Shared types updated for `OcrMode` and `OcrOptions`.
- [x] Web OCR and API OCR unit tests pass.
- [x] Real-engine OCR integration suite passes on Linux (implementation session; CI pending).
- [ ] Merged to `main` and deployed.
- [ ] Browser visual verification of the updated dialog recorded.

## Notes for the next agent

- Never move annotation handling to the server by relaxing `pdf_safety.py`. If
  more annotation types must survive, extend `reattachAnnotations()`.
- Keep `ocrEngineArguments()` as the only place request options become process
  arguments. Do not interpolate request values.
- If a new mode or switch is added, update `processed()` and `retained()` in
  `inspect_ocr.py` so that untouched pages keep the strict contract.

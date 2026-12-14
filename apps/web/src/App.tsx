import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';

import { AppHeader } from './components/AppHeader';
import { FilePicker } from './components/FilePicker';
import { LoadingState } from './components/LoadingState';
import { PdfViewer } from './features/pdf-viewer/PdfViewer';
import { usePdfAnnotations } from './features/pdf-annotations/hooks/usePdfAnnotations';
import {
  OPEN_RESULT_CONFIRMATION,
  usePdfWorkspace,
} from './features/pdf-workspace/hooks/usePdfWorkspace';
import { usePdfExport } from './features/pdf-workspace/hooks/usePdfExport';
import { usePdfForms } from './features/pdf-forms/hooks/usePdfForms';
import { useEditorHistory } from './features/editor-history/useEditorHistory';
import { usePdfRedactions } from './features/pdf-redactions/hooks/usePdfRedactions';
import { usePdfWatermarks } from './features/pdf-watermarks/hooks/usePdfWatermarks';
import { ConvertDialog } from './features/office-conversion/ConvertDialog';
import { LocalOcrContext } from './features/pdf-local-ocr/localOcrContext';
import { useAutoLocalOcr } from './features/pdf-local-ocr/useAutoLocalOcr';
import { ToolList } from './features/pdf-tools/ToolList';
import { TOOL_CATEGORIES, findTool } from './features/pdf-tools/registry';
import { parseToolHash, useToolRoute } from './features/pdf-tools/toolRoute';
import type { ToolLaunch } from './features/pdf-tools/types';

import type { FileLoadIssue } from './features/pdf-workspace/loading/types';

const MIN_ZOOM = 50;
const MAX_ZOOM = 200;
const ZOOM_STEP = 10;

export function App() {
  const [convertOpen, setConvertOpen] = useState(false);
  const convertTrigger = useRef<HTMLButtonElement>(null);
  const closeConvert = useCallback(() => {
    setConvertOpen(false);
    window.requestAnimationFrame(() => convertTrigger.current?.focus());
  }, []);
  const [zoom, setZoom] = useState(100);
  const route = useToolRoute();
  const routeTool = findTool(route.toolId);
  const [toolLaunch, setToolLaunch] = useState<ToolLaunch | null>(null);
  const launchNonce = useRef(0);
  const {
    workspace,
    registry,
    loading,
    issues,
    openInitialFiles,
    addFiles,
    startOver,
    selectPage,
    movePage,
    deletePage,
    rotatePage,
    rotatePages,
  } = usePdfWorkspace();
  const localOcr = useAutoLocalOcr(workspace.pages, registry);
  const editorHistory = useEditorHistory();
  const annotationController = usePdfAnnotations(
    workspace.pages,
    editorHistory.annotation,
  );
  const formController = usePdfForms(workspace, registry, editorHistory.form);
  const redactionController = usePdfRedactions(
    workspace.pages,
    editorHistory.redaction,
  );
  const watermarkController = usePdfWatermarks(
    workspace.pages,
    registry,
    editorHistory.watermark,
  );
  editorHistory.bind({
    annotation: annotationController.historyParticipant,
    form: formController.historyParticipant,
    redaction: redactionController.historyParticipant,
    watermark: watermarkController.historyParticipant,
  });
  const getExportBlockReason = useCallback(
    (pages: Parameters<typeof formController.getExportBlockReason>[0]) =>
      formController.getExportBlockReason(pages) ??
      annotationController.getExportBlockReason(pages),
    [annotationController, formController],
  );
  const pdfExport = usePdfExport(
    workspace,
    registry,
    annotationController.state,
    annotationController.assetRegistry,
    getExportBlockReason,
    formController.snapshotForExport,
    redactionController.state.present,
    watermarkController.state.present,
    watermarkController.assetRegistry,
    localOcr.store,
  );

  const handleInitialSelection = (
    files: readonly File[],
    selectionIssues: readonly FileLoadIssue[],
  ) => {
    setZoom(100);
    // A PDF picked on a tool's page opens that tool once the workspace loads.
    setToolLaunch(
      routeTool && routeTool.kind !== 'standalone'
        ? { toolId: routeTool.id, nonce: ++launchNonce.current }
        : null,
    );
    openInitialFiles(files, selectionIssues);
  };

  const handleAddSelection = (
    files: readonly File[],
    selectionIssues: readonly FileLoadIssue[],
  ) => {
    addFiles(files, selectionIssues);
  };

  const editorsHaveUnsavedWork =
    annotationController.hasUnsavedWork ||
    formController.hasUnsavedWork ||
    redactionController.hasUnsavedWork ||
    watermarkController.hasUnsavedWork;
  const resetEditors = () => {
    pdfExport.cancel();
    annotationController.resetAnnotations();
    formController.resetForms();
    redactionController.reset();
    watermarkController.reset();
    editorHistory.reset();
  };

  const handleStartOver = () => {
    if (startOver(editorsHaveUnsavedWork, resetEditors)) {
      setZoom(100);
      setToolLaunch(null);
    }
  };

  const mainRef = useRef<HTMLElement>(null);
  const focusViewerOnLoad = useRef(false);
  /**
   * Opens a server-tool result through the same guarded reset as Start Over,
   * then the ordinary initial-file loader. Returns false when the user keeps
   * the current workspace.
   */
  const openDerivative = (file: File): boolean => {
    if (
      !startOver(editorsHaveUnsavedWork, resetEditors, OPEN_RESULT_CONFIRMATION)
    ) {
      return false;
    }
    setZoom(100);
    // A result opens as a plain document, not into the tool that made it.
    setToolLaunch(null);
    openInitialFiles([file]);
    focusViewerOnLoad.current = true;
    // The dialog and its opener unmount; keep focus inside the app meanwhile.
    window.requestAnimationFrame(() =>
      mainRef.current?.focus({ preventScroll: true }),
    );
    return true;
  };
  const openConvertedResult = (file: File): boolean => {
    if (!openDerivative(file)) return false;
    setConvertOpen(false);
    return true;
  };
  const openStandaloneResult = (file: File): boolean => {
    if (!openDerivative(file)) return false;
    setToolLaunch(null);
    route.clearTool();
    return true;
  };
  useEffect(() => {
    if (!focusViewerOnLoad.current || loading.status !== 'idle') return;
    focusViewerOnLoad.current = false;
    // On success, land on the newly opened document; on failure focus stays
    // on <main>, next to the file picker and its load issue.
    if (workspace.sessionStatus === 'active')
      mainRef.current
        ?.querySelector<HTMLElement>('.viewer')
        ?.focus({ preventScroll: true });
  }, [loading.status, workspace.sessionStatus]);

  // A tool link followed while a document is open (for example "Unlock PDF"
  // on a load issue) opens that tool over the workspace instead of a page
  // the open session would hide. The listener is registered once: the route
  // hook re-renders on the same event, and a re-subscribing effect would
  // remove this listener before the browser reached it.
  const activeRouteLaunch = useRef<(() => void) | null>(null);
  const sessionActive = workspace.sessionStatus === 'active';
  const clearRoute = route.clearTool;
  useLayoutEffect(() => {
    activeRouteLaunch.current = sessionActive
      ? () => {
          const tool = findTool(parseToolHash(window.location.hash));
          if (!tool) return;
          setToolLaunch({ toolId: tool.id, nonce: ++launchNonce.current });
          clearRoute();
        }
      : null;
  });
  useEffect(() => {
    const launch = () => activeRouteLaunch.current?.();
    window.addEventListener('hashchange', launch);
    return () => window.removeEventListener('hashchange', launch);
  }, []);

  const handleDeletePage = (pageId: string) => {
    return deletePage(pageId);
  };

  return (
    <LocalOcrContext.Provider value={localOcr}>
      <main className="app-shell" ref={mainRef} tabIndex={-1}>
        <AppHeader
          onOpenConvert={() => setConvertOpen(true)}
          convertTrigger={convertTrigger}
        />
        {convertOpen ? (
          <ConvertDialog
            onClose={closeConvert}
            onOpenInWorkspace={openConvertedResult}
          />
        ) : null}
        {workspace.sessionStatus === 'empty' && loading.status === 'idle' ? (
          <section className="upload-layout">
            <div className="ambient-grid" aria-hidden="true" />
            {routeTool ? (
              <div className="intro-copy tool-intro" key={routeTool.id}>
                <p className="eyebrow">
                  <a className="tool-back-link" href="#/">
                    All tools
                  </a>
                  {' / '}
                  {TOOL_CATEGORIES.find(
                    (category) => category.id === routeTool.category,
                  )?.label ?? ''}
                </p>
                <h1>{routeTool.title}</h1>
                <p>
                  {routeTool.summary}{' '}
                  {routeTool.usesServer
                    ? 'This tool sends a temporary copy to the Kagaz server; it is not stored.'
                    : 'Runs entirely in your browser; the file never leaves this device.'}
                </p>
              </div>
            ) : (
              <div className="intro-copy">
                <p className="eyebrow">A clearer way through PDFs</p>
                <h1>Your documents. Your browser. Nothing in between.</h1>
                <p>
                  Kagaz opens PDFs locally, keeping the first step of your
                  workflow private and immediate.
                </p>
              </div>
            )}
            {routeTool?.kind === 'standalone' ? (
              <routeTool.Dialog
                key={`${routeTool.id}-dialog`}
                onClose={route.clearTool}
                onOpenInWorkspace={openStandaloneResult}
              />
            ) : (
              <FilePicker onSelect={handleInitialSelection} issues={issues} />
            )}
            {routeTool ? null : (
              <section
                className="tool-directory"
                aria-labelledby="tool-directory-title"
              >
                <h2 id="tool-directory-title" className="tool-directory-title">
                  Every tool, one workspace
                </h2>
                <ToolList headingLevel="h3" />
              </section>
            )}
          </section>
        ) : null}
        {workspace.sessionStatus === 'empty' && loading.status === 'loading' ? (
          <LoadingState progress={loading} onStartOver={handleStartOver} />
        ) : null}
        {workspace.sessionStatus === 'active' ? (
          <PdfViewer
            pages={workspace.pages}
            sources={workspace.sources}
            sourceOrder={workspace.sourceOrder}
            registry={registry}
            issues={issues}
            loading={loading}
            zoom={zoom}
            minZoom={MIN_ZOOM}
            maxZoom={MAX_ZOOM}
            onAddFiles={handleAddSelection}
            onStartOver={handleStartOver}
            selectedPageId={workspace.selectedPageId}
            onSelectPage={selectPage}
            onMovePage={movePage}
            onDeletePage={handleDeletePage}
            onRotatePage={rotatePage}
            onRotatePages={rotatePages}
            onZoomIn={() =>
              setZoom((current) => Math.min(MAX_ZOOM, current + ZOOM_STEP))
            }
            onZoomOut={() =>
              setZoom((current) => Math.max(MIN_ZOOM, current - ZOOM_STEP))
            }
            exportState={pdfExport.state}
            onDownloadPdf={pdfExport.downloadWorkspace}
            onExtractPages={pdfExport.extractPages}
            exportBlocked={annotationController.textEditSession !== null}
            exportBlockReason={getExportBlockReason(workspace.pages)}
            annotationController={annotationController}
            formController={formController}
            redactionController={redactionController}
            watermarkController={watermarkController}
            prepareWorkspace={pdfExport.prepareWorkspace}
            onOpenDerivative={openDerivative}
            toolLaunch={toolLaunch}
          />
        ) : null}
      </main>
    </LocalOcrContext.Provider>
  );
}

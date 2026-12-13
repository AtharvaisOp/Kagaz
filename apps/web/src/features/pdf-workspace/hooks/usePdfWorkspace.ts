import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useReducer,
  useRef,
  useState,
} from 'react';

import {
  loadSourceBatch,
  type SourceBatchResult,
} from '../loading/sourceBatch';
import type { FileLoadIssue, LoadingProgress } from '../loading/types';
import { createBrowserIdFactory } from '../runtime/ids';
import { destroyRemovedSources } from '../runtime/sourceCleanup';
import { SourceDocumentRegistry } from '../runtime/sourceDocumentRegistry';
import { createEmptyWorkspaceState, workspaceReducer } from '../model/reducer';

import type {
  PdfWorkspaceState,
  SourceDocumentId,
  WorkspacePageId,
  WorkspaceAction,
} from '../model/types';

export interface WorkspaceLoadingState {
  readonly status: 'idle' | 'loading';
  readonly currentIndex: number;
  readonly total: number;
  readonly fileName: string | null;
}

export interface PdfWorkspaceController {
  readonly workspace: PdfWorkspaceState;
  readonly registry: SourceDocumentRegistry;
  readonly loading: WorkspaceLoadingState;
  readonly issues: readonly FileLoadIssue[];
  readonly openInitialFiles: (
    files: readonly File[],
    initialIssues?: readonly FileLoadIssue[],
  ) => void;
  readonly addFiles: (
    files: readonly File[],
    initialIssues?: readonly FileLoadIssue[],
  ) => void;
  readonly startOver: (
    additionalUnsavedChanges?: boolean,
    beforeReset?: () => void,
    confirmMessage?: string,
  ) => boolean;
  readonly selectPage: (pageId: WorkspacePageId) => boolean;
  readonly movePage: (pageId: WorkspacePageId, toIndex: number) => boolean;
  readonly deletePage: (pageId: WorkspacePageId) => boolean;
  readonly rotatePage: (pageId: WorkspacePageId, delta?: number) => boolean;
  readonly rotatePages: (
    pageIds: readonly WorkspacePageId[],
    delta?: number,
  ) => boolean;
}

const IDLE_LOADING: WorkspaceLoadingState = {
  status: 'idle',
  currentIndex: 0,
  total: 0,
  fileName: null,
};

function progressToState(progress: LoadingProgress): WorkspaceLoadingState {
  return { status: 'loading', ...progress };
}

function isCurrentResult(
  generationRef: { current: number },
  generation: number,
  controller: AbortController,
): boolean {
  return generationRef.current === generation && !controller.signal.aborted;
}

export const START_OVER_CONFIRMATION =
  'Discard your current PDF workspace and start over?';
export const OPEN_RESULT_CONFIRMATION =
  'Open this result in Kagaz? It replaces your current PDF workspace, and unsaved annotations, form entries, redactions and watermarks will be discarded.';

export function shouldConfirmStartOver(
  workspaceDirty: boolean,
  additionalUnsavedChanges: boolean,
): boolean {
  return workspaceDirty || additionalUnsavedChanges;
}

export function usePdfWorkspace(): PdfWorkspaceController {
  const [workspace, dispatch] = useReducer(
    workspaceReducer,
    undefined,
    createEmptyWorkspaceState,
  );
  const workspaceRef = useRef(workspace);
  useLayoutEffect(() => {
    workspaceRef.current = workspace;
  }, [workspace]);
  const dispatchWorkspace = useCallback((action: WorkspaceAction) => {
    const current = workspaceRef.current;
    const next = workspaceReducer(current, action);
    if (next === current) return false;
    workspaceRef.current = next;
    dispatch(action);
    return true;
  }, []);
  const [registry] = useState(() => new SourceDocumentRegistry());
  const generationRef = useRef(0);
  const batchControllerRef = useRef<AbortController | null>(null);
  const committedSourceIdsRef = useRef<readonly SourceDocumentId[]>([]);
  const [loading, setLoading] = useState<WorkspaceLoadingState>(IDLE_LOADING);
  const [issues, setIssues] = useState<readonly FileLoadIssue[]>([]);

  const invalidateSession = useCallback(() => {
    generationRef.current += 1;
    batchControllerRef.current?.abort();
    batchControllerRef.current = null;
    void registry.destroyAll();
  }, [registry]);

  const finishBatch = useCallback(
    (
      generation: number,
      controller: AbortController,
      result: SourceBatchResult,
      initialIssues: readonly FileLoadIssue[],
    ) => {
      if (!isCurrentResult(generationRef, generation, controller)) {
        return;
      }

      setLoading(IDLE_LOADING);
      setIssues([...initialIssues, ...result.issues]);
      batchControllerRef.current = null;
    },
    [],
  );

  const openInitialFiles = useCallback(
    (files: readonly File[], initialIssues: readonly FileLoadIssue[] = []) => {
      invalidateSession();
      dispatchWorkspace({ type: 'RESET_WORKSPACE' });
      setIssues(initialIssues);

      if (files.length === 0) {
        setLoading(IDLE_LOADING);
        return;
      }

      const generation = generationRef.current;
      const controller = new AbortController();
      batchControllerRef.current = controller;
      setLoading({
        status: 'loading',
        currentIndex: 0,
        total: files.length,
        fileName: files[0]?.name ?? null,
      });

      void loadSourceBatch(files, {
        registry,
        signal: controller.signal,
        isCurrent: () => generationRef.current === generation,
        onProgress: (progress) => {
          if (isCurrentResult(generationRef, generation, controller)) {
            setLoading(progressToState(progress));
          }
        },
      })
        .then((result) => {
          if (!isCurrentResult(generationRef, generation, controller)) {
            return;
          }

          if (!result.cancelled && result.pages.length > 0) {
            dispatchWorkspace({
              type: 'INITIALIZE_WORKSPACE',
              sources: result.sources,
              sourceOrder: result.sourceOrder,
              pages: result.pages,
            });
          }
          finishBatch(generation, controller, result, initialIssues);
        })
        .catch((error: unknown) => {
          if (!isCurrentResult(generationRef, generation, controller)) {
            return;
          }

          setLoading(IDLE_LOADING);
          setIssues([
            ...initialIssues,
            {
              fileName: 'PDF batch',
              message:
                error instanceof Error
                  ? error.message
                  : 'Kagaz could not open the selected PDFs.',
            },
          ]);
          batchControllerRef.current = null;
        });
    },
    [dispatchWorkspace, finishBatch, invalidateSession, registry],
  );

  const addFiles = useCallback(
    (files: readonly File[], initialIssues: readonly FileLoadIssue[] = []) => {
      if (
        files.length === 0 ||
        workspace.sessionStatus !== 'active' ||
        loading.status === 'loading'
      ) {
        setIssues(initialIssues);
        return;
      }

      const generation = generationRef.current;
      const controller = new AbortController();
      batchControllerRef.current = controller;
      setIssues(initialIssues);
      setLoading({
        status: 'loading',
        currentIndex: 0,
        total: files.length,
        fileName: files[0]?.name ?? null,
      });

      void loadSourceBatch(files, {
        registry,
        signal: controller.signal,
        isCurrent: () => generationRef.current === generation,
        createSourceId: createBrowserIdFactory('source'),
        createPageId: (sourceId, sourcePageIndex) =>
          `${sourceId}-page-${sourcePageIndex}-${createBrowserIdFactory('workspace')()}`,
        onProgress: (progress) => {
          if (isCurrentResult(generationRef, generation, controller)) {
            setLoading(progressToState(progress));
          }
        },
        onSourceRegistered: (source) => {
          dispatchWorkspace({ type: 'REGISTER_SOURCE', source });
        },
        onSourceReady: (sourceId, pageCount) => {
          dispatchWorkspace({ type: 'SOURCE_READY', sourceId, pageCount });
        },
        onSourceFailed: (sourceId, message) => {
          dispatchWorkspace({
            type: 'SOURCE_FAILED',
            sourceId,
            error: message,
          });
        },
        onPagesReady: (pages) => {
          dispatchWorkspace({ type: 'APPEND_SOURCE_PAGES', pages });
        },
      })
        .then((result) =>
          finishBatch(generation, controller, result, initialIssues),
        )
        .catch((error: unknown) => {
          if (!isCurrentResult(generationRef, generation, controller)) {
            return;
          }

          setLoading(IDLE_LOADING);
          setIssues([
            ...initialIssues,
            {
              fileName: 'PDF batch',
              message:
                error instanceof Error
                  ? error.message
                  : 'Kagaz could not add the selected PDFs.',
            },
          ]);
          batchControllerRef.current = null;
        });
    },
    [
      dispatchWorkspace,
      finishBatch,
      loading.status,
      registry,
      workspace.sessionStatus,
    ],
  );

  const startOver = useCallback(
    (
      additionalUnsavedChanges = false,
      beforeReset?: () => void,
      confirmMessage = START_OVER_CONFIRMATION,
    ) => {
      if (
        shouldConfirmStartOver(workspace.dirty, additionalUnsavedChanges) &&
        !window.confirm(confirmMessage)
      ) {
        return false;
      }

      beforeReset?.();
      invalidateSession();
      dispatchWorkspace({ type: 'RESET_WORKSPACE' });
      setLoading(IDLE_LOADING);
      setIssues([]);
      return true;
    },
    [dispatchWorkspace, invalidateSession, workspace.dirty],
  );

  const selectPage = useCallback(
    (pageId: WorkspacePageId) =>
      dispatchWorkspace({ type: 'SELECT_PAGE', pageId }),
    [dispatchWorkspace],
  );

  const movePage = useCallback(
    (pageId: WorkspacePageId, toIndex: number) =>
      dispatchWorkspace({ type: 'MOVE_PAGE', pageId, toIndex }),
    [dispatchWorkspace],
  );

  const deletePage = useCallback(
    (pageId: WorkspacePageId) =>
      dispatchWorkspace({ type: 'DELETE_PAGE', pageId }),
    [dispatchWorkspace],
  );

  const rotatePage = useCallback(
    (pageId: WorkspacePageId, delta = 90) =>
      dispatchWorkspace({ type: 'ROTATE_PAGE', pageId, delta }),
    [dispatchWorkspace],
  );

  const rotatePages = useCallback(
    (pageIds: readonly WorkspacePageId[], delta = 90) =>
      dispatchWorkspace({ type: 'ROTATE_PAGES', pageIds, delta }),
    [dispatchWorkspace],
  );

  useEffect(() => {
    const currentSourceIds = Object.keys(workspace.sources);

    if (workspace.sessionStatus === 'active') {
      destroyRemovedSources(
        registry,
        committedSourceIdsRef.current,
        currentSourceIds,
      );
    }

    committedSourceIdsRef.current = currentSourceIds;
  }, [registry, workspace.sessionStatus, workspace.sources]);

  useEffect(() => {
    return () => {
      generationRef.current += 1;
      batchControllerRef.current?.abort();
      void registry.destroyAll();
    };
  }, [registry]);

  return {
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
  };
}

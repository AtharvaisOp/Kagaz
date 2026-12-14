import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import type {
  AssistantAnswerResponse,
  AssistantUsageStatus,
} from '@kagaz/shared-types';
import type { WorkspacePage } from '../../pdf-workspace/model/types';
import type { useLocalPdfSearch } from '../retrieval/useLocalPdfSearch';
import { REMOTE_CONTEXT_LIMITS } from '../retrieval/contextSharing';
import type { AssistantExecutionResult, AssistantOperation } from '../types';
import { useGoogleAuth } from './useGoogleAuth';
import type { User } from './firebaseAuth';
import {
  approveReviewedContext,
  reviewContext,
  type ContextReview,
} from './consent';
import {
  AssistantClientError,
  fetchAssistantUsage,
  generateAssistantAnswer,
} from './assistantClient';
import {
  autoPickPassages,
  mergeChatPassages,
  passageBytes,
  selectionPassage,
  type ChatPassage,
} from './chatContext';
import {
  buildAnswerSuggestions,
  describeSuggestion,
  type AnswerSuggestion,
} from './answerSuggestions';

interface ChatProps {
  readonly pages: readonly WorkspacePage[];
  readonly search: ReturnType<typeof useLocalPdfSearch>;
  /** The page being viewed; its text is offered as context. */
  readonly currentPageId: string | null;
  /** Text selected in the PDF when the assistant opened. */
  readonly pdfSelection: {
    readonly pageId: string;
    readonly text: string;
  } | null;
  readonly onApplyOperation: (
    operation: AssistantOperation,
  ) => Promise<AssistantExecutionResult>;
  readonly onExtractPages: (pageIds: readonly string[]) => string | null;
  readonly onNavigate: (pageId: string) => void;
}

export function AssistantChatPanel(props: ChatProps) {
  const auth = useGoogleAuth();
  return (
    <section className="assistant-chat" aria-labelledby="assistant-chat-title">
      <div className="assistant-search-intro">
        <h3 id="assistant-chat-title">AI Chat</h3>
        <p>
          Ask a question. Kagaz picks the most relevant passages on your device;
          you can change them before anything is sent.
        </p>
      </div>
      {auth.status === 'checking' ? (
        <p role="status" className="assistant-progress">
          Verifying your Google session…
        </p>
      ) : null}
      {auth.status === 'unavailable' ? (
        <div className="assistant-no-results" role="status">
          <h4>AI Chat is unavailable</h4>
          <p>
            The owner must configure Firebase Google sign-in. Edit PDF and Ask
            PDF remain available without an account.
          </p>
        </div>
      ) : null}
      {auth.status === 'signed-out' ? (
        <div className="assistant-chat-gate">
          <p>
            Sign in with Google to use remote answers. Signing in does not share
            your question or PDF text.
          </p>
          <button
            className="primary-button"
            type="button"
            disabled={auth.busy}
            onClick={() => void auth.login()}
          >
            {auth.busy ? 'Opening Google…' : 'Sign in with Google'}
          </button>
          <details className="assistant-auth-redirect">
            <summary>Popup blocked or using a mobile browser?</summary>
            <p>
              Allow this site’s sign-in popup to keep your current PDF open.
              Redirect sign-in leaves this page: you will need to reopen your
              PDF and review passages again after returning. Kagaz does not save
              your document.
            </p>
            <button
              className="text-button"
              type="button"
              disabled={auth.busy}
              onClick={() => void auth.login(true)}
            >
              Sign in in this tab
            </button>
          </details>
        </div>
      ) : null}
      {auth.error ? (
        <p role="alert" className="assistant-error">
          {auth.error}
        </p>
      ) : null}
      {auth.status === 'signed-in' ? (
        <AuthenticatedChat
          key={`${auth.user.uid}:${auth.sessionEpoch}`}
          {...props}
          user={auth.user}
          isSessionCurrent={auth.isSessionCurrent}
          onSignOut={() => void auth.logout()}
        />
      ) : null}
    </section>
  );
}

function pageList(numbers: readonly number[]): string {
  const unique = [...new Set(numbers)].sort((a, b) => a - b);
  return unique.length === 1
    ? `page ${unique[0]}`
    : `pages ${unique.join(', ')}`;
}

function AuthenticatedChat({
  pages,
  search,
  currentPageId,
  pdfSelection,
  onApplyOperation,
  onExtractPages,
  onNavigate,
  user,
  isSessionCurrent,
  onSignOut,
}: ChatProps & {
  readonly user: User;
  readonly isSessionCurrent: () => boolean;
  readonly onSignOut: () => void;
}) {
  const [question, setQuestion] = useState('');
  /** The question the offered passages were found for. */
  const [preparedFor, setPreparedFor] = useState<string | null>(null);
  const [pinned, setPinned] = useState<readonly ChatPassage[]>([]);
  const [selectedIds, setSelectedIds] = useState<readonly string[]>([]);
  const [response, setResponse] = useState<{
    readonly revision: string;
    readonly value: AssistantAnswerResponse;
    readonly context: ContextReview['context'];
  } | null>(null);
  const [usage, setUsage] = useState<AssistantUsageStatus | null>(null);
  const [usageBusy, setUsageBusy] = useState(false);
  const [generating, setGenerating] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pendingSuggestion, setPendingSuggestion] =
    useState<AnswerSuggestion | null>(null);
  const [suggestionBusy, setSuggestionBusy] = useState(false);
  const [suggestionResult, setSuggestionResult] = useState<{
    readonly kind: 'success' | 'error';
    readonly text: string;
  } | null>(null);
  const requestRef = useRef<AbortController | null>(null);
  const usageRef = useRef<AbortController | null>(null);
  const live = useRef(true);
  const preparingRef = useRef<string | null>(null);
  const revision = search.workspaceRevision;
  const revisionRef = useRef(revision);
  const previousRevision = useRef(revision);
  const answerHeading = useRef<HTMLHeadingElement>(null);

  const passages = useMemo(
    () => mergeChatPassages(pinned, search.visibleResults),
    [pinned, search.visibleResults],
  );
  const currentRef = useRef({ question, selectedIds, pages, search, passages });

  const resetContext = useCallback(() => {
    preparingRef.current = null;
    setPreparedFor(null);
    setPinned([]);
    setSelectedIds([]);
  }, []);

  const abortGeneration = useCallback(() => {
    requestRef.current?.abort();
    requestRef.current = null;
    setGenerating(false);
  }, []);

  useLayoutEffect(() => {
    revisionRef.current = revision;
    currentRef.current = { question, selectedIds, pages, search, passages };
    if (previousRevision.current !== revision) {
      previousRevision.current = revision;
      const hadTransmission = requestRef.current !== null;
      abortGeneration();
      resetContext();
      setResponse(null);
      setPendingSuggestion(null);
      if (hadTransmission) setUsage(null);
      setMessage(
        hadTransmission
          ? 'The document changed. The request was cancelled and its answer discarded. Text already sent cannot be retracted; a generation attempt may be counted.'
          : 'The document changed. Ask again to pick fresh passages.',
      );
    }
  }, [
    abortGeneration,
    pages,
    passages,
    question,
    resetContext,
    revision,
    search,
    selectedIds,
  ]);

  useLayoutEffect(() => {
    live.current = true;
    return () => {
      live.current = false;
      requestRef.current?.abort();
      usageRef.current?.abort();
    };
  }, []);

  useLayoutEffect(() => {
    if (response) answerHeading.current?.focus({ preventScroll: true });
  }, [response]);

  const refreshUsage = useCallback(async () => {
    usageRef.current?.abort();
    const controller = new AbortController();
    usageRef.current = controller;
    setUsageBusy(true);
    setUsage(null);
    try {
      const token = await user.getIdToken();
      if (controller.signal.aborted || !live.current) return;
      const value = await fetchAssistantUsage(token, controller.signal);
      if (controller.signal.aborted || !live.current) return;
      setUsage(value);
    } catch (cause) {
      if (!controller.signal.aborted && live.current)
        setError(
          cause instanceof AssistantClientError
            ? cause.message
            : 'Usage could not be verified. Check your Google session and connection.',
        );
    } finally {
      if (usageRef.current === controller && live.current) {
        usageRef.current = null;
        setUsageBusy(false);
      }
    }
  }, [user]);

  useEffect(() => {
    let active = true;
    // Wait for Firebase's asynchronous session boundary before requesting usage.
    void user
      .getIdToken()
      .then(() => {
        if (active) void refreshUsage();
      })
      .catch(() => {
        if (active)
          setError(
            'Your Google session could not be refreshed. Sign out and sign in again.',
          );
      });
    return () => {
      active = false;
    };
  }, [refreshUsage, user]);

  const makeCurrentReview = () => {
    const current = currentRef.current;
    return reviewContext(
      {
        question: current.question,
        selectedPassageIds: current.selectedIds,
        results: current.passages,
        pages: current.pages,
        blockedSourcePages: current.search.blockedSourcePages,
      },
      revisionRef.current,
    );
  };

  const findPassages = async () => {
    const text = question.trim();
    if (!text) return;
    abortGeneration();
    setMessage(null);
    setError(null);
    setPendingSuggestion(null);
    setSuggestionResult(null);
    resetContext();
    preparingRef.current = text;
    const results = await search.search(text);
    if (!live.current || preparingRef.current !== text || !results) return;
    preparingRef.current = null;
    // Offer the selected PDF text first; the viewed page is a strong hint
    // but only worth budget when the search found nothing on it.
    const currentPages = currentRef.current.pages;
    const nextPinned: ChatPassage[] = [];
    const selected = selectionPassage(pdfSelection, currentPages);
    if (selected && !search.blockedSourcePages.has(selected.sourcePageKey))
      nextPinned.push(selected);
    const pageIndex = currentPages.findIndex(
      (page) => page.id === currentPageId,
    );
    if (
      currentPageId &&
      pageIndex >= 0 &&
      !results.some((result) => result.pageId === currentPageId)
    )
      for (const passage of search.pagePassages(currentPageId).slice(0, 1))
        nextPinned.push({
          ...passage,
          pageNumber: pageIndex + 1,
          pinned: 'current-page',
        });
    const offered = mergeChatPassages(nextPinned, results);
    setPinned(nextPinned);
    setSelectedIds(autoPickPassages(offered));
    setPreparedFor(text);
    if (offered.length === 0)
      setMessage(
        'Tip: select the text in the PDF, then reopen the assistant to ask about it directly.',
      );
  };

  const generate = async () => {
    if (
      !isSessionCurrent() ||
      requestRef.current ||
      !usage?.available ||
      usage.remaining <= 0 ||
      usage.active
    )
      return;
    // Pressing Ask AI with the exact passages listed is the approval.
    const approved = makeCurrentReview();
    const request = approved
      ? approveReviewedContext(
          approved,
          makeCurrentReview(),
          crypto.randomUUID(),
          new Date().toISOString(),
        )
      : null;
    if (!approved || !request) {
      setError(
        'These passages cannot be shared any more. Find passages again.',
      );
      return;
    }
    const controller = new AbortController();
    requestRef.current = controller;
    setGenerating(true);
    setResponse(null);
    setPendingSuggestion(null);
    setSuggestionResult(null);
    setError(null);
    setMessage(
      'Sharing only the listed question and passages with Kagaz’s server and Groq…',
    );
    const stillCurrent = () =>
      !controller.signal.aborted &&
      isSessionCurrent() &&
      live.current &&
      approved.revision === revisionRef.current &&
      approveReviewedContext(
        approved,
        makeCurrentReview(),
        request.requestId,
        request.consent.reviewedAt,
      ) !== null;
    try {
      // Firebase refreshes short-lived ID tokens; no token is persisted by Kagaz.
      const token = await user.getIdToken(true);
      if (!stillCurrent()) return;
      const answer = await generateAssistantAnswer(
        request,
        token,
        controller.signal,
      );
      if (!stillCurrent()) return;
      setUsage(answer.usage);
      setResponse({
        revision: approved.revision,
        value: answer,
        context: approved.context,
      });
      setMessage(null);
    } catch (cause) {
      if (controller.signal.aborted || !live.current) return;
      setMessage(null);
      setError(
        cause instanceof AssistantClientError
          ? cause.message
          : 'The request could not complete. A generation attempt may have been counted. Check your session and connection.',
      );
      if (cause instanceof AssistantClientError && cause.usage)
        setUsage(cause.usage);
    } finally {
      if (requestRef.current === controller && live.current) {
        requestRef.current = null;
        setGenerating(false);
        void refreshUsage();
      }
    }
  };

  const applySuggestion = async (suggestion: AnswerSuggestion) => {
    setSuggestionBusy(true);
    setSuggestionResult(null);
    try {
      if (suggestion.kind === 'extract_pages') {
        const reason = onExtractPages(suggestion.pageIds);
        setSuggestionResult(
          reason
            ? { kind: 'error', text: reason }
            : {
                kind: 'success',
                text: `Preparing ${pageList(suggestion.pageNumbers)} for download.`,
              },
        );
      } else {
        const result = await onApplyOperation({
          type: 'add_text_annotation',
          pageId: suggestion.pageId,
          text: suggestion.note,
          position: 'center',
        });
        if (!live.current) return;
        setSuggestionResult({
          kind: result.kind === 'applied' ? 'success' : 'error',
          text: result.message,
        });
      }
      setPendingSuggestion(null);
    } finally {
      if (live.current) setSuggestionBusy(false);
    }
  };

  const working =
    search.state.status === 'indexing' || search.state.status === 'searching';
  const prepared = preparedFor !== null && preparedFor === question.trim();
  const canGenerate =
    usage?.available === true &&
    usage.remaining > 0 &&
    !usage.active &&
    !generating &&
    !usageBusy;
  const activeResponse = response?.revision === revision ? response : null;
  const resetDate = usage ? new Date(usage.resetAt) : null;
  const selectedPassages = passages.filter((passage) =>
    selectedIds.includes(passage.id),
  );
  const selectedBytes = selectedPassages.reduce(
    (total, passage) => total + passageBytes(passage),
    0,
  );
  const overBudget = selectedBytes > REMOTE_CONTEXT_LIMITS.freePlanPassageBytes;
  const suggestions = activeResponse
    ? buildAnswerSuggestions(
        activeResponse.value.answer,
        activeResponse.context,
        pages,
      )
    : [];

  return (
    <>
      <div className="assistant-chat-account">
        <div>
          <strong>{user.displayName ?? 'Google account'}</strong>
          {user.email ? <span>{user.email}</span> : null}
        </div>
        <button
          className="text-button"
          type="button"
          onClick={() => {
            abortGeneration();
            resetContext();
            setResponse(null);
            setQuestion('');
            onSignOut();
          }}
        >
          Sign out
        </button>
      </div>
      <div className="assistant-chat-usage" aria-live="polite">
        {usageBusy ? (
          <p>Checking server usage…</p>
        ) : usage ? (
          <>
            <p>
              <strong>
                {usage.remaining} of {usage.dailyLimit}
              </strong>{' '}
              AI answers left today · resets{' '}
              <time dateTime={usage.resetAt}>
                {resetDate?.toLocaleString(undefined, {
                  dateStyle: 'medium',
                  timeStyle: 'short',
                })}
              </time>
            </p>
            {!usage.available ? (
              <p role="status">
                {usage.unavailableReason ??
                  'AI generation is currently unavailable. The server’s provider and budget controls must be active.'}
              </p>
            ) : null}
            {usage.active ? (
              <p role="status">
                An AI generation is active for this account. Wait, then refresh
                usage.
              </p>
            ) : null}
          </>
        ) : (
          <p>Usage is unverified. Asking the AI is disabled.</p>
        )}
        <button
          className="text-button"
          type="button"
          disabled={usageBusy || generating}
          onClick={() => {
            setError(null);
            void refreshUsage();
          }}
        >
          Refresh usage
        </button>
      </div>
      <form
        className="assistant-form assistant-chat-form"
        onSubmit={(event) => {
          event.preventDefault();
          if (prepared && selectedIds.length > 0) void generate();
          else void findPassages();
        }}
      >
        <label htmlFor="assistant-chat-question">Ask about this PDF</label>
        <textarea
          id="assistant-chat-question"
          value={question}
          rows={3}
          maxLength={400}
          disabled={generating}
          aria-describedby="assistant-chat-scope"
          placeholder="What is the PRN number?"
          onChange={(event) => setQuestion(event.target.value)}
          onKeyDown={(event) => {
            if (
              event.key === 'Enter' &&
              (event.metaKey || event.ctrlKey) &&
              !event.nativeEvent.isComposing
            ) {
              event.preventDefault();
              event.currentTarget.form?.requestSubmit();
            }
          }}
        />
        <p id="assistant-chat-scope" className="assistant-hint">
          {pdfSelection
            ? 'Your selected PDF text is included first. '
            : 'Tip: select text in the PDF before opening the assistant to include it. '}
          Nothing is sent until you press Ask AI.
        </p>
        {prepared && passages.length > 0 ? (
          <section
            className="assistant-chat-context"
            aria-labelledby="assistant-chat-context-title"
          >
            <div className="assistant-chat-context-summary">
              <h4 id="assistant-chat-context-title">
                {selectedPassages.length === 0
                  ? 'No passages selected'
                  : `${selectedPassages.length} ${selectedPassages.length === 1 ? 'passage' : 'passages'} from ${pageList(selectedPassages.map((passage) => passage.pageNumber))}`}
              </h4>
              <span className="assistant-chat-context-size">
                {selectedPassages
                  .reduce(
                    (total, passage) => total + passage.passageText.length,
                    0,
                  )
                  .toLocaleString()}{' '}
                characters
              </span>
            </div>
            <p className="assistant-hint">
              Only your question and the checked passages below go to Kagaz’s
              server and Groq. Files, file names and history are never sent.
            </p>
            {overBudget ? (
              <p className="assistant-chat-budget" role="status">
                This is more text than one free AI answer allows. Uncheck a
                passage, or the request may be rejected.
              </p>
            ) : null}
            <details className="assistant-chat-passages" open>
              <summary>
                Review or change passages · {passages.length} found
              </summary>
              <fieldset disabled={generating}>
                <legend className="sr-only">
                  Passages to share, up to {REMOTE_CONTEXT_LIMITS.maxPassages}
                </legend>
                <ol className="assistant-result-list">
                  {passages.map((passage, index) => {
                    const checked = selectedIds.includes(passage.id);
                    return (
                      <li
                        className="assistant-result"
                        key={passage.id}
                        data-selected={checked || undefined}
                      >
                        <label className="assistant-chat-passage-choice">
                          <input
                            type="checkbox"
                            aria-label={`Share passage ${index + 1} from page ${passage.pageNumber}`}
                            checked={checked}
                            disabled={
                              !checked &&
                              selectedIds.length >=
                                REMOTE_CONTEXT_LIMITS.maxPassages
                            }
                            onChange={(event) =>
                              setSelectedIds((current) =>
                                event.target.checked
                                  ? [...current, passage.id]
                                  : current.filter((id) => id !== passage.id),
                              )
                            }
                          />
                          <span>
                            Page {passage.pageNumber}
                            {passage.pinned === 'selection'
                              ? ' · Your selection'
                              : passage.pinned === 'current-page'
                                ? ' · Page you are viewing'
                                : passage.provenance === 'committed-form-value'
                                  ? ` · Form value · ${passage.fieldLabel ?? 'Unnamed field'}`
                                  : ''}
                          </span>
                        </label>
                        <blockquote>{passage.passageText}</blockquote>
                      </li>
                    );
                  })}
                </ol>
              </fieldset>
            </details>
          </section>
        ) : null}
        <div className="assistant-actions">
          {working ? (
            <button
              className="text-button"
              type="button"
              onClick={search.cancel}
            >
              Cancel search
            </button>
          ) : null}
          {generating ? (
            <button
              className="text-button"
              type="button"
              onClick={() => {
                abortGeneration();
                setMessage(
                  'Cancelled. Text already sent to Kagaz’s server or Groq cannot be retracted. A generation attempt may still be counted.',
                );
                void refreshUsage();
              }}
            >
              Cancel request
            </button>
          ) : prepared ? (
            <>
              <button
                className="text-button"
                type="button"
                disabled={working}
                onClick={() => void findPassages()}
              >
                Find again
              </button>
              <button
                className="primary-button"
                type="submit"
                disabled={!canGenerate || working || selectedIds.length === 0}
              >
                Ask AI
              </button>
            </>
          ) : (
            <button
              className="primary-button"
              type="submit"
              disabled={!question.trim() || working}
            >
              {working ? 'Finding passages…' : 'Find passages'}
            </button>
          )}
        </div>
      </form>
      {search.pendingRedactionPageNumbers.length ? (
        <p className="assistant-redaction-notice" role="status">
          Pages {search.pendingRedactionPageNumbers.join(', ')} and their
          duplicate source pages are excluded because of pending redactions.
        </p>
      ) : null}
      {working ? (
        <p className="assistant-progress" role="status">
          Reading PDF text on this device ·{' '}
          {search.state.progress.completedPages} of{' '}
          {search.state.progress.totalPages} pages…
        </p>
      ) : search.state.message ? (
        <p className="assistant-hint" role="status">
          {search.state.message}
        </p>
      ) : null}
      <div aria-live="polite" aria-atomic="true" aria-busy={generating}>
        {message ? (
          <p
            className={
              generating ? 'assistant-progress' : 'assistant-cancelled'
            }
            role="status"
          >
            {message}
          </p>
        ) : null}
        {error ? (
          <p className="assistant-error" role="alert">
            {error}
          </p>
        ) : null}
      </div>
      {activeResponse ? (
        <section
          className="assistant-proposal assistant-chat-answer"
          aria-labelledby="assistant-chat-answer-title"
        >
          <h4
            id="assistant-chat-answer-title"
            ref={answerHeading}
            tabIndex={-1}
          >
            {activeResponse.value.answer.status === 'answered'
              ? 'Answer'
              : activeResponse.value.answer.status === 'refused'
                ? 'Unable to answer'
                : 'Not in the shared passages'}
          </h4>
          <p className="assistant-chat-answer-text">
            {activeResponse.value.answer.text}
          </p>
          <div className="assistant-chat-citations" aria-label="Answer sources">
            {activeResponse.value.answer.citations.map((id) => {
              const passage = activeResponse.context.passages.find(
                (candidate) => candidate.passageId === id,
              );
              const pageIndex = pages.findIndex(
                (page) => page.id === passage?.citation.workspacePageId,
              );
              return passage && pageIndex >= 0 ? (
                <button
                  className="assistant-result-citation"
                  type="button"
                  key={id}
                  aria-label={`Go to answer source page ${pageIndex + 1}`}
                  onClick={() => onNavigate(passage.citation.workspacePageId)}
                >
                  Page {pageIndex + 1}
                </button>
              ) : null;
            })}
          </div>
          {activeResponse.value.answer.status !== 'answered' ? (
            <p className="assistant-hint">
              Try “Find again” with other words, or check more passages under
              “Review or change passages”.
            </p>
          ) : null}
          <p className="assistant-hint">
            AI can be mistaken. Check the cited pages. The answer covers only
            the shared passages, not the whole document.
          </p>
          {suggestions.length > 0 ? (
            <div
              className="assistant-chat-suggestions"
              aria-labelledby="assistant-chat-suggestions-title"
              role="group"
            >
              <h5 id="assistant-chat-suggestions-title">Next steps</h5>
              <ul>
                {suggestions.map((suggestion) => {
                  const { title, detail } = describeSuggestion(suggestion);
                  const open = pendingSuggestion?.id === suggestion.id;
                  return (
                    <li key={suggestion.id} data-open={open || undefined}>
                      <button
                        className="assistant-chat-suggestion"
                        type="button"
                        aria-expanded={open}
                        disabled={suggestionBusy}
                        onClick={() => {
                          setSuggestionResult(null);
                          setPendingSuggestion(open ? null : suggestion);
                        }}
                      >
                        <span>{title}</span>
                        {suggestion.origin === 'ai' ? (
                          <span className="assistant-local-badge">AI</span>
                        ) : null}
                      </button>
                      {open ? (
                        <div className="assistant-chat-suggestion-preview">
                          <p className="assistant-hint">{detail}</p>
                          {suggestion.kind === 'add_note' ? (
                            <blockquote>{suggestion.note}</blockquote>
                          ) : null}
                          <div className="assistant-actions">
                            <button
                              className="text-button"
                              type="button"
                              disabled={suggestionBusy}
                              onClick={() => setPendingSuggestion(null)}
                            >
                              Cancel
                            </button>
                            <button
                              className="primary-button"
                              type="button"
                              disabled={suggestionBusy}
                              onClick={() => void applySuggestion(suggestion)}
                            >
                              {suggestion.kind === 'add_note'
                                ? 'Add note'
                                : 'Download'}
                            </button>
                          </div>
                        </div>
                      ) : null}
                    </li>
                  );
                })}
              </ul>
              {suggestionResult ? (
                <p
                  className={
                    suggestionResult.kind === 'success'
                      ? 'assistant-success'
                      : 'assistant-error'
                  }
                  role={suggestionResult.kind === 'error' ? 'alert' : 'status'}
                >
                  {suggestionResult.text}
                </p>
              ) : null}
            </div>
          ) : null}
        </section>
      ) : null}
    </>
  );
}

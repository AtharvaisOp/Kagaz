# Phase 7B: AI Chat asks first, then suggests next steps

## Why

In production, people typed a question, pressed "Find passages locally", had
to tick passages by hand, pressed "Review context" and then "Share and
Generate". In practice the passage they cared about was often missing from
what reached the AI:

- the question was also the keyword query, and nothing was pre-selected;
- each shared passage was the 420-character search excerpt, so the relevant
  sentence was often cut off;
- every search counted as a "document change" (the revision included the
  result list), which silently cleared the selection;
- the Groq Free Plan ceiling counted one token per request byte, which left
  room for only about 800 characters of passages, so larger selections were
  rejected anyway.

After an answer, the dialog offered nothing to do with it.

## Flow now

1. **Ask about this PDF**, then **Find passages**. Search still runs only in
   the browser.
2. Kagaz pre-selects passages: text the user had selected in the PDF when the
   assistant opened comes first; the viewed page is added only when the search
   found nothing on it; then the best-ranked results, at most two per page,
   within five passages and a 4,800-byte budget (UTF-8, so non-Latin text is
   counted honestly). Whole indexed chunks (up to 1,100 characters) are shared
   instead of the 420-character excerpts.
3. The list of passages, with checkboxes and their full text, sits directly
   above **Ask AI**. Pressing **Ask AI** is the approval. The request is built
   from exactly the checked passages shown and is re-verified before it is
   sent and when the answer returns, as before.
4. Under the answer, **Next steps** offers:
   - **Add a note on page N**: the answer (or the model's short summary) is
     added as a text annotation on a cited page, through the same validation
     and executor as the Edit PDF mode; Undo removes it.
   - **Download cited pages as a PDF**: uses the normal Extract pages export
     (current edits included), with the same export blocks.
     Each step opens a short preview and needs an explicit click. Steps tagged
     **AI** came from the model; the others are derived from the citations.

## AI-proposed actions

The model's JSON schema gained `suggestedActions` (at most three of
`go_to_page`, `add_note`, `extract_pages`). They are suggestions only:

- the server drops any suggestion that is malformed, does not reference one of
  the answer's citations, or carries note text that is not printable ASCII of
  at most 200 characters; a bad suggestion never discards a verified answer;
- the browser repeats those checks, maps the passage to its current page and
  runs the edit through `validateAssistantOperation` before applying;
- deletion, rotation, watermarking and anything else that changes the
  document are not suggestible.

## Token ceiling

`estimateBodyTokens` now counts half a token per UTF-8 byte of the request
body, with a 512-token framing allowance (was one token per byte plus 2,048).
GPT-OSS averages about four bytes per token for English and rarely fewer than
two for other scripts, so the ceiling is still conservative, and the ledger
still settles on Groq's reported usage. About 6,000 bytes of passages now fit
the 6,000-token Free Plan request cap.

## Diagnosing provider failures

A Groq 403 in production was logged with only the status. The provider now
reads at most 4 KB of an error body and logs only `error.code` or
`error.type` when it is identifier-shaped (for example `permission_denied`).
Messages are never read into logs because they can echo request text.

## Verification

- Unit tests: auto-pick order, caps and UTF-8 budget; selection passages;
  ASCII notes; suggestion building; client and server suggestion validation;
  provider error-code extraction.
- `verify-phase6c.mjs` (Firebase emulators and mock Groq) now drives Find
  passages, then Ask AI, asserts the transmitted passages equal the checked
  ones shown, and applies a suggested note. It passed locally with all 18
  scenarios once its Google popup step was swapped for the existing emulator
  `login()` helper, because this container cannot reach `apis.google.com`;
  CI runs the popup unchanged.
- `verify-phase6a.mjs` and `verify-phase6b.mjs` pass.

The gptTaste skill is not available in this environment. The UI follows
`design.md` and the existing assistant styles: 1px hairline borders, mono
labels, an orange accent for selected passages and focus, and a 140 ms reveal
that is disabled under `prefers-reduced-motion`.

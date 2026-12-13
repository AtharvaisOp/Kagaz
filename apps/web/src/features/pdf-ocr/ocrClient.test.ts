import { afterEach, describe, expect, it, vi } from 'vitest';
import { readOcrMetadata, uploadOcr } from './ocrClient';
const SKIP = {
  language: 'eng',
  mode: 'skip',
  deskew: false,
  rotate: false,
} as const;
const input = new TextEncoder().encode('%PDF-1.7 current workspace');
const output = new TextEncoder().encode(
  '%PDF-1.7 a larger searchable derivative',
);
function headers() {
  return new Headers({
    'Content-Type': 'application/pdf',
    'X-Kagaz-Original-Bytes': String(input.length),
    'X-Kagaz-Output-Bytes': String(output.length),
    'X-Kagaz-Pages': '3',
    'X-Kagaz-Ocr-Language': 'eng',
    'X-Kagaz-Pages-Ocred': '2',
    'X-Kagaz-Pages-Skipped': '1',
  });
}
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});
describe('explicit OCR upload and trusted response', () => {
  it('sends fixed option fields and rejects a response for different options', async () => {
    const force = { ...SKIP, mode: 'force', deskew: true } as const;
    const fetchMock = vi.fn<typeof fetch>().mockImplementation(() => {
      const h = headers();
      h.set('X-Kagaz-Ocr-Mode', 'force');
      h.set('X-Kagaz-Ocr-Deskew', 'true');
      h.set('X-Kagaz-Ocr-Rotate', 'false');
      return Promise.resolve(new Response(output, { headers: h }));
    });
    vi.stubGlobal('fetch', fetchMock);
    const result = await uploadOcr(
      input,
      force,
      new AbortController().signal,
      () => {},
    );
    expect(result.metadata).toMatchObject({
      mode: 'force',
      deskew: true,
      annotationsRestored: 0,
    });
    const body = fetchMock.mock.calls[0]![1]?.body;
    if (!(body instanceof FormData)) throw new Error('body');
    expect(Object.fromEntries([...body.entries()].slice(1))).toEqual({
      language: 'eng',
      mode: 'force',
      deskew: 'true',
      rotate: 'false',
    });
    await expect(
      uploadOcr(
        input,
        { ...force, mode: 'redo', deskew: false },
        new AbortController().signal,
        () => {},
      ),
    ).rejects.toThrow('incomplete');
    await expect(
      uploadOcr(
        input,
        { ...force, mode: 'redo' },
        new AbortController().signal,
        () => {},
      ),
    ).rejects.toThrow('Deskew is not available');
  });
  it('reports a friendly client deadline while preserving explicit cancellation', async () => {
    const deadline = new AbortController();
    deadline.abort(new DOMException('Timed out', 'TimeoutError'));
    vi.spyOn(AbortSignal, 'timeout').mockReturnValue(deadline.signal);
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(deadline.signal.reason));
    await expect(
      uploadOcr(input, SKIP, new AbortController().signal, () => {}),
    ).rejects.toThrow('OCR took too long');
  });
  it('uploads only the flattened derivative and English choice, then validates a larger download', async () => {
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValue(new Response(output, { headers: headers() }));
    vi.stubGlobal('fetch', fetchMock);
    const processing = vi.fn();
    const result = await uploadOcr(
      input,
      SKIP,
      new AbortController().signal,
      processing,
      'https://api.example/',
    );
    expect(result.bytes).toEqual(output);
    expect(result.metadata.pagesOcred).toBe(2);
    expect(processing).toHaveBeenCalledOnce();
    const [url, options] = fetchMock.mock.calls[0]!;
    expect(url).toBe('https://api.example/tools/ocr');
    expect(options?.credentials).toBe('omit');
    expect(options?.redirect).toBe('error');
    expect(options?.referrerPolicy).toBe('no-referrer');
    const body = options?.body;
    if (!(body instanceof FormData)) throw new Error('body');
    expect([...body.keys()]).toEqual(['file', 'language']);
    expect(body.get('language')).toBe('eng');
    const file = body.get('file');
    if (!(file instanceof File)) throw new Error('file');
    expect(file.name).toBe('workspace.pdf');
    expect(new Uint8Array(await file.arrayBuffer())).toEqual(input);
  });
  it.each([
    ['X-Kagaz-Pages', '21'],
    ['X-Kagaz-Pages-Ocred', '0'],
    ['X-Kagaz-Pages-Skipped', '2'],
    ['X-Kagaz-Ocr-Language', 'auto'],
    ['X-Kagaz-Output-Bytes', '41943041'],
    ['X-Kagaz-Original-Bytes', '999'],
  ])('rejects inconsistent metadata %s=%s', (key, value) => {
    const h = headers();
    h.set(key, value);
    expect(() => readOcrMetadata(h, input.length, output.length, SKIP)).toThrow(
      'incomplete',
    );
  });
  it.each([
    'server-busy',
    'ocr-failed',
    'no-ocr-needed',
    'unsupported-language',
    'file-too-large',
    'processing-timeout',
  ])('uses safe messages for %s, never stderr or OCR text', async (code) => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(
        new Response(
          JSON.stringify({
            error: { code, message: 'native-secret OCR text /tmp/path' },
          }),
          { status: 500 },
        ),
      ),
    );
    await expect(
      uploadOcr(input, SKIP, new AbortController().signal, () => {}),
    ).rejects.not.toThrow('native-secret');
  });
  it('rejects oversized exports without a network request', async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    await expect(
      uploadOcr(
        new Uint8Array(10 * 1024 * 1024 + 1),
        SKIP,
        new AbortController().signal,
        () => {},
      ),
    ).rejects.toThrow('10 MiB');
    expect(fetchMock).not.toHaveBeenCalled();
  });
  it.each([
    ['encrypted', 'password protection'],
    ['page-limit', '20 pages'],
    ['interactive-forms', 'interactive form'],
    ['annotations', 'restores annotations locally'],
    ['unsafe-structure', 'external links'],
    ['page-dimensions', '14 inches'],
    ['image-budget', '16 megapixels'],
    ['raster-budget', '400 DPI'],
    ['resource-budget', 'complex'],
    ['unreadable-pdf', 'could not read'],
    ['text-inventory', 'text inventory'],
    ['inspection-rejected', 'cannot safely accept'],
  ])(
    'explains the confirmed OCR rejection %s using local copy',
    async (reason, message) => {
      vi.stubGlobal(
        'fetch',
        vi.fn().mockResolvedValue(
          new Response(
            JSON.stringify({
              error: {
                code: 'unsupported-pdf',
                reason,
                message: 'native-secret /tmp/private.pdf',
              },
            }),
            { status: 422 },
          ),
        ),
      );
      await expect(
        uploadOcr(input, SKIP, new AbortController().signal, () => {}),
      ).rejects.toThrow(message);
    },
  );
  it.each([
    '/tmp/private.pdf',
    '__proto__',
    'constructor',
    { text: 'native-secret' },
    null,
  ])('ignores an unrecognized OCR reason %#', async (reason) => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(
        new Response(
          JSON.stringify({
            error: {
              code: 'unsupported-pdf',
              reason,
              message: 'native-secret',
            },
          }),
          { status: 422 },
        ),
      ),
    );
    await expect(
      uploadOcr(input, SKIP, new AbortController().signal, () => {}),
    ).rejects.toThrow('OCR cannot safely accept this PDF');
  });
  it('does not let an unrelated error carry a misleading OCR reason', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(
        new Response(
          JSON.stringify({
            error: { code: 'server-busy', reason: 'encrypted' },
          }),
          { status: 503 },
        ),
      ),
    );
    await expect(
      uploadOcr(input, SKIP, new AbortController().signal, () => {}),
    ).rejects.toThrow('server is busy');
  });
  it.each([
    'missing-metadata',
    'wrong-type',
    'invalid-header',
    'too-many-bytes',
    'truncated',
  ])('rejects unsafe download %s', async (kind) => {
    const h = headers();
    if (kind === 'missing-metadata') h.delete('X-Kagaz-Pages');
    if (kind === 'wrong-type') h.set('Content-Type', 'text/html');
    const bytes =
      kind === 'invalid-header'
        ? new Uint8Array(output.length)
        : kind === 'too-many-bytes'
          ? new Uint8Array(output.length + 1)
          : kind === 'truncated'
            ? output.slice(0, 10)
            : output;
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(new Response(bytes, { headers: h })),
    );
    await expect(
      uploadOcr(input, SKIP, new AbortController().signal, () => {}),
    ).rejects.toThrow();
  });
  it('reports network failure and forwards cancellation to fetch', async () => {
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockRejectedValue(new Error('network-secret'));
    vi.stubGlobal('fetch', fetchMock);
    await expect(
      uploadOcr(input, SKIP, new AbortController().signal, () => {}),
    ).rejects.toThrow('Check your connection');
    const controller = new AbortController();
    fetchMock.mockImplementation((_url, options) => {
      expect(options?.signal?.aborted).toBe(true);
      return Promise.reject(new DOMException('Aborted', 'AbortError'));
    });
    controller.abort();
    await expect(
      uploadOcr(input, SKIP, controller.signal, () => {}),
    ).rejects.toMatchObject({ name: 'AbortError' });
  });
});

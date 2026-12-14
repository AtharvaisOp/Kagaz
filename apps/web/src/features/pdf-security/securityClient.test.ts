import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  passwordProblem,
  readProtectionMetadata,
  unlockedFileName,
  uploadProtection,
  uploadUnlock,
  validateProtection,
} from './securityClient';

const output = new TextEncoder().encode('%PDF-1.7 protected fixture');
function headers(extra: Record<string, string> = {}, originalBytes = 4) {
  return new Headers({
    'Content-Type': 'application/pdf',
    'X-Kagaz-Original-Bytes': String(originalBytes),
    'X-Kagaz-Output-Bytes': String(output.length),
    'X-Kagaz-Pages': '3',
    ...extra,
  });
}

afterEach(() => vi.unstubAllGlobals());

describe('password rules', () => {
  it('matches the server limits', () => {
    expect(passwordProblem('')).toMatch(/Enter/);
    expect(passwordProblem('secret')).toBeNull();
    expect(passwordProblem(' spaced ')).toBeNull();
    expect(passwordProblem('x'.repeat(127))).toBeNull();
    expect(passwordProblem('x'.repeat(128))).toMatch(/127/);
    expect(passwordProblem('é'.repeat(64))).toMatch(/127/);
    expect(passwordProblem('a\tb')).toMatch(/control/);
    expect(passwordProblem('a\nb')).toMatch(/control/);
  });

  it('requires matching confirmation and a distinct optional owner password', () => {
    expect(validateProtection('one', 'one', '')).toEqual({
      user: null,
      confirm: null,
      owner: null,
    });
    expect(validateProtection('one', 'two', '').confirm).toMatch(/match/);
    expect(validateProtection('one', 'one', 'one').owner).toMatch(/different/);
    expect(validateProtection('one', 'one', 'own').owner).toBeNull();
  });

  it('names unlocked files locally', () => {
    expect(unlockedFileName('Report.PDF')).toBe('Report-unlocked.pdf');
    expect(unlockedFileName('.pdf')).toBe('document-unlocked.pdf');
  });
});

describe('protect and unlock transport', () => {
  it('validates protection metadata', () => {
    expect(
      readProtectionMetadata(
        headers({ 'X-Kagaz-Encryption': 'aes-256' }),
        4,
        output.length,
      ),
    ).toEqual({
      originalBytes: 4,
      outputBytes: output.length,
      pages: 3,
      encryption: 'aes-256',
    });
    expect(() =>
      readProtectionMetadata(
        headers({ 'X-Kagaz-Encryption': 'rc4' }),
        4,
        output.length,
      ),
    ).toThrow('incomplete');
    expect(() =>
      readProtectionMetadata(
        headers({ 'X-Kagaz-Encryption': 'aes-256' }),
        5,
        output.length,
      ),
    ).toThrow('incomplete');
  });

  it('sends the password and fixed permission fields, omitting an empty owner password', async () => {
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(
      new Response(output, {
        headers: headers({ 'X-Kagaz-Encryption': 'aes-256' }),
      }),
    );
    vi.stubGlobal('fetch', fetchMock);
    const result = await uploadProtection(
      new Uint8Array([1, 2, 3, 4]),
      {
        userPassword: 'open me',
        ownerPassword: '',
        permissions: {
          print: true,
          copy: false,
          modify: false,
          annotate: true,
        },
      },
      new AbortController().signal,
      () => {},
      'https://api.example',
    );
    const [url, options] = fetchMock.mock.calls[0]!;
    expect(url).toBe('https://api.example/tools/protect');
    const body = options?.body;
    if (!(body instanceof FormData)) throw new Error('Expected form data');
    expect([...body.keys()]).toEqual([
      'file',
      'userPassword',
      'print',
      'copy',
      'modify',
      'annotate',
    ]);
    expect(body.get('userPassword')).toBe('open me');
    expect(body.get('copy')).toBe('false');
    expect(result.metadata.encryption).toBe('aes-256');
  });

  it('unlocks without sending the real filename and maps a wrong password', async () => {
    const file = new File(['%PDF'], 'tax-return.pdf', {
      type: 'application/pdf',
    });
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(
        Response.json(
          {
            error: {
              code: 'wrong-password',
              message: 'Server text is never shown',
            },
          },
          { status: 422 },
        ),
      )
      .mockResolvedValueOnce(new Response(output, { headers: headers() }));
    vi.stubGlobal('fetch', fetchMock);
    await expect(
      uploadUnlock(file, 'guess', new AbortController().signal, () => {}),
    ).rejects.toThrow('That password is incorrect');
    const result = await uploadUnlock(
      file,
      'right',
      new AbortController().signal,
      () => {},
    );
    expect(result.metadata.pages).toBe(3);
    const body = fetchMock.mock.calls[1]![1]?.body;
    if (!(body instanceof FormData)) throw new Error('Expected form data');
    expect([...body.keys()]).toEqual(['file', 'password']);
    const uploaded = body.get('file');
    if (!(uploaded instanceof File)) throw new Error('Expected a file part');
    expect(uploaded.name).toBe('selected-document.pdf');
  });
});

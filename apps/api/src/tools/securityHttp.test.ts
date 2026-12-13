import { once } from 'node:events';
import { mkdtemp, readdir, rm } from 'node:fs/promises';
import type { Server } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { PDFDocument } from 'pdf-lib';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createApp } from '../app.js';
import { ToolService } from './service.js';

const qpdf = process.env.QPDF_PATH ?? 'qpdf';
const origin = 'http://localhost:5173';
let root: string, server: Server | undefined, tools: ToolService | undefined;
let pdf: Uint8Array;
beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), 'kagaz-security-http-'));
  const doc = await PDFDocument.create();
  doc.addPage().drawText('Confidential');
  doc.addPage();
  pdf = await doc.save();
});
afterEach(async () => {
  await tools?.shutdown();
  if (server) {
    server.closeAllConnections();
    await new Promise<void>((resolve) => server?.close(() => resolve()));
  }
  expect(await readdir(root)).toEqual([]);
  await rm(root, { recursive: true, force: true });
  server = tools = undefined;
  vi.restoreAllMocks();
});

async function start() {
  tools = new ToolService({ tempRoot: root, qpdf });
  server = createApp([origin], tools).listen(0, '127.0.0.1');
  await once(server, 'listening');
  const address = server.address();
  if (!address || typeof address === 'string') throw new Error('No address');
  return `http://127.0.0.1:${address.port}`;
}

function protectForm(
  bytes: Uint8Array,
  fields: Record<string, string> = {
    userPassword: 'open sesame',
    print: 'true',
    copy: 'false',
    modify: 'false',
    annotate: 'true',
  },
) {
  const body = new FormData();
  body.append(
    'file',
    new Blob([bytes.slice()], { type: 'application/pdf' }),
    'a.pdf',
  );
  for (const [name, value] of Object.entries(fields)) body.append(name, value);
  return body;
}

function unlockForm(bytes: Uint8Array, password: string) {
  const body = new FormData();
  body.append(
    'file',
    new Blob([bytes.slice()], { type: 'application/pdf' }),
    'a.pdf',
  );
  body.append('password', password);
  return body;
}

describe('protect and unlock HTTP boundary', () => {
  it('protects, rejects a wrong password without echoing it, then unlocks', async () => {
    const warn = vi.spyOn(console, 'warn');
    const url = await start();
    const protectedResponse = await fetch(`${url}/tools/protect`, {
      method: 'POST',
      body: protectForm(pdf),
      headers: { Origin: origin },
    });
    expect(protectedResponse.status).toBe(200);
    expect(protectedResponse.headers.get('x-kagaz-encryption')).toBe('aes-256');
    expect(protectedResponse.headers.get('x-kagaz-pages')).toBe('2');
    expect(protectedResponse.headers.get('cache-control')).toBe('no-store');
    expect(
      protectedResponse.headers.get('access-control-expose-headers'),
    ).toContain('X-Kagaz-Encryption');
    const encrypted = new Uint8Array(await protectedResponse.arrayBuffer());
    expect(Number(protectedResponse.headers.get('x-kagaz-output-bytes'))).toBe(
      encrypted.byteLength,
    );
    await expect(PDFDocument.load(encrypted)).rejects.toThrow(/encrypted/i);

    const wrong = await fetch(`${url}/tools/unlock`, {
      method: 'POST',
      body: unlockForm(encrypted, 'not-the-password'),
    });
    expect(wrong.status).toBe(422);
    const wrongBody = await wrong.text();
    expect(JSON.parse(wrongBody)).toMatchObject({
      error: { code: 'wrong-password' },
    });
    expect(wrongBody).not.toContain('not-the-password');
    expect(wrongBody).not.toContain('qpdf');
    expect(JSON.stringify(warn.mock.calls)).not.toContain('not-the-password');

    const unlocked = await fetch(`${url}/tools/unlock`, {
      method: 'POST',
      body: unlockForm(encrypted, 'open sesame'),
    });
    expect(unlocked.status).toBe(200);
    expect(unlocked.headers.get('x-kagaz-pages')).toBe('2');
    const plain = await PDFDocument.load(
      new Uint8Array(await unlocked.arrayBuffer()),
    );
    expect(plain.getPageCount()).toBe(2);
    expect(JSON.stringify(warn.mock.calls)).not.toContain('open sesame');
  }, 30_000);

  it('rejects invalid passwords and malformed security fields', async () => {
    const url = await start();
    const cases: [Record<string, string>, number, string][] = [
      [
        {
          userPassword: 'a\u0001b',
          print: 'true',
          copy: 'true',
          modify: 'true',
          annotate: 'true',
        },
        400,
        'invalid-password',
      ],
      [
        {
          userPassword: 'x'.repeat(300),
          print: 'true',
          copy: 'true',
          modify: 'true',
          annotate: 'true',
        },
        400,
        'invalid-password',
      ],
      [
        {
          userPassword: 'same',
          ownerPassword: 'same',
          print: 'true',
          copy: 'true',
          modify: 'true',
          annotate: 'true',
        },
        400,
        'invalid-password',
      ],
      [
        { userPassword: 'ok', print: 'true', copy: 'true', modify: 'true' },
        400,
        'invalid-request',
      ],
      [
        {
          userPassword: 'ok',
          print: 'yes',
          copy: 'true',
          modify: 'true',
          annotate: 'true',
        },
        400,
        'invalid-request',
      ],
      [
        {
          userPassword: 'ok',
          preset: 'balanced',
          print: 'true',
          copy: 'true',
          modify: 'true',
          annotate: 'true',
        },
        400,
        'invalid-request',
      ],
    ];
    for (const [fields, status, code] of cases) {
      const response = await fetch(`${url}/tools/protect`, {
        method: 'POST',
        body: protectForm(pdf, fields),
      });
      expect(response.status).toBe(status);
      expect(await response.json()).toMatchObject({ error: { code } });
    }
    const repeated = unlockForm(pdf, 'one');
    repeated.append('password', 'two');
    const repeatedResponse = await fetch(`${url}/tools/unlock`, {
      method: 'POST',
      body: repeated,
    });
    expect(repeatedResponse.status).toBe(400);
    const notEncrypted = await fetch(`${url}/tools/unlock`, {
      method: 'POST',
      body: unlockForm(pdf, 'anything'),
    });
    expect(notEncrypted.status).toBe(422);
    expect(await notEncrypted.json()).toMatchObject({
      error: { code: 'not-encrypted' },
    });
  }, 30_000);
});

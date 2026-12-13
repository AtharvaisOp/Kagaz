import { mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { PDFArray, PDFDict, PDFDocument, PDFName, PDFNumber } from 'pdf-lib';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createScan } from './fixtures/createScan.js';
import { ocrPdf } from './ocr.js';
import { runNative } from './nativeRunner.js';
import { createTempWorkspace } from './workspace.js';

const binaries = {
  qpdf: process.env.QPDF_PATH ?? 'qpdf',
  ocrmypdf: process.env.OCRMYPDF_PATH ?? 'ocrmypdf',
  python: process.env.OCR_PYTHON_PATH ?? 'python3',
};
let root: string;
beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), 'kagaz-ocr-test-'));
});
afterEach(async () => {
  expect(await readdir(root)).toEqual([]);
  await rm(root, { recursive: true, force: true });
});
describe('real OCRmyPDF searchable output', () => {
  it.each([
    { name: 'clean black text', pages: 1 },
    { name: 'slightly rotated scan', quality: 'rotated' as const },
    { name: 'ten-page scan', pages: 10 },
    { name: 'mixed digital and scanned', digital: true, pages: 2 },
    { name: 'flattened graphic annotation and signature', marks: true },
    { name: 'scan plus blank page', blank: true },
    { name: 'reasonable low-quality scan', quality: 'low-quality' as const },
    { name: 'workspace cardinal rotation', rotation: 90 },
  ])(
    'validates $name and preserves visible content',
    async (fixture) => {
      const workspace = await createTempWorkspace(root);
      try {
        const input = await createScan(fixture);
        await writeFile(workspace.input, input);
        const start = performance.now();
        const result = await ocrPdf(
          workspace.input,
          workspace.output,
          new AbortController().signal,
          binaries,
        );
        const bytes = await readFile(result.path);
        expect(
          (
            await PDFDocument.load(bytes, { throwOnInvalidObject: true })
          ).getPageCount(),
        ).toBe(result.metadata.pages);
        expect(result.metadata.pagesOcred).toBe(fixture.pages ?? 1);
        expect(result.metadata.pagesSkipped).toBe(
          Number('digital' in fixture && fixture.digital) +
            Number('blank' in fixture && fixture.blank),
        );
        console.log(
          JSON.stringify({
            fixture: fixture.name,
            input: input.length,
            output: bytes.length,
            milliseconds: Math.round(performance.now() - start),
          }),
        );
      } finally {
        await workspace.cleanup();
      }
    },
    120_000,
  );
  it.each(['digital', 'blank'])(
    'does not rewrite a wholly %s PDF',
    async (kind) => {
      const workspace = await createTempWorkspace(root);
      try {
        const doc = await PDFDocument.create();
        const page = doc.addPage();
        if (kind === 'digital') page.drawText('Usable digital text');
        await writeFile(workspace.input, await doc.save());
        await expect(
          ocrPdf(
            workspace.input,
            workspace.output,
            new AbortController().signal,
            binaries,
          ),
        ).rejects.toMatchObject({ code: 'no-ocr-needed' });
      } finally {
        await workspace.cleanup();
      }
    },
    30_000,
  );
  it('preserves an inert internal link, border style and grayscale color while adding OCR to its scanned page', async () => {
    const workspace = await createTempWorkspace(root);
    try {
      const source = await PDFDocument.load(await createScan());
      const page = source.getPage(0);
      page.node.set(
        PDFName.of('Annots'),
        source.context.obj([
          {
            Type: 'Annot',
            Subtype: 'Link',
            Rect: [20, 20, 150, 60],
            Border: [0, 0, 0],
            BS: { Type: 'Border', W: 1, S: 'D', D: [3, 2] },
            C: [0.25],
            A: { S: 'GoTo', D: [page.ref, 'Fit'] },
          },
        ]),
      );
      await writeFile(workspace.input, await source.save());
      const result = await ocrPdf(
        workspace.input,
        workspace.output,
        new AbortController().signal,
        binaries,
      );
      expect(result.metadata.pagesOcred).toBe(1);
      const output = await PDFDocument.load(await readFile(result.path));
      const link = output.getPage(0).node.Annots()!.lookup(0, PDFDict);
      expect(link.get(PDFName.of('Subtype'))).toEqual(PDFName.of('Link'));
      expect(
        link.lookup(PDFName.of('BS'), PDFDict).get(PDFName.of('S')),
      ).toEqual(PDFName.of('D'));
      expect(
        link.lookup(PDFName.of('C'), PDFArray).lookup(0, PDFNumber).asNumber(),
      ).toBe(0.25);
      expect(
        link.lookup(PDFName.of('A'), PDFDict).get(PDFName.of('S')),
      ).toEqual(PDFName.of('GoTo'));
    } finally {
      await workspace.cleanup();
    }
  }, 120_000);
  const extractText = async (path: string) => {
    const result = await runNative({
      executable: binaries.python,
      args: [
        '-c',
        'import sys\nfrom pdfminer.high_level import extract_text\nprint(extract_text(sys.argv[1]))',
        path,
      ],
      cwd: root,
      signal: new AbortController().signal,
    });
    expect(result.exitCode).toBe(0);
    return result.stdout.toLowerCase();
  };
  it('redo OCR recognizes a scanned page that also has digital text, which skip mode leaves alone', async () => {
    const workspace = await createTempWorkspace(root);
    try {
      await writeFile(workspace.input, await createScan({ mixed: true }));
      await expect(
        ocrPdf(
          workspace.input,
          workspace.output,
          new AbortController().signal,
          binaries,
        ),
      ).rejects.toMatchObject({ code: 'no-ocr-needed' });
      const result = await ocrPdf(
        workspace.input,
        workspace.output,
        new AbortController().signal,
        binaries,
        { language: 'eng', mode: 'redo', deskew: false, rotate: false },
      );
      expect(result.metadata).toMatchObject({
        mode: 'redo',
        pagesOcred: 1,
        pagesSkipped: 0,
      });
      const text = await extractText(result.path);
      expect(text).toContain('digital caption');
      expect(text.replace(/\s+/g, '').length).toBeGreaterThan(40);
    } finally {
      await workspace.cleanup();
    }
  }, 180_000);
  it('force OCR rasterizes and recognizes every page, including digital ones', async () => {
    const workspace = await createTempWorkspace(root);
    try {
      await writeFile(
        workspace.input,
        await createScan({ digital: true, pages: 1 }),
      );
      const result = await ocrPdf(
        workspace.input,
        workspace.output,
        new AbortController().signal,
        binaries,
        { language: 'eng', mode: 'force', deskew: true, rotate: false },
      );
      expect(result.metadata).toMatchObject({
        mode: 'force',
        deskew: true,
        pages: 2,
        pagesOcred: 2,
        pagesSkipped: 0,
      });
      expect(await extractText(result.path)).toContain('digital text');
    } finally {
      await workspace.cleanup();
    }
  }, 180_000);
  it('deskews a slightly rotated scan and corrects an upside-down page', async () => {
    const workspace = await createTempWorkspace(root);
    try {
      await writeFile(
        workspace.input,
        await createScan({ quality: 'rotated' }),
      );
      const deskewed = await ocrPdf(
        workspace.input,
        workspace.output,
        new AbortController().signal,
        binaries,
        { language: 'eng', mode: 'skip', deskew: true, rotate: false },
      );
      expect(deskewed.metadata.pagesOcred).toBe(1);
      await rm(workspace.output);
      await writeFile(workspace.input, await createScan({ upsideDown: true }));
      const rotated = await ocrPdf(
        workspace.input,
        workspace.output,
        new AbortController().signal,
        binaries,
        { language: 'eng', mode: 'skip', deskew: false, rotate: true },
      );
      expect(rotated.metadata).toMatchObject({ rotate: true, pagesOcred: 1 });
      const output = await PDFDocument.load(await readFile(rotated.path));
      expect(output.getPage(0).getRotation().angle % 360).toBe(180);
    } finally {
      await workspace.cleanup();
    }
  }, 240_000);
  it('refuses to combine redo OCR with deskew', async () => {
    const workspace = await createTempWorkspace(root);
    try {
      await writeFile(workspace.input, await createScan());
      await expect(
        ocrPdf(
          workspace.input,
          workspace.output,
          new AbortController().signal,
          binaries,
          { language: 'eng', mode: 'redo', deskew: true, rotate: false },
        ),
      ).rejects.toMatchObject({ code: 'invalid-request' });
    } finally {
      await workspace.cleanup();
    }
  }, 30_000);
  it('rejects malformed, encrypted and excessive-dimension inputs before OCR', async () => {
    const workspace = await createTempWorkspace(root);
    try {
      await writeFile(workspace.input, '%PDF-1.7\nmalformed');
      await expect(
        ocrPdf(
          workspace.input,
          workspace.output,
          new AbortController().signal,
          binaries,
        ),
      ).rejects.toMatchObject({ code: 'invalid-pdf' });
      const doc = await PDFDocument.create();
      doc.addPage([2000, 720]);
      await writeFile(workspace.input, await doc.save());
      await expect(
        ocrPdf(
          workspace.input,
          workspace.output,
          new AbortController().signal,
          binaries,
        ),
      ).rejects.toMatchObject({ code: 'unsupported-pdf' });
      const encrypted = await runNative({
        executable: binaries.qpdf,
        args: [
          '--encrypt',
          '',
          'owner',
          '256',
          '--',
          workspace.input,
          workspace.output,
        ],
        cwd: workspace.directory,
        signal: new AbortController().signal,
      });
      expect(encrypted.exitCode).toBe(0);
      await expect(
        ocrPdf(
          workspace.output,
          join(workspace.directory, 'encrypted-out.pdf'),
          new AbortController().signal,
          binaries,
        ),
      ).rejects.toMatchObject({ code: 'unsupported-pdf' });
    } finally {
      await workspace.cleanup();
    }
  }, 30_000);
});

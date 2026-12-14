import { PDFDocument, degrees } from 'pdf-lib';
import { describe, expect, it } from 'vitest';
import { applyCrop } from './applyCrop';

async function fixture() {
  const document = await PDFDocument.create();
  document.addPage([600, 800]);
  document.addPage([600, 800]).setRotation(degrees(90));
  document.addPage([600, 800]).setCropBox(50, 50, 500, 700);
  return document.save();
}

const box = (rect: { x: number; y: number; width: number; height: number }) => [
  rect.x,
  rect.y,
  rect.width,
  rect.height,
];

describe('applying a crop', () => {
  it('sets CropBox and TrimBox inside the visible box and keeps the MediaBox', async () => {
    const result = await applyCrop(await fixture(), {
      unit: 'pt',
      margins: { top: 10, right: 20, bottom: 30, left: 40 },
      scope: { kind: 'all' },
    });
    expect(result.croppedPages).toBe(3);
    const output = await PDFDocument.load(result.bytes);
    const [first, rotated, cropped] = output.getPages();
    expect(box(first!.getCropBox())).toEqual([40, 30, 540, 760]);
    expect(box(first!.getTrimBox())).toEqual([40, 30, 540, 760]);
    expect(box(first!.getMediaBox())).toEqual([0, 0, 600, 800]);
    expect(box(rotated!.getCropBox())).toEqual([10, 40, 560, 740]);
    expect(rotated!.getRotation().angle).toBe(90);
    // Margins are measured from the existing CropBox, not the MediaBox.
    expect(box(cropped!.getCropBox())).toEqual([90, 80, 440, 660]);
  });

  it('only touches the chosen range', async () => {
    const result = await applyCrop(await fixture(), {
      unit: 'mm',
      margins: { top: 10, right: 10, bottom: 10, left: 10 },
      scope: { kind: 'range', expression: '2' },
    });
    const pages = (await PDFDocument.load(result.bytes)).getPages();
    expect(box(pages[0]!.getCropBox())).toEqual([0, 0, 600, 800]);
    expect(pages[1]!.getCropBox().width).toBeCloseTo(600 - (20 * 72) / 25.4);
  });

  it('refuses a crop that leaves less than 36 pt', async () => {
    await expect(
      applyCrop(await fixture(), {
        unit: 'pt',
        margins: { top: 380, right: 0, bottom: 380, left: 0 },
        scope: { kind: 'all' },
      }),
    ).rejects.toThrow(/36 pt/);
  });
});

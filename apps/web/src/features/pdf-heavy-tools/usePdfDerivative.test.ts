import { describe, expect, it, vi } from 'vitest';
import {
  derivativeFile,
  handOffDerivative,
  type DerivativeResult,
} from './usePdfDerivative';

const PDF = new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d]);

describe('derivativeFile', () => {
  it('wraps result bytes as a named PDF File for the workspace loader', async () => {
    const file = derivativeFile({
      bytes: PDF,
      fileName: 'scan-searchable.pdf',
    });
    expect(file).toBeInstanceOf(File);
    expect(file.name).toBe('scan-searchable.pdf');
    expect(file.type).toBe('application/pdf');
    expect(new Uint8Array(await file.arrayBuffer())).toEqual(PDF);
  });
});

describe('handOffDerivative', () => {
  it('does nothing when no result is held', () => {
    const open = vi.fn(() => true);
    expect(handOffDerivative({ current: null }, open)).toBe(false);
    expect(open).not.toHaveBeenCalled();
  });

  it('keeps the result for Download when the user declines replacing the workspace', () => {
    const result: DerivativeResult = { bytes: PDF, fileName: 'a.pdf' };
    const holder = { current: result as DerivativeResult | null };
    const open = vi.fn(() => false);
    expect(handOffDerivative(holder, open)).toBe(false);
    expect(open).toHaveBeenCalledOnce();
    expect(holder.current).toBe(result);
  });

  it('releases its own reference once the workspace owns the file', () => {
    const holder = {
      current: { bytes: PDF, fileName: 'a.pdf' } as DerivativeResult | null,
    };
    let received: File | null = null;
    expect(
      handOffDerivative(holder, (file) => {
        received = file;
        return true;
      }),
    ).toBe(true);
    expect(holder.current).toBeNull();
    expect(received).toBeInstanceOf(File);
  });
});

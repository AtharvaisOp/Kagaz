import { describe, expect, it, vi } from 'vitest';
import { LocalOcrStore } from './localOcrStore';

describe('local OCR store', () => {
  it('notifies subscribers only when recognized text changes', () => {
    const store = new LocalOcrStore();
    const listener = vi.fn();
    store.subscribe(listener);
    store.set('a', 0, { status: 'has-text' });
    store.set('a', 2, { status: 'failed' });
    expect(listener).not.toHaveBeenCalled();
    store.set('a', 1, { status: 'recognized', text: { lines: [] } });
    expect(listener).toHaveBeenCalledTimes(1);
    expect(store.getRevision()).toBe(1);
    store.set('a', 1, { status: 'failed' });
    expect(listener).toHaveBeenCalledTimes(2);
    expect(store.getText('a', 1)).toBeNull();
    store.set('a', 1, { status: 'recognized', text: { lines: [] } });
    expect(store.getText('a', 0)).toBeNull();
    expect(store.getText('a', 1)).toEqual({ lines: [] });
  });

  it('forgets sources that left the workspace, including ids containing #', () => {
    const store = new LocalOcrStore();
    store.set('keep#1', 0, { status: 'has-text' });
    store.set('drop', 0, { status: 'failed' });
    store.retainSources(new Set(['keep#1']));
    expect(store.get('keep#1', 0)).not.toBeNull();
    expect(store.get('drop', 0)).toBeNull();
  });
});

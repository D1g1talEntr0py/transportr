import { beforeAll, vi } from 'vitest';

// Setup file for Vitest tests.
// Keep native Node environments faithful; only jsdom/browser-like environments receive
// objectURL shims, and they do so explicitly for the suites that need them.
beforeAll(() => {
  // Ensure AbortController and AbortSignal are properly available.
  if (!globalThis.AbortController) {
    globalThis.AbortController = AbortController;
  }

  if (!globalThis.AbortSignal) {
    globalThis.AbortSignal = AbortSignal;
  }

  const hasDom = typeof document !== 'undefined' && typeof document.createElement === 'function';
  if (!hasDom) {
    return;
  }

  // Setup URL object methods with vi spies for jsdom/browser-like tests.
  if (!globalThis.URL.createObjectURL || !vi.isMockFunction(globalThis.URL.createObjectURL)) {
    globalThis.URL.createObjectURL = vi.fn(() => 'blob:mock-url');
  }

  if (!globalThis.URL.revokeObjectURL || !vi.isMockFunction(globalThis.URL.revokeObjectURL)) {
    globalThis.URL.revokeObjectURL = vi.fn();
  }

  // Also set up global.URL for tests that access it directly.
  if (!global.URL) {
    global.URL = globalThis.URL;
  } else {
    if (!global.URL.createObjectURL || !vi.isMockFunction(global.URL.createObjectURL)) {
      global.URL.createObjectURL = vi.fn(() => 'blob:mock-url');
    }
    if (!global.URL.revokeObjectURL || !vi.isMockFunction(global.URL.revokeObjectURL)) {
      global.URL.revokeObjectURL = vi.fn();
    }
  }
});

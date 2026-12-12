import { defineConfig } from 'vite';

export default defineConfig({
  // Classic worker output ('iife'), so importScripts() works for OpenCV.js (Phase 3 finding).
  worker: { format: 'iife' },
  build: { target: 'es2022' },
  // No COOP/COEP headers: the single-threaded OpenCV.js build doesn't need cross-origin isolation.
});

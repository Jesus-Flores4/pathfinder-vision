import { defineConfig } from 'vite';

export default defineConfig({
  // Classic worker output: 'iife' is a classic script, so importScripts() stays available.
  worker: { format: 'iife' },
  build: { target: 'es2022' },
  // No COOP/COEP headers on purpose (requirement 8). The non-threaded build does not need cross-origin isolation.
});

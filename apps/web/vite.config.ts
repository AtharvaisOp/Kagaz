import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig, type Plugin } from 'vite';

const require = createRequire(import.meta.url);
const LANGUAGE_DATA_FILE = 'tessdata/eng.traineddata.gz';

/**
 * Serves the English Tesseract LSTM model (integer "best" variant, ~2.9 MB
 * gzipped) from Kagaz's own origin, in development and in the build output.
 * tesseract.js would otherwise fetch it from a public CDN.
 */
function localOcrLanguageData(): Plugin {
  const source = () =>
    readFileSync(
      require.resolve('@tesseract.js-data/eng/4.0.0_best_int/eng.traineddata.gz'),
    );
  return {
    name: 'kagaz-local-ocr-language-data',
    configureServer(server) {
      server.middlewares.use(`/${LANGUAGE_DATA_FILE}`, (_request, response) => {
        response.setHeader('Content-Type', 'application/octet-stream');
        response.setHeader('Cache-Control', 'no-cache');
        response.end(source());
      });
    },
    generateBundle() {
      this.emitFile({
        type: 'asset',
        fileName: LANGUAGE_DATA_FILE,
        source: source(),
      });
    },
  };
}

export default defineConfig({
  plugins: [react(), tailwindcss(), localOcrLanguageData()],
  server: {
    proxy: {
      '/tools': { target: 'http://localhost:4000', changeOrigin: false },
      '/assistant': { target: 'http://localhost:4000', changeOrigin: false },
    },
  },
  build: {
    // PDF.js is intentionally loaded only after a document is selected.
    chunkSizeWarningLimit: 700,
  },
});

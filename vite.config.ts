import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { defineConfig } from 'vite';

export default defineConfig({
  plugins: [
    {
      name: 'emit-content-styles',
      generateBundle() {
        this.emitFile({
          type: 'asset',
          fileName: 'assets/contentStyles.css',
          source: readFileSync(resolve(__dirname, 'src/content/contentStyles.css'), 'utf8'),
        });
      },
    },
  ],
  build: {
    emptyOutDir: true,
    outDir: 'dist',
    rollupOptions: {
      input: {
        sidepanel: resolve(__dirname, 'index.html'),
        contentScript: resolve(__dirname, 'src/content/contentScript.ts'),
        serviceWorker: resolve(__dirname, 'src/background/serviceWorker.ts'),
      },
      output: {
        entryFileNames: ({ name }) => {
          if (name === 'contentScript') return 'assets/contentScript.js';
          if (name === 'serviceWorker') return 'assets/serviceWorker.js';
          return 'assets/[name].js';
        },
        chunkFileNames: 'assets/[name].js',
        assetFileNames: 'assets/[name][extname]',
      },
    },
  },
});

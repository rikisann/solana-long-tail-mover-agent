import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';
import { handleApi } from './server/api.js';

try {
  process.loadEnvFile();
} catch {
  // No .env file: the pipeline uses the free public CoinGecko API.
}

// Serves /api/* from the same dev server, so the CoinGecko key stays server-side.
const apiPlugin = {
  name: 'mover-api',
  configureServer(server) {
    server.middlewares.use(async (req, res, next) => {
      if (!(await handleApi(req, res))) next();
    });
  },
};

export default defineConfig({
  root: 'web',
  envDir: '..',
  plugins: [react(), apiPlugin],
  build: {
    outDir: '../dist',
    emptyOutDir: true,
    rollupOptions: {
      output: {
        // Separate long-lived vendor chunks so app updates don't re-download them.
        manualChunks: (id) => {
          if (!id.includes('node_modules')) return undefined;
          if (/@solana|@wallet-standard|bn\.js|bs58|borsh|buffer|rpc-websockets|superstruct|jayson/.test(id)) return 'solana';
          if (/react|scheduler/.test(id)) return 'react';
          return 'vendor';
        },
      },
    },
    chunkSizeWarningLimit: 600,
  },
  server: { port: 5173 },
});

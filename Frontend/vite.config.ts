import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  server: {
    host: true,
    port: 3000,
    strictPort: true,
    proxy: {
      '/api': {
        target: 'http://127.0.0.1:5001',
        changeOrigin: true,
        configure: (proxy) => {
          proxy.on('error', (_err, _req, res) => {
            if (res && !('headersSent' in res && res.headersSent)) {
              res.writeHead(503, { 'Content-Type': 'application/json' });
              res.end(
                JSON.stringify({
                  error:
                    'AIIMS backend server is not running on port 5001. Please start the backend with npm run dev in Backend/.',
                  code: 'BACKEND_OFFLINE',
                })
              );
            }
          });
        },
      },
    },
  },
  build: {
    chunkSizeWarningLimit: 1200,
    rollupOptions: {
      output: {
        // Function form assigns only the listed packages to each vendor chunk. The previous object
        // form pulled React (a dependency of @react-three/fiber) into vendor-three, which forced the
        // entry chunk to modulepreload all of three.js on every page (QA BUG-017). three.js is only
        // reached through React.lazy 3D scenes, so it now loads on demand.
        manualChunks(id: string) {
          const normalized = id.replace(/\\/g, '/');
          // Shared build helpers must not land in a lazily-used chunk, or the entry has to preload it.
          if (normalized.includes('vite/preload-helper') || normalized.includes('commonjsHelpers'))
            return 'vendor-react';
          if (!normalized.includes('/node_modules/')) return undefined;
          if (/\/node_modules\/(react|react-dom|scheduler)\//.test(normalized)) return 'vendor-react';
          if (normalized.includes('/node_modules/lucide-react/')) return 'vendor-icons';
          if (/\/node_modules\/(three|@react-three)\//.test(normalized)) return 'vendor-three';
          return undefined;
        }
      }
    }
  }
});

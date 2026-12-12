import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

function offlineProxyConfig(proxy) {
  proxy.on('error', (_err, _req, res) => {
    if (res && !res.headersSent) {
      res.writeHead(503, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ detail: 'Backend offline', offline: true }));
    }
  });
}

export default defineConfig({
  plugins: [react()],
  server: {
    port: 5173,
    open: true,
    proxy: {
      '/api': {
        target: 'http://localhost:8000',
        changeOrigin: true,
        configure: offlineProxyConfig,
      },
      '/files': {
        target: 'http://localhost:8000',
        changeOrigin: true,
        configure: offlineProxyConfig,
      },
    },
  },
});

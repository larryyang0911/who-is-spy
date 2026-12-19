import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { fileURLToPath } from 'node:url';

const serverTarget = process.env.VITE_DEV_SERVER_TARGET ?? 'http://localhost:3001';

export default defineConfig({
  plugins: [react()],
  resolve: {
    alias: { '@shared': fileURLToPath(new URL('../shared/src', import.meta.url)) },
  },
  server: {
    port: 5173,
    // Same-origin socket in development: phones on the same Wi-Fi only need the Vite URL.
    proxy: {
      '/socket.io': { target: serverTarget, ws: true, changeOrigin: true },
      '/health': { target: serverTarget, changeOrigin: true },
    },
  },
  build: {
    target: ['es2020', 'safari14'],
    sourcemap: true,
  },
});

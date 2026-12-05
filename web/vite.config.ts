import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

export default defineConfig({
  plugins: [
    react(),
    {
      name: 'product-only',
      configureServer(server) {
        server.middlewares.use('/factory', (_req, res) => res.writeHead(404).end());
        server.middlewares.use('/api/factory', (_req, res) => res.writeHead(404).end());
      },
    },
  ],
  build: { target: 'safari17' },
  server: { port: 5183, strictPort: true },
});

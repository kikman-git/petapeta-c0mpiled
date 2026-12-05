import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

export default defineConfig({ plugins: [react()], build: { target: 'safari17', rollupOptions: { input: ['index.html', 'factory/index.html'] } }, server: { port: 5183, strictPort: true } });

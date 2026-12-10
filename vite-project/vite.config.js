import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  server: {
    // Lets GitHub Codespaces forward the dev server.
    host: true,
    port: 5173,
  },
});

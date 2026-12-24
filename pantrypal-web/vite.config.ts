import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// Relative base so the build works whether served from a domain root
// (Vercel/Netlify) or a subpath (GitHub Pages project site).
export default defineConfig({
  plugins: [react()],
  base: './',
});

import { defineConfig } from 'vite';
// Relative base so the build works from any folder, including a GitHub Pages project path.
export default defineConfig({ base: './', build: { chunkSizeWarningLimit: 700 } });

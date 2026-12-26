import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  clearScreen: false,
  server: {
    watch: { ignored: ['**/src-tauri/**', '**/.stealth-type-test/**'] },
    port: 1420,
    strictPort: true
  },
  build: {
    target: 'es2021',
    outDir: 'dist',
    emptyOutDir: true,
    rollupOptions: {
      output: {
        manualChunks(id) {
          const norm = id.replace(/\\/g, '/');
          if (norm.includes('node_modules/three/examples/jsm/')) {
            return 'three-loaders';
          }
          if (norm.includes('node_modules/three/build/three.core')) {
            return 'three-core';
          }
          if (norm.includes('node_modules/three/')) {
            return 'three-renderer';
          }
          if (
            norm.includes('node_modules/react/') ||
            norm.includes('node_modules/react-dom/') ||
            norm.includes('node_modules/scheduler/')
          ) {
            return 'react-vendor';
          }
          if (norm.includes('node_modules/lucide-react/')) {
            return 'icons-vendor';
          }
          return undefined;
        }
      }
    }
  }
});

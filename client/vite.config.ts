import { fileURLToPath, URL } from 'node:url';
import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

// The Node.js API (server/, `npm run dev` in the project folder) runs separately. In development every /api and /uploads
// request is proxied to it, so the browser sees one origin (session cookie + CSRF work as in production).
export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '');
  const target = env.VITE_API_TARGET || 'http://127.0.0.1:8090';
  return {
    base: env.VITE_BASE || '/',
    plugins: [react(), tailwindcss()],
    resolve: { alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) } },
    server: {
      port: 5173,
      proxy: {
        '/api': { target, changeOrigin: false },
        '/uploads': { target, changeOrigin: false },
      },
    },
    build: {
      outDir: 'dist', sourcemap: false, chunkSizeWarningLimit: 900,
      rollupOptions: {
        output: {
          // libraries change rarely: their own files stay cached in the browser across app updates
          manualChunks(id: string) {
            if (/node_modules[\/](react|react-dom|scheduler|react-router)[\/]/.test(id)) return 'react';
            if (/node_modules[\/](@tanstack|zustand|sonner)[\/]/.test(id)) return 'data';
            if (/node_modules[\/]lucide-react[\/]/.test(id)) return 'icons';
            return undefined;
          },
        },
      },
    },
  };
});

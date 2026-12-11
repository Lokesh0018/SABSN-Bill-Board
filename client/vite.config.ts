import { fileURLToPath, URL } from 'node:url';
import { defineConfig, loadEnv, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

// The Node.js API (server/, `npm run dev` in the project folder) runs separately. In development every /api and /uploads
// request is proxied to it, so the browser sees one origin (session cookie + CSRF work as in production).
/** Preload the UI font (one variable file, every weight), so text is not waiting for the CSS to discover them. */
function preloadFonts(base: string): Plugin {
  return {
    name: 'preload-fonts',
    apply: 'build',
    transformIndexHtml(_html, ctx) {
      return Object.keys(ctx.bundle ?? {})
        .filter(f => /PlusJakartaSans-latin.*\.woff2$/.test(f))
        .map(f => ({ tag: 'link', injectTo: 'head' as const, attrs: { rel: 'preload', as: 'font', type: 'font/woff2', href: base.replace(/\/?$/, '/') + f, crossorigin: '' } }));
    },
  };
}

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '');
  const target = env.VITE_API_TARGET || 'http://127.0.0.1:8090';
  return {
    base: env.VITE_BASE || '/',
    plugins: [react(), tailwindcss(), preloadFonts(env.VITE_BASE || '/')],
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
            const pkg = (names: string[]) => names.some(n => id.includes(`/node_modules/${n}/`));   // Vite ids use "/" on every OS
            if (pkg(['react', 'react-dom', 'scheduler', 'react-router'])) return 'react';
            if (pkg(['@tanstack', 'zustand', 'sonner'])) return 'data';
            if (pkg(['lucide-react'])) return 'icons';
            return undefined;
          },
        },
      },
    },
  };
});

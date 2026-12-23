import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import path from 'path';
import { defineConfig, loadEnv } from 'vite';

export default defineConfig(({ mode }) => {
  const supabaseUrl = loadEnv(mode, import.meta.dirname, 'VITE_').VITE_SUPABASE_URL;
  return {
    plugins: [
      react(),
      tailwindcss(),
      {
        // Open the connection to the database early, so the homes show up sooner
        name: 'preconnect-supabase',
        transformIndexHtml: () =>
          /^https:\/\//.test(supabaseUrl ?? '')
            ? [{ tag: 'link', attrs: { rel: 'preconnect', href: new URL(supabaseUrl).origin, crossorigin: '' }, injectTo: 'head' as const }]
            : [],
      },
    ],
    resolve: {
      alias: {
        '@': path.resolve(import.meta.dirname, '.'),
      },
    },
  };
});

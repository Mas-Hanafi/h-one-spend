import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { VitePWA } from 'vite-plugin-pwa';

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '');
  const branchId = process.env.NEON_BRANCH_ID || env.NEON_BRANCH_ID || '';
  const hostSuffix = process.env.NEON_FUNCTION_HOST_SUFFIX || env.NEON_FUNCTION_HOST_SUFFIX || '';
  const derivedApiUrl =
    process.env.VITE_NEON_API_URL ||
    env.VITE_NEON_API_URL ||
    (branchId && hostSuffix ? `https://${branchId}-spendapi${hostSuffix}` : '');
  const realtimeUrl =
    process.env.VITE_NEON_REALTIME_URL ||
    env.VITE_NEON_REALTIME_URL ||
    process.env.NEON_REALTIME_URL ||
    env.NEON_REALTIME_URL ||
    '';

  return {
    define: {
      'import.meta.env.VITE_NEON_API_URL': JSON.stringify(derivedApiUrl),
      'import.meta.env.VITE_NEON_REALTIME_URL': JSON.stringify(realtimeUrl),
    },
    build: {
      rollupOptions: {
        output: {
          manualChunks: {
            'react-vendor': ['react', 'react-dom', 'react-router-dom', 'zustand'],
            'charts-vendor': ['recharts'],
            'neon-vendor': ['@neon/realtime', '@neon/realtime-react'],
            'icons-vendor': ['lucide-react'],
          },
        },
      },
    },
    plugins: [
      react(),
      tailwindcss(),
      VitePWA({
        registerType: 'autoUpdate',
        includeAssets: ['logo-hone.png', 'logo-hone-icon.png'],
        manifest: {
          name: 'HOne Spend — Hospitality Procurement & Finance',
          short_name: 'HOne Spend',
          description: 'Hospitality Procurement-to-Pay, Vendor Ecosystem Portal & Operational Finance Platform',
          theme_color: '#F8FBFE',
          background_color: '#F8FBFE',
          display: 'standalone',
          orientation: 'any',
          icons: [
            {
              src: 'logo-hone-icon.png',
              sizes: '512x512',
              type: 'image/png',
              purpose: 'any maskable',
            },
          ],
        },
        workbox: {
          globPatterns: ['**/*.{js,css,html,ico,png,svg,woff2}'],
        },
      }),
    ],
    server: {
      port: 5175,
      host: true,
    },
  };
});

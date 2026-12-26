import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { VitePWA } from 'vite-plugin-pwa';

export default defineConfig(({ mode }) => {
  const isNative = mode === 'native';

  return {
    base: isNative ? './' : '/',
    plugins: [
      react(),
      tailwindcss(),
      ...(!isNative
        ? [
            VitePWA({
              registerType: 'autoUpdate',
              injectRegister: null,
              manifest: {
                name: 'CNC Command',
                short_name: 'CNC Command',
                description: 'Dark workshop terminal for CNC production control',
                theme_color: '#151515',
                background_color: '#151515',
                display: 'standalone',
                start_url: '/',
                icons: [
                  {
                    src: 'pwa-icon.svg',
                    sizes: 'any',
                    type: 'image/svg+xml',
                    purpose: 'any maskable',
                  },
                ],
              },
              workbox: {
                globPatterns: ['**/*.{js,css,html,svg,png,woff2}'],
                navigateFallback: '/index.html',
              },
            }),
          ]
        : []),
    ],
    build: {
      outDir: isNative ? 'dist-native' : 'dist',
      emptyOutDir: true,
    },
    server: {
      port: 5173,
    },
    preview: {
      port: 4173,
    },
  };
});

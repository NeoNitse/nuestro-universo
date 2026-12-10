import fs from 'node:fs';
import path from 'node:path';
import { defineConfig } from 'vite';

export default defineConfig(() => {
  const hasCustomThemeMp3 = fs.existsSync(
    path.resolve(process.cwd(), 'public/audio/theme.mp3')
  );

  return {
    base: './',
    define: {
      __HAS_CUSTOM_THEME_MP3__: JSON.stringify(hasCustomThemeMp3),
    },
    build: {
      target: 'es2022',
      sourcemap: false,
      chunkSizeWarningLimit: 700,
    },
    server: {
      host: true,
    },
  };
});

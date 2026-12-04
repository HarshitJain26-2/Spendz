import { defineConfig } from 'vitest/config';
import path from 'path';

export default defineConfig({
  define: {
    __DEV__: false,
  },
  test: {
    environment: 'node',
    globals: true,
    include: ['src/__tests__/**/*.test.ts'],
  },
  resolve: {
    alias: {
      '@/assets': path.resolve(import.meta.dirname, 'assets'),
      '@': path.resolve(import.meta.dirname, 'src'),
    },
  },
});

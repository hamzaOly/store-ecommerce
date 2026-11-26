import { defineConfig } from 'vitest/config';

// Database tests: need the local PostgreSQL service and the Compose secrets.
// Run with `npm run test:db`; `npm test` stays database-free.
export default defineConfig({
  resolve: { tsconfigPaths: true },
  test: {
    globals: true,
    root: './',
    include: ['**/*.db-spec.ts'],
    fileParallelism: false,
  },
});

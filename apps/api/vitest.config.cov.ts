import { defineConfig } from 'vitest/config';

export default defineConfig({
  resolve: { tsconfigPaths: true },
  test: {
    globals: true,
    root: './',
    include: ['**/*.db-spec.ts', 'src/**/*.spec.ts', 'test/**/*.spec.ts'],
    fileParallelism: false,
    env: { PGOPTIONS: '-c app.audit_cleanup=on' },
    coverage: {
      provider: 'v8',
      include: ['src/**/*.ts'],
      exclude: ['src/**/*.spec.ts', 'src/generated/**'],
      reporter: ['json-summary', 'text-summary'],
    },
  },
});

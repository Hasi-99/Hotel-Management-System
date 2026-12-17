import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['src/**/*.test.ts'],
    // Dummy values so modules that read the environment can load in tests.
    // None of these tests touches a real database.
    env: {
      NODE_ENV: 'test',
      DATABASE_URL: 'postgresql://test:test@localhost:5432/test',
      JWT_ACCESS_SECRET: 'test-secret-test-secret-test-secret-123',
      HOTEL_TIMEZONE: 'Asia/Colombo',
    },
  },
});

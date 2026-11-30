Object.assign(process.env, {
  NODE_ENV: 'test',
  DATABASE_URL: 'postgresql://x:x@localhost:5432/x',
  JWT_SECRET: 'test-jwt-secret-test-jwt-secret-test-jwt',
  ENCRYPTION_KEY: '0'.repeat(63) + '1',
  ADMIN_EMAIL: 'admin@example.com',
  ADMIN_PASSWORD: 'password-for-tests',
  INTERNAL_API_TOKEN: 'internal-token-for-tests-123456',
  N8N_WEBHOOK_SECRET: 'webhook-secret-for-tests-123456',
  N8N_MODE: 'local',
  CORS_ORIGIN: 'http://localhost:5173',
});

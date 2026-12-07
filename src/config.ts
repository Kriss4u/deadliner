import { z } from 'zod';

/**
 * All configuration comes from environment variables and is validated once at startup.
 * If something is missing or malformed, the app refuses to start with a clear message
 * instead of failing later in some random request.
 */
const EnvSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().min(1).max(65535).default(3000),
  APP_URL: z.url().default('http://localhost:3000'),
  DATABASE_URL: z
    .string({ error: 'is required (PostgreSQL connection string)' })
    .regex(/^postgres(ql)?:\/\//, 'must start with postgres://'),
});

export type Config = z.infer<typeof EnvSchema> & {
  isProduction: boolean;
};

export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  const parsed = EnvSchema.safeParse(env);
  if (!parsed.success) {
    const problems = parsed.error.issues
      .map((issue) => `  - ${issue.path.join('.')}: ${issue.message}`)
      .join('\n');
    throw new Error(`Invalid environment configuration:\n${problems}\nSee .env.example.`);
  }
  return { ...parsed.data, isProduction: parsed.data.NODE_ENV === 'production' };
}

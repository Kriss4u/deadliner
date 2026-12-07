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

  // GitHub OAuth app: https://github.com/settings/developers
  GITHUB_CLIENT_ID: z.string({ error: 'is required (GitHub OAuth app)' }).min(1),
  GITHUB_CLIENT_SECRET: z.string({ error: 'is required (GitHub OAuth app)' }).min(1),

  // Master secret for encryption keys and hashing. Must be long and random in production.
  APP_SECRET: z.string().min(32, 'must be at least 32 characters').optional(),

  // Email: without RESEND_API_KEY, emails are written to var/mail/ and logged to the console.
  RESEND_API_KEY: z.string().min(1).optional(),
  MAIL_FROM: z.string().default('Deadliner <onboarding@resend.dev>'),
});

export type Config = Omit<z.infer<typeof EnvSchema>, 'APP_SECRET'> & {
  APP_SECRET: string;
  isProduction: boolean;
};

const DEV_SECRET = 'development-only-secret-do-not-use-in-production';

export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  const parsed = EnvSchema.safeParse(env);
  if (!parsed.success) {
    const problems = parsed.error.issues
      .map((issue) => `  - ${issue.path.join('.')}: ${issue.message}`)
      .join('\n');
    throw new Error(`Invalid environment configuration:\n${problems}\nSee .env.example.`);
  }
  const isProduction = parsed.data.NODE_ENV === 'production';
  if (!parsed.data.APP_SECRET && isProduction) {
    throw new Error('APP_SECRET is required in production (at least 32 random characters).');
  }
  if (!parsed.data.APP_SECRET && parsed.data.NODE_ENV === 'development') {
    console.warn('APP_SECRET is not set, using an insecure development secret.');
  }
  return { ...parsed.data, APP_SECRET: parsed.data.APP_SECRET ?? DEV_SECRET, isProduction };
}

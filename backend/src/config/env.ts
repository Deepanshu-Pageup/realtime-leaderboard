import { z } from "zod";
import dotenv from "dotenv";

dotenv.config();

const envSchema = z.object({
  DATABASE_URL: z
    .string()
    .url("DATABASE_URL must be valid url")
    .refine(
      (url) => url.startsWith("postgresql://") || url.startsWith("postgres://"),
      "DATABASE_URL must start with postgresql:// or postgres://",
    ),
  NODE_ENV: z.enum(["development", "production", "test"]).optional(),
  PORT: z.coerce.number().int().min(1).max(65535).default(8000),
  API_VERSION: z.string().trim().min(1).default("v1"),
  REDIS_URL: z.string().url("REDIS_URL must be valid url").refine(
    (url) => url.startsWith('redis:') || url.startsWith('rediss:'),
    "REDIS_URL must start with redis: or rediss:",
  )
});

const env = envSchema.safeParse(process.env);

if (!env.success) {
  console.error("Invalid environment variables:", env.error.flatten());
  process.exit(1);
}

export default env.data;

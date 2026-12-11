import { z } from "zod";
import dotenv from "dotenv";

dotenv.config();

const envSchema = z.object({
  DATABASE_URL: z
    .string()
    .url("DATABASE_URL must be valid url")
    .refine((url) => {
      (url.startsWith("postgresql://") || url.startsWith("postgres://"),
        "DATABASE_URL must be start from postgresql:// or postgres://");
    }),
  NODE_ENV: z.enum(["development", "production", "test"]).optional(),
  PORT: z.coerce.number().int().min(1).max(65535).default(8000),
  API_VERSION: z.string().trim().min(1).default("v1"),
});

const env = envSchema.safeParse(process.env);

if (!env.success) {
  console.error("Invalid environment variables:", env.error.flatten());
  process.exit(1);
}

export default env.data;

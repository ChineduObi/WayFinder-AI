import { z } from "zod";

const Text = z.string().trim().min(1);
const EnvSchema = z
  .object({
    NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
    PORT: z.coerce.number().int().min(1).max(65535).default(3000),
    DATABASE_URL: Text,
    MAPS_PROVIDER: z.enum(["fake", "google"]).default("fake"),
    GOOGLE_MAPS_API_KEY: Text.optional(),
  })
  .refine((env) => env.MAPS_PROVIDER === "fake" || env.GOOGLE_MAPS_API_KEY !== undefined, {
    path: ["GOOGLE_MAPS_API_KEY"],
  });

export type Config = z.infer<typeof EnvSchema>;

/** Names the settings that are wrong, but never prints their values. */
export function readConfig(env: Record<string, string | undefined>): Config {
  // "KEY=" in .env means not set.
  const set = Object.fromEntries(Object.entries(env).filter(([, value]) => value !== ""));
  const parsed = EnvSchema.safeParse(set);
  if (parsed.success) return parsed.data;
  const names = [...new Set(parsed.error.issues.map((issue) => issue.path.join(".")))];
  throw new Error(`Missing or invalid settings: ${names.join(", ")}. See .env.example.`);
}

export type ServiceConfig = Readonly<{ baseUrl: string; apiKey: string }>;

export const STORE_ORIGIN_POSTAL_CODE = "94107";

export const STORE_CURRENCY = "USD";

export function requiredEnv(name: string, env: NodeJS.ProcessEnv = process.env): string {
  const value = env[name];
  if (value === undefined || value.trim() === "") throw new Error(`environment variable ${name} is not set`);
  return value;
}

export function paymentsConfig(env: NodeJS.ProcessEnv = process.env): ServiceConfig {
  return { baseUrl: requiredEnv("PAYLANE_BASE_URL", env), apiKey: requiredEnv("PAYLANE_API_KEY", env) };
}

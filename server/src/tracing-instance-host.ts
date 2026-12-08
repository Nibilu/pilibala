export function tracingInstanceHost(env: NodeJS.ProcessEnv): string | undefined {
  if (env.PILIBALA_TRACING_INSTANCE_HOST !== "true" || !env.PILIBALA_PUBLIC_URL) return;
  const url = URL.parse(env.PILIBALA_PUBLIC_URL);
  if (url?.protocol === "https:" || url?.protocol === "http:") return url.hostname;
}

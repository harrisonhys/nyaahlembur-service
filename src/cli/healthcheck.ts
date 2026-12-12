export async function healthcheckCommand() {
  const port = Number(process.env.PORT ?? 3001);
  try {
    const res = await fetch(`http://127.0.0.1:${port}/api/v1/health/ready`, { signal: AbortSignal.timeout(2000) });
    process.exit(res.ok ? 0 : 1);
  } catch {
    process.exit(1);
  }
}

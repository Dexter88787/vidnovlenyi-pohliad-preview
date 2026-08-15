if (process.env.VERCEL_ENV === "preview") {
  process.stdout.write("Applying idempotent Preview database migrations...\n");
  await import("./migrate.mjs");
} else {
  process.stdout.write("Skipping database migrations outside Vercel Preview.\n");
}

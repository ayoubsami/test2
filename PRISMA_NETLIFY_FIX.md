# Prisma Deployment Fix for Netlify

## The Issue

Deploying this Next.js + Prisma application to Netlify fails with errors like:

```
Error: @prisma/client did not initialize yet. Please run "prisma generate"
```

or

```
Cannot find module '.prisma/client/index'
```

## Why It Happens on Netlify

Prisma ships `@prisma/client` as a stub package — the actual database client code is **generated at build time** by running `prisma generate`, which reads `prisma/schema.prisma` and writes query-engine binaries and TypeScript types into `node_modules/@prisma/client` (or a custom output path).

Netlify caches `node_modules` between deploys to speed up builds. When the cache is restored, `npm install` skips reinstalling packages that haven't changed. Without `prisma generate` wired into a lifecycle script, the generated client files are never (re)created — either because:

1. They were never committed to source control (correctly excluded via `.gitignore`).
2. The cache was populated before `prisma generate` had ever run.
3. The schema changed but the cached client was never regenerated.

## The Fix

Two complementary changes ensure `prisma generate` always runs before the application is served:

### 1. `postinstall` script (handles Netlify's dependency cache)

```json
"postinstall": "prisma generate"
```

npm's `postinstall` lifecycle hook fires automatically after every `npm install`, including when Netlify restores packages from cache and runs a partial install. This is the primary fix for the caching problem.

### 2. Explicit `build` script (belt-and-suspenders)

```json
"build": "prisma generate && next build"
```

Prefixing `next build` with `prisma generate` guarantees the client is fresh immediately before the Next.js compilation step, regardless of how the install phase ran.

## Updated `package.json` Scripts

```json
"scripts": {
  "dev": "next dev",
  "build": "prisma generate && next build",
  "start": "next start",
  "lint": "eslint",
  "postinstall": "prisma generate"
}
```

## Additional Configuration

A `netlify.toml` was added at the project root to make the build command and publish directory explicit, removing any ambiguity in Netlify's build detection:

```toml
[build]
  command = "npm run build"
  publish = ".next"

[build.environment]
  NODE_VERSION = "22"
  NEXT_TELEMETRY_DISABLED = "1"
```

## Notes

- `prisma generate` is idempotent and fast — running it twice does no harm.
- The generated client files should **not** be committed to source control (they are platform-specific binaries). Ensure `node_modules/` remains in `.gitignore`.
- If `DATABASE_URL` is not set in Netlify's environment variables, the application will fail at runtime even though the build succeeds. Add it under **Site settings → Environment variables**.

# CHYAKO Files — Complete Source Code

This archive contains the complete source code for the public CHYAKO Files website and its private owner workspace. It intentionally excludes installed dependencies, generated build output, runtime logs, and all secret values.

## Included application areas

| Folder or file | Purpose |
| --- | --- |
| `client/` | React public gallery, download UI, iOS/Add-to-Home-Screen behavior, owner interface, styles, and service worker. |
| `server/` | Express routes, tRPC procedures, private-owner capability APIs, B2 and download routing. |
| `drizzle/` | Database schema and migrations. |
| `shared/` | Shared types and constants. |
| `patches/` | Dependency patches used by the project. |
| `package.json`, `pnpm-lock.yaml` | Exact JavaScript dependencies and scripts. |
| `vite.config.ts`, `vitest.config.ts`, `tsconfig.json`, `drizzle.config.ts` | Application, test, TypeScript, and database configuration. |

## Local setup

Install Node.js 22 or later and `pnpm`, then run:

```bash
pnpm install
pnpm check
pnpm dev
```

For a production build, run:

```bash
pnpm build
```

## Required configuration

Do **not** put real secret values in source control. Configure deployment environment variables instead. The project requires database, owner, notification, and storage configuration, including `DATABASE_URL`, `JWT_SECRET`, the `B2_*` storage variables, `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, and the owner-private-link configuration.

The private owner workspace uses a secret capability token. Generate and store a new token in your deployment environment before moving this project to another host. Do not reuse or publish an existing private owner URL.

## Important operational notes

Direct B2 uploads need correctly configured B2 CORS rules. The database migration files and `drizzle/schema.ts` must always be deployed together. For iPhone Add-to-Home-Screen downloads, small and medium files can expose real streamed progress; large native iOS downloads are managed by iOS and do not expose byte progress or completion events back to the website.

## Validation snapshot

At the time this archive was prepared, the project passed TypeScript checking, the production build, and 154 automated tests (excluding only the two intentionally external B2 suites).

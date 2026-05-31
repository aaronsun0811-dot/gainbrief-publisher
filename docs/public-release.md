# Loam GEO Hub Public Release Notes

This repository is safe to publish as source code. Runtime data is intentionally
kept outside git.

## What is not committed

- `data/`: local accounts, encrypted tokens, queue state, logs, generated
  static-site output, and the local `.publisher-secret`.
- `.env` and `.env.*`: local environment variables and API keys.
- `node_modules/`, `dist/`, logs, and generated zip packages.

## First run

```bash
pnpm install
pnpm dev
```

The local backend creates `data/` on first run. Add Gainbrief tokens, AI keys,
channels, and Webhook URLs from the UI after startup.

## Build package

The release package is generated from a clean copy of the source plus the latest
`dist/` build output. It excludes `data/`, local env files, `node_modules/`,
git metadata, logs, and secret-like key files.

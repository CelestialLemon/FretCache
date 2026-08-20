# Deployment workflow

GitHub is the source of truth for FretCache. The deployable application must be
reproducible from the `main` branch without copying credentials, user data, or
hosting identity into the repository.

## Normal release

1. Create a branch from `main` and make the application change there.
2. Run `npm ci`, `npm run build`, and the repository's secret checks.
3. Merge or fast-forward the reviewed commit into `main`.
4. Sync that exact committed tree into the OpenAI Sites project checkout.
5. Preserve the platform-managed `.openai/hosting.json`, access policy,
   environment variables, and D1 binding; these are deployment configuration,
   not application source.
6. Create a Sites checkpoint and verify that deployment reaches a terminal
   `deployed` state.

The deployed source should differ from GitHub only by files and resources that
are intentionally platform-managed and ignored by Git.

## Emergency production fixes

Avoid editing production first. If an urgent hosting-side fix is unavoidable,
immediately reproduce it in the GitHub working copy, test it, and commit it to
`main` before the next release. A production-only code change is considered
drift and should be treated as a bug.

## Secrets and private data

- Never commit `.env*`, `.openai/hosting.json`, tokens, credentials, database
  files, or exported user data.
- Keep `NEXT_PUBLIC_SITE_URL` in the hosting environment, not hard-coded into
  application source.
- Keep the D1 database binding named `DB`; the resource itself is provisioned by
  the hosting platform.
- Run a secret scan before every public push.

# FretCache

FretCache is a mobile-first practice tracker built around a tiny learning
pipeline: one song in L1, L2, and L3, plus a daily pull from your learned-song
library (RAM).

The deliberately small queue removes practice-plan decision fatigue. Songs move
from learning to developing to drilling, then into long-term repertoire.

## Features

- One-song L1 → L2 → L3 learning pipeline
- RAM library for completed songs
- Random daily RAM selection
- Daily practice check-offs and progress
- Precision metronome with tap tempo and 3/4, 4/4, and 6/8 meters
- On-device chromatic guitar tuner with standard-tuning reference
- Mobile-first interface with thumb-friendly controls
- Cloudflare D1 persistence with per-user data isolation
- Browser-cache fallback when cloud sync is unavailable
- Sign in with ChatGPT support when hosted on OpenAI Sites

## Stack

- React 19 and Next.js 16
- [vinext](https://github.com/cloudflare/vinext) and Vite
- Cloudflare Workers and D1
- Drizzle migrations
- TypeScript

## Local development

Prerequisites:

- Node.js 22.13 or newer
- Linux, macOS, or WSL

```bash
npm install
npm run dev
```

The interface falls back to browser storage when the authenticated D1 API is
unavailable, so the practice flow can still be explored locally.

To generate production social metadata with your own URL, copy `.env.example`
to `.env.local` and set `NEXT_PUBLIC_SITE_URL`.

## Database

The D1 schema and initial migration are included under `db/` and `drizzle/`.
The application expects a D1 binding named `DB`.

For OpenAI Sites, copy `.openai/hosting.example.json` to
`.openai/hosting.json` and replace the placeholder project ID with the ID for
your own Site. Never commit that deployment-specific file.

## Authentication

Hosted OpenAI Sites can inject the authenticated user's email through the
`oai-authenticated-user-email` request header. The API uses that identity only
as a partition key, ensuring each user reads and writes their own songs.

The repository contains no credentials. Authentication tokens, database
resources, and access policies are supplied by the hosting platform at runtime.

## Security

- `.env` files and deployment identity files are ignored by Git.
- No database contents are stored in this repository.
- Do not trust identity headers when deploying outside a platform that securely
  injects and protects them.
- Run a secret scanner before accepting contributions that modify deployment or
  configuration files.

## Source of truth and deployment

The `main` branch of this repository is the canonical source for FretCache.
Production releases are deployed from a clean copy of the committed tree, with
hosting identity, access policy, environment variables, and D1 resources added
only by the hosting platform.

See [docs/deployment.md](docs/deployment.md) for the release workflow and the
rules that prevent production-only edits from drifting away from GitHub.

## License

Released under the [MIT License](LICENSE).

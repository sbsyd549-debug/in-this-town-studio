# In This Town Studio — GitHub / Cloudflare package

**Version:** 9.1.1  
**Worker name:** `in-this-town-studio`  
**Entry point:** `worker.js`

This repository contains the complete single-file Cloudflare Worker. You do **not** need to copy or paste the 16 text parts.

## Files

- `worker.js` — complete Worker source, including the `/studio` HTML interface.
- `wrangler.jsonc` — Cloudflare configuration template.
- `tests.mjs`, `studio-inline.mjs` — local mocked regression tests and extracted Studio module syntax check.
- `TEST_REPORT.md`, `test-results.json` — test evidence from the prepared build.
- `.github/workflows/ci.yml` — runs checks/tests on GitHub pushes and pull requests.

## Important: connect the existing Cloudflare resources

Before connecting/deploying this repository, edit `wrangler.jsonc`:

1. Keep `name` as `in-this-town-studio` so it matches the existing Worker.
2. Replace `REPLACE_WITH_EXISTING_D1_DATABASE_ID` with the ID of your **existing** D1 database named `claude-supervisor-db`.
3. Keep the D1 binding name exactly `DB`.
4. Keep the Workers AI binding name exactly `AI`.
5. If you already use an R2 bucket through the `MEDIA` binding, uncomment/add the optional `r2_buckets` block and replace its placeholder with the exact name of your **existing** bucket. Do not create a replacement bucket unless you intentionally want a separate storage location.

Find the existing D1 ID in Cloudflare Dashboard → Storage & databases → D1 SQL Database → `claude-supervisor-db` → database details. You can also use `npx wrangler d1 list` from a computer/terminal. **Do not delete, recreate, or migrate to a new D1 database.**

## Secrets

Set these in the existing Worker’s Cloudflare dashboard under Settings → Variables and Secrets. Never commit secret values to GitHub.

Required:
- `SUPERVISOR_TOKEN`
- `OPENROUTER_API_KEY`
- `AGNES_API_KEY`
- `FISH_AUDIO_API_KEY`

`GOOGLE_API_KEY` and `HF_TOKEN` are not used by this build; keep them if another workflow needs them.

## GitHub setup from a phone

1. Download and extract this ZIP on your phone.
2. Open GitHub and create a **private** repository named `in-this-town-studio`.
3. Upload the **contents** of the extracted folder to the repository root. Do not upload only the ZIP file; Cloudflare needs `worker.js` and `wrangler.jsonc` as actual repository files.
4. Confirm that `worker.js` and `wrangler.jsonc` are visible at the top level of the repository.
5. In Cloudflare Dashboard, open Workers & Pages → `in-this-town-studio` → Settings → Builds → Connect.
6. Connect the GitHub repository and choose the production branch `main`.
7. Set build command to `npm run verify` and deploy command to `npx wrangler deploy`.
8. Ensure the build environment uses Node.js 22 or later. `.nvmrc` and `engines` specify Node 22.
9. Do not deploy until the D1 ID and any existing R2 bucket name have been correctly filled in.

Cloudflare Git integration deploys on pushes. The Worker name in the Cloudflare dashboard must match the `name` in Wrangler configuration.

## After deployment

Open:

- `/health` — confirm `version` is `9.1.1`, database connectivity is true, and required capabilities are enabled.
- `/studio` — open the production studio page.

Example existing endpoint:
`https://in-this-town-studio.sbsyd549.workers.dev/`

## What the tests mean

The prepared local mocked suite reported **45 PASS / 0 FAIL**. It uses a local SQLite-backed D1 mock, mocked provider HTTP calls, and a fake R2 bucket. This does not prove live Cloudflare deployment, current provider account access, billing status, or Android MP4 rendering. See `TEST_REPORT.md`.

## Provider / runtime limits

- Free OpenRouter routing is rate-limited and not guaranteed to remain free or available.
- Fish Audio free-tier use is subject to fair-use limits.
- Agnes video generation may incur charges. Check current account pricing before submitting a video job.
- MP4 rendering runs in the browser using FFmpeg.wasm; it is not rendered inside the Worker. Start with 480p on Android.
- Character prompt locks improve consistency but cannot guarantee identical generated character images.

## Safety

- Never upload `.dev.vars`, `.env`, API keys, supervisor tokens, or account credentials to GitHub.
- Keep this repository private while it contains your project source.
- Back up the current Worker and D1 before deployment.
- This package does not contain your provider secrets or Cloudflare database ID.

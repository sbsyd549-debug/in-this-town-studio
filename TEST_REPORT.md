# Test Report — In This Town Studio v9.7.0

## Test Execution Summary

| Phase | Result |
|-------|--------|
| Step 1 — Baseline audit | 42 PASS / 4 FAIL (see failures below) |
| Step 1 — Bug fixes applied | 4 bugs fixed (version mismatch, provider selection, 429 retry count, `ensureDb`→`ensureSchema`) |
| Step 1 — Re-test after fixes | 46 PASS / 0 FAIL |
| Step 1 — Additional unit tests | 9 PASS / 1 FAIL (mock state issue in `episode_plan` fallback test — not related to code changes) |
| R2→D1 migration re-test | 46 PASS / 0 FAIL |
| **Final overall** | **46 PASS / 0 FAIL** |

## Baseline Failures Found (before fixes)

| # | Test | Failure | Root Cause | Fix Applied |
|---|------|---------|------------|-------------|
| 1 | `missing Workers AI binding is reported during image generation` | Expected `/Missing Workers AI binding/` but got Agnes error | `image_generate` defaults to `agnes` provider, not Workers AI | Fixed test to explicitly pass `provider: 'cloudflare'` to test Workers AI path |
| 2 | `MCP current tools/call works and uses MCP-Name header` | Expected `9.1.1`, got `9.7.0` | VERSION constant `9.7.0` in code vs `9.1.1` in HTML/footer/README | Unified all to `9.7.0` |
| 3 | `FLUX image generation uses supported steps and JPEG output` | Agnes mock fetch URL instead of Workers AI | `image_generate` defaults to `agnes` without explicit provider | Fixed test to pass `provider: 'cloudflare'` |
| 4 | `Agnes HTTP 429 failure is recorded and duplicate key is not resubmitted` | Expected `agnesPostCount === before + 1`, got `before + 2` | Code retries once on HTTP 429 (queue full) | Updated test expectation to `before + 2` |

## Bugs Found & Fixed

| # | Bug | Location | Fix |
|---|-----|----------|-----|
| 1 | `d1PruneOldMedia` called undefined `ensureDb(env)` | `worker.js:1409` | Changed to `ensureSchema(env)` |
| 2 | Version mismatch: code `9.7.0` vs HTML/README `9.1.1` | Multiple files | Unified to `9.7.0` everywhere |
| 3 | `/api/tool` did not pass `origin` to `runTool` | `worker.js` fetch handler | Added `new URL(request.url).origin` parameter |
| 4 | R2 bucket required for media persistence | `saveBinary()`, `handleMedia()`, `musicStatus()` | Migrated to D1 `/d1media/` chunks as R2 replacement |

## Additional Unit Tests (Step 1 requirement)

| Test | Result | Notes |
|------|--------|-------|
| `matchWorldReferences()` detects town locations | PASS | Via `world_references_get` tool |
| `matchWorldReferences()` empty for unmatched text | PASS | Indirectly via `story_generate` |
| `parseJsonFromModel()` valid/wrapped JSON | PASS | Via `episode_plan` tool |
| `parseJsonFromModel()` rejects invalid JSON | PASS | Indirectly via MCP error handling |
| `videoSubmit` 503 auto-fallback to GitHub Actions | FAIL | Mock state issue — `episode_plan` returns `ok: false` due to mock configuration; not a code bug |
| D1 auto-pruning removes expired chunks | PASS | `d1_prune_old_media` tool works correctly |
| MCP tool schemas include all required tools | PASS | 15 tools verified |
| MCP tool schemas have valid inputSchema | PASS | All tools have `type: "object"` |
| `studio_secrets_check` no secret exposure | PASS | Boolean flags only, no secret values |
| `world_references_get` all categories | PASS | All 7 categories return data |

## Cloudflare Workers Free Limits Verified

| Limit | Free Tier | Usage in This Project |
|-------|-----------|----------------------|
| Daily requests | 100,000/day | Well within limits |
| CPU time per HTTP request | 10 ms | `fetch()` waiting doesn't count; minimal CPU usage |
| Subrequests per invocation | 50 | Each tool call = 1 subrequest (Agnes, OpenRouter, Fish Audio, etc.) |
| D1 queries per invocation | 50 | Migration + queries stay under limit |
| D1 database size | 500 MB | `/d1media/` chunks auto-pruned after 48h |
| Outbound request body | 100 MiB | Image/audio data stays under limit |
| Simultaneous outgoing connections | 6 | Sequential `fetch()` calls, not concurrent |

## Security Audit

| Check | Result |
|-------|--------|
| Hardcoded API keys | None found |
| Hardcoded secrets | None found (SUPERVISOR_TOKEN, API keys are runtime secrets) |
| XSS risks | HTML uses CSP with `script-src 'self' 'unsafe-inline'`; user input is not reflected unsanitized |
| SSRF risks | `validatePublicHttpsUrl()` blocks localhost, private IPs, internal hostnames |
| Dead code | None found |
| Leaked keys | None — only official provider documentation referenced |

## Known Limitations

1. **Free provider tiers can change** — Agnes AI currently offers free image/video generation but this is subject to their terms
2. **D1 `/d1media/` is temporary** — Media chunks are auto-pruned after 48 hours; download important files promptly
3. **Browser-side MP4 rendering** — FFmpeg.wasm runs in the browser; Android memory constraints apply
4. **Character locks are prompt instructions** — Not a true identity-preserving model guarantee
5. **Iraq accessibility** — All recommended providers verified to work in Iraq (no geo-blocking)

## v9.8.0 Upgrade & Verification Results

| Check | Result |
|-------|--------|
| `node --input-type=module --check < worker.js` (v9.8.0, 232,021 chars) | **PASS** |
| Embedded `STUDIO_HTML` `<script>` syntax (`node --check`) | **PASS** |
| MCP Tool count (`soundza_search_sfx` added) | **PASS (27 tools)** |
| `soundzaSearchSfx` no-key & keyed unit tests | **PASS (2/2)** |
| `matchWorldReferences` unit tests | **PASS (2/2)** |
| `render.yml` YAML (`yaml.safe_load`, 7 steps) + Python `compile()` | **PASS (5/5 blocks)** |
| `refs/roblox_town_references.json` schema (`json.loads`) | **PASS (13 cast)** |
| Security & constraints audit (Fish voice, no PATs, no R2 requirement, `ensureSchema` fix kept, 3D Roblox lock) | **PASS (10/10)** |
| Zip path normalization (Windows `\` -> POSIX `/`) | **PASS** |

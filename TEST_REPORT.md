# Test and audit report — In This Town Studio v9.1.1

## Result

**45 PASS · 0 FAIL** in the current local mocked regression suite.

Checks completed:

- `node --check worker.js` — passed.
- `node --check studio-inline.mjs` (extracted Studio page module) — passed.
- Extracted `/studio` inline module and `node --check studio-inline.mjs` — passed.
- Local regression tests in `tests.mjs` — 45 passed, 0 failed.
- Exact part reassembly — passed; all 16 parts concatenate to the same bytes as `worker.js`.
- SHA-256 — `bca6a72e954ab1579b1e7805b04362dd5161e1eaec20f0668bf799ced6b8acb6`.

The local suite exercises Worker routing/authentication, Origin validation, request-size limits, additive D1 migrations and legacy row retention, story and scene planning, saved-character prompt locks, FLUX request bounds, Agnes charge acknowledgement/idempotency/private-media checks/status polling, Fish Audio timestamp event parsing and word-level SRT generation, default-music R2 operations, export-manifest semantics, and the Studio's FFmpeg asset/renderer wiring.

## What these tests do not prove

The tests use a local SQLite-backed D1 mock, mocked network responses, and a fake R2 bucket. They do **not** prove that Cloudflare has deployed this source, that your bindings/secrets are configured correctly, that each provider currently accepts your account, that an Agnes/Fish/OpenRouter request succeeds live, or that MP4 rendering succeeds on a physical Android phone. Those need live tests after deployment.

The run emits Node's `node:sqlite` ExperimentalWarning under Node 22; this is a runtime warning from the local test environment, not a failed test.

## Known design limits

- No software can honestly be guaranteed free of every possible defect. This is the tested build, not a warranty of defect-free operation.
- Free provider quotas and access can change. Agnes video jobs may be chargeable.
- R2 is optional; without `MEDIA`, media is response/browser-only while D1 records metadata.
- The Worker does not create MP4s. FFmpeg.wasm runs in the browser and remains constrained by Android RAM/browser storage.
- Character locks are prompt consistency instructions, not a true identity-preserving model or guarantee.
- The source uses additive migrations only; it does not drop existing project tables/data.

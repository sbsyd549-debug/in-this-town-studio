# Free APIs, Official Signup Links & Summary — In This Town Studio v9.8.0

> All listed providers are verified permanently free (zero credit card required) or optional zero-key CC0 APIs. Create your own free API keys directly from the official signup URLs below — never use leaked or third-party keys.

## What Was Added in v9.8.0 (on top of v9.7.0)
- **NVIDIA NIM 2026 Flagship Free Model Chain (`worker.js`)**: Upgraded from a single older model to `nvidia/nemotron-3-ultra-550b-a55b` (550B MoE, 1M context) → `deepseek-ai/deepseek-v4.1-flash` (1M context) → `nvidia/nemotron-3.5-lightning-30b-a3b` → `meta/llama-3.3-70b-instruct` (~40 RPM permanent rate-limited prototyping tier, no card, no expiring credits). Source: https://klymentiev.com/blog/nvidia-nim-free-credits
- **SambaNova Cloud Free Tier (`worker.js`, optional `SAMBANOVA_API_KEY`)**: Added `gpt-oss-120b` → `gemma-4-31B-it` → `Meta-Llama-3.3-70B-Instruct` (20 RPM / 20 RPD / 200K TPD per model when no card is linked). Source: https://apidog.com/blog/free-ai-api/
- **Cloudflare Workers AI Last-Resort LLM Upgrade (`worker.js`)**: Added `@cf/openai/gpt-oss-120b` and `@cf/google/gemma-4-26b-a4b-it` ahead of Llama 3.3 70B / 3.1 8B (strictly last-resort text fallback; never used as default image or voice). Source: https://github.com/mnfst/awesome-free-llm-apis
- **Soundza Free CC0 SFX Tool (`soundza_search_sfx`, 27th MCP tool)**: Zero-key access to 20 core CC0 sound effects (`whoosh`, `transition`, `pop`, `sparkle`, `door`, `footstep`, `notification`, `explosion`, `ambience`, `music bed`, etc.), plus optional `SOUNDZA_API_KEY` for the full free library. Source: https://github.com/soundza/free-sound-effects-api
- **Safe `studio_secrets_check` Expansion**: Added `sambanova_free_llm` and `soundza_full_sfx` booleans (never exposes secret values).
- **Fixed Zip Path Compatibility**: Re-packaged with clean POSIX forward slashes (`/`) instead of Windows backslashes (`\`) so GitHub/Linux/macOS extract cleanly.
- **Preserved All v9.7.0 Upgrades**:
  - `ensureSchema` bug fix inside `d1PruneOldMedia` + free D1 `/d1media/` storage (replaces R2)
  - Locked Fish Audio voice `6eb2ba32c27f4b7fbe149036cc973097` (`s3-pro-free` → `s2.1-pro-free`)
  - `gemini-4-hydrogen` + `gemini-3.8-flash` + `gemini-3.6-flash` + `gemini-3.5-flash-lite` + `gemini-3.1-flash-lite`
  - Strictly **3D Roblox Studio R6** style lock (NO 2D, NO Minecraft/voxel) + `WORLD_REFERENCE_PACKS` + `world_references_get`
  - `render.yml`: yellow-bordered "In This Town" `enable_hook_banner`, hardened `xfade` normalization (`setsar=1,fps=30,format=yuv420p,settb=AVTB`), YouTube HTTP 403 `quotaExceeded` guard, TikTok `video.upload` inbox draft, Buffer Free GraphQL, Telegram alert.

## Official Free API Signup URLs (Zero Credit Card)

| Service | Secret Name | Permanent Free Limits | Official Signup URL |
|---|---|---|---|
| **Google AI Studio (Gemini)** | `GEMINI_API_KEY` | `gemini-4-hydrogen`, `3.8-flash`, `3.6-flash`, `3.5-flash-lite`, `3.1-flash-lite` (5–15 RPM free) | https://aistudio.google.com/apikey |
| **Groq Cloud** | `GROQ_API_KEY` | `gpt-oss-120b/20b`, `qwen3.8-27b` (8K TPM / 200K TPD) + `whisper-large-v3-turbo` (2,000 RPD) | https://console.groq.com/keys |
| **NVIDIA NIM** | `NVIDIA_API_KEY` | `nemotron-3-ultra-550b`, `deepseek-v4.1-flash`, `nemotron-3.5-lightning`, `llama-3.3-70b` (~40 RPM, no card) | https://build.nvidia.com/settings/api-keys |
| **OpenRouter (`:free`)** | `OPENROUTER_API_KEY` | 20 RPM / 50 RPD (`openrouter/free` smart router) | https://openrouter.ai/settings/keys |
| **SambaNova Cloud** | `SAMBANOVA_API_KEY` | `gpt-oss-120b`, `gemma-4-31B-it` (20 RPM / 20 RPD / 200K TPD) | https://cloud.sambanova.ai/apis |
| **Soundza CC0 SFX** | `SOUNDZA_API_KEY` *(optional)* | 20 CC0 SFX with **no key**; free key unlocks full catalog | https://soundza.com/developers/keys |
| **Openverse Audio** | *None needed* | 5.2M CC0/BY tracks, zero API key | https://api.openverse.org/v1/audio/ |
| **Buffer Free** | `BUFFER_API_KEY` | 3 channels, GraphQL API, 1,000 req/ch/30d | https://developers.buffer.com/ |
| **GitHub Fine-Grained PAT** | `GITHUB_TOKEN` | Free Actions (`render.yml`, `Contents` + `Actions` R/W) | https://github.com/settings/personal-access-tokens/new |
| **Free LLM API Directories** | *Reference* | Community-maintained lists of verified free LLM APIs | https://github.com/mnfst/awesome-free-llm-apis & https://github.com/raullenchai/free-llm-api-resources |

## Researched & Rejected (Do NOT Use)
- **GitHub Models API**: Retired July 30, 2026 (`https://fast.io/resources/github-models-rate-limit/`).
- **Meta `muse-image-2` (OpenRouter)**: Geo-blocked in Iraq (HTTP 403).
- **Mistral API**: Free mode lists `402 Payment Required` on some models / Studio-only.
- **Hugging Face Inference Credits**: $0/mo on free accounts.
- **Pollinations paid pollen / Replicate / Together / Leonardo API / PlugKit / ElevenLabs / R2**: Paid or expiring trial credits.
- **Chatterbox TTS**: Retired August 2026.

## Deployment Steps
1. Replace `worker.js` in GitHub and Cloudflare Workers, then click **Deploy**.
2. Keep `.github/workflows/render.yml` and `refs/roblox_town_references.json` in GitHub (already verified).
3. Optional: add `GEMINI_API_KEY`, `NVIDIA_API_KEY`, `GROQ_API_KEY`, `SAMBANOVA_API_KEY`, or `SOUNDZA_API_KEY` in Cloudflare Secrets anytime — all optional, zero card.

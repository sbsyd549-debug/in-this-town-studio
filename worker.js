/**
 * In This Town Studio — Cloudflare Worker + MCP + mobile studio
 * Version: 9.1.1
 *
 * Required bindings: DB (D1), AI (Workers AI)
 * Secrets (Cloudflare Variables & Secrets):
 *   Core:     SUPERVISOR_TOKEN, AGNES_API_KEY, FISH_AUDIO_API_KEY
 *   Text LLM: GROQ_API_KEY, GEMINI_API_KEY, OPENROUTER_API_KEY, NVIDIA_API_KEY (plus built-in env.AI)
 *   TTS:      FISH_AUDIO_API_KEY -> RIME_API_KEY -> GROQ_API_KEY (Orpheus)
 * Optional secrets: GOOGLE_API_KEY, HF_TOKEN (not used by this build)
 * Optional bindings: MEDIA (R2)
 *
 * No destructive migrations. Video rendering is performed in the browser
 * with ffmpeg.wasm; this Worker never claims to render MP4 itself.
 */

const VERSION = "9.16.0";
const MCP_CURRENT = "2026-07-28";
const MCP_LEGACY = ["2025-03-26", "2025-06-18", "2025-11-25"];
const MAX_JSON_BYTES = 12 * 1024 * 1024;
const MAX_MEDIA_TEXT = 8192; // public provider media URLs; Base64/data URLs are deliberately not accepted by Agnes
const MAX_TEXT = 20_000;
const MAX_AUDIO_BYTES = 20 * 1024 * 1024;
const MAX_SSE_EVENT_BYTES = 1024 * 1024;
const MAX_MUSIC_BYTES = 25 * 1024 * 1024;
const DEFAULT_MUSIC_KEY = "studio/default-background-music";

const OPENROUTER_MODEL = "openrouter/free";
const FLUX_MODEL = "@cf/black-forest-labs/flux-1-schnell";
const FLUX2_KLEIN_MODEL = "@cf/black-forest-labs/flux-2-klein-4b";
const AGNES_VIDEO_MODEL = "agnes-video-2.5-flash";
const FISH_MODEL = "s3-pro-free";
const DEFAULT_FISH_VOICE_ID = "6eb2ba32c27f4b7fbe149036cc973097";
const DEFAULT_ROBLOX_STYLE_LOCK = "STRICTLY 3D Roblox Studio in-game engine render (matching viral 3D Roblox storytime Shorts aesthetic — NEVER 2D, NEVER flat illustration, NEVER cartoon drawing): classic 3D Roblox R6 avatars with smooth cylindrical rounded-bevel head (NOT a cube), smooth beveled rectangular R6 torso/arms/legs with visible shoulder/hip hinge seams and simple blocky mitten ends (NO fingers, NO LEGO C-claw), sculpted 3D layered hair meshes, crisp painted face decals showing exact emotion and lip-sync speaking mouth, smooth plastic/vinyl shading (roughness ~0.68). Pets and animals MUST be matching 3D smooth blocky Roblox toy-style figures (NOT photorealistic). Environments MUST be clean modern 3D Roblox Studio sets with subtle glossy/reflective tile or hardwood floors catching soft character reflections, smooth painted walls with crisp trim, recessed ceiling panels or bright clean daylight sky, rich dramatic ambient color lighting (warm daylight in town, moody indigo/blue with glowing white ceiling panels during suspense/lights-out scenes), crisp contact shadows under every foot and prop. Every prop (8x8 wooden chessboard with distinct standing pieces, lockers, desks, chairs, bus) is properly scaled, grounded, and aligned with zero floating or clipping. STRICTLY NOT 2D, NOT Minecraft, NO Steve, NO voxel cubes, NO pixel art, NO pixelated cobblestone, NO duplicate clone characters, NO random extra NPCs, NO melted faces, NO watermarks.";

const WORLD_REFERENCE_PACKS = {
  town_square: "3D Roblox Studio Town Square: smooth light-grey stone plaza tiles with border curbs, tiered central circular fountain with translucent blue water, manicured green grass planters, wooden park benches with metal armrests, black vintage streetlamps, colorful 2-story smooth stucco townhouses with pitched tile roofs, arched storefronts, rounded 3D tree canopies, crisp blue sky with puffy 3D clouds.",
  neighborhood_street: "3D Roblox Studio Suburban Street: smooth dark-grey asphalt road with white lane dashes, raised concrete sidewalks, white picket fences, two-story smooth-sided family houses with front porches, garage doors, tidy green lawns, mailboxes.",
  town_hall: "3D Roblox Studio Town Hall: smooth cream marble facade, tall white front columns, wide stone front steps, double dark-wood arched entrance doors, golden roof clock/emblem, trimmed hedges.",
  pizzeria: "3D Roblox Studio Italian Pizzeria: warm terracotta plaster walls, red-white-green striped awning, glowing front windows, round outdoor cafe tables and chairs, warm string lights.",
  school_hallway: "3D Roblox Studio School Hallway: long row of bright cobalt-blue metal lockers with vertical vent slots and silver handles, glossy reflective alternating blue-and-white checkered tile floor catching soft character reflections, clean cream/lavender upper walls with framed red/blue/green square art panels, cork bulletin board with notes, brown classroom door with bright orange frame and round porthole window, recessed bright rectangular fluorescent ceiling lights.",
  classroom: "3D Roblox Studio Classroom: smooth light-cream walls, wide chalkboard/whiteboard at front, teacher wooden desk with apple and books, neat rows of light-wood student desks with metal legs and chairs, tall sunlit windows, round wall clock.",
  cafeteria: "3D Roblox Studio Cafeteria: long rectangular lunch tables with attached bench seating, serving counter line, bright glossy checkered tile floor, large windows.",
  school_bus: "3D Roblox Studio Yellow School Bus: smooth beveled rectangular bright yellow body, black horizontal trim stripes, red stop-sign paddle on left side, rounded black tires with grey hubcaps, tinted rectangular windows, dual round headlights, black bumpers; interior with dark-grey vinyl bench seats and yellow grab rails.",
  chess_set: "3D Roblox Studio Wooden Tournament Chessboard: flat square board with crisp alternating 8x8 cream-ivory and walnut-brown squares, dark wood border frame resting flat on table/bench, distinct glossy carved white and black chess pieces standing firmly on squares with contact shadows, zero floating or overlapping pieces.",
  school_props: "3D Roblox Studio School Props: cobalt-blue lockers, wooden desks, grounded backpacks beside chairs, notebooks, pencils, glowing dark-blue/yellow framed rule signboards, cork bulletin board, trifold science fair boards, round wall clock.",
  backyard: "3D Roblox Studio Backyard (refs/locations/backyard.png): bright flat green lawn, chunky white picket fence, square path pavers, blocky wooden patio table and two chairs, classic boxy swing set, low-poly rounded green trees and cube hedges, pastel-yellow two-story house with pitched brown roof, sunny blue sky with blocky white clouds.",
  alexs_room: "3D Roblox Studio Alex Bedroom (refs/locations/alexs_room.png): matte slate-blue and light-grey walls, boxy single bed on left with dark-grey duvet, blocky gaming desk on right with monitor, keyboard, headphones, blue LED glow, wall shelves with gold trophy and chess knight, dark-grey rug on smooth tan plastic floor, sunny window.",
  emilys_room: "3D Roblox Studio Emily Bedroom (refs/locations/emilys_room.png): pastel baby-pink and cream walls, white blocky bed on left with flat pink quilt, white star pillow and plush toy bunny, white boxy study desk under sunny window, white bookshelf with colorful brick books, round cream rug on tan plastic floor, glowing round string lights.",
  living_room: "3D Roblox Studio Living Room (refs/locations/living_room.png): warm cream walls with white baseboards, blocky dark navy-blue L-shaped sofa, chunky brown coffee table on beige rug, brown TV stand with black flat-screen TV on right wall, cone floor lamp, blocky potted plant, bright window showing sunny sky and low-poly green trees.",
  restaurant: "3D Roblox Studio Italian Restaurant / Pizzeria (refs/locations/restaurant.png): pastel-orange and cream smooth walls, blocky tables with red-and-white checkered tablecloths and boxy wooden chairs, terracotta-and-cream checkered floor, brick-red arched pizza oven counter in back, glowing round yellow hanging ball lights, sunny windows."
};

const CANONICAL_LOCATIONS = [
  "classroom",
  "school_hallway",
  "backyard",
  "restaurant",
  "alexs_room",
  "emilys_room",
  "living_room",
  "town_square",
  "town_hall"
];

function normalizeLocationId(raw) {
  const s = String(raw || "").toLowerCase().trim().replace(/[\s-]+/g, "_").replace(/[^a-z0-9_]/g, "");
  if (CANONICAL_LOCATIONS.includes(s)) return s;
  const aliases = {
    class: "classroom", the_class: "classroom", the_classroom: "classroom",
    hall: "school_hallway", hallway: "school_hallway", the_school_hallway: "school_hallway",
    yard: "backyard", the_backyard: "backyard",
    pizzeria: "restaurant", the_restaurant: "restaurant", pizza: "restaurant",
    alex_room: "alexs_room", alexs_bedroom: "alexs_room",
    emily_room: "emilys_room", emilys_bedroom: "emilys_room",
    living: "living_room", lounge: "living_room",
    square: "town_square", plaza: "town_square",
    city_hall: "town_hall", hall_building: "town_hall"
  };
  return aliases[s] || "";
}

function matchWorldReferences(text) {
  const t = String(text || "").toLowerCase();
  const hits = [];
  if (/\b(town square|plaza|fountain|downtown|city|main street|market|town)\b/.test(t)) hits.push(WORLD_REFERENCE_PACKS.town_square);
  if (/\b(street|road|neighborhood|suburban|sidewalk|house|home|front yard|porch)\b/.test(t)) hits.push(WORLD_REFERENCE_PACKS.neighborhood_street);
  if (/\b(town hall|mayor|city hall|office|columns|council)\b/.test(t)) hits.push(WORLD_REFERENCE_PACKS.town_hall);
  if (/\b(pizza|pizzeria|italian|chef|restaurant|cafe|pasta)\b/.test(t)) hits.push(WORLD_REFERENCE_PACKS.pizzeria);
  if (/\b(hall|hallway|locker|lockers|corridor|lights out|hall monitor|school)\b/.test(t)) hits.push(WORLD_REFERENCE_PACKS.school_hallway);
  if (/\b(classroom|teacher|chalkboard|whiteboard|desk|lesson|class|science fair)\b/.test(t)) hits.push(WORLD_REFERENCE_PACKS.classroom);
  if (/\b(cafeteria|lunch|canteen|lunchroom)\b/.test(t)) hits.push(WORLD_REFERENCE_PACKS.cafeteria);
  if (/\b(bus|school bus|yellow bus)\b/.test(t)) hits.push(WORLD_REFERENCE_PACKS.school_bus);
  if (/\b(chess|chessboard|pawn|knight|rook|king|queen|bishop|checkmate)\b/.test(t)) hits.push(WORLD_REFERENCE_PACKS.chess_set);
  if (/\b(backyard|yard|swing set|picket fence|patio)\b/.test(t)) hits.push(WORLD_REFERENCE_PACKS.backyard);
  if (/\b(alex'?s? room|alex'?s? bedroom)\b/.test(t)) hits.push(WORLD_REFERENCE_PACKS.alexs_room);
  if (/\b(emily'?s? room|emily'?s? bedroom)\b/.test(t)) hits.push(WORLD_REFERENCE_PACKS.emilys_room);
  if (/\b(living room|lounge|sofa|couch)\b/.test(t)) hits.push(WORLD_REFERENCE_PACKS.living_room);
  if (/\b(restaurant|pizzeria|pizza oven)\b/.test(t)) hits.push(WORLD_REFERENCE_PACKS.restaurant);
  if (/\b(backpack|notebook|locker|bulletin|science fair|signboard|school)\b/.test(t)) hits.push(WORLD_REFERENCE_PACKS.school_props);
  return [...new Set(hits)].slice(0, 3).join(" ");
}
function stripNonVisualCharacterNotes(text) {
  return String(text || "")
    .replace(/\b(personality|backstory|bio|background story|voice|tone|dialogue style|motivation|traits)\s*:[^.|\n]*(?:\.|$)/gi, "")
    .replace(/["'“”]?CHECKMATE!?["'“”]?\s*(stamp|text|banner|sign)?\s*(appears|flies|pops)?[^.]*\.?/gi, "")
    .replace(/\b(exploding|explodes|flying)\s+(chessboard|board|pieces|teacups?|cups?|chairs?|furniture)\b/gi, "resting $2")
    .replace(/\s{2,}/g, " ")
    .replace(/\s+([.,;])/g, "$1")
    .trim();
}

const DEFAULT_ROBLOX_MOTION_LOCK = "Authentic classic Roblox R6 animation motion (smooth vinyl/plastic toy avatars, NOT Minecraft): stiff hinged R6 shoulder/hip/head rotation only, crisp painted 2D face decal lip-sync swapping smoothly when speaking, grounded feet and props with zero floating or clipping, smooth slow cinematic camera push/pan, zero limb morphing, no text, no watermarks.";
const DEFAULT_FAMILY_LOCK = "Fixed main cast designs (classic smooth Roblox R6 avatars — repeat verbatim ONLY when visibly present): ALEX: teen classic Roblox R6 male avatar, messy jet-black sculpted layered hair with thin red headband strip, slight confident smirk with half-lidded dark eyes, solid matte black pullover hoodie with front pocket and drawstring, tiny silver chess-knight keychain hanging from belt loop, dark charcoal baggy pants, white sneakers. BISCUIT: small smooth blocky Roblox toy golden retriever dog with rounded bevels, golden tan fur, tiny brass monocle over right eye, holding a tiny white chess pawn in mouth, deadpan brow. SIR FLUFFINGTON: small smooth puffy white Roblox toy poodle with curly sculpted fur puffs, red bow tie on neck, calm smug face. REX: taller broader smooth blocky Roblox husky dog king wearing tilted gold crown and red royal cape with white trim and gold clasps, stern serious brow. MAGNUS CARLSEN: classic Roblox R6 adult male avatar, neat short swept-back brown hair, serious focused brows and flat mouth, crisp white button-up collared shirt, dark charcoal trousers, white sneakers. DAD: taller broader classic Roblox R6 male avatar, messy dark brown sculpted spiky hair, stern flat mouth with thick angled eyebrows, dark navy blue knit sweater with two horizontal muted blue-grey chest stripes over white collar, dark charcoal baggy pants, white sneakers. MOM: classic Roblox R6 female avatar, long wavy chestnut brown sculpted hair parted in the middle, warm smiling face with rounded dark eyes, soft dusty-pink knit sweater with tiny white flower pendant necklace, dark charcoal pants, white sneakers. LITTLE SISTER: shorter classic Roblox R6 female avatar, long wavy dark brown sculpted hair with small light-pink bow clip on left side, wide happy smiling face with closed curved eyes, light pink long-sleeve top with white star on chest and pale sleeve stripes, light-wash baggy blue jeans with small white star on knee, white sneakers.";


const JSON_HEADERS = {
  "content-type": "application/json; charset=utf-8",
  "cache-control": "no-store",
  "x-content-type-options": "nosniff"
};

const schemaPromises = new WeakMap();

const TOOLS = [
  {
    name: "health",
    description: "Check Worker version, database connectivity and enabled capabilities; does not reveal secret values.",
    inputSchema: { type: "object", properties: {}, additionalProperties: false }
  },
  {
    name: "studio_guide",
    description: "Return the safest recommended In This Town Studio workflow, including which tools to call in order and the Agnes billing restriction.",
    inputSchema: { type: "object", properties: {}, additionalProperties: false }
  },
  {
    name: "music_status",
    description: "Check whether the default background music track is stored in the configured R2 bucket. Does not reveal credentials.",
    inputSchema: { type: "object", properties: {}, additionalProperties: false }
  },
  {
    name: "story_generate",
    description: "Generate a Roblox Storytime script and save a new project and episode in D1.",
    inputSchema: {
      type: "object",
      properties: {
        prompt: { type: "string", minLength: 1, maxLength: 8000 },
        title: { type: "string", maxLength: 160 },
        language: { type: "string", maxLength: 40, default: "English" },
        duration_seconds: { type: "integer", minimum: 30, maximum: 300 }
      },
      required: ["prompt"], additionalProperties: false
    }
  },
  {
    name: "episode_plan",
    description: "Use the text model to turn a script into timed, production-ready scenes and save them as database rows.",
    inputSchema: {
      type: "object",
      properties: {
        project_id: { type: "string", maxLength: 80 },
        episode_id: { type: "string", maxLength: 80 },
        script: { type: "string", minLength: 1, maxLength: 20000 },
        title: { type: "string", maxLength: 160 },
        language: { type: "string", maxLength: 40 },
        duration_seconds: { type: "integer", minimum: 30, maximum: 300 },
        scenes_count: { type: "integer", minimum: 3, maximum: 30 }
      },
      required: ["script"], additionalProperties: false
    }
  },
  {
    name: "character_list",
    description: "List saved characters (including appearance, outfit, motion_notes, and ref_url) from D1 memory.",
    inputSchema: {
      type: "object",
      properties: { project_id: { type: "string", maxLength: 80 } },
      additionalProperties: false
    }
  },
  {
    name: "character_update",
    description: "Update a saved character's description, outfit, motion_notes, or ref_url in D1 memory.",
    inputSchema: {
      type: "object",
      properties: {
        character_id: { type: "string", maxLength: 80 },
        description: { type: "string", maxLength: 3000 },
        outfit: { type: "string", maxLength: 1000 },
        motion_notes: { type: "string", maxLength: 1000 },
        ref_url: { type: "string", maxLength: 500 }
      },
      required: ["character_id"], additionalProperties: false
    }
  },
  {
    name: "github_read_file",
    description: "Read a file from the connected GitHub repository (requires GITHUB_TOKEN, GITHUB_OWNER, GITHUB_REPO secrets).",
    inputSchema: {
      type: "object",
      properties: { path: { type: "string", maxLength: 300 }, ref: { type: "string", maxLength: 120 } },
      required: ["path"], additionalProperties: false
    }
  },
  {
    name: "github_update_file",
    description: "Create or update a file in the connected GitHub repository using UTF-8-safe Base64 (triggers Cloudflare auto-deploy if wired).",
    inputSchema: {
      type: "object",
      properties: {
        path: { type: "string", maxLength: 300 },
        content: { type: "string", maxLength: 500000 },
        message: { type: "string", maxLength: 200 },
        branch: { type: "string", maxLength: 120 }
      },
      required: ["path", "content", "message"], additionalProperties: false
    }
  },
  {
    name: "github_trigger_render",
    description: "Trigger the free GitHub Actions FFmpeg renderer (.github/workflows/render.yml) with Ken Burns zoompan + burned-in captions.",
    inputSchema: {
      type: "object",
      properties: {
        title: { type: "string", maxLength: 160 },
        manifest_json: { type: "string", maxLength: 200000 },
        aspect_ratio: { type: "string", enum: ["16:9", "9:16"] },
        publish_youtube: { type: "boolean" },
        publish_buffer: { type: "boolean" },
        yt_privacy: { type: "string", enum: ["private", "unlisted", "public"] },
        publish_tiktok_draft: { type: "boolean" }
      },
      required: ["manifest_json"], additionalProperties: false
    }
  },
  {
    name: "soundza_search_sfx",
    description: "Search free CC0 sound effects via Soundza API (no API key needed for 20 core CC0 samples like whoosh, pop, door, footstep, sparkle, transition; optional SOUNDZA_API_KEY for full library).",
    inputSchema: {
      type: "object",
      properties: {
        query: { type: "string", maxLength: 120, description: "Optional filter keyword (e.g. whoosh, door, pop, footstep, sparkle)." },
        limit: { type: "integer", minimum: 1, maximum: 20 }
      },
      additionalProperties: false
    }
  },
  {
    name: "openverse_search_audio",
    description: "Search 5.2M free CC0/openly-licensed background music and sound effects on Openverse (no API key required).",
    inputSchema: {
      type: "object",
      properties: {
        query: { type: "string", minLength: 1, maxLength: 200 },
        license: { type: "string", enum: ["cc0", "by", "all"] },
        limit: { type: "integer", minimum: 1, maximum: 10 }
      },
      required: ["query"], additionalProperties: false
    }
  },
  {
    name: "github_render_status",
    description: "Check status, conclusion, and download link of the latest GitHub Actions render.yml runs.",
    inputSchema: {
      type: "object",
      properties: { limit: { type: "integer", minimum: 1, maximum: 10 } },
      additionalProperties: false
    }
  },
  {
    name: "world_references_get",
    description: "Return reusable 3D Roblox Studio reference specs for the Town, School Hallway/Classroom/Cafeteria, School Bus, Chessboard, School Props, and main cast (strictly 3D, NOT 2D or Minecraft).",
    inputSchema: {
      type: "object",
      properties: {
        category: { type: "string", enum: ["all", "town", "school", "school_bus", "chess", "cast", "style"] }
      },
      additionalProperties: false
    }
  },
  {
    name: "d1_prune_old_media",
    description: "Safely delete expired temporary /d1media/ chunks to keep Cloudflare D1 Free well under its 500 MB database limit.",
    inputSchema: {
      type: "object",
      properties: { max_age_hours: { type: "integer", minimum: 1, maximum: 720 } },
      additionalProperties: false
    }
  },
  {
    name: "studio_secrets_check",
    description: "Return safe true/false booleans showing which optional free API keys/secrets are configured (never exposes secret values).",
    inputSchema: { type: "object", properties: {}, additionalProperties: false }
  },
  {
    name: "buffer_list_channels",
    description: "List connected YouTube, TikTok, and Instagram channels from Buffer's free GraphQL API (requires optional BUFFER_API_KEY secret).",
    inputSchema: { type: "object", properties: {}, additionalProperties: false }
  },
  {
    name: "episode_autopilot",
    description: "One-prompt orchestrator to save Claude Free messages: generates script, plans scenes with saved character + motion locks, optionally generates images (Agnes) + narration (locked Fish Audio voice) saved to free D1 /d1media/, and optionally triggers GitHub Actions FFmpeg MP4 render with Openverse BGM, ducking, SFX, Whisper karaoke captions, and optional YouTube/Buffer publishing.",
    inputSchema: {
      type: "object",
      properties: {
        idea: { type: "string", maxLength: 8000 },
        title: { type: "string", maxLength: 160 },
        language: { type: "string", maxLength: 40 },
        aspect_ratio: { type: "string", enum: ["16:9", "9:16"] },
        duration_seconds: { type: "integer", minimum: 30, maximum: 300 },
        scenes_count: { type: "integer", minimum: 3, maximum: 12 },
        music_url: { type: "string", maxLength: 1000 },
        music_query: { type: "string", maxLength: 200 },
        enable_whisper: { type: "boolean" },
        enable_sfx: { type: "boolean" },
        generate_images: { type: "boolean" },
        generate_voice: { type: "boolean" },
        trigger_render: { type: "boolean" },
        publish_youtube: { type: "boolean" },
        publish_buffer: { type: "boolean" }
      },
      required: ["idea"], additionalProperties: false
    }
  },
  {
    name: "character_create",
    description: "Save a reusable character profile and visual prompt. Image generation is a separate explicit operation.",
    inputSchema: {
      type: "object",
      properties: {
        project_id: { type: "string", maxLength: 80 },
        episode_id: { type: "string", maxLength: 80 },
        name: { type: "string", minLength: 1, maxLength: 120 },
        description: { type: "string", minLength: 1, maxLength: 3000 },
        outfit: { type: "string", maxLength: 1000 },
        style: { type: "string", maxLength: 500 }
      },
      required: ["name", "description"], additionalProperties: false
    }
  },
  {
    name: "image_generate",
    description: "Generate one scene image with Agnes Image 2.5 Flash (up to 4 reference images). Files are saved to free D1 /d1media/ storage.",
    inputSchema: {
      type: "object",
      properties: {
        project_id: { type: "string", maxLength: 80 },
        episode_id: { type: "string", maxLength: 80 },
        scene_id: { type: "string", maxLength: 80 },
        prompt: { type: "string", minLength: 1, maxLength: 2048 },
        steps: { type: "integer", minimum: 1, maximum: 8 },
        seed: { type: "integer", minimum: 0, maximum: 2147483647 },
        style_lock: { type: ["string", "boolean"], maxLength: 900 }
      },
      required: ["prompt"], additionalProperties: false
    }
  },
  {
    name: "video_submit",
    description: "Submit one asynchronous Agnes Video 2.5 Flash job. Requires an idempotency key and explicit acknowledgement that trial prices may change or account billing may differ.",
    inputSchema: {
      type: "object",
      properties: {
        project_id: { type: "string", maxLength: 80 },
        episode_id: { type: "string", maxLength: 80 },
        scene_id: { type: "string", maxLength: 80 },
        prompt: { type: "string", minLength: 1, maxLength: 5000 },
        mode: { type: "string", enum: ["text", "keyframe", "reference"] },
        first_frame: { type: "string", maxLength: MAX_MEDIA_TEXT, description: "Public HTTPS image URL; local/data URLs and Base64 are not accepted." },
        last_frame: { type: "string", maxLength: MAX_MEDIA_TEXT, description: "Public HTTPS image URL; local/data URLs and Base64 are not accepted." },
        images: { type: "array", maxItems: 5, items: { type: "string", maxLength: MAX_MEDIA_TEXT, description: "Public HTTPS image URL." } },
        audios: { type: "array", maxItems: 3, items: { type: "string", maxLength: MAX_MEDIA_TEXT, description: "Public HTTPS audio URL." } },
        seconds: { type: "integer", minimum: 4, maximum: 12 },
        aspect_ratio: { type: "string", enum: ["16:9", "9:16", "1:1", "4:3", "3:4", "21:9"] },
        idempotency_key: { type: "string", minLength: 8, maxLength: 160 },
        confirm_possible_charges: { type: "boolean" },
        fallback_image_url: { type: "string", maxLength: MAX_MEDIA_TEXT, description: "Optional public HTTPS URL or /d1media/... path used ONLY if Agnes 503 auto-falls back to free GitHub Actions FFmpeg." },
        fallback_narration: { type: "string", maxLength: 2000, description: "Optional narration text passed to GitHub Actions FFmpeg fallback." }
      },
      required: ["prompt", "idempotency_key", "confirm_possible_charges"], additionalProperties: false
    }
  },
  {
    name: "video_status",
    description: "Poll an Agnes video job using a saved job_id or a provider video_id.",
    inputSchema: {
      type: "object", properties: {
        job_id: { type: "string", maxLength: 80 },
        video_id: { type: "string", maxLength: 200 }
      }, additionalProperties: false
    }
  },
  {
    name: "voice_generate",
    description: "Generate speech with Fish Audio s3-pro-free. Returns provider word-level timing segments when available and creates a word-synchronized SRT when project and episode IDs are supplied. This is TTS, not music generation.",
    inputSchema: {
      type: "object", properties: {
        project_id: { type: "string", maxLength: 80 },
        episode_id: { type: "string", maxLength: 80 },
        text: { type: "string", minLength: 1, maxLength: 5000 },
        reference_id: { type: "string", maxLength: 300 },
        language: { type: "string", maxLength: 35, description: "Optional BCP-47 language tag used by Fish Audio normalization and word alignment." },
        format: { type: "string", enum: ["mp3", "wav", "opus", "pcm"], default: "opus" },
        word_timestamps: { type: "boolean", default: true, description: "Return exact word-level alignment from Fish Audio when available." }
      }, required: ["text"], additionalProperties: false
    }
  },
  {
    name: "subtitle_generate",
    description: "Validate timed dialogue or Fish Audio word-level timestamps and store/update an SRT subtitle track. It does not render or burn subtitles into a video.",
    inputSchema: {
      type: "object", properties: {
        project_id: { type: "string", maxLength: 80 },
        episode_id: { type: "string", maxLength: 80 },
        language: { type: "string", maxLength: 40 },
        lines: {
          type: "array", minItems: 1, maxItems: 3000,
          items: {
            type: "object", properties: {
              start: { type: "number", minimum: 0 },
              end: { type: "number", minimum: 0 },
              text: { type: "string", minLength: 1, maxLength: 2000 },
              speaker: { type: "string", maxLength: 80 }
            }, required: ["start", "end", "text"], additionalProperties: false
          }
        }
      }, required: ["lines"], additionalProperties: false
    }
  },
  {
    name: "export_manifest_create",
    description: "Create a validated export manifest for the browser renderer. It does not create an MP4; use the Studio page's browser-side FFmpeg renderer.",
    inputSchema: {
      type: "object", properties: {
        project_id: { type: "string", maxLength: 80 },
        episode_id: { type: "string", maxLength: 80 },
        title: { type: "string", maxLength: 160 },
        resolution: { type: "string", enum: ["720p", "480p"] }
      }, additionalProperties: false
    }
  },
  {
    name: "project_get",
    description: "Retrieve a project and its episodes, characters, scenes, jobs, assets, audio tracks and subtitles.",
    inputSchema: { type: "object", properties: { project_id: { type: "string", minLength: 1, maxLength: 80 } }, required: ["project_id"], additionalProperties: false }
  },
  {
    name: "job_status",
    description: "Retrieve a saved job and provider result metadata by job ID.",
    inputSchema: { type: "object", properties: { job_id: { type: "string", minLength: 1, maxLength: 80 } }, required: ["job_id"], additionalProperties: false }
  }
];

/* -------------------- COMMON HELPERS -------------------- */

function json(data, status = 200, headers = {}) {
  return new Response(JSON.stringify(data), { status, headers: { ...JSON_HEADERS, ...headers } });
}

function cleanText(value, max = MAX_TEXT, field = "text") {
  if (typeof value !== "string") throw new Error(`${field} must be a string.`);
  const out = value.trim();
  if (!out) throw new Error(`${field} cannot be empty.`);
  if (out.length > max) throw new Error(`${field} exceeds ${max} characters.`);
  return out;
}

function optionalText(value, max, fallback = "") {
  if (value === undefined || value === null || value === "") return fallback;
  return cleanText(value, max);
}

function boundedInt(value, fallback, min, max, field = "number") {
  if (value === undefined || value === null || value === "") return fallback;
  const n = Number(value);
  if (!Number.isInteger(n) || n < min || n > max) throw new Error(`${field} must be an integer from ${min} to ${max}.`);
  return n;
}

function boundedNumber(value, fallback, min, max, field = "number") {
  if (value === undefined || value === null || value === "") return fallback;
  const n = Number(value);
  if (!Number.isFinite(n) || n < min || n > max) throw new Error(`${field} must be between ${min} and ${max}.`);
  return n;
}

function uuid() { return crypto.randomUUID(); }

function parseJson(value, fallback = null) {
  if (typeof value !== "string") return fallback;
  try { return JSON.parse(value); } catch { return fallback; }
}

function bytesToBase64(bytes) {
  let out = "";
  for (let i = 0; i < bytes.length; i += 0x8000) {
    out += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  }
  return btoa(out);
}

function base64ToBytes(value) {
  const cleaned = value.replace(/^data:[^,]*,/i, "").replace(/\s/g, "");
  if (!/^[A-Za-z0-9+/]*={0,2}$/.test(cleaned) || cleaned.length % 4 === 1) throw new Error("Invalid base64 media input.");
  const bin = atob(cleaned);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

async function readBytesLimited(request, maxBytes) {
  const declared = Number(request.headers.get("content-length") || 0);
  if (declared > maxBytes) throw new Error("Request body is too large.");
  if (!request.body) return new Uint8Array();
  const reader = request.body.getReader();
  const chunks = [];
  let total = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > maxBytes) {
        await reader.cancel("body limit exceeded");
        throw new Error("Request body is too large.");
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  const out = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) { out.set(chunk, offset); offset += chunk.byteLength; }
  return out;
}

async function readJson(request, maxBytes = MAX_JSON_BYTES) {
  const bytes = await readBytesLimited(request, maxBytes);
  let raw;
  try { raw = new TextDecoder("utf-8", { fatal: true }).decode(bytes); }
  catch { throw new Error("Request body must be valid UTF-8."); }
  let data;
  try { data = JSON.parse(raw); }
  catch { throw new Error("Request body must be valid JSON."); }
  if (!data || typeof data !== "object" || Array.isArray(data)) throw new Error("Request body must be a JSON object.");
  return data;
}

async function fetchWithTimeout(url, options = {}, timeoutMs = 60000) {
  const controller = new AbortController();
  const externalSignal = options.signal;
  const relayAbort = () => controller.abort(externalSignal.reason);
  const timeout = setTimeout(() => controller.abort("timeout"), timeoutMs);
  if (externalSignal) {
    if (externalSignal.aborted) controller.abort(externalSignal.reason);
    else externalSignal.addEventListener("abort", relayAbort, { once: true });
  }
  try {
    return await fetch(url, { ...options, signal: controller.signal, redirect: "error" });
  } finally {
    clearTimeout(timeout);
    if (externalSignal) externalSignal.removeEventListener("abort", relayAbort);
  }
}

async function readResponseBytesLimited(response, maxBytes) {
  const declared = Number(response.headers.get("content-length") || 0);
  if (declared > maxBytes) throw new Error("Provider response exceeds the configured size limit.");
  if (!response.body) return new Uint8Array();
  const reader = response.body.getReader();
  const chunks = [];
  let total = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > maxBytes) {
        await reader.cancel("provider response size limit exceeded");
        throw new Error("Provider response exceeds the configured size limit.");
      }
      chunks.push(value);
    }
  } finally {
    try { reader.releaseLock(); } catch { /* stream was already released */ }
  }
  const bytes = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.byteLength; }
  return bytes;
}

async function fetchBodyWithTimeout(url, options = {}, timeoutMs = 60000, readBody = response => response.text()) {
  const controller = new AbortController();
  const externalSignal = options.signal;
  const relayAbort = () => controller.abort(externalSignal.reason);
  const timeout = setTimeout(() => controller.abort("timeout"), timeoutMs);
  if (externalSignal) {
    if (externalSignal.aborted) controller.abort(externalSignal.reason);
    else externalSignal.addEventListener("abort", relayAbort, { once: true });
  }
  try {
    const response = await fetch(url, { ...options, signal: controller.signal, redirect: "error" });
    const body = await readBody(response);
    return { response, body };
  } finally {
    clearTimeout(timeout);
    if (externalSignal) externalSignal.removeEventListener("abort", relayAbort);
  }
}

async function fetchJson(url, options = {}, timeoutMs = 60000) {
  const { response, body: raw } = await fetchBodyWithTimeout(url, options, timeoutMs, response => response.text());
  let data = null;
  try { data = raw ? JSON.parse(raw) : {}; } catch { /* handled below */ }
  if (!response.ok) {
    const providerMessage = data?.error?.message || data?.message || `HTTP ${response.status}`;
    const error = new Error(`Provider request failed (${response.status}): ${String(providerMessage).slice(0, 300)}`);
    error.status = response.status;
    error.retryAfter = response.headers.get("retry-after");
    throw error;
  }
  if (data === null) throw new Error("Provider returned invalid JSON.");
  return data;
}

async function fetchJsonRetryGet(url, options = {}, timeoutMs = 60000, attempts = 3) {
  let lastError;
  for (let attempt = 0; attempt < attempts; attempt++) {
    try { return await fetchJson(url, { ...options, method: "GET" }, timeoutMs); }
    catch (error) {
      lastError = error;
      const retryable = [429, 502, 503, 504].includes(error.status);
      if (!retryable || attempt === attempts - 1) throw error;
      const retryAfterSeconds = Number(error.retryAfter);
      const delay = Number.isFinite(retryAfterSeconds) && retryAfterSeconds > 0
        ? Math.min(4000, retryAfterSeconds * 1000)
        : 500 * (2 ** attempt);
      await new Promise(resolve => setTimeout(resolve, delay));
    }
  }
  throw lastError || new Error("Provider request failed.");
}

async function sha256Hex(value) {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return [...new Uint8Array(digest)].map(x => x.toString(16).padStart(2, "0")).join("");
}

/* -------------------- ORIGIN AND AUTH -------------------- */

function allowedOrigin(request, env) {
  const origin = request.headers.get("origin");
  if (!origin) return true;
  let parsed;
  try { parsed = new URL(origin); } catch { return false; }
  if (parsed.origin !== origin) return false;
  const configured = String(env.ALLOWED_ORIGINS || "").split(",").map(x => x.trim()).filter(Boolean);
  const sameOrigin = origin === new URL(request.url).origin;
  return sameOrigin || configured.includes(origin);
}

function corsHeaders(request, env) {
  const origin = request.headers.get("origin");
  const permitted = origin && allowedOrigin(request, env);
  const headers = {
    "access-control-allow-methods": "GET, HEAD, POST, PUT, OPTIONS",
    "access-control-allow-headers": "authorization, content-type, accept, mcp-protocol-version, mcp-method, mcp-name",
    "access-control-expose-headers": "mcp-protocol-version",
    "access-control-max-age": "600",
    "vary": "Origin"
  };
  if (permitted) headers["access-control-allow-origin"] = origin;
  return headers;
}

function authorized(request, env) {
  const expected = env.SUPERVISOR_TOKEN;
  if (typeof expected !== "string" || !expected) return false;
  const header = request.headers.get("authorization") || "";
  if (!header.startsWith("Bearer ")) return false;
  const supplied = header.slice(7).trim();
  const a = new TextEncoder().encode(supplied);
  const b = new TextEncoder().encode(expected);
  let diff = a.length ^ b.length;
  const max = Math.max(a.length, b.length);
  for (let i = 0; i < max; i++) diff |= (a[i] || 0) ^ (b[i] || 0);
  return diff === 0;
}

/* -------------------- ADDITIVE D1 SCHEMA -------------------- */

async function addColumnIfMissing(db, table, name, definition) {
  if (!/^[a-z_][a-z0-9_]*$/i.test(table) || !/^[a-z_][a-z0-9_]*$/i.test(name)) {
    throw new Error("Invalid SQL identifier during schema migration.");
  }
  const info = await db.prepare(`PRAGMA table_info(${table})`).all();
  const exists = (info.results || []).some(row => row.name === name);
  if (!exists) {
    try { await db.prepare(`ALTER TABLE ${table} ADD COLUMN ${name} ${definition}`).run(); }
    catch (error) {
      // Concurrent isolate migration can win the same ADD COLUMN race.
      const again = await db.prepare(`PRAGMA table_info(${table})`).all();
      if (!(again.results || []).some(row => row.name === name)) throw error;
    }
  }
}

async function migrate(env) {
  if (!env.DB) throw new Error("Missing D1 binding named DB.");

  // Phase 1: Create any missing tables first (indexes wait until columns exist).
  const createTableStatements = [
    `CREATE TABLE IF NOT EXISTS projects (id TEXT PRIMARY KEY, title TEXT NOT NULL, prompt TEXT, status TEXT NOT NULL DEFAULT 'created', data_json TEXT, created_at TEXT NOT NULL, updated_at TEXT NOT NULL)`,
    `CREATE TABLE IF NOT EXISTS jobs (id TEXT PRIMARY KEY, project_id TEXT, provider TEXT NOT NULL, type TEXT NOT NULL, status TEXT NOT NULL, provider_job_id TEXT, idempotency_key TEXT, request_json TEXT, result_json TEXT, error TEXT, created_at TEXT NOT NULL, updated_at TEXT NOT NULL)`,
    `CREATE TABLE IF NOT EXISTS assets (id TEXT PRIMARY KEY, project_id TEXT, job_id TEXT, type TEXT NOT NULL, url TEXT, mime_type TEXT, data_base64 TEXT, object_key TEXT, metadata_json TEXT, created_at TEXT NOT NULL)`,
    `CREATE TABLE IF NOT EXISTS temp_media_chunks (media_id TEXT NOT NULL, chunk_index INTEGER NOT NULL, mime_type TEXT NOT NULL, data TEXT NOT NULL, created_at TEXT NOT NULL, PRIMARY KEY (media_id, chunk_index))`,
    `CREATE TABLE IF NOT EXISTS episodes (id TEXT PRIMARY KEY, project_id TEXT NOT NULL, title TEXT NOT NULL, script TEXT NOT NULL, language TEXT NOT NULL, duration_seconds INTEGER NOT NULL, status TEXT NOT NULL, created_at TEXT NOT NULL, updated_at TEXT NOT NULL)`,
    `CREATE TABLE IF NOT EXISTS characters (id TEXT PRIMARY KEY, project_id TEXT, episode_id TEXT, name TEXT NOT NULL, description TEXT NOT NULL, outfit TEXT, style TEXT, visual_prompt TEXT NOT NULL, motion_notes TEXT, ref_url TEXT, created_at TEXT NOT NULL)`,
    `CREATE TABLE IF NOT EXISTS scenes (id TEXT PRIMARY KEY, project_id TEXT NOT NULL, episode_id TEXT NOT NULL, scene_code TEXT NOT NULL, scene_index INTEGER NOT NULL, start_seconds REAL NOT NULL, end_seconds REAL NOT NULL, narration TEXT NOT NULL, visual_prompt TEXT NOT NULL, camera TEXT, sound_notes TEXT, status TEXT NOT NULL DEFAULT 'planned', image_asset_id TEXT, video_job_id TEXT, video_asset_id TEXT, created_at TEXT NOT NULL, updated_at TEXT NOT NULL)`,
    `CREATE TABLE IF NOT EXISTS audio_tracks (id TEXT PRIMARY KEY, project_id TEXT, episode_id TEXT, asset_id TEXT, track_type TEXT NOT NULL, role TEXT, start_seconds REAL NOT NULL DEFAULT 0, volume REAL NOT NULL DEFAULT 1, created_at TEXT NOT NULL)`,
    `CREATE TABLE IF NOT EXISTS subtitles (id TEXT PRIMARY KEY, project_id TEXT, episode_id TEXT, language TEXT NOT NULL, format TEXT NOT NULL, content TEXT NOT NULL, created_at TEXT NOT NULL)`,
    `CREATE TABLE IF NOT EXISTS export_manifests (id TEXT PRIMARY KEY, project_id TEXT, episode_id TEXT, title TEXT NOT NULL, resolution TEXT NOT NULL, manifest_json TEXT NOT NULL, rendered INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL)`,
    `CREATE TABLE IF NOT EXISTS job_claims (scope TEXT NOT NULL, idempotency_key TEXT NOT NULL, request_hash TEXT NOT NULL, job_id TEXT NOT NULL, created_at TEXT NOT NULL, PRIMARY KEY(scope, idempotency_key))`
  ];
  await env.DB.batch(createTableStatements.map(sql => env.DB.prepare(sql)));

  // Phase 2: Add missing columns to every table before creating indexes.
  // All definitions are nullable or have explicit DEFAULT values so SQLite
  // can alter populated legacy tables safely without data loss.
  const columnMigrations = {
    projects: [
      ["title", "TEXT NOT NULL DEFAULT 'Untitled Story'"],
      ["prompt", "TEXT"],
      ["status", "TEXT NOT NULL DEFAULT 'created'"],
      ["data_json", "TEXT"],
      ["created_at", "TEXT"],
      ["updated_at", "TEXT"]
    ],
    jobs: [
      ["project_id", "TEXT"],
      ["provider", "TEXT"],
      ["type", "TEXT"],
      ["status", "TEXT"],
      ["provider_job_id", "TEXT"],
      ["idempotency_key", "TEXT"],
      ["request_json", "TEXT"],
      ["result_json", "TEXT"],
      ["error", "TEXT"],
      ["created_at", "TEXT"],
      ["updated_at", "TEXT"]
    ],
    assets: [
      ["project_id", "TEXT"],
      ["job_id", "TEXT"],
      ["type", "TEXT"],
      ["url", "TEXT"],
      ["mime_type", "TEXT"],
      ["data_base64", "TEXT"],
      ["object_key", "TEXT"],
      ["metadata_json", "TEXT"],
      ["created_at", "TEXT"]
    ],
    episodes: [
      ["project_id", "TEXT"],
      ["title", "TEXT NOT NULL DEFAULT 'Untitled Episode'"],
      ["script", "TEXT NOT NULL DEFAULT ''"],
      ["language", "TEXT NOT NULL DEFAULT 'English'"],
      ["duration_seconds", "INTEGER NOT NULL DEFAULT 120"],
      ["status", "TEXT NOT NULL DEFAULT 'created'"],
      ["created_at", "TEXT"],
      ["updated_at", "TEXT"]
    ],
    characters: [
      ["project_id", "TEXT"],
      ["episode_id", "TEXT"],
      ["name", "TEXT"],
      ["description", "TEXT"],
      ["outfit", "TEXT"],
      ["style", "TEXT"],
      ["visual_prompt", "TEXT"],
      ["motion_notes", "TEXT"],
      ["ref_url", "TEXT"],
      ["created_at", "TEXT"]
    ],
    scenes: [
      ["project_id", "TEXT"],
      ["episode_id", "TEXT"],
      ["scene_code", "TEXT"],
      ["scene_index", "INTEGER NOT NULL DEFAULT 0"],
      ["start_seconds", "REAL NOT NULL DEFAULT 0"],
      ["end_seconds", "REAL NOT NULL DEFAULT 0"],
      ["narration", "TEXT"],
      ["visual_prompt", "TEXT"],
      ["camera", "TEXT"],
      ["sound_notes", "TEXT"],
      ["status", "TEXT NOT NULL DEFAULT 'planned'"],
      ["image_asset_id", "TEXT"],
      ["video_job_id", "TEXT"],
      ["video_asset_id", "TEXT"],
      ["created_at", "TEXT"],
      ["updated_at", "TEXT"]
    ],
    audio_tracks: [
      ["project_id", "TEXT"],
      ["episode_id", "TEXT"],
      ["asset_id", "TEXT"],
      ["track_type", "TEXT"],
      ["role", "TEXT"],
      ["start_seconds", "REAL NOT NULL DEFAULT 0"],
      ["volume", "REAL NOT NULL DEFAULT 1"],
      ["created_at", "TEXT"]
    ],
    subtitles: [
      ["project_id", "TEXT"],
      ["episode_id", "TEXT"],
      ["language", "TEXT NOT NULL DEFAULT 'und'"],
      ["format", "TEXT NOT NULL DEFAULT 'srt'"],
      ["content", "TEXT NOT NULL DEFAULT ''"],
      ["created_at", "TEXT"]
    ],
    export_manifests: [
      ["project_id", "TEXT"],
      ["episode_id", "TEXT"],
      ["title", "TEXT"],
      ["resolution", "TEXT NOT NULL DEFAULT '720p'"],
      ["manifest_json", "TEXT NOT NULL DEFAULT '{}'"],
      ["rendered", "INTEGER NOT NULL DEFAULT 0"],
      ["created_at", "TEXT"]
    ],
    job_claims: [
      ["scope", "TEXT"],
      ["idempotency_key", "TEXT"],
      ["request_hash", "TEXT"],
      ["job_id", "TEXT"],
      ["created_at", "TEXT"]
    ]
  };
  for (const [table, columns] of Object.entries(columnMigrations)) {
    for (const [name, definition] of columns) {
      await addColumnIfMissing(env.DB, table, name, definition);
    }
  }

  // Phase 3: Create indexes now that every referenced column is guaranteed to exist.
  const createIndexStatements = [
    `CREATE INDEX IF NOT EXISTS idx_jobs_project_v8 ON jobs(project_id)`,
    `CREATE INDEX IF NOT EXISTS idx_assets_project_v8 ON assets(project_id)`,
    `CREATE INDEX IF NOT EXISTS idx_episodes_project_v8 ON episodes(project_id)`,
    `CREATE INDEX IF NOT EXISTS idx_scenes_episode_v8 ON scenes(episode_id, scene_index)`,
    `CREATE INDEX IF NOT EXISTS idx_characters_project_v8 ON characters(project_id)`,
    `CREATE INDEX IF NOT EXISTS idx_audio_episode_v8 ON audio_tracks(episode_id)`,
    `CREATE INDEX IF NOT EXISTS idx_subtitles_episode_v8 ON subtitles(episode_id)`
  ];
  await env.DB.batch(createIndexStatements.map(sql => env.DB.prepare(sql)));
}

async function ensureSchema(env) {
  if (!env.DB || (typeof env.DB !== "object" && typeof env.DB !== "function")) {
    throw new Error("Missing D1 binding named DB.");
  }
  let pending = schemaPromises.get(env.DB);
  if (!pending) {
    pending = migrate(env).catch(error => {
      schemaPromises.delete(env.DB);
      throw error;
    });
    schemaPromises.set(env.DB, pending);
  }
  return pending;
}

async function saveProject(env, project) {
  const now = new Date().toISOString();
  const existing = await env.DB.prepare("SELECT * FROM projects WHERE id = ?").bind(project.id).first();
  const oldData = parseJson(existing?.data_json, {});
  const nextData = { ...(oldData && typeof oldData === "object" ? oldData : {}), ...(project.data || {}) };
  await env.DB.prepare(`
    INSERT INTO projects (id,title,prompt,status,data_json,created_at,updated_at)
    VALUES (?,?,?,?,?,?,?)
    ON CONFLICT(id) DO UPDATE SET
      title=excluded.title,
      prompt=COALESCE(excluded.prompt, projects.prompt),
      status=excluded.status,
      data_json=excluded.data_json,
      updated_at=excluded.updated_at
  `).bind(
    project.id, project.title || existing?.title || "Untitled Story", project.prompt ?? existing?.prompt ?? null,
    project.status || existing?.status || "created", JSON.stringify(nextData), existing?.created_at || now, now
  ).run();
}

async function saveAssetMetadata(env, asset) {
  const id = asset.id || uuid();
  await env.DB.prepare(`
    INSERT INTO assets (id,project_id,job_id,type,url,mime_type,data_base64,object_key,metadata_json,created_at)
    VALUES (?,?,?,?,?, ?, NULL, ?, ?, ?)
  `).bind(id, asset.project_id || null, asset.job_id || null, asset.type, asset.url || null,
    asset.mime_type || null, asset.object_key || null, JSON.stringify(asset.metadata || {}), new Date().toISOString()).run();
  return id;
}

async function saveBinary(env, asset, bytes) {
  const id = asset.id || uuid();
  let objectKey = null;
  let mediaUrl = null;
  let storage = "browser-response-only";
  if (env.MEDIA && typeof env.MEDIA.put === "function") {
    objectKey = `assets/${id}`;
    await env.MEDIA.put(objectKey, bytes, { httpMetadata: { contentType: asset.mime_type || "application/octet-stream" } });
    mediaUrl = `/media/${id}`;
    storage = "R2";
  } else {
    // No R2: store base64-encoded bytes in free D1 /d1media/ chunks instead
    const b64 = bytesToBase64(bytes);
    const d1Path = await saveD1Media(env, id, b64, asset.mime_type || "application/octet-stream");
    if (d1Path) {
      mediaUrl = d1Path;
      storage = "D1-temp-48h";
    }
  }
  await saveAssetMetadata(env, {
    ...asset, id, url: mediaUrl, object_key: objectKey,
    metadata: { ...(asset.metadata || {}), persisted: Boolean(mediaUrl), storage }
  });
  return { asset_id: id, url: mediaUrl, persisted: Boolean(mediaUrl), storage };
}

async function saveD1Media(env, id, base64Data, mimeType) {
  const b64 = String(base64Data || "").replace(/^data:[^;]+;base64,/, "").replace(/\s+/g, "");
  if (!b64) return null;
  const CHUNK_SIZE = 200000;
  const now = new Date().toISOString();
  const stmts = [];
  for (let i = 0, idx = 0; i < b64.length; i += CHUNK_SIZE, idx++) {
    stmts.push(
      env.DB.prepare("INSERT OR REPLACE INTO temp_media_chunks (media_id,chunk_index,mime_type,data,created_at) VALUES (?,?,?,?,?)")
        .bind(id, idx, mimeType || "application/octet-stream", b64.slice(i, i + CHUNK_SIZE), now)
    );
  }
  await env.DB.batch(stmts);
  // Best-effort cleanup of temp files older than 48h
  try {
    const cutoff = new Date(Date.now() - 48 * 60 * 60 * 1000).toISOString();
    await env.DB.prepare("DELETE FROM temp_media_chunks WHERE created_at < ?").bind(cutoff).run();
  } catch {}
  return `/d1media/${id}`;
}

async function handleD1Media(env, mediaId) {
  const id = cleanText(mediaId, 100, "media_id");
  const rows = await env.DB.prepare("SELECT mime_type, data FROM temp_media_chunks WHERE media_id=? ORDER BY chunk_index ASC").bind(id).all();
  const list = rows.results || [];
  if (!list.length) return new Response("Media not found or expired.", { status: 404 });
  const mime = list[0].mime_type || "application/octet-stream";
  const b64 = list.map(r => r.data).join("");
  const bytes = base64ToBytes(b64);
  const ext = mime.includes("png") ? "png" : mime.includes("jpeg") ? "jpg" : mime.includes("webp") ? "webp" : mime.includes("mpeg") ? "mp3" : mime.includes("wav") ? "wav" : mime.includes("ogg") ? "ogg" : "bin";
  return new Response(bytes, {
    status: 200,
    headers: {
      "content-type": mime,
      "content-disposition": `inline; filename="studio-${id.slice(0, 8)}.${ext}"`,
      "cache-control": "public, max-age=86400"
    }
  });
}

/* -------------------- TEXT MODEL -------------------- */

function extractChatText(data) {
  const choices = data?.choices;
  if (Array.isArray(choices)) {
    const content = choices[0]?.message?.content;
    if (typeof content === "string") return content;
    if (Array.isArray(content)) return content.map(part => part.text || "").join("\n");
  }
  if (Array.isArray(data?.output)) {
    const pieces = [];
    for (const item of data.output) {
      if (item.type === "message" && Array.isArray(item.content)) {
        for (const part of item.content) if (part.type === "output_text" && part.text) pieces.push(part.text);
      }
    }
    if (pieces.length) return pieces.join("\n");
  }
  if (typeof data?.output_text === "string") return data.output_text;
  return "";
}

async function callOpenAICompat(url, apiKey, model, system, user, jsonMode = false, options = {}) {
  const timeoutMs = Number(options.timeoutMs) || 25000;
  const maxTokens = Number(options.maxTokens) || (jsonMode ? 4000 : 4500);
  const body = {
    model,
    messages: [{ role: "system", content: system }, { role: "user", content: user }],
    temperature: options.temperature ?? 0.7,
    max_tokens: maxTokens
  };
  if (jsonMode && options.sendResponseFormat !== false) {
    body.response_format = { type: "json_object" };
  }
  const headers = {
    authorization: `Bearer ${apiKey}`,
    "content-type": "application/json",
    ...(options.extraHeaders || {})
  };
  const data = await fetchJson(url, { method: "POST", headers, body: JSON.stringify(body) }, timeoutMs);
  const result = extractChatText(data);
  if (!result) throw new Error(`${options.label || "Provider"} returned no text content.`);
  return { text: result, model_used: data.model || model };
}

async function callOpenRouter(env, system, user, jsonMode = false, options = {}) {
  const hasGroq = Boolean(env.GROQ_API_KEY);
  const hasGemini = Boolean(env.GEMINI_API_KEY);
  const hasOpenRouter = Boolean(env.OPENROUTER_API_KEY);
  const hasNvidia = Boolean(env.NVIDIA_API_KEY);
  const hasSambaNova = Boolean(env.SAMBANOVA_API_KEY);
  const hasOtherExternal = hasGroq || hasGemini || hasNvidia || hasSambaNova;
  const preferWorkersAi = String(env.PREFER_WORKERS_AI || "").toLowerCase() === "true";

  if (!hasGroq && !hasGemini && !hasOpenRouter && !hasNvidia && !hasSambaNova && !preferWorkersAi) {
    throw new Error("Missing OPENROUTER_API_KEY secret.");
  }

  const providerErrors = [];

  // 1. Groq (fast official free tier; OpenAI-compatible)
  if (hasGroq && !options.skipGroq) {
    const groqModels = [...new Set([env.GROQ_MODEL || "openai/gpt-oss-120b", "openai/gpt-oss-20b", "qwen/qwen3.8-27b"])];
    for (const model of groqModels) {
      try {
        const res = await callOpenAICompat(
          "https://api.groq.com/openai/v1/chat/completions",
          env.GROQ_API_KEY,
          model,
          jsonMode ? `${system} Respond with valid JSON only.` : system,
          user,
          jsonMode,
          { label: "Groq", timeoutMs: 25000, maxTokens: jsonMode ? 6000 : 8000 }
        );
        return { text: res.text, model_used: `groq:${res.model_used}` };
      } catch (err) {
        providerErrors.push(`groq/${model}: ${String(err?.message || err).slice(0, 140)}`);
      }
    }
  }

  // 2. Google AI Studio / Gemini API (official free tier; OpenAI-compatible)
  if (hasGemini) {
    const geminiModels = [...new Set([env.GEMINI_MODEL || "gemini-4-hydrogen", "gemini-3.8-flash", "gemini-3.6-flash", "gemini-3.5-flash-lite", "gemini-3.1-flash-lite"])];
    for (const model of geminiModels) {
      try {
        const res = await callOpenAICompat(
          "https://generativelanguage.googleapis.com/v1beta/openai/chat/completions",
          env.GEMINI_API_KEY,
          model,
          system,
          user,
          jsonMode,
          { label: "Gemini", timeoutMs: 30000, maxTokens: jsonMode ? 6000 : 8000 }
        );
        return { text: res.text, model_used: `gemini:${res.model_used}` };
      } catch (err) {
        providerErrors.push(`gemini/${model}: ${String(err?.message || err).slice(0, 140)}`);
      }
    }
  }

  // 3. OpenRouter (official free models)
  if (hasOpenRouter) {
    const orModel = env.OPENROUTER_MODEL || OPENROUTER_MODEL;
    let orLastError = null;
    let orRetryable = false;
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        return await callOpenAICompat(
          "https://openrouter.ai/api/v1/chat/completions",
          env.OPENROUTER_API_KEY,
          orModel,
          system,
          user,
          jsonMode,
          {
            label: "OpenRouter",
            timeoutMs: 30000,
            maxTokens: jsonMode ? 6000 : 8000,
            extraHeaders: {
              "http-referer": "https://in-this-town-studio.sbsyd549.workers.dev",
              "x-title": "In This Town Studio"
            }
          }
        );
      } catch (error) {
        orLastError = error;
        const message = String(error?.message || error || "").toLowerCase();
        const isTimeout = message.includes("timeout") || message.includes("abort");
        const isRetryableStatus = [429, 502, 503, 504].includes(error?.status);
        orRetryable = isTimeout || isRetryableStatus;
        // Preserve direct auth/empty-response errors when OpenRouter is the only configured external key.
        if (!orRetryable && !hasOtherExternal) throw error;
        if (!orRetryable) break;
        if (attempt === 0) await new Promise(resolve => setTimeout(resolve, 600));
      }
    }
    if (orLastError) {
      providerErrors.push(`openrouter/${orModel}: ${String(orLastError?.message || orLastError).slice(0, 140)}`);
    }
  }

  // 4. NVIDIA NIM (permanent free rate-limited Developer Program access, no card, ~40 RPM)
  if (hasNvidia) {
    const nvModels = [...new Set([
      env.NVIDIA_MODEL || "nvidia/nemotron-3-ultra-550b-a55b",
      "deepseek-ai/deepseek-v4.1-flash",
      "nvidia/nemotron-3.5-lightning-30b-a3b",
      "meta/llama-3.3-70b-instruct"
    ])];
    for (const nvModel of nvModels) {
      try {
        const res = await callOpenAICompat(
          "https://integrate.api.nvidia.com/v1/chat/completions",
          env.NVIDIA_API_KEY,
          nvModel,
          jsonMode ? `${system} Respond with valid JSON only.` : system,
          user,
          jsonMode,
          { label: "NVIDIA NIM", timeoutMs: 30000, maxTokens: jsonMode ? 6000 : 8000, sendResponseFormat: false }
        );
        return { text: res.text, model_used: `nvidia:${res.model_used}` };
      } catch (err) {
        providerErrors.push(`nvidia/${nvModel}: ${String(err?.message || err).slice(0, 140)}`);
      }
    }
  }

  // 4b. SambaNova Cloud (optional free tier, no card: 20 RPM / 20 RPD / 200K TPD per model)
  if (hasSambaNova) {
    const snModels = [...new Set([env.SAMBANOVA_MODEL || "gpt-oss-120b", "gemma-4-31B-it", "Meta-Llama-3.3-70B-Instruct"])];
    for (const snModel of snModels) {
      try {
        const res = await callOpenAICompat(
          "https://api.sambanova.ai/v1/chat/completions",
          env.SAMBANOVA_API_KEY,
          snModel,
          jsonMode ? `${system} Respond with valid JSON only.` : system,
          user,
          jsonMode,
          { label: "SambaNova", timeoutMs: 25000, maxTokens: jsonMode ? 6000 : 8000, sendResponseFormat: false }
        );
        return { text: res.text, model_used: `sambanova:${res.model_used}` };
      } catch (err) {
        providerErrors.push(`sambanova/${snModel}: ${String(err?.message || err).slice(0, 140)}`);
      }
    }
  }

  // 5. Built-in Cloudflare Workers AI (no extra key required)
  if (env.AI && typeof env.AI.run === "function") {
    const cfModels = [
      "@cf/openai/gpt-oss-120b",
      "@cf/google/gemma-4-26b-a4b-it",
      "@cf/meta/llama-3.3-70b-instruct-fp8-fast",
      "@cf/meta/llama-3.1-8b-instruct-fast"
    ];
    for (const cfModel of cfModels) {
      try {
        const aiResult = await env.AI.run(cfModel, {
          messages: [
            { role: "system", content: jsonMode ? `${system} Respond with valid JSON only.` : system },
            { role: "user", content: user }
          ],
          max_tokens: jsonMode ? 4000 : 3000,
          temperature: 0.6
        });
        const cfText = typeof aiResult?.response === "string"
          ? aiResult.response
          : (aiResult?.response && typeof aiResult.response === "object"
              ? JSON.stringify(aiResult.response)
              : extractChatText(aiResult));
        if (cfText && cfText.trim()) return { text: cfText, model_used: `${cfModel} (fallback)` };
        providerErrors.push(`${cfModel}: empty response`);
      } catch (cfError) {
        providerErrors.push(`${cfModel}: ${String(cfError?.message || cfError).slice(0, 140)}`);
      }
    }
  }

  throw new Error(`All configured text providers failed (${providerErrors.join(" | ") || "no providers available"}).`);
}

function parseJsonFromModel(output) {
  const textValue = output.trim().replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/, "");
  try { return JSON.parse(textValue); } catch { /* try braces below */ }
  const start = textValue.indexOf("{");
  const end = textValue.lastIndexOf("}");
  if (start >= 0 && end > start) {
    try { return JSON.parse(textValue.slice(start, end + 1)); } catch { /* invalid */ }
  }
  throw new Error("The text model did not return valid JSON. Retry the planning step; no scenes were saved.");
}

/* -------------------- PROJECT AND EPISODE WORKFLOW -------------------- */

function computeNarrationBudget(durationSec) {
  const d = Math.max(30, Number(durationSec) || 120);
  // Calibrated for locked Fish Audio voice (~2.12–2.22 words/sec -> 110–119s for 120s, NEVER > 2:00)
  const minWords = Math.max(45, Math.round(d * 2.00));     // 120s => 240 words (~1:50)
  const targetWords = Math.max(50, Math.round(d * 2.12));  // 120s => 254 words (~1:56)
  const maxWords = Math.max(55, Math.round(d * 2.22));     // 120s => 266 words (~1:59 cap)
  return { duration: d, minWords, targetWords, maxWords, wps: 2.15 };
}

function countWords(text) {
  const s = String(text || "").trim();
  return s ? s.split(/\s+/).filter(Boolean).length : 0;
}

function trimTextToMaxWords(text, maxWords) {
  const cleaned = String(text || "").replace(/\s+/g, " ").trim();
  const words = cleaned ? cleaned.split(" ").filter(Boolean) : [];
  if (words.length <= maxWords) return cleaned;
  const sliced = words.slice(0, maxWords).join(" ");
  const lastStop = Math.max(sliced.lastIndexOf("."), sliced.lastIndexOf("!"), sliced.lastIndexOf("?"));
  if (lastStop >= Math.floor(sliced.length * 0.72)) return sliced.slice(0, lastStop + 1).trim();
  return sliced.replace(/[,;:\-]+$/, "").trim() + ".";
}

function extractNarratorScript(rawScript) {
  const text = String(rawScript || "");
  // Match NARRATOR SCRIPT even with markdown bold/headings like **NARRATOR SCRIPT:** or ### NARRATOR SCRIPT
  const m = text.match(/(?:^|\n)\s*(?:#{1,4}\s*|\*{1,2})?NARRATOR\s+SCRIPT(?:\*{1,2})?\s*:?\s*(?:\*{1,2})?\s*\n([\s\S]+?)(?=\n\s*(?:#{1,4}\s*|\*{1,2})?(?:TITLE|CHARACTERS|SCRIPT|NOTES?|PRODUCTION\s+NOTES?|VISUAL)\b|$)/i);
  const stripTags = (s) => String(s || "")
    .replace(/\[(?:VISUAL|CAST|LOCATION|BLOCKING|EXPRESSIONS?|LIGHTING|POSES?|DETAILS?|CAMERA|SFX|AUDIO|MUSIC|SCENE)[^\]]*\]/gi, "")
    .replace(/^\s*(?:#{1,4}\s*|\*{1,2})?(?:TITLE|CHARACTERS|NARRATOR|SCENE\s+\d+|CAST|LOCATION|BLOCKING|EXPRESSIONS?|LIGHTING|POSES?|DETAILS?|CAMERA|SFX|AUDIO|MUSIC)(?:\*{1,2})?\s*:.*$/gim, "")
    .replace(/^\s*[-*•]+\s*(?:\*\*)?(?:CAST|LOCATION|BLOCKING|EXPRESSIONS?|LIGHTING|POSES?|DETAILS?)(?:\*\*)?\s*:.*$/gim, "")
    .replace(/^\s*[A-Z][A-Z0-9_ ]{1,24}:\s*/gm, "")
    .replace(/\*\*|__|`/g, "")
    .replace(/\n{2,}/g, "\n")
    .replace(/\s{2,}/g, " ")
    .trim();
  if (m) {
    const cleaned = stripTags(m[1]);
    if (cleaned.split(/\s+/).filter(Boolean).length >= 20) return cleaned;
  }
  const scriptPart = text.match(/(?:^|\n)\s*(?:#{1,4}\s*|\*{1,2})?SCRIPT(?:\*{1,2})?\s*:?\s*\n([\s\S]+)/i);
  return stripTags(scriptPart ? scriptPart[1] : text);
}

async function storyGenerate(env, args) {
  const prompt = cleanText(args.prompt, 8000, "prompt");
  const language = optionalText(args.language, 40, "English");
  const duration = boundedInt(args.duration_seconds, 120, 30, 300, "duration_seconds");
  const budget = computeNarrationBudget(duration);
  const targetWords = budget.targetWords;
  const title = optionalText(args.title, 160, "Roblox Storytime Episode");
  const directorSystem = `You are a viral 3D Roblox "In This Town..." Storytime Creator and Film Director (classic smooth 3D Roblox R6 / Brookhaven / Bloxburg aesthetic — NEVER Minecraft, NEVER voxel/pixel art, NEVER 2D illustration).
From the user's idea, write a completely ORIGINAL, hilarious, gripping episode (TOTAL output under 9500 chars) with FOUR sections in exact order: TITLE, CHARACTERS, SCRIPT, and NARRATOR SCRIPT.

MANDATORY "IN THIS TOWN..." NARRATION VOICE (THIS IS WHAT MAKES THE STORY VIRAL — NEVER SOUND LIKE A BORING THIRD-PERSON IMAGE CAPTION):
- Write NARRATOR SCRIPT in FIRST-PERSON casual, witty teen/kid storytelling voice ("I", "my", "our town", talking directly to the viewer with conversational humor and personality).
- NEVER write stiff third-person scene descriptions or poetic prose (BANNED: "Morning sun bathes...", "casting golden light...", "eyes glittering...", "steps forward with a confident grin...", "pixel-perfect townsfolk..."). Every line must sound like a funny human narrator telling a wild real story to friends!
- Original Story Arc Rhythm (NEVER repeat canned phrasing or reuse stock plots — invent fresh, funny, specific details for every single episode!):
  1. INSTANT HOOK (Sentence 1): Open directly with the absurd town rule/premise ("In this town, ...").
  2. STAKES & RULES: Quickly show why everyone takes the rule seriously using a funny, ultra-specific local detail or consequence.
  3. NARRATOR ANGLE: Introduce who "I" am with dry humor or relatable overconfidence.
  4. INCITING MOVE: The narrator makes a bold/ridiculous choice or spots something suspicious.
  5. ESCALATION & TWIST: Fast back-and-forth momentum, short punchy dialogue quotes, unexpected complication or reveal that flips the rule on its head.
  6. SNAPPY PUNCHLINE: End with an ironic, laugh-out-loud callback line that ties straight back to the opening town rule.
- Write brisk, spoken sentences (6–14 words each, natural contractions like "I'm", "didn't", "couldn't", "that's"), with crisp rhythm and comedic timing.

STRICT DURATION & WORD LOCK:
- Target spoken runtime: ${Math.max(25, duration - 10)}–${duration} seconds (for 120s: strictly 1:50 to 2:00 — NEVER exceed 2:00!).
- EXACT spoken word budget in NARRATOR SCRIPT: ${budget.minWords}–${budget.maxWords} words (sweet spot: ${targetWords} words at ~2.15 words/sec).
- Zero stage directions, zero [CAST]/[LOCATION]/[VISUAL] tags, zero speaker labels inside NARRATOR SCRIPT.

CHARACTER FIDELITY RULE:
- NEVER contradict or swap any character's species, breed, or outfit mentioned in the prompt! (If a character is a dog, keep them a dog; never turn a poodle into a cat or change a character's hoodie/accessory color.)
- You are NOT limited to preset characters or locations — invent fresh original side details whenever the story needs them.

In CHARACTERS: list EVERY visible human/animal with concise VISUAL-ONLY details matching the prompt strictly (exact species, proportions, hair/fur, outfit colors, tiny signature accessories). NO personality essays.

In SCRIPT: pair each spoken first-person beat from NARRATOR SCRIPT with a clean, film-grade DIRECTOR SHOT covering ALL 7 pillars so images NEVER overlap, clip, or clone:
  [CAST]: exact visible character names + exact COUNT + species separation (zero clones, zero extras).
  [LOCATION]: saved set ID ONLY if it fits (classroom, school_hallway, backyard, restaurant, alexs_room, emilys_room, living_room, town_square, town_hall); otherwise describe a custom 3D Roblox Studio set cleanly.
  [BLOCKING]: LEFT / CENTER / RIGHT and FG / MG spacing, clear separation between silhouettes, facing direction.
  [EXPRESSIONS]: 2D Roblox face decal, eyebrow angle, eye gaze target, speaking mouth open vs. silent mouth closed.
  [LIGHTING]: time of day, key light direction, color mood, crisp grounded contact shadows.
  [POSES]: grounded posture + exact hand/paw contact with props.
  [DETAILS]: scaled grounded micro-props, clean framing, zero clipping/floating, zero exploding furniture, zero flying cups, zero floating text stamps.`;

  const result = await callOpenRouter(
    env,
    directorSystem,
    `Language: ${language}\nTarget duration: ${duration} seconds (MUST be ${Math.max(25, duration - 10)}–${duration}s).\nEXACT NARRATOR SCRIPT word count: ${budget.minWords}–${budget.maxWords} words (aim for ${targetWords}).\nPremise: ${prompt}`
  );
  let finalResult = result;
  let narratorScript = extractNarratorScript(finalResult.text);
  let narratorWordCount = countWords(narratorScript);

  // Strict auto-retry if narration is TOO SHORT or TOO LONG (keeps 120s episodes locked to 1:50–2:00)
  if (narratorWordCount < budget.minWords || narratorWordCount > budget.maxWords) {
    const issue = narratorWordCount < budget.minWords ? "TOO SHORT" : "TOO LONG";
    try {
      const retry = await callOpenRouter(
        env,
        `You are a viral FIRST-PERSON Roblox 'In This Town...' Storytime Creator. Your previous draft's NARRATOR SCRIPT was ${issue} (${narratorWordCount} words). Rewrite cleanly with ALL FOUR sections: TITLE, CHARACTERS, SCRIPT, and NARRATOR SCRIPT. MUST start with 'In this town, ...' in casual funny FIRST-PERSON voice ('I', 'my', 'our town') — NEVER boring third-person scenery descriptions like 'Morning sun bathes...'. Keep every character's exact species and outfit faithful. NARRATOR SCRIPT MUST be STRICTLY between ${budget.minWords} and ${budget.maxWords} spoken words (sweet spot: ${targetWords} words for ${Math.max(25, duration - 10)}–${duration}s, NEVER over ${duration}s). Zero tags inside NARRATOR SCRIPT.`,
        `Language: ${language}\nTarget duration: ${duration}s\nEXACT word range: ${budget.minWords}–${budget.maxWords} words (target ${targetWords}).\nPremise: ${prompt}`,
        false,
        { skipGroq: true }
      );
      const retryNarr = extractNarratorScript(retry.text);
      const retryWords = countWords(retryNarr);
      const prevDist = Math.abs(narratorWordCount - targetWords);
      const newDist = Math.abs(retryWords - targetWords);
      if (retryWords >= budget.minWords * 0.85 && newDist < prevDist) {
        finalResult = retry;
        narratorScript = retryNarr;
        narratorWordCount = retryWords;
      }
    } catch {}
  }

  // Final hard safety trim so spoken voiceover NEVER exceeds target duration cap (e.g. 2:00)
  if (narratorWordCount > budget.maxWords) {
    narratorScript = trimTextToMaxWords(narratorScript, budget.maxWords);
    narratorWordCount = countWords(narratorScript);
  }

  const estimatedDurationSec = Number((narratorWordCount / budget.wps).toFixed(1));
  const inSyncWindow = narratorWordCount >= budget.minWords && narratorWordCount <= budget.maxWords;

  const projectId = uuid();
  const episodeId = uuid();
  const now = new Date().toISOString();
  await saveProject(env, { id: projectId, title, prompt, status: "script_ready", data: { last_episode_id: episodeId, language, duration_seconds: duration, narrator_word_count: narratorWordCount, target_word_range: `${budget.minWords}-${budget.maxWords}`, estimated_duration_seconds: estimatedDurationSec, voice_reference_id: DEFAULT_FISH_VOICE_ID } });
  await env.DB.prepare(`INSERT INTO episodes (id,project_id,title,script,language,duration_seconds,status,created_at,updated_at) VALUES (?,?,?,?,?,?,?, ?, ?)`)
    .bind(episodeId, projectId, title, finalResult.text, language, duration, "script_ready", now, now).run();
  return {
    project_id: projectId,
    episode_id: episodeId,
    title,
    language,
    duration_seconds: duration,
    script: finalResult.text,
    narrator_script: narratorScript,
    narrator_word_count: narratorWordCount,
    target_word_range: `${budget.minWords}-${budget.maxWords}`,
    estimated_duration_seconds: estimatedDurationSec,
    in_sync_window: inSyncWindow,
    voice_reference_id: DEFAULT_FISH_VOICE_ID,
    model_used: finalResult.model_used
  };
}

async function episodePlan(env, args) {
  const script = cleanText(args.script, 20000, "script");
  const duration = boundedInt(args.duration_seconds, 120, 30, 300, "duration_seconds");
  const count = boundedInt(args.scenes_count, Math.min(20, Math.max(6, Math.ceil(duration / 8))), 3, 30, "scenes_count");
  const projectId = optionalText(args.project_id, 80, uuid());
  const episodeId = optionalText(args.episode_id, 80, uuid());
  const language = optionalText(args.language, 40, "English");
  const title = optionalText(args.title, 160, "Roblox Storytime Episode");

  // Reuse character designs already saved in this project so scene prompts
  // carry the same visible details instead of treating profiles as dead-end metadata.
  const characterResult = await env.DB.prepare(
    "SELECT name,description,outfit,motion_notes,visual_prompt FROM characters WHERE project_id=? ORDER BY created_at LIMIT 12"
  ).bind(projectId).all();
  const characterLocks = (characterResult.results || []).map(row => ({
    name: String(row.name || "").trim(),
    lock: stripNonVisualCharacterNotes(
      `${row.visual_prompt || `${row.name || "Character"}. ${row.description || ""}. Fixed outfit: ${row.outfit || ""}`}`
    ).slice(0, 320)
  })).filter(row => row.name && row.lock);
  const budget = computeNarrationBudget(duration);
  const avgSec = Number((duration / count).toFixed(1));
  const targetWordsPerScene = Math.max(8, Math.round(budget.targetWords / count));
  const minSceneWords = Math.max(7, Math.floor(budget.minWords / count));
  const maxSceneWords = Math.max(targetWordsPerScene + 1, Math.floor(budget.maxWords / count));
  const characterContext = characterLocks.length
    ? `\nSaved character visual looks ONLY (no personality prose; apply ONLY when visibly present):\n${JSON.stringify(characterLocks)}\n`
    : "\n";

  const result = await callOpenRouter(
    env,
    `You are an elite 3D Roblox Storytime Cinematographer and Storyboard Supervisor (classic smooth 3D Roblox R6 / Brookhaven / Bloxburg style — NOT Minecraft, NOT voxel/pixel art). Return ONLY one valid JSON object, no markdown, with a scenes array. Every scene must have: scene_id (string), start (number seconds), end (number seconds), characters (array of exact visible character/animal names in that shot), location (optional string: use classroom, school_hallway, backyard, restaurant, alexs_room, emilys_room, living_room, town_square, or town_hall ONLY if the scene actually fits it, otherwise ""), narration (string), visual_prompt (crisp, non-overlapping 420–680 chars, max 800 chars), camera (short framing & move string), sound_notes (short string). PRIORITY #1 — VIRAL FIRST-PERSON 'IN THIS TOWN...' NARRATION & STRICT RUNTIME LOCK: Keep narration in lively, funny FIRST-PERSON conversational voice ('I', 'my', 'our town' — start Scene 1 with 'In this town, ...'). NEVER rewrite it into dry third-person picture captions (NO 'Morning sun bathes...', NO 'pixel-perfect', NO describing lighting/outfits in narration!). Total narration across all ${count} scenes MUST be ${budget.minWords}–${budget.maxWords} words (for 120s: strictly 1:50–2:00, NEVER over 2:00!). Each ${avgSec}s scene MUST have strictly ${minSceneWords}–${maxSceneWords} punchy spoken words (sweet spot: ${targetWordsPerScene} words) advancing the story cleanly and synced to that shot. PRIORITY #2 — ALL 7 DIRECTOR PILLARS IN EVERY visual_prompt (clean, uncluttered, zero overlap): (1) CAST & COUNT (exact named characters, species & outfit separation, zero clones/extras); (2) LOCATION (exact saved set or rich custom 3D Roblox Studio set); (3) BLOCKING (LEFT/CENTER/RIGHT, FG/MG spacing so silhouettes never overlap); (4) EXPRESSIONS (2D Roblox face decal, brows, eye gaze, speaking mouth open vs. silent mouth closed); (5) LIGHTING (time of day, key direction, color mood, crisp contact shadows); (6) POSES (grounded posture + exact hand/paw contact with props); (7) FINE DETAILS (scaled grounded props, zero clipping/floating, clean negative space). NO exploding furniture, flying cups, floating text stamps, or personality prose.`,
    `Split this story into exactly ${count} chronological scenes covering 0 to ${duration} seconds with NO gaps or overlaps. Target ~${targetWordsPerScene} spoken words per scene (~${avgSec}s each) so narration is full, funny, and natural. Language: ${language}.${characterContext}Story:\n${script}`,
    true
  );
  const planned = parseJsonFromModel(result.text);
  if (!Array.isArray(planned.scenes) || planned.scenes.length < 3 || planned.scenes.length > 30) throw new Error("Planner JSON has no valid scenes array.");
  const scenes = planned.scenes.map((scene, index) => {
    const start = boundedNumber(scene.start, NaN, 0, duration, `scene ${index + 1} start`);
    const end = boundedNumber(scene.end, NaN, 0, duration, `scene ${index + 1} end`);
    if (end <= start) throw new Error(`Scene ${index + 1} has invalid timing.`);
    const narration = cleanText(String(scene.narration || ""), 5000, "scene narration");
    const baseVisualPrompt = stripNonVisualCharacterNotes(cleanText(String(scene.visual_prompt || ""), 1200, "visual_prompt"));
    const visOnlyText = baseVisualPrompt.toLocaleLowerCase();
    const matchedCharacters = characterLocks
      .filter(character => {
        const n = character.name.toLocaleLowerCase();
        return n && new RegExp(`\\b${n.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\b`, "i").test(visOnlyText);
      })
      .slice(0, 4);
    const lockText = matchedCharacters.map(character => `${character.name}: ${character.lock}`).join(" | ").slice(0, 420);
    const visualPrompt = lockText
      ? `${baseVisualPrompt.slice(0, Math.max(220, 950 - lockText.length)).trim()}. Character consistency locks: ${lockText}`.slice(0, 1000)
      : baseVisualPrompt.slice(0, 900);
    return {
      scene_id: cleanText(String(scene.scene_id || `scene_${index + 1}`), 80, "scene_id"),
      start, end,
      characters: Array.isArray(scene.characters) ? scene.characters.map(c => String(c || "").trim()).filter(Boolean).slice(0, 6) : [],
      location: normalizeLocationId(scene.location || ""),
      narration,
      visual_prompt: visualPrompt,
      camera: optionalText(scene.camera, 400, ""),
      sound_notes: optionalText(scene.sound_notes, 400, "")
    };
  }).sort((a, b) => a.start - b.start);
  if (scenes[0].start > 0.1 || scenes[scenes.length - 1].end < duration - 0.1) throw new Error("Planner scenes do not cover the full target duration.");
  for (let i = 1; i < scenes.length; i++) {
    if (scenes[i].start < scenes[i - 1].end - 0.25) throw new Error("Planner created overlapping scene timings. Retry planning.");
    if (scenes[i].start > scenes[i - 1].end + 0.75) throw new Error("Planner left a large timing gap between scenes. Retry planning.");
  }

  const now = new Date().toISOString();
  const existingProject = await env.DB.prepare("SELECT id FROM projects WHERE id = ?").bind(projectId).first();
  if (!existingProject) await saveProject(env, { id: projectId, title, prompt: script.slice(0, 1000), status: "planned", data: {} });
  else await saveProject(env, { id: projectId, title, status: "planned", data: { last_episode_id: episodeId } });
  const existingEpisode = await env.DB.prepare("SELECT id,created_at FROM episodes WHERE id=?").bind(episodeId).first();
  if (existingEpisode) {
    await env.DB.prepare("UPDATE episodes SET project_id=?,title=?,script=?,language=?,duration_seconds=?,status='planned',updated_at=? WHERE id=?")
      .bind(projectId, title, script, language, duration, now, episodeId).run();
    await env.DB.prepare("UPDATE scenes SET status='superseded',updated_at=? WHERE episode_id=? AND status<>'superseded'")
      .bind(now, episodeId).run();
  } else {
    await env.DB.prepare(`INSERT INTO episodes (id,project_id,title,script,language,duration_seconds,status,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?)`)
      .bind(episodeId, projectId, title, script, language, duration, "planned", now, now).run();
  }
  const sceneTableInfo = await env.DB.prepare("PRAGMA table_info(scenes)").all();
  const sceneColumns = sceneTableInfo.results || [];
  const hasSceneNumber = sceneColumns.some(col => col.name === "scene_number");
  const knownSceneCols = new Set([
    "id", "project_id", "episode_id", "scene_code", "scene_index",
    "start_seconds", "end_seconds", "narration", "visual_prompt",
    "camera", "sound_notes", "status", "created_at", "updated_at", "scene_number"
  ]);
  const extraRequiredCols = sceneColumns.filter(col =>
    col.notnull === 1 &&
    (col.dflt_value === null || col.dflt_value === undefined) &&
    col.pk === 0 &&
    !knownSceneCols.has(col.name) &&
    /^[a-z_][a-z0-9_]*$/i.test(col.name)
  );
  const insertCols = [
    "id", "project_id", "episode_id", "scene_code", "scene_index",
    "start_seconds", "end_seconds", "narration", "visual_prompt",
    "camera", "sound_notes", "status", "created_at", "updated_at"
  ];
  if (hasSceneNumber) insertCols.push("scene_number");
  for (const col of extraRequiredCols) insertCols.push(col.name);
  const placeholders = insertCols.map(() => "?").join(",");
  const insertSceneSql = `INSERT INTO scenes (${insertCols.join(",")}) VALUES (${placeholders})`;

  const savedScenes = [];
  for (let i = 0; i < scenes.length; i++) {
    const scene = scenes[i];
    const rowId = uuid();
    const values = [
      rowId, projectId, episodeId, scene.scene_id, i + 1,
      scene.start, scene.end, scene.narration, scene.visual_prompt,
      scene.camera, scene.sound_notes, "planned", now, now
    ];
    if (hasSceneNumber) values.push(i + 1);
    for (const col of extraRequiredCols) {
      const colType = String(col.type || "").toUpperCase();
      values.push(colType.includes("INT") || colType.includes("REAL") || colType.includes("NUM") ? 0 : "");
    }
    await env.DB.prepare(insertSceneSql).bind(...values).run();
    savedScenes.push({ ...scene, id: rowId });
  }
  const perSceneWordCounts = scenes.map(s => countWords(s.narration));
  const totalNarrationWords = perSceneWordCounts.reduce((a, b) => a + b, 0);
  const fullSyncedNarration = scenes.map(s => s.narration.trim()).filter(Boolean).join(" ");
  const estimatedDurationSec = Number((totalNarrationWords / budget.wps).toFixed(1));
  return {
    project_id: projectId,
    episode_id: episodeId,
    title,
    language,
    duration_seconds: duration,
    scenes_count: scenes.length,
    narration_word_count: totalNarrationWords,
    target_word_range: `${budget.minWords}-${budget.maxWords}`,
    per_scene_word_counts: perSceneWordCounts,
    estimated_duration_seconds: estimatedDurationSec,
    in_sync_window: totalNarrationWords >= budget.minWords && totalNarrationWords <= budget.maxWords,
    full_synced_narration: fullSyncedNarration,
    scenes: savedScenes,
    model_used: result.model_used,
    character_consistency_profiles_used: characterLocks.map(character => character.name)
  };
}

async function characterCreate(env, args) {
  const name = cleanText(args.name, 120, "name");
  const description = cleanText(args.description, 3000, "description");
  const outfit = optionalText(args.outfit, 1000, "consistent outfit based on the story");
  const style = optionalText(args.style, 500, "Authentic classic smooth Roblox R6 3D vinyl/plastic character render (NOT Minecraft, NOT voxel)");
  const motionNotes = optionalText(args.motion_notes, 1000, "");
  const refUrl = optionalText(args.ref_url, 500, "");
  const visualPrompt = `${style}. Roblox avatar character named ${name}. ${description}. Fixed outfit: ${outfit}.${motionNotes ? ` Signature motion: ${motionNotes}.` : ""} Full body, front three-quarter view, neutral studio background, distinctive repeatable colors and accessories, no text.`;
  const id = uuid();
  await env.DB.prepare("INSERT INTO characters (id,project_id,episode_id,name,description,outfit,style,visual_prompt,motion_notes,ref_url,created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?)")
    .bind(id, args.project_id || null, args.episode_id || null, name, description, outfit, style, visualPrompt, motionNotes || null, refUrl || null, new Date().toISOString()).run();
  return { character_id: id, name, description, outfit, style, motion_notes: motionNotes, ref_url: refUrl, visual_prompt: visualPrompt, note: "Profile saved with motion memory in D1." };
}

async function characterList(env, args = {}) {
  const q = args.project_id
    ? env.DB.prepare("SELECT id,project_id,name,description,outfit,style,motion_notes,ref_url,visual_prompt,created_at FROM characters WHERE project_id=? ORDER BY created_at DESC LIMIT 50").bind(cleanText(args.project_id, 80, "project_id"))
    : env.DB.prepare("SELECT id,project_id,name,description,outfit,style,motion_notes,ref_url,visual_prompt,created_at FROM characters ORDER BY created_at DESC LIMIT 50");
  const res = await q.all();
  return { characters: res.results || [], count: (res.results || []).length };
}

async function characterUpdate(env, args) {
  const id = cleanText(args.character_id, 80, "character_id");
  const existing = await env.DB.prepare("SELECT * FROM characters WHERE id=?").bind(id).first();
  if (!existing) throw new Error("Character not found.");
  const description = args.description !== undefined ? cleanText(args.description, 3000, "description") : existing.description;
  const outfit = args.outfit !== undefined ? optionalText(args.outfit, 1000, "") : existing.outfit;
  const motionNotes = args.motion_notes !== undefined ? optionalText(args.motion_notes, 1000, "") : (existing.motion_notes || "");
  const refUrl = args.ref_url !== undefined ? optionalText(args.ref_url, 500, "") : (existing.ref_url || "");
  const visualPrompt = `${existing.style || "Roblox storytime 3D character render"}. Roblox avatar character named ${existing.name}. ${description}. Fixed outfit: ${outfit}.${motionNotes ? ` Signature motion: ${motionNotes}.` : ""} Full body, front three-quarter view, neutral studio background, distinctive repeatable colors and accessories, no text.`;
  await env.DB.prepare("UPDATE characters SET description=?, outfit=?, motion_notes=?, ref_url=?, visual_prompt=? WHERE id=?")
    .bind(description, outfit, motionNotes || null, refUrl || null, visualPrompt, id).run();
  return { character_id: id, name: existing.name, description, outfit, motion_notes: motionNotes, ref_url: refUrl, visual_prompt: visualPrompt };
}

function utf8ToBase64(text) {
  const bytes = new TextEncoder().encode(String(text));
  let bin = "";
  for (let i = 0; i < bytes.length; i += 32768) bin += String.fromCharCode(...bytes.subarray(i, i + 32768));
  return btoa(bin);
}

function githubCfg(env) {
  if (!env.GITHUB_TOKEN || !env.GITHUB_OWNER || !env.GITHUB_REPO) {
    throw new Error("Missing GitHub secrets. Add GITHUB_TOKEN, GITHUB_OWNER, and GITHUB_REPO in Cloudflare Worker Secrets.");
  }
  return {
    token: env.GITHUB_TOKEN,
    owner: env.GITHUB_OWNER,
    repo: env.GITHUB_REPO,
    branch: env.GITHUB_BRANCH || "main",
    headers: {
      authorization: `Bearer ${env.GITHUB_TOKEN}`,
      accept: "application/vnd.github+json",
      "user-agent": "in-this-town-studio-worker",
      "content-type": "application/json"
    }
  };
}

async function githubReadFile(env, args) {
  const cfg = githubCfg(env);
  const path = cleanText(args.path, 300, "path").replace(/^\/+/, "");
  const ref = optionalText(args.ref, 120, cfg.branch);
  const url = `https://api.github.com/repos/${cfg.owner}/${cfg.repo}/contents/${path}?ref=${encodeURIComponent(ref)}`;
  const r = await fetchWithTimeout(url, { headers: cfg.headers }, 30000);
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(`GitHub read failed (${r.status}): ${j.message || "unknown error"}`);
  const content = j.content ? new TextDecoder().decode(base64ToBytes(String(j.content).replace(/\s+/g, ""))) : "";
  return { path: j.path, sha: j.sha, size: j.size, content };
}

async function githubUpdateFile(env, args) {
  const cfg = githubCfg(env);
  const path = cleanText(args.path, 300, "path").replace(/^\/+/, "");
  const branch = optionalText(args.branch, 120, cfg.branch);
  const message = cleanText(args.message, 200, "message");
  const getUrl = `https://api.github.com/repos/${cfg.owner}/${cfg.repo}/contents/${path}?ref=${encodeURIComponent(branch)}`;
  const getRes = await fetchWithTimeout(getUrl, { headers: cfg.headers }, 20000);
  const existing = getRes.ok ? await getRes.json().catch(() => ({})) : {};
  const body = { message, content: utf8ToBase64(args.content), branch, ...(existing.sha ? { sha: existing.sha } : {}) };
  const putUrl = `https://api.github.com/repos/${cfg.owner}/${cfg.repo}/contents/${path}`;
  const r = await fetchWithTimeout(putUrl, { method: "PUT", headers: cfg.headers, body: JSON.stringify(body) }, 30000);
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(`GitHub update failed (${r.status}): ${j.message || "unknown error"}`);
  return { path: j.content?.path || path, commit_sha: j.commit?.sha || null, commit_url: j.commit?.html_url || null, branch };
}

async function githubTriggerRender(env, args) {
  const cfg = githubCfg(env);
  const url = `https://api.github.com/repos/${cfg.owner}/${cfg.repo}/actions/workflows/render.yml/dispatches`;
  const r = await fetchWithTimeout(url, {
    method: "POST",
    headers: cfg.headers,
    body: JSON.stringify({
      ref: cfg.branch,
      inputs: {
        title: optionalText(args.title, 160, "in-this-town-episode"),
        manifest_json: cleanText(args.manifest_json, 200000, "manifest_json"),
        aspect_ratio: args.aspect_ratio === "9:16" ? "9:16" : "16:9",
        publish_youtube: args.publish_youtube === true ? "true" : "false",
        publish_buffer: args.publish_buffer === true ? "true" : "false",
        yt_privacy: ["private", "unlisted", "public"].includes(args.yt_privacy) ? args.yt_privacy : "private",
        publish_tiktok_draft: args.publish_tiktok_draft === true ? "true" : "false"
      }
    })
  }, 30000);
  if (r.status !== 204 && !r.ok) {
    const j = await r.json().catch(() => ({}));
    throw new Error(`GitHub render dispatch failed (${r.status}): ${j.message || "ensure .github/workflows/render.yml exists on main"}`);
  }
  return { ok: true, status: "dispatched", actions_url: `https://github.com/${cfg.owner}/${cfg.repo}/actions/workflows/render.yml` };
}


async function soundzaSearchSfx(env, args) {
  const q = optionalText(args.query, 120, "");
  const limit = boundedInt(args.limit, 10, 1, 20, "limit");
  const hasKey = Boolean(env.SOUNDZA_API_KEY);
  const headers = { "user-agent": "InThisTownStudio/9.12" };
  if (hasKey) headers.authorization = `Bearer ${env.SOUNDZA_API_KEY}`;
  const searchUrl = q
    ? `https://api.soundza.com/v1/sounds/search?q=${encodeURIComponent(q)}&type=sound_effect&limit=${limit}`
    : `https://api.soundza.com/v1/sounds/samples`;
  let data;
  try {
    data = await fetchJson(searchUrl, { method: "GET", headers }, 15000);
  } catch (err) {
    const fallbackUrl = `https://api.soundza.com/v1/sounds/samples${q ? `?q=${encodeURIComponent(q)}` : ""}`;
    data = await fetchJson(fallbackUrl, { method: "GET", headers: { "user-agent": "InThisTownStudio/9.12" } }, 15000);
  }
  const raw = Array.isArray(data.sounds) ? data.sounds : (Array.isArray(data.results) ? data.results : []);
  const results = raw.slice(0, limit).map(item => ({
    id: item.id || null,
    title: item.title || "",
    description: item.description || "",
    duration: item.duration || null,
    tags: Array.isArray(item.tags) ? item.tags.slice(0, 8) : [],
    download_url: item.download_url || null,
    license: item.license?.name || "CC0 / Soundza Free"
  }));
  return { count: results.length, mode: hasKey ? "full_library" : "no_key_cc0_samples", results };
}

async function openverseSearchAudio(args) {
  const query = cleanText(args.query, 200, "query");
  const license = ["cc0", "by"].includes(args.license) ? args.license : "cc0";
  const limit = boundedInt(args.limit, 5, 1, 10, "limit");
  const params = new URLSearchParams({ q: query, page_size: String(limit) });
  if (license !== "all") params.set("license", license);
  const r = await fetchWithTimeout(`https://api.openverse.org/v1/audio/?${params.toString()}`, {
    headers: { "User-Agent": "InThisTownStudio/9.3" }
  }, 15000);
  if (!r.ok) throw new Error(`Openverse API failed (${r.status})`);
  const data = await r.json();
  const results = (data.results || []).slice(0, limit).map(it => ({
    title: it.title || "Untitled",
    url: it.url || null,
    duration_ms: it.duration || 0,
    license: it.license || license,
    creator: it.creator || null,
    attribution: it.attribution || null
  }));
  return { query, count: results.length, results };
}

async function githubRenderStatus(env, args) {
  const cfg = githubCfg(env);
  const limit = boundedInt(args.limit, 5, 1, 10, "limit");
  const url = `https://api.github.com/repos/${cfg.owner}/${cfg.repo}/actions/workflows/render.yml/runs?per_page=${limit}`;
  const r = await fetchWithTimeout(url, { headers: cfg.headers }, 15000);
  if (!r.ok) {
    const j = await r.json().catch(() => ({}));
    throw new Error(`GitHub runs check failed (${r.status}): ${j.message || "check GITHUB_TOKEN Actions permission"}`);
  }
  const j = await r.json();
  const runs = (j.workflow_runs || []).slice(0, limit).map(run => ({
    run_number: run.run_number,
    status: run.status,
    conclusion: run.conclusion,
    created_at: run.created_at,
    updated_at: run.updated_at,
    html_url: run.html_url
  }));
  return { repo: `${cfg.owner}/${cfg.repo}`, count: runs.length, runs };
}

async function d1PruneOldMedia(env, args) {
  await ensureSchema(env);
  const hours = boundedInt(args.max_age_hours, 48, 1, 720, "max_age_hours");
  const cutoffIso = new Date(Date.now() - hours * 3600 * 1000).toISOString();
  const res = await env.DB.prepare("DELETE FROM temp_media_chunks WHERE created_at < ?").bind(cutoffIso).run();
  const rem = await env.DB.prepare("SELECT COUNT(*) AS chunks_remaining FROM temp_media_chunks").first();
  return {
    deleted_chunks: res?.meta?.changes ?? 0,
    chunks_remaining: Number(rem?.chunks_remaining || 0),
    cutoff_iso: cutoffIso,
    max_age_hours: hours
  };
}

let _agnesKeyCursor = 0;

function agnesKeyPool(env) {
  const candidates = [
    env.AGNES_API_KEY,
    env.AGNES_API_KEY_1,
    env.AGNES_API_KEY_2,
    env.AGNES_API_KEY2,
    env.AGNES_API_KEY_3,
    env.AGNES_API_KEY3,
    ...(typeof env.AGNES_API_KEYS === "string" ? env.AGNES_API_KEYS.split(",") : [])
  ];
  const cleaned = candidates
    .map(k => (typeof k === "string" ? k.trim() : ""))
    .filter(k => k.length >= 8);
  return [...new Set(cleaned)];
}

async function nextAgnesStartIdx(env, count) {
  if (count <= 1) return 0;
  const fallbackIdx = _agnesKeyCursor % count;
  _agnesKeyCursor = (_agnesKeyCursor + 1) % 1000000;
  if (!env?.DB) return fallbackIdx;
  try {
    await env.DB.prepare("CREATE TABLE IF NOT EXISTS studio_kv (k TEXT PRIMARY KEY, v TEXT NOT NULL, updated_at TEXT NOT NULL)").run();
    const row = await env.DB.prepare("SELECT v FROM studio_kv WHERE k = 'agnes_key_cursor'").first();
    const prev = row ? Number(row.v) : 0;
    const idx = (Number.isFinite(prev) ? prev : 0) % count;
    const nextVal = ((Number.isFinite(prev) ? prev : 0) + 1) % 1000000;
    await env.DB.prepare("INSERT INTO studio_kv (k, v, updated_at) VALUES ('agnes_key_cursor', ?, ?) ON CONFLICT(k) DO UPDATE SET v = excluded.v, updated_at = excluded.updated_at")
      .bind(String(nextVal), new Date().toISOString()).run();
    return idx;
  } catch {
    return fallbackIdx;
  }
}

function studioSecretsCheck(env) {
  return {
    agnes_image: agnesKeyPool(env).length > 0,
    agnes_keys_count: agnesKeyPool(env).length,
    fish_audio: Boolean(env.FISH_AUDIO_API_KEY || env.FISH_API_KEY),
    groq_free_llm: Boolean(env.GROQ_API_KEY),
    gemini_free_llm: Boolean(env.GEMINI_API_KEY),
    openrouter_free_llm: Boolean(env.OPENROUTER_API_KEY),
    nvidia_nim: Boolean(env.NVIDIA_API_KEY),
    workers_ai_binding: Boolean(env.AI && typeof env.AI.run === "function"),
    d1_db_binding: Boolean(env.DB),
    d1_media_storage: Boolean(env.DB),
    r2_media_binding: false,
    github_self_edit_and_render: Boolean(env.GITHUB_TOKEN && env.GITHUB_OWNER && env.GITHUB_REPO),
    sambanova_free_llm: Boolean(env.SAMBANOVA_API_KEY),
    soundza_full_sfx: Boolean(env.SOUNDZA_API_KEY),
    buffer_free_api: Boolean(env.BUFFER_API_KEY),
    tiktok_inbox_secret_in_worker: Boolean(env.TIKTOK_ACCESS_TOKEN)
  };
}

async function bufferListChannels(env) {
  const key = String(env.BUFFER_API_KEY || "").trim();
  if (!key) throw new Error("BUFFER_API_KEY secret is not configured in Cloudflare Worker.");
  const q = `query { account { organizations { id name channels { id name service } } } }`;
  const r = await fetchWithTimeout("https://api.buffer.com", {
    method: "POST",
    headers: { "Authorization": `Bearer ${key}`, "Content-Type": "application/json" },
    body: JSON.stringify({ query: q })
  }, 15000);
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(`Buffer API failed (${r.status}): ${JSON.stringify(j).slice(0, 200)}`);
  return j.data || j;
}

async function episodeAutopilot(env, args) {
  const idea = cleanText(args.idea, 8000, "idea");
  const language = optionalText(args.language, 40, "English");
  const duration = boundedInt(args.duration_seconds, 60, 30, 300, "duration_seconds");
  const title = optionalText(args.title, 160, "Roblox Storytime Episode");
  const scenesCount = boundedInt(args.scenes_count, Math.min(8, Math.max(3, Math.ceil(duration / 10))), 3, 12, "scenes_count");
  const genImages = args.generate_images !== false;
  const genVoice = args.generate_voice === true;
  const doRender = args.trigger_render === true;

  const story = await storyGenerate(env, { prompt: idea, title, language, duration_seconds: duration });
  const planned = await episodePlan(env, {
    project_id: story.project_id,
    episode_id: story.episode_id,
    title, language,
    duration_seconds: duration,
    scenes_count: scenesCount,
    script: story.script
  });

  const failures = [];
  const sceneOutputs = [];
  for (const sc of planned.scenes) {
    const item = { scene_id: sc.scene_id, start: sc.start, end: sc.end, narration: sc.narration, image_url: null, voice_url: null };
    if (genImages) {
      try {
        const img = await imageGenerate(env, {
          project_id: story.project_id, episode_id: story.episode_id, scene_id: sc.scene_id,
          provider: "agnes", prompt: sc.visual_prompt, aspect_ratio: "16:9", width: 1280, height: 720
        });
        if (img.data_url) {
          item.image_url = await saveD1Media(env, img.asset_id || uuid(), img.data_url, img.mime_type || "image/png");
        }
      } catch (e) { failures.push(`Image ${sc.scene_id}: ${String(e?.message || e).slice(0, 140)}`); }
    }
    if (genVoice && sc.narration) {
      try {
        const v = await voiceGenerate(env, {
          project_id: story.project_id, episode_id: story.episode_id,
          chunk: true, prefer_standard: true, text: sc.narration.slice(0, 380)
        });
        if (v.base64) {
          item.voice_url = await saveD1Media(env, uuid(), v.base64, v.mime_type || "audio/mpeg");
        }
      } catch (e) { failures.push(`Voice ${sc.scene_id}: ${String(e?.message || e).slice(0, 140)}`); }
    }
    sceneOutputs.push(item);
  }

  let renderDispatch = null;
  if (doRender && env.GITHUB_TOKEN) {
    try {
      const ar = args.aspect_ratio === "9:16" ? "9:16" : "16:9";
      renderDispatch = await githubTriggerRender(env, {
        title,
        aspect_ratio: ar,
        publish_youtube: args.publish_youtube === true,
        publish_buffer: args.publish_buffer === true,
        manifest_json: JSON.stringify({
          title,
          duration_seconds: duration,
          music_url: optionalText(args.music_url, 1000, "") || undefined,
          music_query: optionalText(args.music_query, 200, "") || undefined,
          enable_whisper: args.enable_whisper !== false,
          enable_sfx: args.enable_sfx !== false,
          enable_xfade: true,
          enable_progress_bar: true,
          enable_hook_banner: true,
          scenes: sceneOutputs
        })
      });
    } catch (e) { failures.push(`Render dispatch: ${String(e?.message || e).slice(0, 140)}`); }
  }

  return {
    project_id: story.project_id,
    episode_id: story.episode_id,
    title,
    scenes_count: sceneOutputs.length,
    scenes: sceneOutputs,
    render_dispatch: renderDispatch,
    failures
  };
}

const IMAGE_MODELS = {
  agnes:  { provider: "agnes",      model: "agnes-image-2.5-flash", secret: "AGNES_API_KEY",      maxRefs: 4  },
  muse:   { provider: "openrouter", model: "meta/muse-image-2",     secret: "OPENROUTER_API_KEY", maxRefs: 10, geoNote: "Geo-blocked (HTTP 403) in Iraq — use agnes (default)." },
  gemini: { provider: "gemini",     model: "gemini-nano-banana-3",  secret: "GEMINI_API_KEY",     maxRefs: 14 }
};

function parseImageDataUrl(item) {
  if (typeof item !== "string" || !item.trim()) return null;
  const trimmed = item.trim();
  const match = trimmed.match(/^data:(image\/(?:jpeg|jpg|png|webp));base64,([A-Za-z0-9+/=\s]+)$/i);
  if (match) {
    const mime = match[1].toLowerCase() === "image/jpg" ? "image/jpeg" : match[1].toLowerCase();
    const b64 = match[2].replace(/\s+/g, "");
    return { mime, base64: b64, data_url: `data:${mime};base64,${b64}`, bytes: base64ToBytes(b64) };
  }
  if (/^https?:\/\//i.test(trimmed)) {
    return { url: trimmed, data_url: trimmed, mime: "image/png", base64: "", bytes: null };
  }
  const b64 = trimmed.replace(/\s+/g, "");
  return { mime: "image/jpeg", base64: b64, data_url: `data:image/jpeg;base64,${b64}`, bytes: base64ToBytes(b64) };
}

function imgApiError(status, body, label) {
  const msg = body?.error?.message || body?.message || (typeof body?.error === "string" ? body.error : "");
  let hint = "";
  if (status === 401 || status === 403) hint = "Check API key or permissions.";
  else if (status === 402) hint = "Insufficient balance or in-flight budget limit.";
  else if (status === 429) hint = "Rate limit exceeded; retry shortly.";
  else if (status === 413) hint = "Reference images too large; compress before upload.";
  else if (status >= 500) hint = "Temporary provider error; retry shortly.";
  throw new Error(`${label} HTTP ${status}${msg ? ": " + String(msg).slice(0, 320) : ""}${hint ? " | " + hint : ""}`);
}

async function fetchImageBytesFromUrl(url) {
  const r = await fetchWithTimeout(url, { method: "GET" }, 30000);
  if (!r.ok) throw new Error(`Failed to download generated image: HTTP ${r.status}`);
  const bytes = new Uint8Array(await r.arrayBuffer());
  const mime = (r.headers.get("content-type") || "image/png").split(";")[0].trim();
  return { bytes, mime };
}

async function callExternalImageProvider(env, providerKey, prompt, refs, aspectRatio, args) {
  const cfg = IMAGE_MODELS[providerKey];
  if (!cfg) throw new Error(`Unknown image provider: ${providerKey}`);
  const secret = env[cfg.secret];
  if (!secret) throw new Error(`Missing Cloudflare secret: ${cfg.secret}`);
  if (refs.length > cfg.maxRefs) {
    throw new Error(`${cfg.model} supports at most ${cfg.maxRefs} reference images (got ${refs.length}).`);
  }

  let bytes = null;
  let mime = "image/png";

  if (cfg.provider === "openrouter") {
    const body = { model: cfg.model, prompt, aspect_ratio: aspectRatio, response_format: "b64_json", n: 1 };
    if (args.resolution || args.size) body.resolution = String(args.resolution || args.size);
    if (refs.length) {
      body.input_references = refs.map(ref => ({ type: "image_url", image_url: { url: ref.data_url } }));
    }
    const r = await fetchWithTimeout("https://openrouter.ai/api/v1/images", {
      method: "POST",
      headers: { authorization: `Bearer ${secret}`, "content-type": "application/json" },
      body: JSON.stringify(body)
    }, 60000);
    const j = await r.json().catch(() => ({}));
    if (!r.ok) imgApiError(r.status, j, "OpenRouter Image");
    const out = j.data?.[0] || {};
    if (out.b64_json) {
      bytes = base64ToBytes(out.b64_json);
      mime = out.media_type || "image/png";
    } else if (out.url) {
      const dl = await fetchImageBytesFromUrl(out.url);
      bytes = dl.bytes; mime = dl.mime;
    } else {
      throw new Error("OpenRouter Image returned no image data.");
    }
  } else if (cfg.provider === "agnes") {
    const body = { model: cfg.model, prompt, size: "1K", ratio: aspectRatio, extra_body: { response_format: "b64_json" } };
    if (refs.length) body.extra_body.image = refs.map(ref => ref.data_url);
    else body.return_base64 = true;
    const uniqueKeys = agnesKeyPool(env);
    if (!uniqueKeys.length) throw new Error("No valid AGNES_API_KEY configured in Cloudflare Worker secrets.");
    const startIdx = await nextAgnesStartIdx(env, uniqueKeys.length);
    const backoffSchedule = [5000, 10000, 18000, 22000];
    const maxAttempts = Math.max(4, uniqueKeys.length * 2);
    const slotTrace = [];
    let r, j;
    let succeeded = false;
    for (let attempt = 0; attempt < maxAttempts; attempt++) {
      const keyIdx = (startIdx + attempt) % uniqueKeys.length;
      const activeKey = uniqueKeys[keyIdx];
      r = await fetchWithTimeout("https://apihub.agnes-ai.com/v1/images/generations", {
        method: "POST",
        headers: { authorization: `Bearer ${activeKey}`, "content-type": "application/json" },
        body: JSON.stringify(body)
      }, 180000);
      j = await r.json().catch(() => ({}));
      slotTrace.push(`key#${keyIdx + 1}:${r.status}`);
      if (r.ok) { succeeded = true; break; }
      const retryable = [401, 403, 429, 502, 503, 504].includes(r.status);
      if (!retryable || attempt === maxAttempts - 1) break;
      const ra = Number(r.headers?.get?.("retry-after") || 0);
      const nextKeyDiff = uniqueKeys.length > 1 && (attempt + 1) < uniqueKeys.length;
      const waitMs = nextKeyDiff ? 500 : (ra > 0 ? Math.min(25000, Math.round(ra * 1000)) : (backoffSchedule[Math.min(attempt, backoffSchedule.length - 1)] + Math.floor(Math.random() * 1500)));
      await new Promise(resolve => setTimeout(resolve, waitMs));
    }
    if (!succeeded && !r.ok) imgApiError(r.status, j, `Agnes Image [tried ${slotTrace.join(", ")} | pool=${uniqueKeys.length}]`);
    const out = j.data?.[0] || {};
    if (out.b64_json) {
      bytes = base64ToBytes(out.b64_json);
      mime = out.media_type || "image/png";
    } else if (out.url) {
      const dl = await fetchImageBytesFromUrl(out.url);
      bytes = dl.bytes; mime = dl.mime;
    } else {
      throw new Error("Agnes Image returned no image data.");
    }
  } else if (cfg.provider === "gemini") {
    const parts = [{ text: prompt }];
    for (const ref of refs) {
      if (!ref.base64) throw new Error("Gemini requires inline base64 references, not external URLs.");
      parts.push({ inline_data: { mime_type: ref.mime, data: ref.base64 } });
    }
    const body = {
      contents: [{ role: "user", parts }],
      generationConfig: { responseModalities: ["TEXT", "IMAGE"], imageConfig: { aspectRatio } }
    };
    if (args.resolution || args.imageSize) {
      body.generationConfig.imageConfig.imageSize = String(args.resolution || args.imageSize);
    }
    const r = await fetchWithTimeout(`https://generativelanguage.googleapis.com/v1/models/${cfg.model}:generateContent`, {
      method: "POST",
      headers: { "x-goog-api-key": secret, "content-type": "application/json" },
      body: JSON.stringify(body)
    }, 60000);
    const j = await r.json().catch(() => ({}));
    if (!r.ok) imgApiError(r.status, j, "Gemini Image");
    if (j.promptFeedback?.blockReason) throw new Error(`Gemini blocked prompt: ${j.promptFeedback.blockReason}`);
    const part = (j.candidates?.[0]?.content?.parts || []).find(p => p.inlineData || p.inline_data);
    const img = part?.inlineData || part?.inline_data;
    if (!img?.data) throw new Error("Gemini returned no image part.");
    bytes = base64ToBytes(img.data);
    mime = img.mimeType || img.mime_type || "image/png";
  }

  if (!bytes || bytes.length < 100 || bytes.length > 12 * 1024 * 1024) {
    throw new Error(`${cfg.model} returned invalid or oversized image output.`);
  }
  return { bytes, mime, modelUsed: cfg.model };
}

async function imageGenerate(env, args) {
  const rawPrompt = cleanText(args.prompt, 4000, "prompt");
  const styleLock = args.style_lock === false ? "" : (typeof args.style_lock === "string" && args.style_lock.trim() ? args.style_lock.trim().slice(0, 900) : DEFAULT_ROBLOX_STYLE_LOCK);
  const cleanedRaw = stripNonVisualCharacterNotes(rawPrompt);
  const worldRef = matchWorldReferences(cleanedRaw);
  const antiCloneGuard = cleanedRaw.toLowerCase().includes("zero duplicate clones")
    ? ""
    : " COMPOSITION RULE: Render ONLY the exact named characters once each — zero duplicate clones, never copy one character's face/hair/hoodie onto another character, and never turn an animal/pet into a human. Keep scene clean with grounded props and zero floating text or stamps.";
  const enrichedRaw = (worldRef ? `${cleanedRaw} Environment/Prop reference: ${worldRef}` : cleanedRaw) + antiCloneGuard;
  const prompt = styleLock && !enrichedRaw.toLowerCase().includes("strictly 3d roblox studio")
    ? `${enrichedRaw} ${styleLock}`.slice(0, 5000)
    : enrichedRaw.slice(0, 5000);
  const steps = boundedInt(args.steps, 4, 1, 8, "steps");
  const requestedSeed = args.seed !== undefined ? boundedInt(args.seed, 1, 0, 2147483647, "seed") : null;
  const rawRefs = Array.isArray(args.reference_images) ? args.reference_images.slice(0, 14) : [];
  const parsedRefs = rawRefs.map(parseImageDataUrl).filter(r => r && (r.url || (r.bytes && r.bytes.length >= 100 && r.bytes.length <= 4 * 1024 * 1024)));
  const mode = parsedRefs.length > 0 ? "image_to_image" : "text_to_image";
  const width = boundedInt(args.width, 1024, 256, 1920, "width");
  const height = boundedInt(args.height, 1024, 256, 1920, "height");
  const aspectRatio = args.aspect_ratio || (width === height ? "1:1" : (height > width ? "9:16" : "16:9"));
  const requestedProvider = String(args.provider || "agnes").toLowerCase();

  let bytes = null;
  let mime = "image/jpeg";
  let modelUsed = FLUX_MODEL;

  if (["agnes", "muse", "gemini"].includes(requestedProvider)) {
    const ext = await callExternalImageProvider(env, requestedProvider, prompt, parsedRefs, aspectRatio, args);
    bytes = ext.bytes;
    mime = ext.mime;
    modelUsed = ext.modelUsed;
  } else {
    if (!env.AI || typeof env.AI.run !== "function") throw new Error("Missing Workers AI binding named AI.");
    let result;
    if (parsedRefs.length > 0 && parsedRefs.every(r => r.bytes)) {
      modelUsed = FLUX2_KLEIN_MODEL;
      const form = new FormData();
      form.append("prompt", prompt);
      form.append("width", String(width));
      form.append("height", String(height));
      if (requestedSeed !== null) form.append("seed", String(requestedSeed));
      parsedRefs.slice(0, 4).forEach((ref, i) => {
        const ext = ref.mime === "image/png" ? "png" : ref.mime === "image/webp" ? "webp" : "jpg";
        form.append(`input_image_${i}`, new Blob([ref.bytes], { type: ref.mime }), `ref${i}.${ext}`);
      });
      const formResponse = new Response(form);
      result = await env.AI.run(FLUX2_KLEIN_MODEL, {
        multipart: {
          body: formResponse.body,
          contentType: formResponse.headers.get("content-type")
        }
      });
    } else {
      // @cf/black-forest-labs/flux-1-schnell rejects `seed` with error 5006; only send { prompt, steps }.
      result = await env.AI.run(FLUX_MODEL, { prompt, steps });
    }
    if (!result || typeof result.image !== "string") throw new Error("Workers AI did not return the documented Base64 image field.");
    bytes = base64ToBytes(result.image);
    if (bytes.length < 100 || bytes.length > 12 * 1024 * 1024) throw new Error("Workers AI image output size is invalid or exceeds 12 MiB.");
    mime = bytes[0] === 0x89 && bytes[1] === 0x50 ? "image/png" : "image/jpeg";
  }

  const saved = await saveBinary(env, {
    project_id: args.project_id || null,
    type: "image",
    mime_type: mime,
    metadata: { prompt, provider: requestedProvider, model: modelUsed, mode, refs_count: parsedRefs.length, steps, aspect_ratio: aspectRatio, requested_seed: requestedSeed, episode_id: args.episode_id || null, scene_id: args.scene_id || null }
  }, bytes);
  if (args.scene_id) {
    await env.DB.prepare("UPDATE scenes SET image_asset_id = ?, status = 'image_ready', updated_at = ? WHERE id = ?")
      .bind(saved.asset_id, new Date().toISOString(), args.scene_id).run();
  }
  const encoded = bytesToBase64(bytes);
  return {
    ...saved,
    provider_used: requestedProvider,
    mode,
    model_used: modelUsed,
    refs_count: parsedRefs.length,
    mime_type: mime,
    data_url: `data:${mime};base64,${encoded}`,
    persistence_note: saved.persisted
      ? `Image stored in free D1 /d1media/ (${saved.storage || 'D1-temp-48h'}).`
      : "Image is included in this response only. Download it or keep the browser tab open; D1 stores metadata, not the image bytes."
  };
}

/* -------------------- AGNES VIDEO JOBS + TRUE IDEMPOTENCY -------------------- */

async function createIdempotentJob(env, data) {
  const jobId = uuid();
  const now = new Date().toISOString();
  await env.DB.batch([
    env.DB.prepare(`INSERT OR IGNORE INTO job_claims (scope,idempotency_key,request_hash,job_id,created_at) VALUES (?,?,?,?,?)`)
      .bind(data.scope, data.key, data.hash, jobId, now),
    env.DB.prepare(`INSERT INTO jobs (id,project_id,provider,type,status,provider_job_id,idempotency_key,request_json,result_json,error,created_at,updated_at)
      SELECT ?,?,?,?,?,NULL,?,?,NULL,NULL,?,? WHERE EXISTS (SELECT 1 FROM job_claims WHERE scope=? AND idempotency_key=? AND job_id=?)`)
      .bind(jobId, data.projectId || null, data.provider, data.type, "submitting", data.key, JSON.stringify(data.request), now, now, data.scope, data.key, jobId)
  ]);
  const claim = await env.DB.prepare("SELECT request_hash,job_id FROM job_claims WHERE scope=? AND idempotency_key=?")
    .bind(data.scope, data.key).first();
  if (!claim) throw new Error("Could not reserve idempotency key.");
  if (claim.request_hash !== data.hash) throw new Error("This idempotency_key was already used with different request data. Use a new key for a new task.");
  const existing = await env.DB.prepare("SELECT * FROM jobs WHERE id=?").bind(claim.job_id).first();
  if (!existing) throw new Error("The existing idempotent job is still being initialized. Check job_status shortly; do not submit another key.");
  return { job: existing, reused: claim.job_id !== jobId };
}

async function updateJob(env, jobId, updates) {
  const current = await env.DB.prepare("SELECT * FROM jobs WHERE id=?").bind(jobId).first();
  if (!current) throw new Error("Job not found while saving provider state.");
  const now = new Date().toISOString();
  const requestJson = updates.request_json ?? current.request_json;
  const resultJson = updates.result_json ?? current.result_json;
  await env.DB.prepare(`UPDATE jobs SET status=?, provider_job_id=?, request_json=?, result_json=?, error=?, updated_at=? WHERE id=?`)
    .bind(updates.status ?? current.status, updates.provider_job_id ?? current.provider_job_id, requestJson, resultJson, updates.error ?? null, now, jobId).run();
}

function validatePublicHttpsUrl(value, field) {
  const input = cleanText(value, MAX_MEDIA_TEXT, field);
  let url;
  try { url = new URL(input); } catch { throw new Error(`${field} must be a publicly reachable HTTPS URL.`); }
  if (url.protocol !== "https:" || url.username || url.password) throw new Error(`${field} must be a public HTTPS URL without embedded credentials.`);
  const host = url.hostname.toLowerCase().replace(/^\[|\]$/g, "").replace(/\.$/, "");
  if (!host || host === "localhost" || host.endsWith(".localhost") || host.endsWith(".local") || host.endsWith(".internal") || host === "home.arpa") {
    throw new Error(`${field} must not target a local or internal hostname.`);
  }
  const parts = host.split(".");
  const isIpv4 = parts.length === 4 && parts.every(part => /^\d{1,3}$/.test(part) && Number(part) <= 255);
  if (isIpv4) {
    const [a, b, c] = parts.map(Number);
    const privateOrReserved = a === 0 || a === 10 || a === 127 || a >= 224 ||
      (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 && (b === 168 || b === 0 || (b === 88 && c === 99))) ||
      (a === 100 && b >= 64 && b <= 127) ||
      (a === 198 && (b === 18 || b === 19 || b === 51)) ||
      (a === 203 && b === 0 && c === 113);
    if (privateOrReserved) throw new Error(`${field} must not use a private or reserved IP address.`);
  }
  if (host.includes(":")) {
    const ipv6 = host.replace(/^\[|\]$/g, "");
    if (ipv6 === "::" || ipv6 === "::1" || ipv6.startsWith("fc") || ipv6.startsWith("fd") || ipv6.startsWith("fe80") || ipv6.startsWith("::ffff:")) {
      throw new Error(`${field} must not use a private, loopback or mapped IPv6 address.`);
    }
  }
  return url.toString();
}

function validateMediaInput(value, field) {
  // Agnes fetches reference/keyframe media from its own servers; data URLs and
  // local browser object URLs are not publicly reachable by that provider.
  return validatePublicHttpsUrl(value, field);
}

async function videoSubmit(env, args, origin = "") {
  if (!env.AGNES_API_KEY) throw new Error("Missing AGNES_API_KEY secret.");
  if (args.confirm_possible_charges !== true) throw new Error("Video submission was blocked. First verify the current price in your Agnes account and set confirm_possible_charges=true; trial pricing and eligibility can change.");
  const rawVideoPrompt = cleanText(args.prompt, 5000, "prompt");
  const prompt = rawVideoPrompt.toLowerCase().includes("roblox r6 animation motion")
    ? rawVideoPrompt
    : `${DEFAULT_ROBLOX_STYLE_LOCK} ${DEFAULT_ROBLOX_MOTION_LOCK} ${rawVideoPrompt}`.slice(0, 5000);
  const mode = args.mode || (args.first_frame || args.last_frame ? "keyframe" : (args.images?.length || args.audios?.length ? "reference" : "text"));
  if (!["text", "keyframe", "reference"].includes(mode)) throw new Error("Agnes Video 2.5 Flash supports text, keyframe and reference modes; img2video is not a supported mode value.");
  const seconds = String(boundedInt(args.seconds, 6, 4, 12, "seconds"));
  const aspectRatio = args.aspect_ratio || "16:9";
  if (!["16:9", "9:16", "1:1", "4:3", "3:4", "21:9"].includes(aspectRatio)) throw new Error("Unsupported aspect_ratio.");
  const body = { model: AGNES_VIDEO_MODEL, prompt, mode, seconds, size: "720P", aspect_ratio: aspectRatio, n: 1 };
  if (mode === "keyframe") {
    if (!args.first_frame && !args.last_frame) throw new Error("keyframe mode requires first_frame, last_frame, or both.");
    if (args.first_frame) body.first_frame = validateMediaInput(args.first_frame, "first_frame");
    if (args.last_frame) body.last_frame = validateMediaInput(args.last_frame, "last_frame");
  }
  if (mode === "reference") {
    const images = Array.isArray(args.images) ? args.images : [];
    const audios = Array.isArray(args.audios) ? args.audios : [];
    if (!images.length && !audios.length) throw new Error("reference mode requires at least one image or audio reference.");
    if (images.length > 5 || audios.length > 3) throw new Error("Agnes Flash allows at most 5 reference images and 3 reference audios.");
    if (images.length) body.images = images.map((v, i) => validateMediaInput(v, `images[${i}]`));
    if (audios.length) body.audios = audios.map((v, i) => validateMediaInput(v, `audios[${i}]`));
  }
  if (mode === "text" && (args.first_frame || args.last_frame || args.images?.length || args.audios?.length)) throw new Error("text mode cannot include reference media; select keyframe or reference mode.");

  const idempotencyKey = cleanText(args.idempotency_key, 160, "idempotency_key");
  const scope = `agnes:video:${args.project_id || "global"}`;
  const hash = await sha256Hex(JSON.stringify({ ...body, episode_id: args.episode_id || null, scene_id: args.scene_id || null }));
  const storedRequest = { ...body, _episode_id: args.episode_id || null, _scene_id: args.scene_id || null };
  const claimed = await createIdempotentJob(env, { scope, key: idempotencyKey, hash, projectId: args.project_id, provider: "agnes", type: "video", request: storedRequest });
  if (claimed.reused || claimed.job.status !== "submitting") {
    return { job_id: claimed.job.id, video_id: claimed.job.provider_job_id, status: claimed.job.status, error: claimed.job.error || null, reused: true, note: "This idempotency key already has a job. No second provider task was submitted." };
  }
  let lastErr = null;
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const data = await fetchJson("https://apihub.agnes-ai.com/v1/videos", {
        method: "POST", headers: { authorization: `Bearer ${env.AGNES_API_KEY}`, "content-type": "application/json" }, body: JSON.stringify(body)
      }, 90000);
      const videoId = data.video_id;
      if (typeof videoId !== "string" || !videoId) throw new Error("Agnes create response did not contain the documented video_id field.");
      const status = String(data.status || "queued").toLowerCase();
      await updateJob(env, claimed.job.id, { status, provider_job_id: videoId, result_json: JSON.stringify({ status, video_id: videoId, model: AGNES_VIDEO_MODEL }) });
      if (args.scene_id) await env.DB.prepare("UPDATE scenes SET video_job_id=?, status='video_queued', updated_at=? WHERE id=?")
        .bind(claimed.job.id, new Date().toISOString(), args.scene_id).run();
      return { job_id: claimed.job.id, video_id: videoId, status, reused: false, provider: "agnes", model: AGNES_VIDEO_MODEL };
    } catch (error) {
      lastErr = error;
      const msg = String(error?.message || error || "").toLowerCase();
      const isQueueFull = msg.includes("503") || msg.includes("queue is full") || msg.includes("429") || msg.includes("overloaded");
      if (isQueueFull && attempt === 0) {
        await new Promise(resolve => setTimeout(resolve, 2500));
        continue;
      }
      break;
    }
  }

  // If Agnes free video queue is full (503/429), automatically fall back to free HD GitHub Actions FFmpeg render!
  const errMsg = String(lastErr?.message || "Agnes submission failed");
  const isQueueFull = errMsg.toLowerCase().includes("503") || errMsg.toLowerCase().includes("queue is full") || errMsg.toLowerCase().includes("429");
  const hasGh = Boolean(env.GITHUB_TOKEN && env.GITHUB_OWNER && env.GITHUB_REPO);
  let fallbackImg = body.first_frame || (Array.isArray(body.images) ? body.images[0] : null) || (typeof args.fallback_image_url === "string" ? args.fallback_image_url.trim() : null);
  if (fallbackImg && fallbackImg.startsWith("/d1media/") && origin) {
    fallbackImg = `${origin}${fallbackImg}`;
  }
  if (fallbackImg && !/^https:\/\//i.test(fallbackImg)) fallbackImg = null;
  if (isQueueFull && fallbackImg && hasGh) {
    try {
      const renderRes = await githubTriggerRender(env, {
        title: `scene-${args.scene_id || claimed.job.id.slice(0, 8)}`,
        aspect_ratio: aspectRatio === "9:16" ? "9:16" : "16:9",
        manifest_json: JSON.stringify({
          title: `Scene ${args.scene_id || ""}`.trim(),
          duration_seconds: Number(seconds) || 6,
          enable_whisper: false,
          enable_sfx: true,
          enable_xfade: false,
          enable_progress_bar: true,
          enable_hook_banner: true,
          scenes: [{
            scene_id: args.scene_id || "s1",
            start: 0,
            end: Number(seconds) || 6,
            narration: (typeof args.fallback_narration === "string" && args.fallback_narration.trim() ? args.fallback_narration.trim() : rawVideoPrompt).slice(0, 400),
            image_url: fallbackImg,
            voice_url: null
          }]
        })
      });
      await updateJob(env, claimed.job.id, {
        status: "fallback_dispatched",
        provider_job_id: "github-actions-ffmpeg",
        result_json: JSON.stringify({ fallback: "github_actions_ffmpeg", actions_url: renderRes.actions_url })
      });
      return {
        job_id: claimed.job.id,
        video_id: "github-actions-ffmpeg",
        status: "queued",
        reused: false,
        fallback: true,
        provider: "github_actions_ffmpeg",
        actions_url: renderRes.actions_url,
        note: "Agnes free queue was full (503) — automatically dispatched your free HD GitHub Actions FFmpeg renderer instead!"
      };
    } catch (ghErr) {
      await updateJob(env, claimed.job.id, { status: "failed", error: `Agnes 503 + GitHub fallback failed: ${String(ghErr?.message || ghErr).slice(0, 400)}` });
      throw ghErr;
    }
  }

  const friendlyError = isQueueFull
    ? (!hasGh
        ? "Agnes free video queue is full right now (503). Add GITHUB_TOKEN, GITHUB_OWNER, and GITHUB_REPO secrets (with .github/workflows/render.yml) so this button automatically renders free HD MP4 via GitHub Actions with zero queue."
        : "Agnes free video queue is full (503), and GitHub Actions fallback is ready — click 'Generate scene image' first (or paste a public HTTPS image URL above) so GitHub Actions FFmpeg has an image frame to render.")
    : errMsg;
  await updateJob(env, claimed.job.id, { status: "failed", error: friendlyError.slice(0, 1000) });
  throw new Error(friendlyError);
}

function publicHttpsUrl(value, field = "URL") {
  if (typeof value !== "string") throw new Error(`${field} missing from provider response.`);
  return validatePublicHttpsUrl(value, field);
}

async function videoStatus(env, args) {
  if (!env.AGNES_API_KEY) throw new Error("Missing AGNES_API_KEY secret.");
  let job = null;
  let videoId = args.video_id;
  if (args.job_id) {
    job = await env.DB.prepare("SELECT * FROM jobs WHERE id=?").bind(cleanText(args.job_id, 80, "job_id")).first();
    if (!job) throw new Error("Job not found.");
    if (job.provider !== "agnes" || job.type !== "video") throw new Error("This job is not an Agnes video job.");
    videoId = job.provider_job_id;
  }
  if (!videoId) throw new Error("Provide job_id or video_id.");
  const url = `https://apihub.agnes-ai.com/agnesapi?video_id=${encodeURIComponent(videoId)}&model_name=${encodeURIComponent(AGNES_VIDEO_MODEL)}`;
  const data = await fetchJsonRetryGet(url, { headers: { authorization: `Bearer ${env.AGNES_API_KEY}` } }, 60000, 3);
  const status = String(data.status || "unknown").toLowerCase();
  let videoUrl = null;
  if (status === "completed") videoUrl = publicHttpsUrl(data.url, "Agnes completed video URL");
  if (job) {
    await updateJob(env, job.id, { status, provider_job_id: videoId, result_json: JSON.stringify({ status, video_id: videoId, url: videoUrl }) });
    if (status === "completed" && videoUrl) {
      const already = await env.DB.prepare("SELECT id FROM assets WHERE job_id=? AND type='video'").bind(job.id).first();
      if (!already) {
        const assetId = await saveAssetMetadata(env, { project_id: job.project_id, job_id: job.id, type: "video", url: videoUrl, mime_type: "video/mp4", metadata: { provider: "agnes", video_id: videoId, remote: true } });
        const request = parseJson(job.request_json, {});
        if (request._scene_id) await env.DB.prepare("UPDATE scenes SET video_asset_id=?, status='video_ready', updated_at=? WHERE id=?").bind(assetId, new Date().toISOString(), request._scene_id).run();
      }
    }
  }
  return { job_id: job?.id || null, video_id: videoId, status, url: videoUrl, note: "The URL is hosted by Agnes. Download it before the provider's retention period expires." };
}

/* -------------------- FISH AUDIO + WORD-LEVEL TIMESTAMPS -------------------- */

async function fishTimestampedSpeech(env, payload, timeoutMs = 120000, model = FISH_MODEL) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort("Fish Audio timestamp request timed out"), timeoutMs);
  let reader = null;
  try {
    const response = await fetch("https://api.fish.audio/v1/tts/stream/with-timestamp", {
      method: "POST",
      headers: {
        authorization: `Bearer ${env.FISH_AUDIO_API_KEY}`,
        "content-type": "application/json",
        accept: "text/event-stream",
        model: model || FISH_MODEL
      },
      body: JSON.stringify(payload),
      signal: controller.signal,
      redirect: "error"
    });
    if (!response.ok) {
      const message = (await response.text()).slice(0, 500);
      const error = new Error(`Fish Audio timestamp request failed (${response.status}): ${message}`);
      error.status = response.status;
      throw error;
    }
    if (!response.body) throw new Error("Fish Audio returned no timestamp stream body.");

    reader = response.body.getReader();
    const decoder = new TextDecoder();
    const audioChunks = [];
    const alignments = new Map();
    let audioBytes = 0;
    let textBuffer = "";
    let dataLines = [];

    const commitEvent = () => {
      if (!dataLines.length) return;
      const raw = dataLines.join("\n");
      dataLines = [];
      if (new TextEncoder().encode(raw).byteLength > MAX_SSE_EVENT_BYTES) throw new Error("Fish Audio timestamp event exceeded the 1 MiB event limit.");
      if (!raw || raw === "[DONE]") return;
      let event;
      try { event = JSON.parse(raw); }
      catch { throw new Error("Fish Audio returned a malformed SSE data event."); }

      if (typeof event.audio_base64 === "string" && event.audio_base64.length) {
        const chunk = base64ToBytes(event.audio_base64);
        audioBytes += chunk.byteLength;
        if (audioBytes > MAX_AUDIO_BYTES) throw new Error("Fish Audio output exceeds the 20 MiB audio limit.");
        audioChunks.push(chunk);
      }

      if (event.alignment && Array.isArray(event.alignment.segments)) {
        const chunkSeq = Number(event.chunk_seq);
        const offset = Number(event.chunk_audio_offset_sec);
        if (!Number.isInteger(chunkSeq) || chunkSeq < 0 || !Number.isFinite(offset) || offset < 0) return;
        // Fish sends cumulative snapshots. Replace the prior snapshot for this chunk.
        alignments.set(chunkSeq, {
          offset,
          segments: event.alignment.segments
        });
      }
    };

    const processLine = line => {
      const clean = line.endsWith("\r") ? line.slice(0, -1) : line;
      if (clean === "") { commitEvent(); return; }
      if (clean.startsWith("data:")) dataLines.push(clean.slice(5).replace(/^ /, ""));
      // Ignore SSE comments, id, retry and event fields.
    };

    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      textBuffer += decoder.decode(value, { stream: true });
      if (textBuffer.length > MAX_SSE_EVENT_BYTES && !textBuffer.includes("\n")) throw new Error("Fish Audio timestamp stream contains an oversized event.");
      let newline;
      while ((newline = textBuffer.indexOf("\n")) !== -1) {
        processLine(textBuffer.slice(0, newline));
        textBuffer = textBuffer.slice(newline + 1);
      }
    }
    textBuffer += decoder.decode();
    if (textBuffer.length) processLine(textBuffer);
    commitEvent();

    if (!audioBytes) throw new Error("Fish Audio completed without returning audio bytes.");
    const audio = new Uint8Array(audioBytes);
    let offset = 0;
    for (const chunk of audioChunks) { audio.set(chunk, offset); offset += chunk.byteLength; }

    const segments = [];
    for (const [chunkSeq, item] of [...alignments.entries()].sort((a, b) => a[0] - b[0])) {
      for (const segment of item.segments) {
        const text = typeof segment?.text === "string" ? segment.text.trim() : "";
        const localStart = Number(segment?.start);
        const localEnd = Number(segment?.end);
        const start = item.offset + localStart;
        const end = item.offset + localEnd;
        if (!text || !Number.isFinite(start) || !Number.isFinite(end) || start < 0 || end <= start) continue;
        segments.push({ text, start, end, chunk_seq: chunkSeq });
      }
    }
    segments.sort((a, b) => a.start - b.start || a.end - b.end);
    return { audio, segments, duration_seconds: segments.length ? Math.max(...segments.map(item => item.end)) : null };
  } catch (error) {
    const wasTimedOut = controller.signal.aborted;
    if (!controller.signal.aborted) controller.abort(error);
    if (wasTimedOut) throw new Error("Fish Audio timestamp generation timed out or was cancelled.");
    throw error;
  } finally {
    clearTimeout(timer);
    if (reader) {
      try { reader.releaseLock(); } catch { /* already released */ }
    }
  }
}

async function fishStandardSpeech(env, payload, timeoutMs = 120000, model = FISH_MODEL) {
  const { response, body } = await fetchBodyWithTimeout("https://api.fish.audio/v1/tts", {
    method: "POST",
    headers: { authorization: `Bearer ${env.FISH_AUDIO_API_KEY}`, "content-type": "application/json", model: model || FISH_MODEL },
    body: JSON.stringify(payload)
  }, timeoutMs, response => readResponseBytesLimited(response, MAX_AUDIO_BYTES));
  if (!response.ok) {
    const message = new TextDecoder().decode(body.slice(0, 500));
    throw new Error(`Fish Audio request failed (${response.status}): ${message}`);
  }
  const bytes = body instanceof Uint8Array ? body : new Uint8Array(body);
  if (!bytes.length) throw new Error("Fish Audio output is empty.");
  return { audio: bytes, segments: [], duration_seconds: null };
}

function splitSpeechChunks(text, maxLen) {
  const cleaned = String(text || "").replace(/\s+/g, " ").trim();
  if (!cleaned) return [];
  if (cleaned.length <= maxLen) return [cleaned];
  const sentences = cleaned.match(/[^.!?؟]+[.!?؟]*/g) || [cleaned];
  const chunks = [];
  let current = "";
  for (const raw of sentences) {
    const part = raw.trim();
    if (!part) continue;
    if (part.length > maxLen) {
      if (current) { chunks.push(current); current = ""; }
      const words = part.split(/\s+/);
      let line = "";
      for (const word of words) {
        if (!line) {
          line = word.length > maxLen ? word.slice(0, maxLen) : word;
        } else if (line.length + 1 + word.length <= maxLen) {
          line += " " + word;
        } else {
          chunks.push(line);
          line = word.length > maxLen ? word.slice(0, maxLen) : word;
        }
      }
      if (line) chunks.push(line);
    } else if (!current) {
      current = part;
    } else if (current.length + 1 + part.length <= maxLen) {
      current += " " + part;
    } else {
      chunks.push(current);
      current = part;
    }
  }
  if (current) chunks.push(current);
  return chunks;
}

function parseWavDataChunk(bytes) {
  if (!(bytes instanceof Uint8Array) || bytes.length < 44) {
    throw new Error("TTS returned invalid or truncated WAV audio.");
  }
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const tag = (offset) => String.fromCharCode(bytes[offset], bytes[offset + 1], bytes[offset + 2], bytes[offset + 3]);
  if (tag(0) !== "RIFF" || tag(8) !== "WAVE") {
    throw new Error("TTS response is not a valid RIFF/WAVE file.");
  }
  let offset = 12;
  let byteRate = 0;
  let sampleRate = 24000;
  let channels = 1;
  let bitsPerSample = 16;
  let dataStart = -1;
  let dataSize = 0;
  while (offset + 8 <= bytes.length) {
    const id = tag(offset);
    const size = view.getUint32(offset + 4, true);
    const bodyStart = offset + 8;
    if (id === "fmt " && bodyStart + 16 <= bytes.length) {
      channels = view.getUint16(bodyStart + 2, true);
      sampleRate = view.getUint32(bodyStart + 4, true);
      byteRate = view.getUint32(bodyStart + 8, true);
      bitsPerSample = view.getUint16(bodyStart + 14, true);
    } else if (id === "data") {
      dataStart = bodyStart;
      dataSize = Math.min(size, bytes.length - bodyStart);
      break;
    }
    offset = bodyStart + size + (size % 2);
  }
  if (dataStart < 0 || dataSize <= 0) {
    throw new Error("WAV audio is missing a valid data chunk.");
  }
  if (!byteRate) byteRate = sampleRate * channels * (bitsPerSample / 8);
  return { pcm: bytes.subarray(dataStart, dataStart + dataSize), sampleRate, channels, bitsPerSample, byteRate };
}

function concatWavPcm16(wavList) {
  if (!wavList.length) throw new Error("No WAV audio chunks generated.");
  if (wavList.length === 1) {
    const info = parseWavDataChunk(wavList[0]);
    return { audio: wavList[0], duration_seconds: info.byteRate ? Number((info.pcm.length / info.byteRate).toFixed(3)) : null };
  }
  const parsed = wavList.map(parseWavDataChunk);
  const { sampleRate, channels, bitsPerSample, byteRate } = parsed[0];
  const totalPcm = parsed.reduce((sum, p) => sum + p.pcm.length, 0);
  const out = new Uint8Array(44 + totalPcm);
  const view = new DataView(out.buffer);
  const writeStr = (off, s) => { for (let i = 0; i < s.length; i++) out[off + i] = s.charCodeAt(i); };
  writeStr(0, "RIFF");
  view.setUint32(4, 36 + totalPcm, true);
  writeStr(8, "WAVE");
  writeStr(12, "fmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, channels, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, byteRate, true);
  view.setUint16(32, channels * (bitsPerSample / 8), true);
  view.setUint16(34, bitsPerSample, true);
  writeStr(36, "data");
  view.setUint32(40, totalPcm, true);
  let pos = 44;
  for (const p of parsed) { out.set(p.pcm, pos); pos += p.pcm.length; }
  return { audio: out, duration_seconds: byteRate ? Number((totalPcm / byteRate).toFixed(3)) : null };
}

async function rimeSpeechFallback(env, text, speakerOverride) {
  const modelKey = String(env.RIME_MODEL || "mistv3").toLowerCase() === "coda" ? "coda" : "mistv3";
  const url = modelKey === "coda" ? "https://coda.api.rime.ai/" : "https://mist.api.rime.ai/";
  const speaker = (speakerOverride && speakerOverride.length <= 40 && !/\s/.test(speakerOverride))
    ? speakerOverride
    : (modelKey === "coda" ? "celeste" : "cove");
  const chunks = splitSpeechChunks(text, 900);
  if (!chunks.length) throw new Error("Rime speech text is empty.");
  const wavChunks = [];
  for (const chunk of chunks) {
    const response = await fetchWithTimeout(url, {
      method: "POST",
      headers: {
        authorization: `Bearer ${env.RIME_API_KEY}`,
        "content-type": "application/json",
        accept: "audio/wav"
      },
      body: JSON.stringify({ text: chunk, speaker, lang: "en", samplingRate: 24000 })
    }, 45000);
    if (!response.ok) {
      const errText = (await response.text().catch(() => "")).slice(0, 200);
      throw new Error(`Rime speech failed (${response.status}): ${errText}`);
    }
    const wav = new Uint8Array(await response.arrayBuffer());
    parseWavDataChunk(wav);
    wavChunks.push(wav);
  }
  const merged = concatWavPcm16(wavChunks);
  return { audio: merged.audio, segments: [], duration_seconds: merged.duration_seconds, mime: "audio/wav", provider: "rime", model: `rime:${modelKey}` };
}

async function groqOrpheusSpeechFallback(env, text, language) {
  const isArabic = /[\u0600-\u06FF]/.test(text) || /^ar\b/i.test(String(language || ""));
  const model = isArabic ? "canopylabs/orpheus-arabic-saudi" : "canopylabs/orpheus-v1-english";
  const voice = isArabic ? "fahad" : "troy";
  const chunks = splitSpeechChunks(text, 190);
  if (!chunks.length) throw new Error("Groq Orpheus speech text is empty.");
  const wavChunks = [];
  for (const chunk of chunks) {
    const response = await fetchWithTimeout("https://api.groq.com/openai/v1/audio/speech", {
      method: "POST",
      headers: {
        authorization: `Bearer ${env.GROQ_API_KEY}`,
        "content-type": "application/json"
      },
      body: JSON.stringify({ model, input: chunk, voice, response_format: "wav" })
    }, 30000);
    if (!response.ok) {
      const errText = (await response.text().catch(() => "")).slice(0, 200);
      throw new Error(`Groq Orpheus failed (${response.status}): ${errText}`);
    }
    const wav = new Uint8Array(await response.arrayBuffer());
    parseWavDataChunk(wav);
    wavChunks.push(wav);
  }
  const merged = concatWavPcm16(wavChunks);
  return { audio: merged.audio, segments: [], duration_seconds: merged.duration_seconds, mime: "audio/wav", provider: "groq_orpheus", model };
}

async function voiceGenerate(env, args) {
  const hasFish = Boolean(env.FISH_AUDIO_API_KEY);
  const hasRime = Boolean(env.RIME_API_KEY);
  const hasGroq = Boolean(env.GROQ_API_KEY);
  if (!hasFish && !hasRime && !hasGroq) {
    throw new Error("Missing FISH_AUDIO_API_KEY (or RIME_API_KEY / GROQ_API_KEY) secret.");
  }

  const inputText = cleanText(args.text, 5000, "text");
  if (args.chunk === true) {
    if (!hasFish) throw new Error("Missing FISH_AUDIO_API_KEY secret.");
    const payload = { text: cleanText(args.text, 400, "text"), format: "mp3", reference_id: String(args.reference_id || env.FISH_VOICE_ID || DEFAULT_FISH_VOICE_ID) };
    let out;
    let usedModel = FISH_MODEL;
    try {
      if (args.prefer_standard !== false && args.word_timestamps !== true) {
        try { out = await fishStandardSpeech(env, payload, 45000, FISH_MODEL); }
        catch (error) {
          if ([401, 402, 403, 429].includes(error.status)) throw error;
          usedModel = "s2.1-pro-free";
          out = await fishStandardSpeech(env, payload, 45000, usedModel);
        }
      } else {
        try { out = await fishTimestampedSpeech(env, payload, 15000, FISH_MODEL); }
        catch (error) {
          if ([401, 402, 403, 429].includes(error.status)) throw error;
          try { out = await fishStandardSpeech(env, payload, 40000, FISH_MODEL); }
          catch (err2) {
            if ([401, 402, 403, 429].includes(err2.status)) throw err2;
            usedModel = "s2.1-pro-free";
            out = await fishStandardSpeech(env, payload, 40000, usedModel);
          }
        }
      }
    } catch (error) {
      throw new Error(`Fish Audio chunk failed, voice unchanged: ${String(error?.message || error).slice(0, 240)}`);
    }
    return { base64: bytesToBase64(out.audio), segments: out.segments, mime_type: "audio/mpeg", model_used: usedModel };
  }
  const requestedFormat = args.format || "opus";
  if (!["mp3", "wav", "opus", "pcm"].includes(requestedFormat)) throw new Error("Unsupported Fish Audio format.");
  const useWordTimestamps = args.word_timestamps === true;

  let generated = null;
  let mime = requestedFormat === "wav" ? "audio/wav" : requestedFormat === "opus" ? "audio/ogg; codecs=opus" : requestedFormat === "pcm" ? "audio/L16" : "audio/mpeg";
  let providerUsed = "fish_audio";
  let modelUsed = FISH_MODEL;
  const ttsErrors = [];

  // Strict voice lock: when the user specifies a Fish Audio reference_id, never silently
  // switch to Rime or Groq Orpheus (which cannot clone/use a Fish Audio voice ID).
  const effectiveVoiceId = String(args.reference_id || env.FISH_VOICE_ID || DEFAULT_FISH_VOICE_ID || "").trim();
  const strictFishVoice = Boolean(effectiveVoiceId);

  // 1. Primary: Fish Audio (supports word-level timestamps + custom reference_id)
  if (hasFish) {
    try {
      const baseRef = strictFishVoice ? cleanText(effectiveVoiceId, 300, "reference_id") : null;
      const langVal = args.language ? cleanText(args.language, 35, "language") : null;

      if (inputText.length > 260) {
        // Chunk narration into short ~220-char sentences so Fish Audio finishes in a few seconds
        // per chunk and never times out on 2-minute episodes (voice ID strictly locked).
        const chunks = splitSpeechChunks(inputText, 220);
        const wavParts = [];
        const mergedSegments = [];
        let timeOffset = 0;
        for (const chunkText of chunks) {
          const chunkPayload = { text: chunkText, format: "wav", ...(useWordTimestamps ? { latency: "balanced" } : {}) };
          if (baseRef) chunkPayload.reference_id = baseRef;
          if (langVal) chunkPayload.language = langVal;
          let chunkResult = null;
          for (let cTry = 0; cTry < 2 && !chunkResult; cTry++) {
            try {
              if (useWordTimestamps && cTry === 0) {
                chunkResult = await fishTimestampedSpeech(env, chunkPayload, 15000);
              } else {
                chunkResult = await fishStandardSpeech(env, { text: chunkText, format: "wav", ...(baseRef ? { reference_id: baseRef } : {}), ...(langVal ? { language: langVal } : {}) }, 25000);
              }
            } catch (cErr) {
              if (cTry === 1) throw cErr;
              await new Promise(resolve => setTimeout(resolve, 1200));
            }
          }
          const wavInfo = parseWavDataChunk(chunkResult.audio);
          const chunkDur = chunkResult.duration_seconds || (wavInfo.byteRate ? wavInfo.pcm.length / wavInfo.byteRate : 0);
          wavParts.push(chunkResult.audio);
          if (Array.isArray(chunkResult.segments) && chunkResult.segments.length) {
            for (const seg of chunkResult.segments) {
              mergedSegments.push({
                text: seg.text,
                start: Number((seg.start + timeOffset).toFixed(3)),
                end: Number((seg.end + timeOffset).toFixed(3))
              });
            }
          }
          timeOffset += chunkDur;
        }
        const merged = concatWavPcm16(wavParts);
        generated = {
          audio: merged.audio,
          segments: mergedSegments,
          duration_seconds: merged.duration_seconds
        };
        mime = "audio/wav";
      } else {
        const payload = { text: inputText, format: requestedFormat, ...(useWordTimestamps ? { latency: "balanced" } : {}) };
        if (baseRef) payload.reference_id = baseRef;
        if (langVal) payload.language = langVal;
        generated = useWordTimestamps
          ? await fishTimestampedSpeech(env, payload, 60000)
          : await fishStandardSpeech(env, payload, 60000);
      }
    } catch (error) {
      if (strictFishVoice || (!hasRime && !hasGroq)) {
        throw new Error(`Fish Audio failed (voice lock kept so narrator voice does not change): ${String(error?.message || error).slice(0, 240)}`);
      }
      ttsErrors.push(`fish_audio: ${String(error?.message || error).slice(0, 160)}`);
    }
  } else if (strictFishVoice) {
    throw new Error("Missing FISH_AUDIO_API_KEY secret required for the selected Fish Audio reference_id.");
  }

  // 2. Fallback: Rime TTS (24 kHz WAV, $50/mo shared free allowance)
  if (!generated && hasRime) {
    try {
      const rimeOut = await rimeSpeechFallback(env, inputText, args.rime_speaker || null);
      generated = rimeOut;
      mime = rimeOut.mime;
      providerUsed = rimeOut.provider;
      modelUsed = rimeOut.model;
    } catch (error) {
      if (!hasGroq) throw new Error(ttsErrors.concat(`rime: ${String(error?.message || error).slice(0, 160)}`).join(" | "));
      ttsErrors.push(`rime: ${String(error?.message || error).slice(0, 160)}`);
    }
  }

  // 3. Fallback: Groq Orpheus Speech (reuses GROQ_API_KEY, WAV)
  if (!generated && hasGroq) {
    try {
      const orpheusOut = await groqOrpheusSpeechFallback(env, inputText, args.language || "");
      generated = orpheusOut;
      mime = orpheusOut.mime;
      providerUsed = orpheusOut.provider;
      modelUsed = orpheusOut.model;
    } catch (error) {
      ttsErrors.push(`groq_orpheus: ${String(error?.message || error).slice(0, 160)}`);
      throw new Error(`All configured TTS providers failed (${ttsErrors.join(" | ")}).`);
    }
  }

  const bytes = generated.audio;
  if (!bytes.length || bytes.length > MAX_AUDIO_BYTES) throw new Error("Audio output is empty or exceeds 20 MiB.");
  const segments = (generated.segments || []).slice(0, 3000).map(segment => ({
    text: segment.text,
    start: segment.start,
    end: segment.end
  }));
  const saved = await saveBinary(env, {
    project_id: args.project_id || null,
    type: "voice",
    mime_type: mime,
    metadata: {
      text: inputText, provider: providerUsed, model: modelUsed, episode_id: args.episode_id || null,
      word_timestamps: segments.length, duration_seconds: generated.duration_seconds
    }
  }, bytes);
  const now = new Date().toISOString();
  await env.DB.prepare("INSERT INTO audio_tracks (id,project_id,episode_id,asset_id,track_type,role,start_seconds,volume,created_at) VALUES (?,?,?,?,?,?,?,?,?)")
    .bind(uuid(), args.project_id || null, args.episode_id || null, saved.asset_id, "voice", "narration", 0, 1, now).run();

  let wordSubtitle = null;
  let subtitleError = null;
  if (segments.length && args.project_id && args.episode_id) {
    try {
      wordSubtitle = await subtitleGenerate(env, {
        project_id: args.project_id,
        episode_id: args.episode_id,
        language: args.language || "und",
        lines: segments
      });
    } catch (error) {
      // Keep successful speech available even if subtitle persistence fails.
      subtitleError = String(error.message || "Subtitle storage failed.").slice(0, 500);
    }
  }
  return {
    ...saved,
    provider_used: providerUsed,
    model_used: modelUsed,
    voice_id_used: strictFishVoice ? effectiveVoiceId : null,
    mime_type: mime,
    ...(saved.persisted ? {} : { base64: bytesToBase64(bytes) }),
    segments,
    word_timestamps_available: segments.length > 0,
    word_subtitles_created: Boolean(wordSubtitle),
    subtitle_id: wordSubtitle?.subtitle_id || null,
    subtitle_text: wordSubtitle?.subtitle_text || "",
    subtitle_error: subtitleError,
    duration_seconds: generated.duration_seconds,
    persistence_note: saved.persisted
      ? `Audio stored in free D1 /d1media/ (${saved.storage || 'D1-temp-48h'}).`
      : "Audio bytes are returned once in this response. Download them; D1 stores metadata only."
  };
}

/* -------------------- SUBTITLES AND EXPORT MANIFEST -------------------- */

function srtTime(seconds) {
  const ms = Math.max(0, Math.round(seconds * 1000));
  const hours = Math.floor(ms / 3600000);
  const minutes = Math.floor((ms % 3600000) / 60000);
  const secs = Math.floor((ms % 60000) / 1000);
  const millis = ms % 1000;
  return `${String(hours).padStart(2, "0")}:${String(minutes).padStart(2, "0")}:${String(secs).padStart(2, "0")},${String(millis).padStart(3, "0")}`;
}

async function subtitleGenerate(env, args) {
  if (!Array.isArray(args.lines) || args.lines.length === 0 || args.lines.length > 3000) throw new Error("lines must contain between 1 and 3000 items.");
  const sorted = args.lines.map((line, index) => {
    if (!line || typeof line !== "object" || Array.isArray(line)) throw new Error(`Subtitle line ${index + 1} must be an object.`);
    const start = line.start;
    const end = line.end;
    if (typeof start !== "number" || !Number.isFinite(start) || start < 0 || start > 24 * 3600) throw new Error(`Subtitle line ${index + 1} start must be a finite number from 0 to 86400.`);
    if (typeof end !== "number" || !Number.isFinite(end) || end < 0 || end > 24 * 3600) throw new Error(`Subtitle line ${index + 1} end must be a finite number from 0 to 86400.`);
    if (end <= start) throw new Error(`Subtitle line ${index + 1} has end <= start.`);
    const content = cleanText(line.text, 2000, `line ${index + 1} text`).replace(/\r?\n/g, " ");
    const speakerValue = typeof line.speaker === "string" ? line.speaker.trim().replace(/[\r\n]/g, " ").slice(0, 80) : "";
    return { start, end, content, speakerValue, index };
  }).sort((a, b) => a.start - b.start || a.end - b.end || a.index - b.index);
  const subtitleText = sorted.map((line, index) => {
    const speaker = line.speakerValue ? `${line.speakerValue}: ` : "";
    return `${index + 1}\n${srtTime(line.start)} --> ${srtTime(line.end)}\n${speaker}${line.content}`;
  }).join("\n\n");
  const language = optionalText(args.language, 40, "und");
  const now = new Date().toISOString();
  let existing = null;
  if (args.episode_id) {
    existing = await env.DB.prepare("SELECT id FROM subtitles WHERE episode_id=? AND language=? AND format='srt' ORDER BY created_at DESC LIMIT 1")
      .bind(args.episode_id, language).first();
  }
  const id = existing?.id || uuid();
  if (existing) {
    await env.DB.prepare("UPDATE subtitles SET project_id=?,content=?,created_at=? WHERE id=?")
      .bind(args.project_id || null, subtitleText, now, id).run();
  } else {
    await env.DB.prepare("INSERT INTO subtitles (id,project_id,episode_id,language,format,content,created_at) VALUES (?,?,?,?,?,?,?)")
      .bind(id, args.project_id || null, args.episode_id || null, language, "srt", subtitleText, now).run();
  }
  return { subtitle_id: id, format: "srt", language, subtitle_text: subtitleText, cues: sorted.length, updated: Boolean(existing), rendered: false };
}

async function createExportManifest(env, args) {
  if (!args.episode_id) throw new Error("episode_id is required to create an export manifest.");
  const episode = await env.DB.prepare("SELECT * FROM episodes WHERE id=?").bind(args.episode_id).first();
  if (!episode) throw new Error("Episode not found.");
  const scenesResult = await env.DB.prepare("SELECT * FROM scenes WHERE episode_id=? AND status<>'superseded' ORDER BY scene_index").bind(args.episode_id).all();
  const audioResult = await env.DB.prepare("SELECT at.*, a.url, a.mime_type FROM audio_tracks at LEFT JOIN assets a ON a.id=at.asset_id WHERE at.episode_id=?").bind(args.episode_id).all();
  const subtitleResult = await env.DB.prepare("SELECT id,language,format FROM subtitles WHERE episode_id=? ORDER BY created_at DESC LIMIT 1").bind(args.episode_id).first();
  const scenes = (scenesResult.results || []).map(scene => ({
    scene_id: scene.id, scene_code: scene.scene_code, order: scene.scene_index,
    start: scene.start_seconds, end: scene.end_seconds, narration: scene.narration,
    visual_prompt: scene.visual_prompt, image_asset_id: scene.image_asset_id,
    video_asset_id: scene.video_asset_id
  }));
  if (!scenes.length) throw new Error("This episode has no saved scenes.");
  const resolution = args.resolution || "720p";
  if (!["480p", "720p"].includes(resolution)) throw new Error("resolution must be 480p or 720p.");
  const manifest = {
    title: optionalText(args.title, 160, episode.title),
    resolution,
    target_duration_seconds: episode.duration_seconds,
    scenes,
    audio_tracks: (audioResult.results || []).map(t => ({ asset_id: t.asset_id, type: t.track_type, role: t.role, start: t.start_seconds, volume: t.volume, url: t.url || null })),
    subtitle_id: subtitleResult?.id || null,
    rendering: { location: "browser", engine: "ffmpeg.wasm single-thread", output: "MP4/H.264 + AAC", rendered: false }
  };
  const id = uuid();
  await env.DB.prepare("INSERT INTO export_manifests (id,project_id,episode_id,title,resolution,manifest_json,rendered,created_at) VALUES (?,?,?,?,?,?,0,?)")
    .bind(id, episode.project_id, episode.id, manifest.title, manifest.resolution, JSON.stringify(manifest), new Date().toISOString()).run();
  return { manifest_id: id, rendered: false, manifest, note: "This is a browser-renderer input manifest, not an MP4. Use /studio to load local video clips, voice and subtitles and render on the phone." };
}

/* -------------------- PROJECT READ AND JOB STATUS -------------------- */

async function projectGet(env, projectId) {
  const project = await env.DB.prepare("SELECT * FROM projects WHERE id=?").bind(projectId).first();
  if (!project) throw new Error("Project not found.");
  const [episodes, characters, scenes, jobs, assets, audioTracks, subtitles, manifests] = await Promise.all([
    env.DB.prepare("SELECT * FROM episodes WHERE project_id=? ORDER BY created_at").bind(projectId).all(),
    env.DB.prepare("SELECT * FROM characters WHERE project_id=? ORDER BY created_at").bind(projectId).all(),
    env.DB.prepare("SELECT * FROM scenes WHERE project_id=? ORDER BY episode_id,scene_index").bind(projectId).all(),
    env.DB.prepare("SELECT id,project_id,provider,type,status,provider_job_id,idempotency_key,error,created_at,updated_at FROM jobs WHERE project_id=? ORDER BY created_at DESC LIMIT 100").bind(projectId).all(),
    env.DB.prepare("SELECT id,project_id,job_id,type,url,mime_type,object_key,metadata_json,created_at FROM assets WHERE project_id=? ORDER BY created_at").bind(projectId).all(),
    env.DB.prepare("SELECT * FROM audio_tracks WHERE project_id=? ORDER BY created_at").bind(projectId).all(),
    env.DB.prepare("SELECT * FROM subtitles WHERE project_id=? ORDER BY created_at").bind(projectId).all(),
    env.DB.prepare("SELECT * FROM export_manifests WHERE project_id=? ORDER BY created_at DESC").bind(projectId).all()
  ]);
  return {
    project: { ...project, data: parseJson(project.data_json, {}) },
    episodes: episodes.results || [], characters: characters.results || [], scenes: scenes.results || [],
    jobs: jobs.results || [], assets: assets.results || [], audio_tracks: audioTracks.results || [],
    subtitles: subtitles.results || [], export_manifests: manifests.results || []
  };
}

async function jobStatus(env, jobId) {
  const row = await env.DB.prepare("SELECT * FROM jobs WHERE id=?").bind(jobId).first();
  if (!row) throw new Error("Job not found.");
  return { ...row, request: parseJson(row.request_json), result: parseJson(row.result_json) };
}

/* -------------------- HEALTH AND TOOL DISPATCH -------------------- */

function studioGuide() {
  return {
    workflow: [
      "Call health first to confirm DB and provider bindings.",
      "Call story_generate with the user's premise, language and target duration.",
      "Call character_create for each recurring avatar before episode_plan when fixed character details are known.",
      "Call episode_plan with the returned project_id and episode_id, script and scene count.",
      "Call image_generate for each planned scene. Agnes keyframe/reference mode requires publicly reachable HTTPS media; local data URLs are not accepted.",
      "Call video_submit only when the user explicitly accepts possible provider charges and confirm_possible_charges is true; use a unique idempotency_key per scene.",
      "Call voice_generate with word_timestamps=true for word-level audio alignment and automatic one-word SRT cues.",
      "Call music_status to check whether the default music is stored in D1 /d1media/.",
      "Call export_manifest_create for export metadata, then direct the user to /studio to render the actual MP4 in their browser."
    ],
    important_limits: [
      "The Worker does not render MP4; FFmpeg.wasm runs inside the browser and mobile memory can be limiting.",
      "Fish Audio word timestamps are returned only when the provider supplies alignment; do not invent missing word timings.",
      "Media is stored free in D1 /d1media/ chunks (auto-pruned after 48h). No R2 bucket is required.",
      "Do not submit Agnes video jobs without an explicit user acknowledgement of possible charges.",
      "No provider is guaranteed to be unlimited or permanently free."
    ],
    claude_connector: {
      url_path: "/mcp",
      auth: "API key sent as Authorization: Bearer <SUPERVISOR_TOKEN>",
      transport: "MCP Streamable HTTP",
      protocol_versions: [MCP_CURRENT, ...MCP_LEGACY]
    }
  };
}

async function health(env) {
  let database = false;
  try { if (env.DB) { await env.DB.prepare("SELECT 1 AS ok").first(); database = true; } } catch { database = false; }
  return {
    ok: database && Boolean(env.SUPERVISOR_TOKEN), version: VERSION,
    mcp: { current: MCP_CURRENT, legacy: MCP_LEGACY }, database,
    capabilities: {
      story_generation: Boolean(env.GROQ_API_KEY || env.GEMINI_API_KEY || env.OPENROUTER_API_KEY || env.NVIDIA_API_KEY || (env.AI && typeof env.AI.run === "function")),
      text_providers: {
        groq: Boolean(env.GROQ_API_KEY),
        gemini: Boolean(env.GEMINI_API_KEY),
        openrouter: Boolean(env.OPENROUTER_API_KEY),
        nvidia: Boolean(env.NVIDIA_API_KEY),
        workers_ai: Boolean(env.AI && typeof env.AI.run === "function")
      },
      image_generation: Boolean(env.AI && typeof env.AI.run === "function"),
      image_to_image: Boolean(env.AI && typeof env.AI.run === "function"),
      image_models: { text_to_image: FLUX_MODEL, image_to_image: FLUX2_KLEIN_MODEL, agnes: "agnes-image-2.5-flash", muse: "meta/muse-image-2", gemini: "gemini-nano-banana-3" },
      image_providers: {
        agnes: Boolean(env.AGNES_API_KEY),
        muse_openrouter: Boolean(env.OPENROUTER_API_KEY),
        gemini: Boolean(env.GEMINI_API_KEY),
        cloudflare: Boolean(env.AI && typeof env.AI.run === "function")
      },
      video_generation: Boolean(env.AGNES_API_KEY),
      speech_generation: Boolean(env.FISH_AUDIO_API_KEY || env.RIME_API_KEY || env.GROQ_API_KEY),
      word_level_timestamps: Boolean(env.FISH_AUDIO_API_KEY),
      voice_providers: {
        fish_audio: Boolean(env.FISH_AUDIO_API_KEY),
        rime: Boolean(env.RIME_API_KEY),
        groq_orpheus: Boolean(env.GROQ_API_KEY)
      },
      persistent_media: Boolean(env.DB),
      persistent_default_music: Boolean(env.DB),
      mp4_rendering: "browser-side ffmpeg.wasm; not performed by Worker"
    }
  };
}

async function runTool(name, args, env, origin = "") {
  if (!args || typeof args !== "object" || Array.isArray(args)) throw new Error("Tool arguments must be a JSON object.");
  if (name === "health") return health(env);
  if (name === "studio_guide") return studioGuide();
  if (name === "music_status") return musicStatus(env);
  await ensureSchema(env);
  switch (name) {
    case "story_generate": return storyGenerate(env, args);
    case "episode_plan": return episodePlan(env, args);
    case "character_create": return characterCreate(env, args);
    case "character_list": return characterList(env, args);
    case "character_update": return characterUpdate(env, args);
    case "github_read_file": return githubReadFile(env, args);
    case "github_update_file": return githubUpdateFile(env, args);
    case "github_trigger_render": return githubTriggerRender(env, args);
    case "soundza_search_sfx": return soundzaSearchSfx(env, args);
    case "openverse_search_audio": return openverseSearchAudio(args);
    case "github_render_status": return githubRenderStatus(env, args);
    case "world_references_get": {
      const cat = String(args.category || "all").toLowerCase();
      if (cat === "town") return { town_square: WORLD_REFERENCE_PACKS.town_square, neighborhood_street: WORLD_REFERENCE_PACKS.neighborhood_street, town_hall: WORLD_REFERENCE_PACKS.town_hall, pizzeria: WORLD_REFERENCE_PACKS.pizzeria };
      if (cat === "school") return { school_hallway: WORLD_REFERENCE_PACKS.school_hallway, classroom: WORLD_REFERENCE_PACKS.classroom, cafeteria: WORLD_REFERENCE_PACKS.cafeteria, school_props: WORLD_REFERENCE_PACKS.school_props };
      if (cat === "school_bus") return { school_bus: WORLD_REFERENCE_PACKS.school_bus };
      if (cat === "chess") return { chess_set: WORLD_REFERENCE_PACKS.chess_set };
      if (cat === "cast") return { cast_lock: DEFAULT_FAMILY_LOCK };
      if (cat === "style") return { style_lock: DEFAULT_ROBLOX_STYLE_LOCK, motion_lock: DEFAULT_ROBLOX_MOTION_LOCK };
      return { style_lock: DEFAULT_ROBLOX_STYLE_LOCK, cast_lock: DEFAULT_FAMILY_LOCK, world_packs: WORLD_REFERENCE_PACKS };
    }
    case "d1_prune_old_media": return d1PruneOldMedia(env, args);
    case "studio_secrets_check": return studioSecretsCheck(env);
    case "buffer_list_channels": return bufferListChannels(env);
    case "episode_autopilot": return episodeAutopilot(env, args);
    case "image_generate": return imageGenerate(env, args);
    case "video_submit": return videoSubmit(env, args, origin);
    case "video_status": return videoStatus(env, args);
    case "voice_generate": return voiceGenerate(env, args);
    case "subtitle_generate": return subtitleGenerate(env, args);
    case "export_manifest_create": return createExportManifest(env, args);
    case "project_get": return projectGet(env, cleanText(args.project_id, 80, "project_id"));
    case "job_status": return jobStatus(env, cleanText(args.job_id, 80, "job_id"));
    default: throw new Error(`Unknown tool: ${name}`);
  }
}

/* -------------------- MCP JSON-RPC -------------------- */

function rpcResult(id, result) { return { jsonrpc: "2.0", id, result }; }
function rpcError(id, code, message, data) { return { jsonrpc: "2.0", id: id ?? null, error: { code, message, ...(data === undefined ? {} : { data }) } }; }
function isNotification(body) { return body && typeof body.method === "string" && !Object.prototype.hasOwnProperty.call(body, "id"); }
function hasAccept(request, type) { return (request.headers.get("accept") || "").split(",").some(x => x.trim().split(";")[0].toLowerCase() === type.toLowerCase()); }

function discoveryResult() {
  return {
    protocolVersions: [MCP_CURRENT, ...MCP_LEGACY],
    capabilities: { tools: { listChanged: false } },
    serverInfo: { name: "in-this-town-studio", version: VERSION }
  };
}

async function executeRpc(body, protocol, env, origin = "") {
  const method = body.method;
  const id = body.id;
  if (method === "server/discover") return rpcResult(id, discoveryResult());
  if (method === "initialize") {
    if (protocol === MCP_CURRENT) return rpcError(id, -32601, "initialize is not used by the stateless MCP 2026-07-28 protocol; call server/discover.");
    const requested = body.params?.protocolVersion;
    const selected = MCP_LEGACY.includes(requested) ? requested : (MCP_LEGACY.includes(protocol) ? protocol : null);
    if (!selected) {
      return rpcError(id, -32022, "Unsupported legacy MCP protocol version.", { supported: MCP_LEGACY, requested });
    }
    return rpcResult(id, {
      protocolVersion: selected,
      capabilities: { tools: { listChanged: false } },
      serverInfo: { name: "in-this-town-studio", version: VERSION }
    });
  }
  if (method === "ping") return rpcResult(id, {});
  if (method === "tools/list") return rpcResult(id, { tools: TOOLS });
  if (method === "tools/call") {
    const name = body.params?.name;
    const args = body.params?.arguments || {};
    if (typeof name !== "string") return rpcError(id, -32602, "Tool name is required.");
    try {
      const value = await runTool(name, args, env, origin);
      if (value && (value.data_url || value.base64)) {
        const rawB64 = value.base64 || value.data_url;
        const mime = value.mime_type || (String(value.data_url || "").match(/^data:([^;]+);/)?.[1]) || "application/octet-stream";
        const mediaId = value.asset_id || uuid();
        if (!value.url && rawB64) {
          try {
            const path = await saveD1Media(env, mediaId, rawB64, mime);
            if (path) {
              value.url = path;
              value.download_url = (origin ? origin : "") + path;
              value.persisted = true;
              value.storage = "D1-temp-48h";
            }
          } catch (d1Err) {
            value.storage_error = String(d1Err?.message || d1Err).slice(0, 200);
          }
        }
        delete value.data_url; delete value.base64;
        value.media_note = value.download_url
          ? "Download ready (stored free in D1 for 48h): " + value.download_url
          : (value.url ? "Media saved at " + value.url : "Media bytes omitted and not stored.");
      }
      return rpcResult(id, { content: [{ type: "text", text: JSON.stringify(value) }], structuredContent: value });
    } catch (error) {
      return rpcResult(id, { isError: true, content: [{ type: "text", text: String(error.message || "Tool execution failed.").slice(0, 1200) }] });
    }
  }
  return rpcError(id, -32601, `Method not found: ${method}`);
}

async function handleMcp(request, env) {
  if (request.method === "GET") return json({ error: "GET streaming is not implemented; use POST Streamable HTTP." }, 405, { allow: "POST" });
  if (request.method !== "POST") return json({ error: "Method not allowed." }, 405, { allow: "POST" });
  if (!hasAccept(request, "application/json") || !hasAccept(request, "text/event-stream")) return json({ error: "Accept must include application/json and text/event-stream." }, 406);
  if (!(request.headers.get("content-type") || "").toLowerCase().includes("application/json")) return json({ error: "Content-Type must be application/json." }, 415);
  const body = await readJson(request);
  if (body.jsonrpc !== "2.0" || typeof body.method !== "string" || Array.isArray(body)) return json(rpcError(body.id, -32600, "Invalid JSON-RPC request."), 400);
  if (Object.prototype.hasOwnProperty.call(body, "id") && !(typeof body.id === "string" || (typeof body.id === "number" && Number.isSafeInteger(body.id)))) return json(rpcError(null, -32600, "JSON-RPC id must be a string or safe integer."), 400);
  if (!Object.prototype.hasOwnProperty.call(body, "id")) return new Response(null, { status: 202 });
  if (isNotification(body)) return new Response(null, { status: 202 });

  const versionHeader = request.headers.get("mcp-protocol-version");
  const requestMeta = body.params?._meta || body._meta || {};
  const metaVersion = requestMeta["io.modelcontextprotocol/protocolVersion"];
  const methodHeader = request.headers.get("mcp-method");
  const nameHeader = request.headers.get("mcp-name");
  const initializeVersion = body.method === "initialize" ? body.params?.protocolVersion : null;
  let protocol = versionHeader || metaVersion || initializeVersion || "2025-03-26";
  if (initializeVersion && !versionHeader && !metaVersion && !MCP_LEGACY.includes(protocol)) protocol = "2025-11-25";

  if (versionHeader && metaVersion && versionHeader !== metaVersion) return json(rpcError(body.id, -32020, "HeaderMismatch: MCP protocol version header does not match request metadata."), 400);
  if (protocol === MCP_CURRENT) {
    if (!versionHeader) return json(rpcError(body.id, -32602, "MCP-Protocol-Version header is required for the current protocol."), 400);
    if (methodHeader !== body.method) return json(rpcError(body.id, -32020, "HeaderMismatch: Mcp-Method header must match the JSON-RPC method."), 400);
    if (body.method === "tools/call" && nameHeader !== body.params?.name) return json(rpcError(body.id, -32020, "HeaderMismatch: Mcp-Name header must match params.name."), 400);
    if (!metaVersion || !requestMeta["io.modelcontextprotocol/clientCapabilities"] || typeof requestMeta["io.modelcontextprotocol/clientCapabilities"] !== "object" || Array.isArray(requestMeta["io.modelcontextprotocol/clientCapabilities"])) {
      return json(rpcError(body.id, -32602, "Current MCP requests must include protocolVersion and clientCapabilities in _meta."), 400);
    }
  } else if (!MCP_LEGACY.includes(protocol)) {
    return json(rpcError(body.id, -32022, "Unsupported protocol version.", { supported: [MCP_CURRENT, ...MCP_LEGACY], requested: protocol }), 400);
  } else if (protocol !== "2025-03-26" && !versionHeader && body.method !== "initialize") {
    return json(rpcError(body.id, -32600, "This MCP protocol version requires MCP-Protocol-Version header."), 400);
  }
  if (protocol !== "2025-03-26" && (!hasAccept(request, "application/json") || !hasAccept(request, "text/event-stream"))) return json(rpcError(body.id, -32600, "Invalid Accept header."), 406);
  const response = await executeRpc(body, protocol, env, new URL(request.url).origin);
  if (protocol === MCP_CURRENT && response.result && typeof response.result === "object") {
    response.result.resultType = response.result.resultType || "complete";
    response.result._meta = {
      ...(response.result._meta || {}),
      "io.modelcontextprotocol/serverInfo": { name: "in-this-town-studio", version: VERSION }
    };
  }
  const headers = { ...corsHeaders(request, env), "mcp-protocol-version": protocol };
  const status = response.error?.code === -32601 ? 404 : 200;
  return json(response, status, headers);
}

/* -------------------- PINNED FFmpeg WEB-ASSET PROXY -------------------- */

const FFMPEG_ASSETS = Object.freeze({
  "index.js": "https://cdn.jsdelivr.net/npm/@ffmpeg/ffmpeg@0.13.0/dist/esm/index.js",
  "classes.js": "https://cdn.jsdelivr.net/npm/@ffmpeg/ffmpeg@0.13.0/dist/esm/classes.js",
  "const.js": "https://cdn.jsdelivr.net/npm/@ffmpeg/ffmpeg@0.13.0/dist/esm/const.js",
  "errors.js": "https://cdn.jsdelivr.net/npm/@ffmpeg/ffmpeg@0.13.0/dist/esm/errors.js",
  "utils.js": "https://cdn.jsdelivr.net/npm/@ffmpeg/ffmpeg@0.13.0/dist/esm/utils.js",
  "types.js": "https://cdn.jsdelivr.net/npm/@ffmpeg/ffmpeg@0.13.0/dist/esm/types.js",
  "worker.js": "https://cdn.jsdelivr.net/npm/@ffmpeg/ffmpeg@0.13.0/dist/esm/worker.js",
  "core.js": "https://cdn.jsdelivr.net/npm/@ffmpeg/core@0.13.0/dist/esm/ffmpeg-core.js",
  "core.wasm": "https://cdn.jsdelivr.net/npm/@ffmpeg/core@0.13.0/dist/esm/ffmpeg-core.wasm"
});

async function serveFFmpegAsset(request, assetName) {
  if (request.method !== "GET" && request.method !== "HEAD") return json({ error: "Method not allowed." }, 405, { allow: "GET, HEAD" });
  const upstreamUrl = FFMPEG_ASSETS[assetName];
  if (!upstreamUrl) return json({ error: "FFmpeg asset not found." }, 404);
  const upstream = await fetchWithTimeout(upstreamUrl, { method: "GET", headers: { accept: "*/*" } }, 30000);
  if (!upstream.ok) return json({ error: `Pinned FFmpeg asset fetch failed (${upstream.status}).` }, 502);
  const isWasm = assetName.endsWith(".wasm");
  const headers = new Headers({
    "content-type": isWasm ? "application/wasm" : "text/javascript; charset=utf-8",
    "cache-control": "public, max-age=86400, immutable",
    "x-content-type-options": "nosniff",
    "cross-origin-resource-policy": "same-origin"
  });
  const length = upstream.headers.get("content-length");
  if (length) headers.set("content-length", length);
  return new Response(request.method === "HEAD" ? null : upstream.body, { status: 200, headers });
}

/* -------------------- D1 MEDIA ACCESS (replaces R2) -------------------- */

async function handleMedia(request, env, assetId) {
  if (request.method !== "GET" && request.method !== "HEAD") return json({ error: "Method not allowed." }, 405, { allow: "GET, HEAD" });
  await ensureSchema(env);
  // Try D1 /d1media/ storage first (R2 replacement), then fall back to asset metadata URL
  const d1Response = await handleD1Media(env, assetId);
  if (d1Response.status !== 404) return d1Response;
  const row = await env.DB.prepare("SELECT object_key,mime_type FROM assets WHERE id=?").bind(assetId).first();
  if (row?.object_key && env.MEDIA && typeof env.MEDIA.get === "function") {
    const object = await env.MEDIA.get(row.object_key);
    if (object) {
      const headers = new Headers(corsHeaders(request, env));
      object.writeHttpMetadata(headers);
      headers.set("etag", object.httpEtag);
      headers.set("cache-control", "private, max-age=3600");
      headers.set("x-content-type-options", "nosniff");
      return new Response(request.method === "HEAD" ? null : object.body, { headers });
    }
  }
  return json({ error: "Stored media not found." }, 404);
}


/* -------------------- DEFAULT BACKGROUND MUSIC (D1 /d1media/) -------------------- */

function allowedAudioMime(value) {
  const mime = String(value || "").split(";")[0].trim().toLowerCase();
  const allowed = new Set([
    "audio/mpeg", "audio/mp3", "audio/mp4", "audio/aac", "audio/wav",
    "audio/x-wav", "audio/ogg", "audio/opus", "audio/webm", "audio/flac"
  ]);
  if (!allowed.has(mime)) throw new Error("Unsupported music type. Upload MP3, WAV, M4A, AAC, OGG, Opus, WebM audio or FLAC.");
  return mime === "audio/mp3" ? "audio/mpeg" : mime;
}

async function musicStatus(env) {
  const hasD1 = Boolean(env.DB);
  if (!hasD1) {
    return { configured: false, storage: "none", key: DEFAULT_MUSIC_KEY, size_bytes: null, uploaded_at: null, mime_type: null, note: "No D1 binding configured." };
  }
  // Calculate size from D1 /d1media/ chunks for default-music
  const rows = await env.DB.prepare("SELECT mime_type, data, created_at FROM temp_media_chunks WHERE media_id=? ORDER BY chunk_index ASC").bind("default-music").all();
  const list = rows.results || [];
  let sizeBytes = 0;
  let mimeType = null;
  let uploadedAt = null;
  if (list.length) {
    const totalB64 = list.map(r => r.data).join("");
    // Approximate byte size from base64 length
    sizeBytes = Math.floor((totalB64.length * 3) / 4);
    mimeType = list[0].mime_type || null;
    uploadedAt = list[0].created_at || null;
  }
  return {
    configured: list.length > 0,
    storage: "D1 /d1media/",
    key: DEFAULT_MUSIC_KEY,
    size_bytes: sizeBytes || null,
    uploaded_at: uploadedAt,
    mime_type: mimeType,
    note: list.length > 0 ? "Default music stored in D1 /d1media/ chunks." : "No default music uploaded yet."
  };
}

async function handleDefaultMusic(request, env) {
  if (!env.DB) return json({ error: "D1 binding is required to store a reusable default music track." }, 501);
  if (request.method === "PUT") {
    const mime = allowedAudioMime(request.headers.get("content-type"));
    const bytes = await readBytesLimited(request, MAX_MUSIC_BYTES);
    if (!bytes.length) return json({ error: "Music upload is empty." }, 400);
    const b64 = bytesToBase64(bytes);
    const id = "default-music";
    await saveD1Media(env, id, b64, mime);
    return json({ ok: true, stored: true, size_bytes: bytes.byteLength, mime_type: mime, key: DEFAULT_MUSIC_KEY, note: "The original music bytes are stored in D1 /d1media/ and can be loaded automatically by the Studio." }, 201, corsHeaders(request, env));
  }
  if (request.method !== "GET" && request.method !== "HEAD") return json({ error: "Method not allowed." }, 405, { allow: "GET, HEAD, PUT" });
  // Retrieve default music from D1 /d1media/ chunks
  const rows = await env.DB.prepare("SELECT mime_type, data FROM temp_media_chunks WHERE media_id=? ORDER BY chunk_index ASC").bind("default-music").all();
  const list = rows.results || [];
  if (!list.length) return json({ error: "No default background music has been uploaded to D1 yet." }, 404, corsHeaders(request, env));
  const b64 = list.map(r => r.data).join("");
  const bytes = base64ToBytes(b64);
  const mime = list[0].mime_type || "audio/mpeg";
  const headers = new Headers(corsHeaders(request, env));
  headers.set("content-type", mime);
  headers.set("content-length", String(bytes.byteLength));
  headers.set("cache-control", "private, max-age=300");
  headers.set("x-content-type-options", "nosniff");
  headers.set("content-disposition", "inline; filename=default-background-music");
  return new Response(request.method === "HEAD" ? null : bytes, { status: 200, headers });
}

/* -------------------- STUDIO HTML INJECTED AT BUILD -------------------- */
const STUDIO_HTML = [
  "<!doctype html>\n",
  "<html lang=\"en\">\n",
  "<head>\n",
  "<meta charset=\"utf-8\">\n",
  "<meta name=\"viewport\" content=\"width=device-width, initial-scale=1, viewport-fit=cover\">\n",
  "<meta name=\"theme-color\" content=\"#10131c\">\n",
  "<title>In This Town Studio v9.16.0</title>\n",
  "<style>\n",
  ":root{color-scheme:dark;--bg:#0e1118;--panel:#171c27;--panel2:#202838;--line:#303b4f;--text:#f3f6fc;--muted:#aab5c8;--accent:#8ca7ff;--good:#7dd9b1;--warn:#ffd27a;--bad:#ff8e98}\n",
  "*{box-sizing:border-box}body{margin:0;background:linear-gradient(160deg,#101522,#0b0e14 55%);color:var(--text);font:15px/1.5 system-ui,-apple-system,Segoe UI,Roboto,sans-serif}header{padding:22px 16px 14px;border-bottom:1px solid var(--line);background:#111725}header h1{margin:0;font-size:22px}header p{margin:4px 0 0;color:var(--muted);font-size:13px}.wrap{max-width:1000px;margin:auto;padding:14px}.panel{background:var(--panel);border:1px solid var(--line);border-radius:15px;padding:15px;margin:13px 0}.panel h2{margin:0 0 9px;font-size:18px}.hint{color:var(--muted);font-size:13px}.small{font-size:12px;color:var(--muted)}label{display:block;font-weight:600;margin:10px 0 5px}input,textarea,select{width:100%;border:1px solid var(--line);border-radius:10px;background:#0d121c;color:var(--text);padding:11px;font:inherit}textarea{min-height:115px;resize:vertical}button,.linkbtn{border:0;border-radius:10px;padding:11px 14px;background:var(--accent);color:#101522;font-weight:750;font:inherit;cursor:pointer;margin:6px 5px 3px 0}button.secondary{background:#303c52;color:var(--text)}button.warning{background:#7b5930;color:#fff}button:disabled{opacity:.45;cursor:not-allowed}.row{display:flex;gap:10px;flex-wrap:wrap}.row>*{flex:1;min-width:130px}.check{display:flex;gap:9px;align-items:flex-start;color:var(--muted);font-size:13px;margin:12px 0}.check input{width:auto;margin-top:4px}.status{padding:9px 11px;border:1px solid var(--line);background:#0e1420;border-radius:10px;margin:10px 0;white-space:pre-wrap;overflow-wrap:anywhere}.good{color:var(--good)}.warn{color:var(--warn)}.bad{color:var(--bad)}.scene{border:1px solid var(--line);border-radius:12px;padding:12px;margin:10px 0;background:#121925}.scene h3{margin:0 0 4px;font-size:15px}.scene p{margin:5px 0}.scene img{width:100%;max-width:420px;display:block;border-radius:9px;margin:8px 0}.scene a{color:#b4c5ff;overflow-wrap:anywhere}.pill{display:inline-block;border:1px solid var(--line);border-radius:999px;padding:2px 8px;color:var(--muted);font-size:11px}.hidden{display:none!important}video{width:100%;max-height:55vh;background:#000;border-radius:10px;margin-top:10px}progress{width:100%;height:14px;accent-color:var(--accent)}.danger{border-left:3px solid var(--warn);padding:8px 10px;color:#f1d5a0;background:#302716;border-radius:7px;font-size:13px}.footer{padding:12px;color:var(--muted);font-size:12px;text-align:center}a{color:#b4c5ff}code{overflow-wrap:anywhere}\n",
  "</style>\n",
  "</head>\n",
  "<body>\n",
  "<header><h1>In This Town Studio</h1><p>Roblox Storytime production workspace · mobile-first</p></header>\n",
  "<main class=\"wrap\">\n",
  "<section class=\"panel\">\n",
  "<h2>1. Connect to your Worker</h2>\n",
  "<p class=\"hint\">The token stays in this browser tab only. Never send it in chat or share it with anyone.</p><p class=\"small\">Claude remote connector: use this Worker’s <code>/mcp</code> URL and choose API key → Authorization: Bearer → your existing SUPERVISOR_TOKEN.</p>\n",
  "<label>Supervisor token</label><input id=\"token\" type=\"password\" autocomplete=\"off\" placeholder=\"Paste SUPERVISOR_TOKEN here\">\n",
  "<div class=\"row\"><button id=\"connect\">Connect</button><button id=\"forget\" class=\"secondary\">Clear token</button></div>\n",
  "<div id=\"connection\" class=\"status\">Not connected.</div>\n",
  "</section>\n",
  "<section class=\"panel\">\n",
  "<h2>2. Generate the story and scenes</h2>\n",
  "<label>Story idea / prompt</label><textarea id=\"idea\" placeholder=\"Example: A shy Roblox student discovers that the popular group has been hiding a secret...\"></textarea>\n",
  "<div class=\"row\"><div><label>Language</label><select id=\"language\"><option>English</option><option>Arabic</option><option>Iraqi Arabic</option></select></div><div><label>Target length</label><select id=\"duration\"><option value=\"90\">90 seconds</option><option value=\"120\" selected>2 minutes</option><option value=\"150\">2.5 minutes</option><option value=\"180\">3 minutes</option></select></div><div><label>Scene count</label><select id=\"sceneCount\"><option value=\"6\">6 scenes</option><option value=\"8\" selected>8 scenes</option><option value=\"10\">10 scenes</option><option value=\"12\">12 scenes</option></select></div></div>\n",
  "<div class=\"row\"><button id=\"makeStory\">Generate story</button><button id=\"makePlan\" class=\"secondary\" disabled>Plan scenes</button></div>\n",
  "<label>Generated script</label><textarea id=\"script\" placeholder=\"Your generated script will appear here.\"></textarea>\n",
  "<div id=\"storyStatus\" class=\"status\">No episode created yet.</div>\n",
  "</section>\n",
  "<section class=\"panel\">\n",
  "<h2>3. Character consistency</h2>\n",
  "<p class=\"hint\">Create profiles first. Reuse the same clothing, hair, face and accessory wording in each scene prompt. This saves a character profile; it does not generate a character image automatically.</p>\n",
  "<div class=\"row\"><div><label>Character name</label><input id=\"charName\" placeholder=\"Mia\"></div><div><label>Outfit / fixed details</label><input id=\"charOutfit\" placeholder=\"Purple hoodie, black jeans, white sneakers\"></div></div>\n",
  "<label>Character description</label><textarea id=\"charDescription\" placeholder=\"Age-neutral description of avatar appearance and personality...\"></textarea>\n",
  "<button id=\"saveCharacter\" class=\"secondary\" disabled>Save character profile</button><div id=\"characterStatus\" class=\"status\">No character profile saved.</div>\n",
  "</section>\n",
  "<section class=\"panel\">\n",
  "<h2>4. Scene images and videos</h2>\n",
  "<p class=\"hint\">Images use Agnes Image 2.5 Flash (no Cloudflare Workers AI default). Video jobs use Agnes. Local generated images cannot be passed directly to Agnes as keyframes: that API requires a publicly reachable HTTPS image URL. Without public media hosting, use text-to-video or enter a public image URL below.</p>\n",
  "<label>Global Style Lock (applied to EVERY image &amp; video prompt)</label><textarea id=\"globalStyleLock\">STRICTLY 3D Roblox Studio in-game engine render (matching viral 3D Roblox storytime Shorts aesthetic — NEVER 2D, NEVER flat illustration): classic 3D Roblox R6 avatars with smooth cylindrical rounded-bevel head, smooth beveled rectangular R6 torso/arms/legs with visible seams and blocky mitten ends (NO fingers, NO LEGO C-claw), sculpted 3D layered hair meshes, crisp painted face decals showing exact emotion and lip-sync speaking mouth, smooth plastic/vinyl shading. Pets/animals MUST be matching 3D smooth blocky Roblox toy-style figures (NOT photorealistic, NOT humans). Clean modern 3D Roblox Studio sets with subtle reflective tile/hardwood floors, crisp contact shadows, grounded props with zero clipping. STRICTLY NOT Minecraft, NO voxel/pixel art, NO duplicate clone characters, NO random extra NPCs, NO floating text or watermarks.</textarea><label>Family Character Lock (optional — only added when scene mentions family)</label><textarea id=\"familyLock\">ALEX: teen classic 3D Roblox R6 male, messy jet-black sculpted hair, black pullover hoodie with front pocket, dark charcoal baggy pants, white sneakers. DAD: taller broader R6 male, messy dark brown spiky hair, dark navy blue knit sweater with two blue-grey chest stripes over white collar, dark charcoal pants, white sneakers. MOM: R6 female, long wavy chestnut brown hair, dusty-pink knit sweater with tiny white flower pendant, dark charcoal pants, white sneakers. MIA (LITTLE SISTER): shorter R6 female, dark brown wavy hair with light-pink bow clip, light-pink long-sleeve top with white star, light-wash blue jeans, white sneakers.</textarea><div class=\"row\"><div><label>Fixed Episode Seed (keeps look &amp; colors cohesive)</label><input id=\"globalSeed\" type=\"number\" min=\"0\" max=\"2147483647\" value=\"424242\"></div><div><label>Steps (optional / legacy)</label><select id=\"fluxSteps\"><option value=\"4\">4 (fastest)</option><option value=\"6\" selected>6 (balanced)</option><option value=\"8\">8 (best detail)</option></select></div></div><label>Image Generator Provider</label><select id=\"imageProvider\"><option value=\"agnes\" selected>Agnes Image 2.5 Flash (currently free — max 4 smart refs sent per scene)</option></select><label>Character Reference Images (ANY characters — name files like alex.png, biscuit.png, rex.png, chef.png, or edit tags below; up to 12 saved, max 4 matched per scene)</label><input id=\"refImages\" type=\"file\" accept=\"image/png,image/jpeg,image/webp\" multiple><div id=\"refGallery\" class=\"small\" style=\"margin:6px 0;display:grid;gap:6px\"></div><div class=\"row\"><button id=\"clearRefImages\" type=\"button\" class=\"secondary\">Clear all references</button><select id=\"imageSize\"><option value=\"1280x720\" selected>16:9 YouTube (1280×720)</option><option value=\"1024x1024\">1:1 Square (1024×1024)</option><option value=\"768x1344\">9:16 Shorts (768×1344)</option></select></div><label>Reference Image Mode</label><select id=\"refMode\"><option value=\"smart\" selected>Smart per-scene (auto-match character names/tags — prevents clones)</option><option value=\"off\">Off (text-to-image only — fastest, zero cloning)</option><option value=\"all\">First 4 attached sheets (force first 4)</option></select><label class=\"small\" style=\"display:flex;gap:8px;align-items:center;margin:8px 0\"><input id=\"familyOnlyWhenMentioned\" type=\"checkbox\" checked style=\"width:auto\"> Include family lock only when scene mentions dad/mom/sister/mia/family</label><div id=\"refStatus\" class=\"status\">No reference images loaded (uses fast text-to-image).</div><label>Optional public HTTPS image URL for Agnes keyframe (not a data URL)</label><input id=\"publicFrameUrl\" type=\"url\" placeholder=\"https://your-public-image-host/image.jpg\">\n",
  "<div id=\"scenes\"><p class=\"hint\">Generate a story, then create its scene plan.</p></div>\n",
  "<div class=\"check\"><input id=\"chargeAck\" type=\"checkbox\"><span>I checked the current billing / trial status in my Agnes account. I understand that a free trial may expire or may not apply to my account, and I accept that video generation could be charged.</span></div>\n",
  "</section>\n",
  "<section class=\"panel\">\n",
  "<h2>5. Narration and subtitles</h2>\n",
  "<label>Narration text to speak (optional — leave empty to use Generated script)</label><textarea id=\"narrationText\" placeholder=\"Paste the exact spoken text you want Fish Audio to read aloud (up to 5,000 characters)…\"></textarea>\n",
  "<label>Fish Audio voice reference ID (optional — Voice Library ID only, NOT text)</label><input id=\"voiceRef\" value=\"6eb2ba32c27f4b7fbe149036cc973097\" placeholder=\"Short Voice Library reference_id\">\n",
  "<div class=\"row\"><button id=\"makeVoice\" disabled>Generate narration</button><button id=\"makeSubs\" class=\"secondary\" disabled>Create subtitles</button></div>\n",
  "<div id=\"voiceStatus\" class=\"status\">No narration generated.</div>\n",
  "<audio id=\"voicePreview\" controls class=\"hidden\" style=\"width:100%;margin-top:8px\"></audio><div id=\"wordPreview\" class=\"status\">Word-by-word timing will appear here after timestamped speech generation.</div>\n",
  "<div id=\"subsStatus\" class=\"status\">No subtitles created.</div>\n",
  "</section>\n",
  "<section class=\"panel\">\n",
  "<h2>6. Export an actual MP4 on this phone</h2>\n",
  "<div class=\"danger\">MP4 rendering runs inside this browser using WebAssembly. It does not run on Cloudflare. On Android, a long 720p export can be slow or run out of memory. Test with a short episode first; keep the tab open and do not switch apps during rendering.</div>\n",
  "<label>Optional video clips in scene order</label><input id=\"clips\" type=\"file\" accept=\"video/*,.mp4,.webm,.mov\" multiple>\n",
  "<p class=\"small\">For each scene, an uploaded video clip is used first when available; otherwise its generated still image is turned into a short motionless MP4 segment. If you select clips, they map to the first scenes in order. You can render a complete slideshow using generated images alone.</p>\n",
  "<label>Background music file (select your original MP3 to keep it exactly unchanged)</label><input id=\"music\" type=\"file\" accept=\"audio/*\"><div class=\"row\"><button id=\"saveDefaultMusic\" class=\"secondary\" type=\"button\">Save as default music in D1</button><button id=\"loadDefaultMusic\" class=\"secondary\" type=\"button\">Load saved default music</button></div><div id=\"musicStatus\" class=\"status\">Choose your original music file. Saving a reusable default uses free D1 /d1media/ storage.</div><label>Background music volume (%)</label><input id=\"musicVolume\" type=\"range\" min=\"5\" max=\"35\" step=\"1\" value=\"18\">\n",
  "<label>Output resolution</label><select id=\"outputResolution\"><option value=\"480\" selected>480p · safer for phone memory</option><option value=\"720\">720p · higher memory use</option></select>\n",
  "<label class=\"check\"><input id=\"includeSubtitles\" type=\"checkbox\" checked><span>Include generated subtitles as a selectable subtitle track inside MP4 (if supported by the browser FFmpeg build).</span></label>\n",
  "<div class=\"row\"><button id=\"renderMp4\" disabled>Render MP4</button><button id=\"downloadSrt\" class=\"secondary\" disabled>Download SRT separately</button></div>\n",
  "<progress id=\"renderProgress\" max=\"100\" value=\"0\"></progress><div id=\"renderStatus\" class=\"status\">Choose video files to enable rendering.</div>\n",
  "<video id=\"outputPreview\" controls class=\"hidden\"></video><a id=\"downloadMp4\" class=\"hidden\" download=\"in-this-town-episode.mp4\">Download final MP4</a>\n",
  "</section>\n",
  "<div class=\"footer\">In This Town Studio v9.16.0 · Keep a copy of your downloaded clips, narration, subtitles and final MP4. Media is stored free in D1 /d1media/ (auto-pruned after 48h).</div>\n",
  "</main>\n",
  "<script type=\"module\">\n",
  "const $ = (id) => document.getElementById(id);\n",
  "let projectId = null;\n",
  "let episodeId = null;\n",
  "let sceneRows = [];\n",
  "let sceneImages = new Map();\n",
  "let sceneMediaUrls = new Map();\n",
  "let videoJobs = new Map();\n",
  "let videoRetryCounts = new Map();\n",
  "let subtitleText = \"\";\n",
  "let voiceBlob = null;\n",
  "let voiceSegments = []; let refImagesData = [];\n",
  "let defaultMusicBlob = null;\n",
  "let voiceObjectUrl = null;\n",
  "let ffmpegInstance = null;\n",
  "let outputUrl = null;\n",
  "\n",
  "function token() { return $(\"token\").value.trim(); }\n",
  "function setStatus(id, message, cls = \"\") { const el = $(id); el.textContent = message; el.className = \"status \" + cls; }\n",
  "function mustConnect() { if (!token()) throw new Error(\"Enter the Supervisor token and connect first.\"); }\n",
  "// Adapted from Open-Generative-AI (formatError.js, referenceUrls.js, pendingGenerations.js, generationLifecycle.js)\n",
  "const PENDING_JOBS_KEY = \"inThisTownPendingVideoJobs\";\n",
  "const PENDING_MAX_AGE_MS = 24 * 60 * 60 * 1000;\n",
  "const JOB_SUCCESS_STATUSES = new Set([\"completed\", \"succeeded\", \"success\"]);\n",
  "const JOB_FAILURE_STATUSES = new Set([\"failed\", \"error\", \"cancelled\", \"canceled\"]);\n",
  "function formatErrorMessage(err, fallback = \"Generation failed\") {\n",
  "  if (!err) return fallback;\n",
  "  let message = typeof err === \"string\" ? err : (err.message || fallback);\n",
  "  if (message.includes(\"{\") && message.includes(\"}\")) {\n",
  "    try {\n",
  "      const data = JSON.parse(message.slice(message.indexOf(\"{\")));\n",
  "      if (typeof data.detail === \"string\") return data.detail;\n",
  "      if (typeof data.error?.message === \"string\") return data.error.message;\n",
  "      if (typeof data.message === \"string\") return data.message;\n",
  "    } catch {}\n",
  "  }\n",
  "  if (/\\b402\\b|INSUFFICIENT_CREDITS|insufficient credits/i.test(message)) return \"Insufficient credits on provider account.\";\n",
  "  if (/\\b401\\b/.test(message)) return \"Authentication failed. Check your Supervisor token or API key.\";\n",
  "  if (/\\b403\\b/.test(message)) return message;\n",
  "  if (/\\b429\\b/.test(message)) return \"Rate limit (429) — wait a moment and try again.\";\n",
  "  message = message.replace(/^API Request Failed: \\d+ [^-]+ - /, \"\");\n",
  "  return message.length > 200 ? message.slice(0, 197) + \"...\" : message;\n",
  "}\n",
  "function appendReferenceUrls(current, incoming, limit = 4) {\n",
  "  const existing = Array.isArray(current) ? current : [];\n",
  "  const added = (Array.isArray(incoming) ? incoming : []).filter(Boolean);\n",
  "  if (limit <= 1) return added.length > 0 ? [added[0]] : existing.slice(0, 1);\n",
  "  return [...new Set([...existing, ...added])].slice(0, limit);\n",
  "}\n",
  "function readPendingJobs() {\n",
  "  try {\n",
  "    const jobs = JSON.parse(localStorage.getItem(PENDING_JOBS_KEY) || \"[]\");\n",
  "    return Array.isArray(jobs) ? jobs.filter(j => j?.jobId && Date.now() - (j.submittedAt || 0) < PENDING_MAX_AGE_MS) : [];\n",
  "  } catch { return []; }\n",
  "}\n",
  "function savePendingJob(job) {\n",
  "  try {\n",
  "    const next = [...readPendingJobs().filter(j => j.jobId !== job.jobId), { ...job, submittedAt: Date.now() }];\n",
  "    localStorage.setItem(PENDING_JOBS_KEY, JSON.stringify(next));\n",
  "  } catch {}\n",
  "}\n",
  "function removePendingJob(jobId) {\n",
  "  try {\n",
  "    const next = readPendingJobs().filter(j => j.jobId !== jobId);\n",
  "    if (next.length) localStorage.setItem(PENDING_JOBS_KEY, JSON.stringify(next));\n",
  "    else localStorage.removeItem(PENDING_JOBS_KEY);\n",
  "  } catch {}\n",
  "}\n",
  "function splitNarration(text, max = 180) {\n",
  "  const sentences = text.replace(/\\s+/g, \" \").trim().match(/[\\s\\S]*?(?:[.!?…؟]+[\"”’)]*(?=\\s|$)|$)/g).filter(Boolean);\n",
  "  const out = [\"\"];\n",
  "  for (const sentence of sentences) {\n",
  "    const pieces = sentence.length > max ? sentence.match(new RegExp(\"[\\\\s\\\\S]{1,\" + max + \"}(?=\\\\s|$)|\\\\S{1,\" + max + \"}\", \"g\")) : [sentence];\n",
  "    for (const piece of pieces) {\n",
  "      if (out[out.length - 1] && out[out.length - 1].length + piece.length > max) out.push(\"\");\n",
  "      out[out.length - 1] += piece;\n",
  "    }\n",
  "  }\n",
  "  return out.map(part => part.trim()).filter(Boolean);\n",
  "}\n",
  "const narrationCache = new Map();\n",
  "async function narrateChunked(args) {\n",
  "  const chunks = splitNarration(args.text);\n",
  "  const context = new AudioContext({ sampleRate: 24000 });\n",
  "  const parts = [], segments = [];\n",
  "  let offset = 0, model = \"\";\n",
  "  try {\n",
  "    for (let i = 0; i < chunks.length; i++) {\n",
  "      setStatus(\"voiceStatus\", \"Chunk \" + (i + 1) + \"/\" + chunks.length + \"…\");\n",
  "      const request = { chunk: true, text: chunks[i], reference_id: args.reference_id };\n",
  "      const key = JSON.stringify(request);\n",
  "      let result = narrationCache.get(key);\n",
  "      if (!result) {\n",
  "        const delays = [4000, 8000];\n",
  "        let reqPayload = request;\n",
  "        for (let attempt = 0; ; attempt++) {\n",
  "          try { result = await tool(\"voice_generate\", reqPayload); break; }\n",
  "          catch (error) {\n",
  "            if (!/timeout|timed out|abort|fetch|429|5\\d\\d/i.test(error.message) || attempt >= delays.length) throw error;\n",
  "            setStatus(\"voiceStatus\", \"Retrying chunk \" + (i + 1) + \"/\" + chunks.length + \" (direct TTS, \" + (attempt + 1) + \"/\" + delays.length + \")…\", \"warn\");\n",
  "            await new Promise(done => setTimeout(done, delays[attempt]));\n",
  "            reqPayload = { ...request, prefer_standard: true };\n",
  "          }\n",
  "        }\n",
  "        narrationCache.set(key, result);\n",
  "      }\n",
  "      model = result.model_used;\n",
  "      const buffer = await context.decodeAudioData(Uint8Array.from(atob(result.base64), c => c.charCodeAt(0)).buffer);\n",
  "      let words = result.segments || [];\n",
  "      if (!words.length) {\n",
  "        const list = chunks[i].split(/\\s+/), total = list.join(\"\").length;\n",
  "        let at = 0;\n",
  "        words = list.map(word => { const start = at; at += buffer.duration * word.length / total; return { text: word, start, end: at }; });\n",
  "      }\n",
  "      for (const word of words) {\n",
  "        const start = offset + word.start, end = offset + Math.min(word.end, buffer.duration);\n",
  "        if (end > start) segments.push({ text: word.text, start: Number(start.toFixed(3)), end: Number(end.toFixed(3)) });\n",
  "      }\n",
  "      parts.push(buffer.getChannelData(0).slice());\n",
  "      offset += buffer.duration;\n",
  "    }\n",
  "  } finally { await context.close(); }\n",
  "  const samples = parts.reduce((sum, part) => sum + part.length, 0);\n",
  "  const view = new DataView(new ArrayBuffer(44 + samples * 2));\n",
  "  const tag = (at, value) => { for (let i = 0; i < 4; i++) view.setUint8(at + i, value.charCodeAt(i)); };\n",
  "  tag(0, \"RIFF\"); view.setUint32(4, 36 + samples * 2, true); tag(8, \"WAVE\"); tag(12, \"fmt \");\n",
  "  view.setUint32(16, 16, true); view.setUint16(20, 1, true); view.setUint16(22, 1, true);\n",
  "  const sr = context.sampleRate || 24000; view.setUint32(24, sr, true); view.setUint32(28, sr * 2, true); view.setUint16(32, 2, true); view.setUint16(34, 16, true);\n",
  "  tag(36, \"data\"); view.setUint32(40, samples * 2, true);\n",
  "  let position = 44;\n",
  "  for (const part of parts) for (const value of part) { view.setInt16(position, Math.max(-1, Math.min(1, value)) * 32767, true); position += 2; }\n",
  "  const bytes = new Uint8Array(view.buffer);\n",
  "  let binary = \"\";\n",
  "  for (let i = 0; i < bytes.length; i += 32768) binary += String.fromCharCode(...bytes.subarray(i, i + 32768));\n",
  "  let subtitle = {};\n",
  "  if (args.project_id && args.episode_id && segments.length) {\n",
  "    try { subtitle = await tool(\"subtitle_generate\", { project_id: args.project_id, episode_id: args.episode_id, language: args.language || \"und\", lines: segments }); }\n",
  "    catch (error) { console.warn(\"Subtitle save failed\", error); }\n",
  "  }\n",
  "  return { base64: btoa(binary), mime_type: \"audio/wav\", segments, duration_seconds: offset, model_used: model, word_subtitles_created: Boolean(subtitle.subtitle_id), subtitle_id: subtitle.subtitle_id, subtitle_text: subtitle.subtitle_text || \"\" };\n",
  "}\n",
  "async function tool(name, args = {}) {\n",
  "  mustConnect();\n",
  "  const response = await fetch(\"/api/tool\", {\n",
  "    method: \"POST\",\n",
  "    headers: { \"content-type\": \"application/json\", authorization: \"Bearer \" + token() },\n",
  "    body: JSON.stringify({ name, arguments: args })\n",
  "  });\n",
  "  const data = await response.json().catch(() => ({}));\n",
  "  if (!response.ok || !data.ok) throw new Error(data.error || \"Worker request failed (\" + response.status + \").\");\n",
  "  return data.result;\n",
  "}\n",
  "function downloadBlob(blob, filename) {\n",
  "  const url = URL.createObjectURL(blob);\n",
  "  const a = document.createElement(\"a\"); a.href = url; a.download = filename; document.body.appendChild(a); a.click(); a.remove();\n",
  "  setTimeout(() => URL.revokeObjectURL(url), 60000);\n",
  "}\n",
  "\n",
  "$(\"connect\").addEventListener(\"click\", async () => {\n",
  "  try {\n",
  "    mustConnect();\n",
  "    const result = await tool(\"health\");\n",
  "    setStatus(\"connection\", \"Connected to Worker \" + result.version + \"\\nD1: \" + (result.database ? \"OK\" : \"not available\") + \"\\nImage: \" + result.capabilities.image_generation + \" · Video: \" + result.capabilities.video_generation + \" · Voice: \" + result.capabilities.speech_generation, result.ok ? \"good\" : \"warn\");\n",
  "    if (result.capabilities.persistent_default_music) await loadDefaultMusic(true);\n",
  "  } catch (error) { setStatus(\"connection\", error.message, \"bad\"); }\n",
  "});\n",
  "$(\"forget\").addEventListener(\"click\", () => { $(\"token\").value = \"\"; setStatus(\"connection\", \"Token cleared from the page.\"); });\n",
  "\n",
  "$(\"makeStory\").addEventListener(\"click\", async () => {\n",
  "  try {\n",
  "    if (!$('idea').value.trim()) throw new Error(\"Enter a story idea first.\");\n",
  "    $(\"makeStory\").disabled = true; setStatus(\"storyStatus\", \"Generating the script…\");\n",
  "    const result = await tool(\"story_generate\", { prompt: $(\"idea\").value, language: $(\"language\").value, duration_seconds: Number($(\"duration\").value) });\n",
  "    projectId = result.project_id; episodeId = result.episode_id; $(\"script\").value = result.script;\n",
  "    if (result.narrator_script && $(\"narrationText\")) $(\"narrationText\").value = result.narrator_script;\n",
  "    if ($(\"voiceRef\")) $(\"voiceRef\").value = result.voice_reference_id || \"6eb2ba32c27f4b7fbe149036cc973097\";\n",
  "    sceneRows = []; sceneImages.clear(); videoJobs.clear(); subtitleText = \"\"; voiceBlob = null; voiceSegments = []; $(\"wordPreview\").textContent = \"Word-by-word timing will appear here after timestamped speech generation.\";\n",
  "    $(\"scenes\").replaceChildren(); updateRenderEnabled();\n",
  "    $(\"makePlan\").disabled = false; $(\"saveCharacter\").disabled = false; $(\"makeVoice\").disabled = false;\n",
  "    const nWords = result.narrator_word_count || (result.narrator_script ? result.narrator_script.split(/\\s+/).filter(Boolean).length : 0);\n",
  "    setStatus(\"storyStatus\", \"Script & narrator voiceover auto-filled (\" + nWords + \" words · voice locked).\\nProject: \" + projectId + \"\\nEpisode: \" + episodeId + \"\\nText model: \" + (result.model_used || \"openrouter/free\"), \"good\");\n",
  "  } catch (error) { setStatus(\"storyStatus\", error.message, \"bad\"); }\n",
  "  finally { $(\"makeStory\").disabled = false; }\n",
  "});\n",
  "\n",
  "$(\"makePlan\").addEventListener(\"click\", async () => {\n",
  "  try {\n",
  "    if (!projectId || !$(\"script\").value.trim()) throw new Error(\"Generate or paste a script first.\");\n",
  "    $(\"makePlan\").disabled = true; setStatus(\"storyStatus\", \"Planning the scenes…\");\n",
  "    const result = await tool(\"episode_plan\", { project_id: projectId, episode_id: episodeId, script: $(\"script\").value, language: $(\"language\").value, duration_seconds: Number($(\"duration\").value), scenes_count: Number($(\"sceneCount\").value) });\n",
  "    episodeId = result.episode_id; sceneRows = result.scenes;\n",
  "    const syncedNarration = sceneRows.map(s => String(s.narration || \"\").trim()).filter(Boolean).join(\" \");\n",
  "    if (syncedNarration && $(\"narrationText\")) $(\"narrationText\").value = syncedNarration;\n",
  "    if ($(\"voiceRef\") && !$(\"voiceRef\").value.trim()) $(\"voiceRef\").value = \"6eb2ba32c27f4b7fbe149036cc973097\";\n",
  "    sceneImages.clear(); videoJobs.clear(); renderScenes(); updateRenderEnabled(); $(\"makeSubs\").disabled = false;\n",
  "    const sWords = syncedNarration ? syncedNarration.split(/\\s+/).filter(Boolean).length : 0;\n",
  "    setStatus(\"storyStatus\", \"Scene plan saved (\" + sceneRows.length + \" scenes · narrator synced: \" + sWords + \" words). Episode: \" + episodeId, \"good\");\n",
  "  } catch (error) { setStatus(\"storyStatus\", error.message, \"bad\"); }\n",
  "  finally { $(\"makePlan\").disabled = false; }\n",
  "});\n",
  "\n",
  "$(\"saveCharacter\").addEventListener(\"click\", async () => {\n",
  "  try {\n",
  "    if (!projectId) throw new Error(\"Generate a story first.\");\n",
  "    const result = await tool(\"character_create\", { project_id: projectId, episode_id: episodeId, name: $(\"charName\").value, outfit: $(\"charOutfit\").value, description: $(\"charDescription\").value });\n",
  "    setStatus(\"characterStatus\", \"Character profile saved: \" + result.name + \"\\nVisual prompt:\\n\" + result.visual_prompt, \"good\");\n",
  "  } catch (error) { setStatus(\"characterStatus\", error.message, \"bad\"); }\n",
  "});\n",
  "\n",
  "function renderScenes() {\n",
  "  const root = $(\"scenes\"); root.replaceChildren();\n",
  "  sceneRows.forEach((scene, index) => {\n",
  "    const card = document.createElement(\"div\"); card.className = \"scene\";\n",
  "    const durSec = Math.max(1, Number(scene.end || 0) - Number(scene.start || 0));\n",
  "    const wordCount = String(scene.narration || \"\").trim().split(/\\s+/).filter(Boolean).length;\n",
  "    const title = document.createElement(\"h3\");\n",
  "    const castTag = (Array.isArray(scene.characters) && scene.characters.length) ? \" · \" + scene.characters.join(\", \") : \"\";\n",
  "    title.textContent = \"Scene \" + (index + 1) + \" · \" + scene.start + \"s–\" + scene.end + \"s (\" + wordCount + \" words)\" + (scene.location ? \" · \" + scene.location : \"\") + castTag;\n",
  "    card.appendChild(title);\n",
  "    if (durSec >= 6 && wordCount < 10) {\n",
  "      const warn = document.createElement(\"p\"); warn.className = \"small\"; warn.style.color = \"#f5c451\";\n",
  "      warn.textContent = \"Warning: short dialogue (\" + wordCount + \" words for \" + durSec + \"s). Re-run Scene Plan for fuller narration.\";\n",
  "      card.appendChild(warn);\n",
  "    }\n",
  "    const narration = document.createElement(\"p\"); narration.textContent = scene.narration; card.appendChild(narration);\n",
  "    const visual = document.createElement(\"p\"); visual.className = \"small\"; visual.textContent = scene.visual_prompt; card.appendChild(visual);\n",
  "    const imageButton = document.createElement(\"button\"); imageButton.textContent = \"Generate scene image\";\n",
  "    imageButton.addEventListener(\"click\", () => generateSceneImage(index, imageButton)); card.appendChild(imageButton);\n",
  "    const uploadWrap = document.createElement(\"label\"); uploadWrap.className = \"small\"; uploadWrap.style.display = \"block\"; uploadWrap.style.margin = \"6px 0\";\n",
  "    uploadWrap.textContent = \"Or upload custom image (no API key needed): \";\n",
  "    const uploadInput = document.createElement(\"input\"); uploadInput.type = \"file\"; uploadInput.accept = \"image/png,image/jpeg,image/webp\";\n",
  "    uploadInput.addEventListener(\"change\", async (ev) => {\n",
  "      const file = ev.target.files && ev.target.files[0]; if (!file) return;\n",
  "      const url = URL.createObjectURL(file);\n",
  "      sceneImages.set(index, { blob: file, url, mime: file.type || \"image/png\", custom: true });\n",
  "      const holder = $(\"scene-image-\" + index); holder.replaceChildren();\n",
  "      const img = document.createElement(\"img\"); img.src = url; img.style.maxWidth = \"100%\"; img.style.borderRadius = \"8px\"; holder.appendChild(img);\n",
  "      const st = $(\"scene-status-\" + index); st.textContent = \"Custom image loaded (ready for MP4 render).\";\n",
  "      updateRenderEnabled();\n",
  "    });\n",
  "    uploadWrap.appendChild(uploadInput); card.appendChild(uploadWrap);\n",
  "    const videoButton = document.createElement(\"button\"); videoButton.textContent = \"Submit video job\"; videoButton.className = \"warning\";\n",
  "    videoButton.addEventListener(\"click\", () => submitSceneVideo(index, videoButton)); card.appendChild(videoButton);\n",
  "    const status = document.createElement(\"p\"); status.className = \"small\"; status.id = \"scene-status-\" + index; status.textContent = \"Not generated.\"; card.appendChild(status);\n",
  "    const imageHolder = document.createElement(\"div\"); imageHolder.id = \"scene-image-\" + index; card.appendChild(imageHolder);\n",
  "    const videoHolder = document.createElement(\"div\"); videoHolder.id = \"scene-video-\" + index; card.appendChild(videoHolder);\n",
  "    root.appendChild(card);\n",
  "  });\n",
  "}\n",
  "\n",
  "let lastImageCallAt = 0;\n",
  "\n",
  "function stripNonVisual(text) {\n",
  "  return String(text || \"\").replace(/\\b(personality|backstory|bio|voice|dialogue style|motivation|traits)\\s*:[^.|\\n]*(?:\\.|$)/gi, \"\").replace(/[\\\"'“”]?CHECKMATE!?[\\\"'“”]?\\s*(stamp|text|banner|sign)?[^.]*\\.?/gi, \"\").replace(/\\b(exploding|explodes|flying)\\s+(chessboard|board|pieces|teacups?|cups?|chairs?|furniture)\\b/gi, \"resting $2\").replace(/\\s{2,}/g, \" \").trim();\n",
  "}\n",
  "function sceneActionOnly(scene) {\n",
  "  return stripNonVisual(String(scene?.visual_prompt || \"\").split(/character consistency locks?\\s*:/i)[0].trim());\n",
  "}\n",
  "function labelAliases(label) {\n",
  "  const base = String(label || \"\").toLowerCase().trim();\n",
  "  const out = new Set();\n",
  "  if (base) out.add(base);\n",
  "  base.split(/[\\s,_-]+/).filter(w => w.length >= 2).forEach(w => out.add(w));\n",
  "  const map = {\n",
  "    alex: [\"alex\", \"hero\", \"أليكس\", \"اليكس\"],\n",
  "    mia: [\"mia\", \"sister\", \"little sister\", \"ميا\", \"أخت\", \"اخت\"],\n",
  "    dad: [\"dad\", \"father\", \"أب\", \"اب\", \"والد\"],\n",
  "    mom: [\"mom\", \"mother\", \"أم\", \"ام\", \"والدة\", \"والده\"],\n",
  "    biscuit: [\"biscuit\", \"بسكويت\", \"golden retriever\"],\n",
  "    fluffington: [\"fluffington\", \"sir fluffington\", \"poodle\"],\n",
  "    rex: [\"rex\", \"husky\", \"dog king\", \"ريكس\"],\n",
  "    magnus: [\"magnus\", \"carlsen\", \"magnus carlsen\", \"ماغنوس\"],\n",
  "    chef: [\"chef\", \"italian chef\", \"pizza chef\"],\n",
  "    teacher: [\"teacher\", \"mrs\", \"mr\"],\n",
  "    mayor: [\"mayor\", \"عمدة\"]\n",
  "  };\n",
  "  for (const [k, vals] of Object.entries(map)) {\n",
  "    if (base.includes(k) || vals.some(v => base === v)) vals.forEach(v => out.add(v));\n",
  "  }\n",
  "  return [...out];\n",
  "}\n",
  "function selectSceneRefs(scene, refs, mode = \"smart\") {\n",
  "  if (!refs.length || mode === \"off\") return [];\n",
  "  if (mode === \"all\") return refs.slice(0, 4);\n",
  "  const vis = sceneActionOnly(scene).toLowerCase();\n",
  "  const picked = [];\n",
  "  for (const ref of refs) {\n",
  "    const item = typeof ref === \"string\" ? { label: \"\", dataUrl: ref } : ref;\n",
  "    if (!item || !item.dataUrl) continue;\n",
  "    const aliases = labelAliases(item.label);\n",
  "    const matched = aliases.some(a => {\n",
  "      if (!a) return false;\n",
  "      if (/^[a-z0-9 ]+$/.test(a)) {\n",
  "        const esc = a.replace(/[.*+?^${}()|[\\]\\\\]/g, \"\\\\$&\");\n",
  "        return new RegExp(\"\\\\b\" + esc + \"\\\\b\", \"i\").test(vis);\n",
  "      }\n",
  "      return vis.includes(a);\n",
  "    });\n",
  "    if (matched) picked.push(item);\n",
  "  }\n",
  "  return picked.slice(0, 4);\n",
  "}\n",
  "\n",
  "function sceneMentionsFamily(scene) {\n",
  "  const hay = (sceneActionOnly(scene) + \" \" + (scene?.narration || \"\")).toLowerCase();\n",
  "  return /\\b(dad|father|mom|mother|sister|family|parents|son|brother)\\b|أب|اب|أم|ام|أخت|اخت|عائلة/.test(hay);\n",
  "}\n",
  "\n",
  "async function generateSceneImage(index, button) {\n",
  "  const scene = sceneRows[index]; const statusId = \"scene-status-\" + index;\n",
  "  try {\n",
  "    button.disabled = true;\n",
  "    const providerVal = ($(\"imageProvider\") && $(\"imageProvider\").value) || \"agnes\";\n",
  "    const refMode = ($(\"refMode\") && $(\"refMode\").value) || \"smart\";\n",
  "    const selectedRefs = selectSceneRefs(scene, refImagesData, refMode);\n",
  "    const usingRefs = selectedRefs.length > 0;\n",
  "    const styleLock = $(\"globalStyleLock\").value.trim();\n",
  "    const familyLock = $(\"familyLock\").value.trim();\n",
  "    const familyOnly = $(\"familyOnlyWhenMentioned\") ? $(\"familyOnlyWhenMentioned\").checked : true;\n",
  "    const includeFamily = familyLock && (!familyOnly || sceneMentionsFamily(scene));\n",
  "    const seedVal = $(\"globalSeed\").value.trim();\n",
  "    const stepsVal = Number($(\"fluxSteps\").value || 6);\n",
  "    const sizeVal = ($(\"imageSize\") && $(\"imageSize\").value) || \"1280x720\";\n",
  "    const [w, h] = sizeVal.split(\"x\").map(Number);\n",
  "    const aspectRatio = (w === h) ? \"1:1\" : (h > w ? \"9:16\" : \"16:9\");\n",
  "    const refMapText = usingRefs\n",
  "      ? selectedRefs.map((r, i) => \"Image \" + (i + 1) + \" = \" + (String(r.label || \"Character \" + (i + 1)).toUpperCase()) + \" ONLY\").join(\". \") + \".\"\n",
  "      : \"\";\n",
  "    const antiCopyGuard = usingRefs\n",
  "      ? \"STRICT REFERENCE MAPPING: \" + refMapText + \" Use each attached reference image ONLY for that specific named character's look. NEVER copy one character's face, hair, or hoodie onto another character or animal. ZERO duplicate clones. DO NOT copy turnaround/lineup pose or blank background. Scene: \"\n",
  "      : \"STRICT COMPOSITION: Render ONLY the exact named characters once each — ZERO duplicate clones, never turn an animal/pet into a human, keep props grounded, zero floating text or stamps. Scene: \";\n",
  "    const scenePrompt = stripNonVisual(usingRefs ? (scene.visual_prompt || \"\") : sceneActionOnly(scene));\n",
  "    const fullPrompt = [antiCopyGuard + scenePrompt, includeFamily ? familyLock : \"\", styleLock].filter(Boolean).join(\" \").slice(0, 3900);\n",
  "    const imgArgs = {\n",
  "      project_id: projectId,\n",
  "      episode_id: episodeId,\n",
  "      scene_id: scene.id || scene.scene_id,\n",
  "      provider: providerVal,\n",
  "      prompt: fullPrompt,\n",
  "      steps: stepsVal,\n",
  "      style_lock: false,\n",
  "      width: w || 1024,\n",
  "      height: h || 1024,\n",
  "      aspect_ratio: aspectRatio\n",
  "    };\n",
  "    if (seedVal !== \"\") imgArgs.seed = Number(seedVal);\n",
  "    if (usingRefs) imgArgs.reference_images = selectedRefs.map(r => typeof r === \"string\" ? r : r.dataUrl);\n",
  "    // Gentle client-side pacing to avoid Agnes 429 rate limits when clicking multiple scenes\n",
  "    const gap = Date.now() - lastImageCallAt;\n",
  "    if (lastImageCallAt > 0 && gap < 22000) {\n",
  "      const waitGap = 22000 - gap;\n",
  "      setStatus(statusId, \"Waiting \" + Math.ceil(waitGap / 1000) + \"s to avoid rate limit…\", \"warn\");\n",
  "      await new Promise(done => setTimeout(done, waitGap));\n",
  "    }\n",
  "    setStatus(statusId, usingRefs ? \"Generating (\" + selectedRefs.length + \" smart ref(s) · Agnes)…\" : \"Generating text-to-image (Agnes)…\");\n",
  "    let result;\n",
  "    const retryDelays = [8000, 15000, 25000];\n",
  "    for (let attempt = 0; ; attempt++) {\n",
  "      try {\n",
  "        lastImageCallAt = Date.now();\n",
  "        result = await tool(\"image_generate\", imgArgs);\n",
  "        break;\n",
  "      } catch (imgErr) {\n",
  "        const isRetryable = /429|rate limit|502|503|504|timeout|timed out/i.test(String(imgErr?.message || imgErr));\n",
  "        if (!isRetryable || attempt >= retryDelays.length) throw imgErr;\n",
  "        const waitMs = retryDelays[attempt];\n",
  "        setStatus(statusId, \"Provider busy (\" + (String(imgErr?.message || \"\").includes(\"429\") ? \"429 rate limit\" : \"temporary error\") + \"). Retrying in \" + Math.round(waitMs / 1000) + \"s (\" + (attempt + 1) + \"/\" + retryDelays.length + \")…\", \"warn\");\n",
  "        await new Promise(done => setTimeout(done, waitMs));\n",
  "      }\n",
  "    }\n",
  "    let imageUrl = result.data_url;\n",
  "    if (!imageUrl && result.asset_id) {\n",
  "      const response = await fetch(\"/media/\" + encodeURIComponent(result.asset_id), { headers: { authorization: \"Bearer \" + token() } });\n",
  "      if (!response.ok) throw new Error(\"Image is stored but could not be loaded from D1 /d1media/.\");\n",
  "      imageUrl = URL.createObjectURL(await response.blob());\n",
  "    }\n",
  "    sceneImages.set(index, imageUrl);\n",
  "    if (result.download_url) sceneMediaUrls.set(index, result.download_url); else if (result.url) sceneMediaUrls.set(index, result.url);\n",
  "    const holder = $(\"scene-image-\" + index); holder.replaceChildren();\n",
  "    const img = document.createElement(\"img\"); img.src = imageUrl; img.alt = \"Generated scene image\"; holder.appendChild(img);\n",
  "    const save = document.createElement(\"button\"); save.className = \"secondary\"; save.textContent = \"Download image\";\n",
  "    save.addEventListener(\"click\", () => { const a = document.createElement(\"a\"); a.href = imageUrl; a.download = \"scene-\" + (index + 1) + \".jpg\"; a.click(); }); holder.appendChild(save);\n",
  "    setStatus(statusId, \"Image created (\" + (result.mode || \"text_to_image\") + \" · \" + (result.model_used || \"agnes\") + \"). \" + (result.storage === \"D1-temp-48h\" ? \"Saved in free D1 storage (48h).\" : (result.persisted ? \"Saved in R2.\" : \"Temporary response only.\")), \"good\");\n",
  "    updateRenderEnabled();\n",
  "  } catch (error) { setStatus(statusId, formatErrorMessage(error, \"Image generation failed\"), \"bad\"); }\n",
  "  finally { button.disabled = false; }\n",
  "}\n",
  "\n",
  "async function submitSceneVideo(index, button) {\n",
  "  const scene = sceneRows[index]; const statusId = \"scene-status-\" + index;\n",
  "  try {\n",
  "    if (!$('chargeAck').checked) throw new Error(\"Tick the billing acknowledgement after checking Agnes account pricing.\");\n",
  "    button.disabled = true; setStatus(statusId, \"Submitting Agnes job…\");\n",
  "    const publicFrameUrl = $(\"publicFrameUrl\").value.trim();\n",
  "    const stableSceneId = scene.id || scene.scene_id;\n",
  "    const retryNum = videoRetryCounts.get(index) || 0;\n",
  "    const key = (projectId + \":\" + episodeId + \":\" + stableSceneId + (retryNum ? \":r\" + retryNum : \"\")).slice(0, 160);\n",
  "    const cleanVideoPrompt = sceneActionOnly(scene) || scene.visual_prompt;\n",
  "    const args = { project_id: projectId, episode_id: episodeId, scene_id: stableSceneId, prompt: cleanVideoPrompt, seconds: Math.min(12, Math.max(4, Math.round(scene.end - scene.start))), aspect_ratio: \"16:9\", idempotency_key: key, confirm_possible_charges: true };\n",
  "    if (scene.narration) args.fallback_narration = String(scene.narration).slice(0, 400);\n",
  "    const fallbackMediaUrl = sceneMediaUrls.get(index);\n",
  "    if (fallbackMediaUrl) args.fallback_image_url = fallbackMediaUrl;\n",
  "    let modeNote = \"\";\n",
  "    if (publicFrameUrl) {\n",
  "      if (!publicFrameUrl.startsWith(\"https://\")) throw new Error(\"The Agnes keyframe URL must start with https:// and be publicly reachable.\");\n",
  "      args.mode = \"keyframe\"; args.first_frame = publicFrameUrl;\n",
  "    } else {\n",
  "      args.mode = \"text\";\n",
  "      if (sceneImages.has(index)) modeNote = \"Your generated image is local to this browser, not a public URL. This job uses text-to-video. Add a public HTTPS image URL above to use keyframe mode.\\n\";\n",
  "    }\n",
  "    const result = await tool(\"video_submit\", args); videoJobs.set(index, result.job_id);\n",
  "    const isFailed = String(result.status || \"\").toLowerCase() === \"failed\";\n",
  "    if (!isFailed) savePendingJob({ jobId: result.job_id, sceneIndex: index, sceneId: stableSceneId });\n",
  "    else { removePendingJob(result.job_id); videoRetryCounts.set(index, retryNum + 1); }\n",
  "    const errLine = result.error ? \"\\nReason: \" + formatErrorMessage(result.error, \"Unknown Agnes error\") : \"\";\n",
  "    if (result.fallback && result.provider === \"github_actions_ffmpeg\") {\n",
  "      setStatus(statusId, \"Agnes free queue was full (503) — automatically dispatched free HD GitHub Actions FFmpeg render!\\nOpen Actions: \" + (result.actions_url || \"\"), \"good\");\n",
  "      if (result.actions_url) { const lnk = document.createElement(\"a\"); lnk.href = result.actions_url; lnk.target = \"_blank\"; lnk.rel = \"noopener\"; lnk.textContent = \"Open GitHub Actions render\"; $(\"scene-video-\" + index).replaceChildren(lnk); }\n",
  "      return;\n",
  "    }\n",
  "    setStatus(statusId, modeNote + \"Agnes job: \" + result.job_id + \"\\nStatus: \" + result.status + errLine + (isFailed ? \"\\nTap Submit video job again to retry.\" : \"\"), isFailed ? \"bad\" : (result.reused ? \"warn\" : \"good\"));\n",
  "    button.textContent = isFailed ? \"Retry video job\" : \"Submit video job\";\n",
  "    if (!isFailed) {\n",
  "      const poll = document.createElement(\"button\"); poll.className = \"secondary\"; poll.textContent = \"Check video status\"; poll.addEventListener(\"click\", () => pollSceneVideo(index, poll));\n",
  "      $(\"scene-video-\" + index).replaceChildren(poll);\n",
  "    }\n",
  "  } catch (error) { setStatus(statusId, error.message, \"bad\"); }\n",
  "  finally { button.disabled = false; }\n",
  "}\n",
  "\n",
  "async function pollSceneVideo(index, button) {\n",
  "  const jobId = videoJobs.get(index);\n",
  "  try {\n",
  "    button.disabled = true; const result = await tool(\"video_status\", { job_id: jobId });\n",
  "    const st = String(result.status || \"\").toLowerCase();\n",
  "    const isDone = JOB_SUCCESS_STATUSES.has(st);\n",
  "    const isFail = JOB_FAILURE_STATUSES.has(st);\n",
  "    if (isDone || isFail) removePendingJob(jobId);\n",
  "    setStatus(\"scene-status-\" + index, \"Video status: \" + result.status + (result.url ? \"\\n\" + result.url : \"\"), isDone ? \"good\" : (isFail ? \"bad\" : \"warn\"));\n",
  "    if (result.url) {\n",
  "      const holder = $(\"scene-video-\" + index); holder.replaceChildren();\n",
  "      const link = document.createElement(\"a\"); link.href = result.url; link.target = \"_blank\"; link.rel = \"noopener noreferrer\"; link.textContent = \"Open / download Agnes video clip\"; holder.appendChild(link);\n",
  "    }\n",
  "  } catch (error) { setStatus(\"scene-status-\" + index, formatErrorMessage(error, \"Status check failed\"), \"bad\"); }\n",
  "  finally { button.disabled = false; }\n",
  "}\n",
  "\n",
  "$(\"makeVoice\").addEventListener(\"click\", async () => {\n",
  "  try {\n",
  "    const sourceText = $(\"narrationText\").value.trim() || $(\"script\").value.trim();\n",
  "    if (!episodeId || !sourceText) throw new Error(\"Generate a script or enter narration text first.\");\n",
  "    $(\"makeVoice\").disabled = true; setStatus(\"voiceStatus\", \"Generating speech and word-level timestamps…\");\n",
  "    const text = sourceText.slice(0, 5000);\n",
  "    const language = $(\"language\").value === \"English\" ? \"en\" : \"ar\";\n",
  "    const args = { project_id: projectId, episode_id: episodeId, text, format: \"opus\", language, word_timestamps: true };\n",
  "    if ($(\"voiceRef\").value.trim()) args.reference_id = $(\"voiceRef\").value.trim();\n",
  "    voiceBlob = null;\n",
  "    const result = await narrateChunked(args);\n",
  "    if (result.base64) {\n",
  "      const binary = atob(result.base64); const bytes = new Uint8Array(binary.length); for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);\n",
  "      voiceBlob = new Blob([bytes], { type: result.mime_type || \"audio/ogg; codecs=opus\" });\n",
  "      if (voiceObjectUrl) URL.revokeObjectURL(voiceObjectUrl);\n",
  "      voiceObjectUrl = URL.createObjectURL(voiceBlob); $(\"voicePreview\").src = voiceObjectUrl; $(\"voicePreview\").classList.remove(\"hidden\");\n",
  "    } else if (result.asset_id) {\n",
  "      const response = await fetch(\"/media/\" + encodeURIComponent(result.asset_id), { headers: { authorization: \"Bearer \" + token() } });\n",
  "      if (!response.ok) throw new Error(\"Speech was saved in D1 /d1media/, but the browser could not retrieve the audio asset (HTTP \" + response.status + \" ). Check the D1 binding and token.\");\n",
  "      voiceBlob = await response.blob();\n",
  "      if (voiceObjectUrl) URL.revokeObjectURL(voiceObjectUrl);\n",
  "      voiceObjectUrl = URL.createObjectURL(voiceBlob); $(\"voicePreview\").src = voiceObjectUrl; $(\"voicePreview\").classList.remove(\"hidden\");\n",
  "    }\n",
  "    if (!voiceBlob || !voiceBlob.size) throw new Error(\"The speech provider returned no playable audio file.\");\n",
  "    voiceSegments = Array.isArray(result.segments) ? result.segments : [];\n",
  "    subtitleText = result.subtitle_text || \"\";\n",
  "    if (subtitleText) {\n",
  "      $(\"downloadSrt\").disabled = false;\n",
  "      setStatus(\"subsStatus\", result.subtitle_error ? \"Word timings received; SRT storage failed: \" + result.subtitle_error + \". Press Create subtitles to retry.\" : \"Word-by-word SRT generated automatically from Fish Audio’s timestamps. \" + voiceSegments.length + \" timed words.\", result.subtitle_error ? \"warn\" : \"good\");\n",
  "    } else {\n",
  "      $(\"downloadSrt\").disabled = true;\n",
  "      setStatus(\"subsStatus\", voiceSegments.length ? (result.subtitle_error ? \"Word timings received, but subtitle storage failed: \" + result.subtitle_error + \". Press Create subtitles to retry.\" : \"Word timings received, but the automatic SRT was not saved. Press Create subtitles.\") : \"Fish Audio returned audio but no word alignment. Use scene-timed subtitles as a fallback.\", \"warn\");\n",
  "    }\n",
  "    setStatus(\"voiceStatus\", \"Speech generated. Model: s3-pro-free (WAV). Word timings: \" + voiceSegments.length + \". The WAV narration is preserved; word timings are separate alignment data.\", \"good\");\n",
  "    const save = document.createElement(\"button\"); save.className = \"secondary\"; save.textContent = \"Download narration WAV\"; save.onclick = () => downloadBlob(voiceBlob, \"narration.wav\"); $(\"voiceStatus\").appendChild(save);\n",
  "  } catch (error) { setStatus(\"voiceStatus\", formatErrorMessage(error, \"Narration failed\"), \"bad\"); }\n",
  "  finally { $(\"makeVoice\").disabled = false; }\n",
  "});\n",
  "\n",
  "$(\"voicePreview\").addEventListener(\"timeupdate\", () => {\n",
  "  const currentTime = $(\"voicePreview\").currentTime;\n",
  "  const active = voiceSegments.find(segment => currentTime >= segment.start && currentTime < segment.end);\n",
  "  $(\"wordPreview\").textContent = active ? active.text : \"Waiting for next spoken word…\";\n",
  "});\n",
  "\n",
  "$(\"makeSubs\").addEventListener(\"click\", async () => {\n",
  "  try {\n",
  "    if (!episodeId || !sceneRows.length) throw new Error(\"Plan the scenes first.\");\n",
  "    $(\"makeSubs\").disabled = true; setStatus(\"subsStatus\", \"Creating synchronized subtitle file…\");\n",
  "    const lines = voiceSegments.length\n",
  "      ? voiceSegments\n",
  "      : sceneRows.map(scene => ({ start: scene.start, end: scene.end, text: scene.narration }));\n",
  "    const result = await tool(\"subtitle_generate\", { project_id: projectId, episode_id: episodeId, language: $(\"language\").value === \"English\" ? \"en\" : \"ar\", lines });\n",
  "    subtitleText = result.subtitle_text; $(\"downloadSrt\").disabled = false;\n",
  "    setStatus(\"subsStatus\", (voiceSegments.length ? \"Word-by-word\" : \"Scene-timed fallback\") + \" SRT saved. \" + result.cues + \" cues. \" + result.subtitle_id, \"good\");\n",
  "  } catch (error) { setStatus(\"subsStatus\", error.message, \"bad\"); }\n",
  "  finally { $(\"makeSubs\").disabled = false; }\n",
  "});\n",
  "$(\"downloadSrt\").addEventListener(\"click\", () => { if (subtitleText) downloadBlob(new Blob([\"\\uFEFF\" + subtitleText], { type: \"application/x-subrip;charset=utf-8\" }), \"subtitles.srt\"); });\n",
  "\n",
  "async function loadDefaultMusic(quiet = false) {\n",
  "  try {\n",
  "    const response = await fetch(\"/api/music/default\", { headers: { authorization: \"Bearer \" + token() } });\n",
  "    if (response.status === 404) {\n",
  "      if (!quiet) setStatus(\"musicStatus\", \"No saved default music exists in D1 yet. Select the original MP3 and press Save as default music.\", \"warn\");\n",
  "      return false;\n",
  "    }\n",
  "    if (!response.ok) throw new Error((await response.text()).slice(0, 300) || \"Could not load saved music.\");\n",
  "    defaultMusicBlob = await response.blob();\n",
  "    setStatus(\"musicStatus\", \"Saved default music loaded from D1 /d1media/ (\" + (defaultMusicBlob.size / 1024 / 1024).toFixed(1) + \" MiB). It will be used when no local music file is selected.\", \"good\");\n",
  "    return true;\n",
  "  } catch (error) {\n",
  "    if (!quiet) setStatus(\"musicStatus\", error.message, \"bad\");\n",
  "    return false;\n",
  "  }\n",
  "}\n",
  "\n",
  "$(\"loadDefaultMusic\").addEventListener(\"click\", async () => { await loadDefaultMusic(false); });\n",
  "$(\"saveDefaultMusic\").addEventListener(\"click\", async () => {\n",
  "  try {\n",
  "    const file = $(\"music\").files[0];\n",
  "    if (!file) throw new Error(\"Select your original music MP3 first.\");\n",
  "    if (file.size > 25 * 1024 * 1024) throw new Error(\"Music file exceeds the 25 MiB D1 upload limit.\");\n",
  "    if (!file.type.startsWith(\"audio/\")) throw new Error(\"Choose an audio file.\");\n",
  "    $(\"saveDefaultMusic\").disabled = true; setStatus(\"musicStatus\", \"Uploading the unchanged original music file to D1…\");\n",
  "    const response = await fetch(\"/api/music/default\", {\n",
  "      method: \"PUT\",\n",
  "      headers: { authorization: \"Bearer \" + token(), \"content-type\": file.type || \"audio/mpeg\" },\n",
  "      body: file\n",
  "    });\n",
  "    const result = await response.json().catch(() => ({}));\n",
  "    if (!response.ok || !result.ok) throw new Error(result.error || \"Music upload failed (\" + response.status + \").\");\n",
  "    defaultMusicBlob = file;\n",
  "    setStatus(\"musicStatus\", \"Default music saved in D1. Size: \" + (file.size / 1024 / 1024).toFixed(1) + \" MiB. The file was stored without changing its audio content.\", \"good\");\n",
  "  } catch (error) { setStatus(\"musicStatus\", error.message, \"bad\"); }\n",
  "  finally { $(\"saveDefaultMusic\").disabled = false; }\n",
  "});\n",
  "\n",
  "function updateRenderEnabled() {\n",
  "  const hasVideo = $(\"clips\").files.length > 0;\n",
  "  const hasImage = sceneImages.size > 0;\n",
  "  $(\"renderMp4\").disabled = !(hasVideo || hasImage);\n",
  "}\n",
  "$(\"clips\").addEventListener(\"change\", () => {\n",
  "  const count = $(\"clips\").files.length;\n",
  "  updateRenderEnabled();\n",
  "  setStatus(\"renderStatus\", count ? count + \" video clip(s) selected. These replace the first scenes in order; generated still images fill any remaining scenes.\" : (sceneImages.size ? \"No video clips selected. Generated scene images will be used as still-image segments.\" : \"Generate scene images or choose video files first.\"));\n",
  "});\n",
  "\n",
  "async function loadFFmpeg() {\n",
  "  if (ffmpegInstance) return ffmpegInstance;\n",
  "  setStatus(\"renderStatus\", \"Loading FFmpeg WebAssembly…\");\n",
  "  const { FFmpeg } = await import(\"/assets/ffmpeg/index.js\");\n",
  "  const ffmpeg = new FFmpeg();\n",
  "  ffmpeg.on(\"log\", ({ message }) => { if (message) $(\"renderStatus\").textContent = message.slice(-500); });\n",
  "  ffmpeg.on(\"progress\", ({ progress }) => { $(\"renderProgress\").value = Math.max(0, Math.min(100, Math.round(progress * 100))); });\n",
  "  await ffmpeg.load({ classWorkerURL: \"/assets/ffmpeg/worker.js\", coreURL: \"/assets/ffmpeg/core.js\", wasmURL: \"/assets/ffmpeg/core.wasm\" });\n",
  "  ffmpegInstance = ffmpeg; return ffmpeg;\n",
  "}\n",
  "\n",
  "$(\"renderMp4\").addEventListener(\"click\", async () => {\n",
  "  const videoFiles = [...$(\"clips\").files];\n",
  "  const imageCount = sceneImages.size;\n",
  "  if (!videoFiles.length && !imageCount) return;\n",
  "  const totalVideoBytes = videoFiles.reduce((sum, file) => sum + file.size, 0);\n",
  "  if (videoFiles.length > 30 || videoFiles.some(file => file.size > 50 * 1024 * 1024) || totalVideoBytes > 150 * 1024 * 1024) { setStatus(\"renderStatus\", \"Selected video clips exceed the phone-safe limits (50 MiB per clip, 150 MiB total, maximum 30 clips). Use shorter/lower-resolution clips.\", \"bad\"); return; }\n",
  "  if ($(\"music\").files[0] && $(\"music\").files[0].size > 25 * 1024 * 1024) { setStatus(\"renderStatus\", \"Background music exceeds the phone-safe limit of 25 MiB. Select a smaller audio file.\", \"bad\"); return; }\n",
  "  if (sceneRows.length && videoFiles.length > sceneRows.length) { setStatus(\"renderStatus\", \"There are more video clips than planned scenes. Remove extra clips or reduce the scene count.\", \"bad\"); return; }\n",
  "  $(\"renderMp4\").disabled = true; $(\"renderProgress\").value = 0;\n",
  "  try {\n",
  "    const ffmpeg = await loadFFmpeg();\n",
  "    const fetchFile = async (file) => new Uint8Array(await file.arrayBuffer());\n",
  "    const concatLines = [];\n",
  "    const height = Number($(\"outputResolution\").value);\n",
  "    const width = height === 480 ? 854 : 1280;\n",
  "    const sceneCount = sceneRows.length || Math.max(videoFiles.length, imageCount);\n",
  "    if (!sceneCount) throw new Error(\"No scenes or media found.\");\n",
  "    for (let i = 0; i < sceneCount; i++) {\n",
  "      setStatus(\"renderStatus\", \"Preparing scene \" + (i + 1) + \" / \" + sceneCount + \"…\");\n",
  "      const normalized = \"scene_\" + i + \".mp4\";\n",
  "      const videoFile = videoFiles[i] || null;\n",
  "      const imageUrl = sceneImages.get(i) || null;\n",
  "      if (videoFile) {\n",
  "        const inputName = \"source_\" + i + \".bin\";\n",
  "        await ffmpeg.writeFile(inputName, await fetchFile(videoFile));\n",
  "        const videoDuration = sceneRows[i] ? Math.max(1, Number(sceneRows[i].end) - Number(sceneRows[i].start)) : null;\n",
  "        const videoArgs = [\"-i\", inputName, \"-an\", \"-vf\", \"scale=\" + width + \":\" + height + \":force_original_aspect_ratio=decrease,pad=\" + width + \":\" + height + \":(ow-iw)/2:(oh-ih)/2:black,fps=30,format=yuv420p\"];\n",
  "        if (videoDuration) videoArgs.push(\"-t\", String(videoDuration));\n",
  "        videoArgs.push(\"-c:v\", \"libx264\", \"-preset\", \"ultrafast\", \"-crf\", \"29\", \"-threads\", \"1\", \"-movflags\", \"+faststart\", normalized);\n",
  "        await ffmpeg.exec(videoArgs);\n",
  "        await ffmpeg.deleteFile(inputName);\n",
  "      } else if (imageUrl) {\n",
  "        const imageBlob = await (await fetch(imageUrl)).blob();\n",
  "        const inputName = \"still_\" + i + \".jpg\";\n",
  "        const duration = sceneRows[i] ? Math.max(1, Number(sceneRows[i].end) - Number(sceneRows[i].start)) : 5;\n",
  "        await ffmpeg.writeFile(inputName, await fetchFile(imageBlob));\n",
  "        await ffmpeg.exec([\"-loop\", \"1\", \"-framerate\", \"30\", \"-t\", String(duration), \"-i\", inputName, \"-vf\", \"scale=\" + width + \":\" + height + \":force_original_aspect_ratio=decrease,pad=\" + width + \":\" + height + \":(ow-iw)/2:(oh-ih)/2:black,fps=30,format=yuv420p\", \"-t\", String(duration), \"-c:v\", \"libx264\", \"-preset\", \"ultrafast\", \"-crf\", \"29\", \"-threads\", \"1\", \"-pix_fmt\", \"yuv420p\", \"-movflags\", \"+faststart\", normalized]);\n",
  "        await ffmpeg.deleteFile(inputName);\n",
  "      } else {\n",
  "        throw new Error(\"Scene \" + (i + 1) + \" has neither an uploaded video clip nor a generated image. Add a clip or generate that scene image.\");\n",
  "      }\n",
  "      concatLines.push(\"file '\" + normalized + \"'\");\n",
  "    }\n",
  "    await ffmpeg.writeFile(\"concat.txt\", new TextEncoder().encode(concatLines.join(\"\\n\")));\n",
  "    setStatus(\"renderStatus\", \"Joining normalized scene clips…\");\n",
  "    await ffmpeg.exec([\"-f\", \"concat\", \"-safe\", \"0\", \"-i\", \"concat.txt\", \"-c\", \"copy\", \"-movflags\", \"+faststart\", \"joined.mp4\"]);\n",
  "    // Release the many intermediate scene files before audio muxing; this matters on Android.\n",
  "    for (let i = 0; i < sceneCount; i++) { try { await ffmpeg.deleteFile(\"scene_\" + i + \".mp4\"); } catch { /* already removed */ } }\n",
  "    try { await ffmpeg.deleteFile(\"concat.txt\"); } catch { /* ignore cleanup failure */ }\n",
  "\n",
  "    const voiceName = \"voice.wav\";\n",
  "    const localMusicFile = $(\"music\").files[0] || null;\n",
  "    const musicBlob = localMusicFile || defaultMusicBlob;\n",
  "    const hasVoice = Boolean(voiceBlob);\n",
  "    const hasMusic = Boolean(musicBlob);\n",
  "    if (hasVoice) await ffmpeg.writeFile(voiceName, new Uint8Array(await voiceBlob.arrayBuffer()));\n",
  "    if (hasMusic) await ffmpeg.writeFile(\"music.input\", new Uint8Array(await musicBlob.arrayBuffer()));\n",
  "    const embedSubtitles = Boolean(subtitleText && $(\"includeSubtitles\").checked);\n",
  "    if (embedSubtitles) await ffmpeg.writeFile(\"captions.srt\", new TextEncoder().encode(subtitleText));\n",
  "    const targetDuration = sceneRows.length ? Math.max(...sceneRows.map(scene => Number(scene.end) || 0)) : 120;\n",
  "    const fadeDuration = Math.min(3, Math.max(0.5, targetDuration / 8));\n",
  "    const fadeStart = Math.max(0, targetDuration - fadeDuration);\n",
  "    const musicVolume = Math.max(0.05, Math.min(0.35, Number($(\"musicVolume\").value || 18) / 100));\n",
  "\n",
  "    function buildFinalArgs(withSubtitles, useDucking) {\n",
  "      const args = [\"-i\", \"joined.mp4\"];\n",
  "      if (hasVoice) args.push(\"-i\", voiceName);\n",
  "      if (hasMusic) args.push(\"-stream_loop\", \"-1\", \"-i\", \"music.input\");\n",
  "      if (withSubtitles) args.push(\"-i\", \"captions.srt\");\n",
  "      const filters = [];\n",
  "      if (hasVoice && hasMusic) {\n",
  "        filters.push(\"[1:a]aresample=44100,apad,atrim=duration=\" + targetDuration + \"[voice]\");\n",
  "        filters.push(\"[2:a]aresample=44100,volume=\" + musicVolume + \",afade=t=in:st=0:d=1,afade=t=out:st=\" + fadeStart + \":d=\" + fadeDuration + \",atrim=duration=\" + targetDuration + \"[music]\");\n",
  "        if (useDucking) {\n",
  "          filters.push(\"[music][voice]sidechaincompress=threshold=0.035:ratio=8:attack=20:release=450[ducked]\");\n",
  "          filters.push(\"[voice][ducked]amix=inputs=2:duration=first:dropout_transition=2[aout]\");\n",
  "        } else {\n",
  "          filters.push(\"[voice][music]amix=inputs=2:duration=first:dropout_transition=2[aout]\");\n",
  "        }\n",
  "      } else if (hasVoice) {\n",
  "        filters.push(\"[1:a]aresample=44100,apad,atrim=duration=\" + targetDuration + \"[aout]\");\n",
  "      } else if (hasMusic) {\n",
  "        filters.push(\"[1:a]aresample=44100,volume=\" + musicVolume + \",afade=t=in:st=0:d=1,afade=t=out:st=\" + fadeStart + \":d=\" + fadeDuration + \",atrim=duration=\" + targetDuration + \"[aout]\");\n",
  "      }\n",
  "      if (filters.length) args.push(\"-filter_complex\", filters.join(\";\"), \"-map\", \"0:v:0\", \"-map\", \"[aout]\", \"-c:a\", \"aac\", \"-b:a\", \"160k\");\n",
  "      else args.push(\"-map\", \"0:v:0\", \"-an\");\n",
  "      if (withSubtitles) {\n",
  "        const subtitleInputIndex = 1 + (hasVoice ? 1 : 0) + (hasMusic ? 1 : 0);\n",
  "        args.push(\"-map\", subtitleInputIndex + \":s:0\", \"-c:s\", \"mov_text\");\n",
  "      }\n",
  "      args.push(\"-c:v\", \"copy\", \"-shortest\", \"-movflags\", \"+faststart\", \"final.mp4\");\n",
  "      return args;\n",
  "    }\n",
  "\n",
  "    const attempts = embedSubtitles\n",
  "      ? [\n",
  "          { subtitles: true, ducking: true },\n",
  "          { subtitles: true, ducking: false },\n",
  "          { subtitles: false, ducking: true },\n",
  "          { subtitles: false, ducking: false }\n",
  "        ]\n",
  "      : [\n",
  "          { subtitles: false, ducking: true },\n",
  "          { subtitles: false, ducking: false }\n",
  "        ];\n",
  "    let rendered = false;\n",
  "    let lastRenderError = null;\n",
  "    for (let i = 0; i < attempts.length; i++) {\n",
  "      const attempt = attempts[i];\n",
  "      try {\n",
  "        try { await ffmpeg.deleteFile(\"final.mp4\"); } catch { /* first attempt has no output yet */ }\n",
  "        if (i > 0) setStatus(\"renderStatus\", \"Retrying MP4 export with reduced optional audio/subtitle features…\", \"warn\");\n",
  "        await ffmpeg.exec(buildFinalArgs(attempt.subtitles, attempt.ducking));\n",
  "        rendered = true;\n",
  "        break;\n",
  "      } catch (error) {\n",
  "        lastRenderError = error;\n",
  "        if (i === attempts.length - 1) throw error;\n",
  "      }\n",
  "    }\n",
  "    if (!rendered) throw lastRenderError || new Error(\"FFmpeg could not create the final MP4.\");\n",
  "    setStatus(\"renderStatus\", hasVoice && hasMusic ? \"Mixing voice with ducked background music and packaging the MP4…\" : \"Packaging the MP4…\");\n",
  "    const output = await ffmpeg.readFile(\"final.mp4\");\n",
  "    const blob = new Blob([output], { type: \"video/mp4\" });\n",
  "    for (const name of [\"joined.mp4\", \"voice.wav\", \"music.input\", \"captions.srt\", \"final.mp4\"]) { try { await ffmpeg.deleteFile(name); } catch { /* optional cleanup */ } }\n",
  "    if (outputUrl) URL.revokeObjectURL(outputUrl);\n",
  "    outputUrl = URL.createObjectURL(blob); $(\"outputPreview\").src = outputUrl; $(\"outputPreview\").classList.remove(\"hidden\");\n",
  "    $(\"downloadMp4\").href = outputUrl; $(\"downloadMp4\").classList.remove(\"hidden\");\n",
  "    $(\"renderProgress\").value = 100;\n",
  "    setStatus(\"renderStatus\", \"MP4 created successfully in the browser. Size: \" + (blob.size / 1024 / 1024).toFixed(1) + \" MiB. Download it now; this file is not saved permanently in D1 or the Worker.\", \"good\");\n",
  "  } catch (error) {\n",
  "    if (ffmpegInstance) {\n",
  "      for (const name of [\"joined.mp4\", \"concat.txt\", \"voice.wav\", \"music.input\", \"captions.srt\", \"final.mp4\"]) { try { await ffmpegInstance.deleteFile(name); } catch { /* ignore cleanup errors */ } }\n",
  "      for (let i = 0; i < 30; i++) { try { await ffmpegInstance.deleteFile(\"scene_\" + i + \".mp4\"); } catch { /* ignore cleanup errors */ } try { await ffmpegInstance.deleteFile(\"source_\" + i + \".bin\"); } catch { /* ignore cleanup errors */ } try { await ffmpegInstance.deleteFile(\"still_\" + i + \".jpg\"); } catch { /* ignore cleanup errors */ } }\n",
  "    }\n",
  "    setStatus(\"renderStatus\", \"Rendering failed: \" + error.message + \"\\nTry 480p, fewer clips, smaller source videos, and keep this page open. The browser may have run out of memory or the FFmpeg core may not contain a required codec.\", \"bad\");\n",
  "  } finally { $(\"renderMp4\").disabled = false; }\n",
  "});\n",
  "\n",
  "async function compressRefImage(file, maxSide = 768) {\n",
  "  const dataUrl = await new Promise((resolve, reject) => {\n",
  "    const reader = new FileReader();\n",
  "    reader.onload = () => resolve(String(reader.result || \"\"));\n",
  "    reader.onerror = () => reject(new Error(\"Could not read image file.\"));\n",
  "    reader.readAsDataURL(file);\n",
  "  });\n",
  "  const img = await new Promise((resolve, reject) => {\n",
  "    const el = new Image();\n",
  "    el.onload = () => resolve(el);\n",
  "    el.onerror = () => reject(new Error(\"Invalid image file: \" + file.name));\n",
  "    el.src = dataUrl;\n",
  "  });\n",
  "  const scale = Math.min(1, maxSide / Math.max(img.width, img.height));\n",
  "  const tw = Math.max(64, Math.round(img.width * scale));\n",
  "  const th = Math.max(64, Math.round(img.height * scale));\n",
  "  const canvas = document.createElement(\"canvas\");\n",
  "  canvas.width = tw; canvas.height = th;\n",
  "  const ctx = canvas.getContext(\"2d\");\n",
  "  ctx.drawImage(img, 0, 0, tw, th);\n",
  "  return canvas.toDataURL(\"image/jpeg\", 0.85);\n",
  "}\n",
  "\n",
  "function deriveCharLabel(filename, idx) {\n",
  "  const stem = String(filename || \"\").replace(/\\.[^.]+$/, \"\").replace(/[_-]+/g, \" \").trim();\n",
  "  return stem || (\"char \" + (idx + 1));\n",
  "}\n",
  "function renderRefGallery() {\n",
  "  const box = $(\"refGallery\");\n",
  "  if (!box) return;\n",
  "  box.replaceChildren();\n",
  "  refImagesData.forEach((item, idx) => {\n",
  "    const row = document.createElement(\"div\");\n",
  "    row.style.cssText = \"display:flex;gap:6px;align-items:center;\";\n",
  "    const thumb = document.createElement(\"img\");\n",
  "    thumb.src = item.dataUrl;\n",
  "    thumb.style.cssText = \"width:36px;height:36px;object-fit:cover;border-radius:6px;border:1px solid #334155;\";\n",
  "    const inp = document.createElement(\"input\");\n",
  "    inp.type = \"text\";\n",
  "    inp.value = item.label;\n",
  "    inp.placeholder = \"Character name tag (e.g. biscuit, rex, alex)\";\n",
  "    inp.style.cssText = \"flex:1;min-width:0;padding:4px 8px;\";\n",
  "    inp.addEventListener(\"input\", () => { refImagesData[idx].label = inp.value.trim(); });\n",
  "    const rm = document.createElement(\"button\");\n",
  "    rm.type = \"button\";\n",
  "    rm.className = \"secondary\";\n",
  "    rm.textContent = \"×\";\n",
  "    rm.style.cssText = \"width:auto;padding:4px 10px;\";\n",
  "    rm.addEventListener(\"click\", () => {\n",
  "      refImagesData.splice(idx, 1);\n",
  "      renderRefGallery();\n",
  "      setStatus(\"refStatus\", refImagesData.length ? \"Ready: \" + refImagesData.length + \"/12 character ref(s) saved (smart mode picks up to 4 matching per scene).\" : \"No reference images loaded (uses fast text-to-image).\", refImagesData.length ? \"good\" : \"\");\n",
  "    });\n",
  "    row.appendChild(thumb); row.appendChild(inp); row.appendChild(rm);\n",
  "    box.appendChild(row);\n",
  "  });\n",
  "}\n",
  "if ($(\"refImages\")) {\n",
  "  $(\"refImages\").addEventListener(\"change\", async (ev) => {\n",
  "    try {\n",
  "      const files = Array.from(ev.target.files || []).slice(0, Math.max(0, 12 - refImagesData.length));\n",
  "      if (!files.length) return;\n",
  "      setStatus(\"refStatus\", \"Preparing \" + files.length + \" reference image(s)…\");\n",
  "      for (let i = 0; i < files.length; i++) {\n",
  "        const f = files[i];\n",
  "        const dataUrl = await compressRefImage(f, 768);\n",
  "        refImagesData.push({ label: deriveCharLabel(f.name, refImagesData.length), dataUrl });\n",
  "      }\n",
  "      refImagesData = refImagesData.slice(0, 12);\n",
  "      ev.target.value = \"\";\n",
  "      renderRefGallery();\n",
  "      setStatus(\"refStatus\", \"Ready: \" + refImagesData.length + \"/12 character ref(s) saved. Edit name tags above if needed — Smart mode picks up to 4 matching per scene.\", \"good\");\n",
  "    } catch (err) {\n",
  "      setStatus(\"refStatus\", err.message, \"bad\");\n",
  "    }\n",
  "  });\n",
  "}\n",
  "if ($(\"clearRefImages\")) {\n",
  "  $(\"clearRefImages\").addEventListener(\"click\", () => {\n",
  "    refImagesData = [];\n",
  "    if ($(\"refImages\")) $(\"refImages\").value = \"\";\n",
  "    renderRefGallery();\n",
  "    setStatus(\"refStatus\", \"No reference images loaded (uses fast text-to-image).\");\n",
  "  });\n",
  "}\n",
  "\n",
  "</script>\n",
  "</body>\n",
  "</html>\n"
].join("");/* -------------------- REST API / MAIN WORKER -------------------- */

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const cors = corsHeaders(request, env);
    if (request.method === "OPTIONS") {
      if (!allowedOrigin(request, env)) return new Response(null, { status: 403 });
      return new Response(null, { status: 204, headers: cors });
    }
    if (!allowedOrigin(request, env)) return json({ error: "Origin not allowed." }, 403);

    if (url.pathname === "/" || url.pathname === "/studio") {
      if (request.method !== "GET") return json({ error: "Method not allowed." }, 405, { allow: "GET" });
      return new Response(STUDIO_HTML, { headers: {
        "content-type": "text/html; charset=utf-8",
        "cache-control": "no-store",
        "content-security-policy": "default-src 'self' https://cdn.jsdelivr.net blob: data:; script-src 'self' 'unsafe-inline' 'wasm-unsafe-eval' blob:; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob: https:; media-src 'self' data: blob: https:; connect-src 'self' blob: data:; worker-src 'self' blob:; object-src 'none'; base-uri 'self'; frame-ancestors 'none'",
        "x-content-type-options": "nosniff",
        "referrer-policy": "no-referrer"
      } });
    }

    if (url.pathname === "/health") {
      if (request.method !== "GET") return json({ error: "Method not allowed." }, 405, { allow: "GET", ...cors });
      return json(await health(env), 200, cors);
    }

    if (url.pathname.startsWith("/assets/ffmpeg/")) {
      const assetName = url.pathname.slice("/assets/ffmpeg/".length);
      if (assetName.includes("/") || assetName.includes("..")) return json({ error: "Invalid asset path." }, 400, cors);
      try { return await serveFFmpegAsset(request, assetName); }
      catch (error) { return json({ error: String(error.message || "FFmpeg asset proxy failed.").slice(0, 300) }, 502, cors); }
    }

    if (url.pathname.startsWith("/media/")) {
      if (!authorized(request, env)) return json({ error: "Unauthorized" }, 401, cors);
      try { return await handleMedia(request, env, decodeURIComponent(url.pathname.slice("/media/".length))); }
      catch (error) { return json({ error: String(error.message || "Media request failed.") }, 400, cors); }
    }

    if (url.pathname.startsWith("/d1media/")) {
      try { return await handleD1Media(env, decodeURIComponent(url.pathname.slice("/d1media/".length))); }
      catch (error) { return json({ error: String(error.message || "D1 media request failed.") }, 400, cors); }
    }

    if (url.pathname === "/api/music/default") {
      if (!authorized(request, env)) return json({ error: "Unauthorized" }, 401, cors);
      try { return await handleDefaultMusic(request, env); }
      catch (error) { return json({ error: String(error.message || "Default music request failed.").slice(0, 1000) }, 400, cors); }
    }

    const keyPath = String(env.MCP_PATH_KEY || "").length >= 32 && url.pathname === `/mcp/${env.MCP_PATH_KEY}`;
    if (url.pathname === "/mcp" || keyPath) {
      if (!keyPath && !authorized(request, env)) return json({ error: "Unauthorized" }, 401, cors);
      try { return await handleMcp(request, env); }
      catch (error) { return json(rpcError(null, -32600, String(error.message || "Invalid request.").slice(0, 500)), 400, cors); }
    }

    if (url.pathname === "/api/tool") {
      if (!authorized(request, env)) return json({ error: "Unauthorized" }, 401, cors);
      if (request.method !== "POST") return json({ error: "Method not allowed." }, 405, { allow: "POST", ...cors });
      try {
        if (!(request.headers.get("content-type") || "").toLowerCase().includes("application/json")) throw new Error("Content-Type must be application/json.");
        const body = await readJson(request);
        if (typeof body.name !== "string") throw new Error("name is required.");
        const result = await runTool(body.name, body.arguments || {}, env, new URL(request.url).origin);
        return json({ ok: true, result }, 200, cors);
      } catch (error) { return json({ ok: false, error: String(error.message || "Tool execution failed.").slice(0, 1000) }, 400, cors); }
    }

    return json({ error: "Not found", version: VERSION }, 404, cors);
  }
};

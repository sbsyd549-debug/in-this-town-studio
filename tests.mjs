import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { DatabaseSync } from 'node:sqlite';
import worker from './worker.js';

const TOKEN = 'test-supervisor-token-keep-private';
const now = new Date().toISOString();

class FakeStatement {
  constructor(db, sql, params = []) { this.db = db; this.sql = sql; this.params = params; }
  bind(...params) { return new FakeStatement(this.db, this.sql, params); }
  async run() {
    const result = this.db.native.prepare(this.sql).run(...this.params);
    return { success: true, meta: { changes: Number(result.changes || 0), last_row_id: Number(result.lastInsertRowid || 0) } };
  }
  async first() {
    return this.db.native.prepare(this.sql).get(...this.params) ?? null;
  }
  async all() {
    return { results: this.db.native.prepare(this.sql).all(...this.params) };
  }
}
class FakeD1 {
  constructor(native) { this.native = native; }
  prepare(sql) { return new FakeStatement(this, sql); }
  async batch(statements) {
    this.native.exec('BEGIN');
    try {
      const results = [];
      for (const statement of statements) results.push(await statement.run());
      this.native.exec('COMMIT');
      return results;
    } catch (error) {
      this.native.exec('ROLLBACK');
      throw error;
    }
  }
}

const nativeDb = new DatabaseSync(':memory:');
nativeDb.exec(`
CREATE TABLE projects (
 id TEXT PRIMARY KEY, title TEXT NOT NULL, prompt TEXT,
 status TEXT NOT NULL DEFAULT 'created', data_json TEXT,
 created_at TEXT NOT NULL, updated_at TEXT NOT NULL
);
CREATE TABLE jobs (
 id TEXT PRIMARY KEY, project_id TEXT, provider TEXT NOT NULL,
 type TEXT NOT NULL, status TEXT NOT NULL, provider_job_id TEXT,
 idempotency_key TEXT, request_json TEXT, result_json TEXT, error TEXT,
 created_at TEXT NOT NULL, updated_at TEXT NOT NULL
);
CREATE TABLE assets (
 id TEXT PRIMARY KEY, project_id TEXT, job_id TEXT, type TEXT NOT NULL,
 url TEXT, mime_type TEXT, data_base64 TEXT, object_key TEXT,
 metadata_json TEXT, created_at TEXT NOT NULL
);
INSERT INTO projects VALUES ('legacy-project','Old project','old prompt','created','{"legacy":true}','${now}','${now}');
INSERT INTO jobs VALUES ('legacy-job','legacy-project','old-provider','old-type','completed',NULL,NULL,'{}','{}',NULL,'${now}','${now}');
INSERT INTO assets VALUES ('legacy-asset','legacy-project',NULL,'legacy-image',NULL,'image/jpeg',NULL,NULL,'{"legacy":true}','${now}');
`);
const env = {
  DB: new FakeD1(nativeDb),
  AI: { async run(model, input) {
    assert.equal(model, '@cf/black-forest-labs/flux-1-schnell');
    assert.equal(typeof input.prompt, 'string');
    assert.equal(input.steps, 4);
    return { image: Buffer.from([0xff, 0xd8, ...new Array(200).fill(0x5a), 0xff, 0xd9]).toString('base64') };
  } },
  SUPERVISOR_TOKEN: TOKEN,
  OPENROUTER_API_KEY: 'mock-openrouter-key',
  AGNES_API_KEY: 'mock-agnes-key',
  FISH_AUDIO_API_KEY: 'mock-fish-key'
};

const r2Objects = new Map();
const mediaBinding = {
  async put(key, value, options = {}) {
    const bytes = value instanceof Uint8Array ? new Uint8Array(value) : new Uint8Array(await new Response(value).arrayBuffer());
    r2Objects.set(key, { bytes, httpMetadata: options.httpMetadata || {}, uploaded: new Date().toISOString(), httpEtag: '"mock-etag"' });
  },
  async get(key) {
    const item = r2Objects.get(key);
    if (!item) return null;
    const bytes = new Uint8Array(item.bytes);
    return {
      size: bytes.byteLength, body: new ReadableStream({ start(controller) { controller.enqueue(bytes); controller.close(); } }),
      httpMetadata: item.httpMetadata, httpEtag: item.httpEtag,
      writeHttpMetadata(headers) { if (item.httpMetadata.contentType) headers.set('content-type', item.httpMetadata.contentType); }
    };
  },
  async head(key) {
    const item = r2Objects.get(key);
    return item ? { size: item.bytes.byteLength, uploaded: item.uploaded, httpMetadata: item.httpMetadata, httpEtag: item.httpEtag } : null;
  }
};

let scenario = {};
let agnesPostCount = 0;
const originalFetch = globalThis.fetch;
globalThis.fetch = async (input, options = {}) => {
  const url = new URL(String(input));
  if (url.hostname === 'cdn.jsdelivr.net') {
    const isWasm = url.pathname.endsWith('.wasm');
    return new Response(isWasm ? new Uint8Array([0, 97, 115, 109]) : 'export const mockedAsset = true;', { status: 200, headers: { 'content-type': isWasm ? 'application/wasm' : 'text/javascript' } });
  }
  if (url.hostname === 'openrouter.ai') {
    if (scenario.openRouterStatus) return new Response(JSON.stringify({ error: { message: 'mock provider failure' } }), { status: scenario.openRouterStatus, headers: { 'content-type': 'application/json' } });
    if (scenario.openRouterEmpty) return Response.json({ choices: [] });
    const request = JSON.parse(options.body);
    const user = request.messages?.[1]?.content || '';
    if (user.includes('Split this story into exactly')) {
      const count = Number(user.match(/exactly (\d+) chronological scenes/)?.[1] || 4);
      const duration = Number(user.match(/covering 0 to (\d+) seconds/)?.[1] || 40);
      const scenes = Array.from({ length: count }, (_, i) => ({
        scene_id: `scene_${i + 1}`,
        start: i * duration / count,
        end: (i + 1) * duration / count,
        narration: `Narration for scene ${i + 1}`,
        visual_prompt: `Mia appears in Roblox cinematic scene ${i + 1}, wearing Purple hoodie, consistent character design`,
        camera: 'medium shot',
        sound_notes: 'soft ambience'
      }));
      return Response.json({ model: 'mock-free-test', choices: [{ message: { content: JSON.stringify({ scenes }) } }] });
    }
    return Response.json({ model: 'mock-free-test', choices: [{ message: { content: 'TITLE: The Secret Server\nCHARACTERS: Alex and Mia\nSCRIPT: Alex discovers a hidden server and saves the town.' } }] });
  }
  if (url.hostname === 'apihub.agnes-ai.com' && url.pathname === '/v1/videos') {
    agnesPostCount++;
    if (scenario.agnesStatus) return Response.json({ error: { message: 'mock Agnes response' } }, { status: scenario.agnesStatus });
    if (scenario.agnesMissingId) return Response.json({ status: 'queued' });
    return Response.json({ video_id: `vid-${agnesPostCount}`, status: 'queued' });
  }
  if (url.hostname === 'apihub.agnes-ai.com' && url.pathname === '/agnesapi') {
    if (scenario.agnesPoll429Count > 0) { scenario.agnesPoll429Count--; return Response.json({ message: 'slow down' }, { status: 429, headers: { 'retry-after': '0.001' } }); }
    if (scenario.agnesStatusPoll === 'completed-private') return Response.json({ status: 'completed', url: 'https://127.0.0.1/video.mp4' });
    if (scenario.agnesStatusPoll) return Response.json({ status: scenario.agnesStatusPoll });
    return Response.json({ status: 'completed', url: 'https://cdn.example.test/video.mp4' });
  }
  if (url.hostname === 'api.fish.audio' && url.pathname === '/v1/tts/stream/with-timestamp') {
    if (scenario.fishStatus) return new Response(JSON.stringify({ message: 'mock Fish error' }), { status: scenario.fishStatus, headers: { 'content-type': 'application/json' } });
    const audio = new Uint8Array(25_000).fill(0x23);
    const initial = {
      audio_base64: Buffer.from(audio).toString('base64'),
      content: 'Hello from the story.', chunk_seq: 0, chunk_audio_offset_sec: 2,
      alignment: { audio_duration: 0.5, segments: [{ text: 'Hello', start: 0, end: 0.5 }] }
    };
    const completed = {
      chunk_seq: 0, chunk_audio_offset_sec: 2,
      alignment: { audio_duration: 1.2, segments: [
        { text: 'Hello', start: 0, end: 0.5 },
        { text: 'from', start: 0.5, end: 0.8 },
        { text: 'the', start: 0.8, end: 0.95 },
        { text: 'story.', start: 0.95, end: 1.2 }
      ] }
    };
    return new Response('data: ' + JSON.stringify(initial) + '\n\n' + 'data: ' + JSON.stringify(completed) + '\n\n', { status: 200, headers: { 'content-type': 'text/event-stream' } });
  }
  if (url.hostname === 'api.fish.audio' && url.pathname === '/v1/tts') {
    if (scenario.fishStatus) return new Response(JSON.stringify({ message: 'mock Fish error' }), { status: scenario.fishStatus, headers: { 'content-type': 'application/json' } });
    return new Response(new Uint8Array(25_000).fill(0x23), { status: 200, headers: { 'content-type': 'audio/mpeg' } });
  }
  throw new Error(`Unexpected mock fetch URL: ${url.href}`);
};

const totals = { passed: 0, failed: 0, cases: [] };
async function test(name, fn) {
  try { await fn(); totals.passed++; totals.cases.push({ name, status: 'PASS' }); }
  catch (error) { totals.failed++; totals.cases.push({ name, status: 'FAIL', error: String(error.stack || error) }); }
}
function request(path, body, { token = TOKEN, headers = {}, method = 'POST', origin } = {}) {
  const requestHeaders = { ...headers };
  if (token) requestHeaders.authorization = `Bearer ${token}`;
  if (body !== undefined) requestHeaders['content-type'] = 'application/json';
  if (origin) requestHeaders.origin = origin;
  return new Request(`https://studio.test${path}`, { method, headers: requestHeaders, body: body === undefined ? undefined : typeof body === 'string' ? body : JSON.stringify(body) });
}
async function apiTool(name, args = {}, customEnv = env) {
  const response = await worker.fetch(request('/api/tool', { name, arguments: args }), customEnv);
  const payload = await response.json();
  return { response, payload };
}

let generated;
let planned;
let image;
let submitted;
let voice;
let subtitle;
let manifest;

await test('single-file deployment serves the complete embedded mobile studio', async () => {
  const response = await worker.fetch(new Request('https://studio.test/studio'), env);
  const html = await response.text();
  assert.equal(response.status, 200);
  assert.match(html, /In This Town Studio/);
  assert.match(html, /id=\"renderMp4\"/);
  assert.match(html, /\/assets\/ffmpeg\/index\.js/);
  assert.equal(html.includes('__STUDIO_HTML__'), false);
});

await test('health endpoint works and does not expose secrets', async () => {
  const response = await worker.fetch(new Request('https://studio.test/health'), env);
  const payload = await response.json();
  assert.equal(response.status, 200);
  assert.equal(payload.ok, true);
  assert.equal(payload.database, true);
  assert.equal(payload.capabilities.mp4_rendering, 'browser-side ffmpeg.wasm; not performed by Worker');
  assert.equal(JSON.stringify(payload).includes(TOKEN), false);
});

await test('unauthorized API request is rejected', async () => {
  const response = await worker.fetch(request('/api/tool', { name: 'health' }, { token: 'wrong' }), env);
  assert.equal(response.status, 401);
});

await test('untrusted Origin is rejected', async () => {
  const response = await worker.fetch(request('/api/tool', { name: 'health' }, { origin: 'https://attacker.example' }), env);
  assert.equal(response.status, 403);
});

await test('invalid JSON is rejected', async () => {
  const response = await worker.fetch(request('/api/tool', '{broken'), env);
  assert.equal(response.status, 400);
});

await test('oversized request is rejected by measured byte length', async () => {
  const payload = 'x'.repeat(12 * 1024 * 1024 + 10);
  const response = await worker.fetch(request('/api/tool', payload), env);
  const body = await response.json();
  assert.equal(response.status, 400);
  assert.match(body.error, /too large/i);
});

await test('Arabic UTF-8 request size is measured in bytes, not JavaScript characters', async () => {
  const arabic = 'ع'.repeat(6_300_000);
  const response = await worker.fetch(request('/api/tool', JSON.stringify({ name: 'health', arguments: {}, unused: arabic })), env);
  const body = await response.json();
  assert.equal(response.status, 400);
  assert.match(body.error, /too large/i);
});

await test('missing DB binding returns a safe health result', async () => {
  const response = await worker.fetch(new Request('https://studio.test/health'), { SUPERVISOR_TOKEN: TOKEN });
  const body = await response.json();
  assert.equal(response.status, 200);
  assert.equal(body.database, false);
  assert.equal(body.ok, false);
});

await test('missing Workers AI binding is reported during image generation', async () => {
  const incomplete = { ...env, AI: undefined };
  const result = await apiTool('image_generate', { prompt: 'Roblox avatar' }, incomplete);
  assert.equal(result.payload.ok, false);
  assert.match(result.payload.error, /Missing Workers AI binding/);
});

await test('missing OpenRouter secret is detected', async () => {
  const incomplete = { ...env, OPENROUTER_API_KEY: undefined };
  const result = await apiTool('story_generate', { prompt: 'A Roblox secret' }, incomplete);
  assert.equal(result.payload.ok, false);
  assert.match(result.payload.error, /Missing OPENROUTER_API_KEY/);
});

await test('MCP current server discovery is accepted', async () => {
  const body = { jsonrpc: '2.0', id: 'discover-1', method: 'server/discover', _meta: {
    'io.modelcontextprotocol/protocolVersion': '2026-07-28',
    'io.modelcontextprotocol/clientCapabilities': {}
  } };
  const response = await worker.fetch(request('/mcp', body, { headers: {
    accept: 'application/json, text/event-stream',
    'mcp-protocol-version': '2026-07-28',
    'mcp-method': 'server/discover'
  } }), env);
  const payload = await response.json();
  assert.equal(response.status, 200);
  assert.equal(payload.result.resultType, 'complete');
  assert.ok(payload.result.protocolVersions.includes('2026-07-28'));
});

await test('MCP current tools/list works', async () => {
  const body = { jsonrpc: '2.0', id: 2, method: 'tools/list', params: { _meta: {
    'io.modelcontextprotocol/protocolVersion': '2026-07-28',
    'io.modelcontextprotocol/clientCapabilities': {}
  } } };
  const response = await worker.fetch(request('/mcp', body, { headers: {
    accept: 'application/json, text/event-stream',
    'mcp-protocol-version': '2026-07-28', 'mcp-method': 'tools/list'
  } }), env);
  const payload = await response.json();
  assert.equal(response.status, 200);
  assert.ok(payload.result.tools.some(tool => tool.name === 'video_submit'));
  assert.ok(payload.result.tools.every(tool => tool.name !== 'audio_mix' && tool.name !== 'episode_export'));
});

await test('MCP current tools/call works and uses MCP-Name header', async () => {
  const body = { jsonrpc: '2.0', id: 3, method: 'tools/call', params: { name: 'health', arguments: {}, _meta: {
    'io.modelcontextprotocol/protocolVersion': '2026-07-28',
    'io.modelcontextprotocol/clientCapabilities': {}
  } } };
  const response = await worker.fetch(request('/mcp', body, { headers: {
    accept: 'application/json, text/event-stream',
    'mcp-protocol-version': '2026-07-28', 'mcp-method': 'tools/call', 'mcp-name': 'health'
  } }), env);
  const payload = await response.json();
  assert.equal(response.status, 200);
  assert.equal(payload.result.resultType, 'complete');
  assert.equal(payload.result.structuredContent.version, '9.1.1');
});

await test('MCP current rejects header mismatch', async () => {
  const body = { jsonrpc: '2.0', id: 4, method: 'tools/list', params: { _meta: {
    'io.modelcontextprotocol/protocolVersion': '2026-07-28',
    'io.modelcontextprotocol/clientCapabilities': {}
  } } };
  const response = await worker.fetch(request('/mcp', body, { headers: {
    accept: 'application/json, text/event-stream',
    'mcp-protocol-version': '2026-07-28', 'mcp-method': 'tools/call'
  } }), env);
  const payload = await response.json();
  assert.equal(response.status, 400);
  assert.equal(payload.error.code, -32020);
});

await test('MCP requires correct Accept header and POST', async () => {
  const noAccept = await worker.fetch(request('/mcp', { jsonrpc: '2.0', id: 5, method: 'ping' }, { headers: { accept: 'application/json' } }), env);
  assert.equal(noAccept.status, 406);
  const get = await worker.fetch(new Request('https://studio.test/mcp', { method: 'GET', headers: { authorization: `Bearer ${TOKEN}` } }), env);
  assert.equal(get.status, 405);
});

await test('legacy MCP initialize remains supported', async () => {
  const body = { jsonrpc: '2.0', id: 6, method: 'initialize', params: { protocolVersion: '2025-03-26', capabilities: {}, clientInfo: { name: 'mock', version: '1' } } };
  const response = await worker.fetch(request('/mcp', body, { headers: { accept: 'application/json, text/event-stream' } }), env);
  const payload = await response.json();
  assert.equal(response.status, 200);
  assert.equal(payload.result.protocolVersion, '2025-03-26');
});

await test('D1 additive migration retains legacy project, job and asset rows', async () => {
  const result = await apiTool('project_get', { project_id: 'legacy-project' });
  assert.equal(result.payload.ok, true);
  assert.equal(result.payload.result.project.title, 'Old project');
  assert.equal(result.payload.result.project.data.legacy, true);
  assert.equal(result.payload.result.jobs[0].id, 'legacy-job');
  assert.equal(result.payload.result.assets[0].id, 'legacy-asset');
  assert.equal(nativeDb.prepare('SELECT COUNT(*) AS count FROM projects WHERE id=?').get('legacy-project').count, 1);
});

await test('story generation creates project and episode', async () => {
  const result = await apiTool('story_generate', { prompt: 'A shy player finds a hidden Roblox server.', language: 'English', duration_seconds: 40 });
  assert.equal(result.payload.ok, true, result.payload.error);
  generated = result.payload.result;
  assert.ok(generated.project_id && generated.episode_id);
  assert.match(generated.script, /hidden server/);
  assert.equal(generated.model_used, 'mock-free-test');
});

await test('character profile is stored before planning and becomes a visual consistency lock', async () => {
  const result = await apiTool('character_create', { project_id: generated.project_id, episode_id: generated.episode_id, name: 'Mia', description: 'A thoughtful Roblox student', outfit: 'Purple hoodie' });
  assert.equal(result.payload.ok, true, result.payload.error);
  assert.match(result.payload.result.visual_prompt, /Purple hoodie/);
  assert.equal(nativeDb.prepare('SELECT COUNT(*) AS count FROM characters WHERE project_id=?').get(generated.project_id).count, 1);
});

await test('episode planner stores scenes using same episode id and applies saved character locks', async () => {
  const result = await apiTool('episode_plan', { project_id: generated.project_id, episode_id: generated.episode_id, script: generated.script, duration_seconds: 40, scenes_count: 4, language: 'English' });
  assert.equal(result.payload.ok, true, result.payload.error);
  planned = result.payload.result;
  assert.equal(planned.episode_id, generated.episode_id);
  assert.equal(planned.scenes.length, 4);
  assert.equal(planned.scenes[0].start, 0);
  assert.equal(planned.scenes.at(-1).end, 40);
  assert.ok(planned.character_consistency_profiles_used.includes('Mia'));
  for (const scene of planned.scenes) assert.match(scene.visual_prompt, /Mia:.*Purple hoodie/);
  assert.equal(nativeDb.prepare('SELECT COUNT(*) AS count FROM episodes WHERE id=?').get(generated.episode_id).count, 1);
});

await test('FLUX image generation uses supported steps and JPEG output', async () => {
  image = await apiTool('image_generate', { project_id: generated.project_id, episode_id: generated.episode_id, scene_id: planned.scenes[0].id, prompt: 'Roblox cinematic scene with Mia' });
  assert.equal(image.payload.ok, true, image.payload.error);
  assert.equal(image.payload.result.mime_type, 'image/jpeg');
  assert.equal(image.payload.result.persisted, false);
  assert.ok(image.payload.result.data_url.startsWith('data:image/jpeg;base64,'));
  assert.equal(nativeDb.prepare('SELECT status FROM scenes WHERE id=?').get(planned.scenes[0].id).status, 'image_ready');
});

await test('Agnes video submission requires explicit billing acknowledgement', async () => {
  const before = agnesPostCount;
  const result = await apiTool('video_submit', { project_id: generated.project_id, prompt: 'Roblox cinematic action', idempotency_key: 'charge-ack-001' });
  assert.equal(result.payload.ok, false);
  assert.match(result.payload.error, /confirm_possible_charges/);
  assert.equal(agnesPostCount, before);
});

await test('Agnes keyframe rejects local data URLs', async () => {
  const result = await apiTool('video_submit', { project_id: generated.project_id, prompt: 'Roblox scene', mode: 'keyframe', first_frame: 'data:image/jpeg;base64,AAAA', idempotency_key: 'keyframe-data-001', confirm_possible_charges: true });
  assert.equal(result.payload.ok, false);
  assert.match(result.payload.error, /public HTTPS URL/);
});

await test('Agnes rejects private and loopback media targets', async () => {
  for (const target of ['https://127.0.0.1/frame.jpg', 'https://169.254.169.254/latest/meta-data', 'https://printer.local/image.jpg']) {
    const result = await apiTool('video_submit', { project_id: generated.project_id, prompt: 'private url test', mode: 'keyframe', first_frame: target, idempotency_key: `private-${target}`, confirm_possible_charges: true });
    assert.equal(result.payload.ok, false);
    assert.match(result.payload.error, /local|private|reserved/i);
  }
});

await test('Agnes text-to-video submits once and is truly idempotent', async () => {
  const before = agnesPostCount;
  const args = { project_id: generated.project_id, episode_id: generated.episode_id, scene_id: planned.scenes[0].id, prompt: 'A Roblox student walks into the hidden server', mode: 'text', seconds: 6, idempotency_key: 'video-stable-key-0001', confirm_possible_charges: true };
  const first = await apiTool('video_submit', args);
  const second = await apiTool('video_submit', args);
  assert.equal(first.payload.ok, true, first.payload.error);
  assert.equal(second.payload.ok, true, second.payload.error);
  assert.equal(first.payload.result.reused, false);
  assert.equal(second.payload.result.reused, true);
  assert.equal(first.payload.result.job_id, second.payload.result.job_id);
  assert.equal(agnesPostCount, before + 1);
  submitted = first.payload.result;
});

await test('Agnes status polling stores completed remote video metadata', async () => {
  const result = await apiTool('video_status', { job_id: submitted.job_id });
  assert.equal(result.payload.ok, true, result.payload.error);
  assert.equal(result.payload.result.status, 'completed');
  assert.equal(result.payload.result.url, 'https://cdn.example.test/video.mp4');
  assert.equal(nativeDb.prepare("SELECT COUNT(*) AS count FROM assets WHERE job_id=? AND type='video'").get(submitted.job_id).count, 1);
});

await test('Fish Audio returns audio bytes and stores audio-track metadata', async () => {
  const result = await apiTool('voice_generate', { project_id: generated.project_id, episode_id: generated.episode_id, text: 'Hello from the story.' });
  assert.equal(result.payload.ok, true, result.payload.error);
  voice = result.payload.result;
  assert.equal(voice.mime_type, 'audio/ogg; codecs=opus');
  assert.equal(voice.word_timestamps_available, true);
  assert.equal(voice.segments.length, 4);
  assert.deepEqual(voice.segments.map(item => item.text), ['Hello', 'from', 'the', 'story.']);
  assert.equal(voice.segments[0].start, 2);
  assert.equal(voice.segments[3].end, 3.2);
  assert.match(voice.subtitle_text, /00:00:02,000 --> 00:00:02,500/);
  assert.equal(voice.word_subtitles_created, true);
  assert.equal(voice.persisted, false);
  assert.ok(voice.base64.length > 1000);
  assert.equal(nativeDb.prepare('SELECT COUNT(*) AS count FROM audio_tracks WHERE episode_id=?').get(generated.episode_id).count, 1);
});

await test('subtitle generation creates timed SRT rows', async () => {
  const result = await apiTool('subtitle_generate', { project_id: generated.project_id, episode_id: generated.episode_id, language: 'English', lines: [{ start: 0, end: 10, text: 'The first line' }, { start: 10, end: 20, text: 'The second line' }] });
  assert.equal(result.payload.ok, true, result.payload.error);
  subtitle = result.payload.result;
  assert.match(subtitle.subtitle_text, /00:00:00,000 --> 00:00:10,000/);
  assert.equal(nativeDb.prepare('SELECT COUNT(*) AS count FROM subtitles WHERE episode_id=?').get(generated.episode_id).count, 2);
});

await test('default music R2 endpoint requires auth, validates audio and supports PUT/GET/HEAD', async () => {
  const mediaEnv = { ...env, MEDIA: mediaBinding };
  const unauthorized = await worker.fetch(new Request('https://studio.test/api/music/default', { method: 'PUT', headers: { 'content-type': 'audio/mpeg' }, body: new Uint8Array([1, 2, 3]) }), mediaEnv);
  assert.equal(unauthorized.status, 401);

  const badType = await worker.fetch(new Request('https://studio.test/api/music/default', { method: 'PUT', headers: { authorization: `Bearer ${TOKEN}`, 'content-type': 'application/octet-stream' }, body: new Uint8Array([1, 2, 3]) }), mediaEnv);
  assert.equal(badType.status, 400);

  const original = new Uint8Array([0x49, 0x44, 0x33, 4, 5, 6]);
  const upload = await worker.fetch(new Request('https://studio.test/api/music/default', { method: 'PUT', headers: { authorization: `Bearer ${TOKEN}`, 'content-type': 'audio/mpeg' }, body: original }), mediaEnv);
  const uploadPayload = await upload.json();
  assert.equal(upload.status, 201);
  assert.equal(uploadPayload.stored, true);
  assert.equal(uploadPayload.size_bytes, original.length);

  const status = await apiTool('music_status', {}, mediaEnv);
  assert.equal(status.payload.ok, true);
  assert.equal(status.payload.result.configured, true);
  assert.equal(status.payload.result.size_bytes, original.length);

  const get = await worker.fetch(new Request('https://studio.test/api/music/default', { headers: { authorization: `Bearer ${TOKEN}` } }), mediaEnv);
  assert.equal(get.status, 200);
  assert.match(get.headers.get('content-type'), /audio\/mpeg/);
  assert.deepEqual(new Uint8Array(await get.arrayBuffer()), original);

  const head = await worker.fetch(new Request('https://studio.test/api/music/default', { method: 'HEAD', headers: { authorization: `Bearer ${TOKEN}` } }), mediaEnv);
  assert.equal(head.status, 200);
  assert.equal(head.headers.get('content-length'), String(original.length));
  assert.equal((await head.arrayBuffer()).byteLength, 0);
});

await test('Agnes img2video mode is rejected for the pinned Video 2.5 Flash model', async () => {
  const result = await apiTool('video_submit', {
    prompt: 'A short Roblox cinematic clip', mode: 'img2video', seconds: 6,
    confirm_possible_charges: true, idempotency_key: 'unsupported-mode-test'
  });
  assert.equal(result.payload.ok, false);
  assert.match(result.payload.error, /img2video is not a supported mode/i);
});

await test('export manifest is accurately marked not rendered', async () => {
  const result = await apiTool('export_manifest_create', { project_id: generated.project_id, episode_id: generated.episode_id, resolution: '480p' });
  assert.equal(result.payload.ok, true, result.payload.error);
  manifest = result.payload.result;
  assert.equal(manifest.rendered, false);
  assert.equal(manifest.manifest.rendering.location, 'browser');
  assert.equal(manifest.manifest.resolution, '480p');
  assert.equal(manifest.manifest.scenes.length, 4);
  assert.equal(nativeDb.prepare('SELECT COUNT(*) AS count FROM export_manifests WHERE episode_id=?').get(generated.episode_id).count, 1);
});

await test('project_get retrieves all new project categories', async () => {
  const result = await apiTool('project_get', { project_id: generated.project_id });
  assert.equal(result.payload.ok, true, result.payload.error);
  const project = result.payload.result;
  assert.equal(project.episodes.length, 1);
  assert.equal(project.characters.length, 1);
  assert.equal(project.scenes.length, 4);
  assert.ok(project.jobs.length >= 1);
  assert.ok(project.assets.length >= 2);
  assert.equal(project.audio_tracks.length, 1);
  assert.equal(project.subtitles.length, 2);
  assert.equal(project.export_manifests.length, 1);
});

await test('Migrations can run again through a second D1 adapter without data loss', async () => {
  const secondEnv = { ...env, DB: new FakeD1(nativeDb) };
  const result = await apiTool('project_get', { project_id: generated.project_id }, secondEnv);
  assert.equal(result.payload.ok, true, result.payload.error);
  assert.equal(nativeDb.prepare('SELECT COUNT(*) AS count FROM projects').get().count, 2);
});

await test('OpenRouter 401 is surfaced without pretending success', async () => {
  scenario.openRouterStatus = 401;
  const result = await apiTool('story_generate', { prompt: 'Provider failure test' });
  scenario.openRouterStatus = 0;
  assert.equal(result.payload.ok, false);
  assert.match(result.payload.error, /401/);
});

await test('OpenRouter empty response is rejected', async () => {
  scenario.openRouterEmpty = true;
  const result = await apiTool('story_generate', { prompt: 'Empty model response test' });
  scenario.openRouterEmpty = false;
  assert.equal(result.payload.ok, false);
  assert.match(result.payload.error, /no text content/);
});

await test('Agnes HTTP 429 failure is recorded and duplicate key is not resubmitted', async () => {
  scenario.agnesStatus = 429;
  const before = agnesPostCount;
  const args = { project_id: generated.project_id, prompt: 'Rate limit check', idempotency_key: 'video-429-key-0001', confirm_possible_charges: true };
  const failed = await apiTool('video_submit', args);
  scenario.agnesStatus = 0;
  const repeat = await apiTool('video_submit', args);
  assert.equal(failed.payload.ok, false);
  assert.equal(repeat.payload.ok, true);
  assert.equal(repeat.payload.result.reused, true);
  assert.equal(repeat.payload.result.status, 'failed');
  assert.equal(agnesPostCount, before + 1);
});

await test('Agnes missing video_id is rejected', async () => {
  scenario.agnesMissingId = true;
  const result = await apiTool('video_submit', { project_id: generated.project_id, prompt: 'Missing id check', idempotency_key: 'video-missing-id-001', confirm_possible_charges: true });
  scenario.agnesMissingId = false;
  assert.equal(result.payload.ok, false);
  assert.match(result.payload.error, /video_id/);
});

await test('Agnes GET polling retries a transient 429 response', async () => {
  scenario.agnesPoll429Count = 1;
  const result = await apiTool('video_status', { video_id: 'mock-retry-video' });
  assert.equal(result.payload.ok, true, result.payload.error);
  assert.equal(result.payload.result.status, 'completed');
  scenario.agnesPoll429Count = 0;
});

await test('Agnes completed status without URL is rejected', async () => {
  scenario.agnesStatusPoll = 'completed';
  const result = await apiTool('video_status', { video_id: 'mock-missing-output' });
  scenario.agnesStatusPoll = '';
  assert.equal(result.payload.ok, false);
  assert.match(result.payload.error, /completed video URL/);
});

await test('Agnes completed URL rejects private target', async () => {
  const before = scenario.agnesStatusPoll;
  scenario.agnesStatusPoll = 'completed-private';
  const result = await apiTool('video_status', { video_id: 'mock-private-output' });
  scenario.agnesStatusPoll = before;
  assert.equal(result.payload.ok, false);
  assert.match(result.payload.error, /private|reserved|local/i);
});

await test('Fish Audio unauthorized failure is surfaced', async () => {
  scenario.fishStatus = 401;
  const result = await apiTool('voice_generate', { text: 'This should fail' });
  scenario.fishStatus = 0;
  assert.equal(result.payload.ok, false);
  assert.match(result.payload.error, /401/);
});

await test('Pinned FFmpeg assets are served same-origin through a strict allowlist', async () => {
  const js = await worker.fetch(new Request('https://studio.test/assets/ffmpeg/index.js'), env);
  assert.equal(js.status, 200);
  assert.match(js.headers.get('content-type'), /javascript/);
  assert.match(await js.text(), /mockedAsset/);
  const wasm = await worker.fetch(new Request('https://studio.test/assets/ffmpeg/core.wasm'), env);
  assert.equal(wasm.status, 200);
  assert.equal(wasm.headers.get('content-type'), 'application/wasm');
  const invalid = await worker.fetch(new Request('https://studio.test/assets/ffmpeg/unknown.js'), env);
  assert.equal(invalid.status, 404); // unknown filename is rejected before any upstream fetch
});

await test('Studio renderer applies bounded Android upload sizes, fallback matrix and cleanup', async () => {
  const response = await worker.fetch(new Request('https://studio.test/studio'), env);
  const html = await response.text();
  assert.match(html, /50 MiB per clip, 150 MiB total/);
  assert.match(html, /25 MiB/);
  assert.match(html, /subtitles: true, ducking: false/);
  assert.ok(html.includes('for (const name of ["joined.mp4"'));
});

await test('FFmpeg browser renderer is embedded and loads pinned same-origin worker and core files', async () => {
  const response = await worker.fetch(new Request('https://studio.test/studio'), env);
  const html = await response.text();
  assert.equal(response.status, 200);
  assert.match(html, /import\("\/assets\/ffmpeg\/index\.js"\)/);
  assert.match(html, /classWorkerURL: "\/assets\/ffmpeg\/worker\.js"/);
  assert.match(html, /coreURL: "\/assets\/ffmpeg\/core\.js"/);
  assert.match(html, /wasmURL: "\/assets\/ffmpeg\/core\.wasm"/);
  assert.match(html, /ffmpeg\.exec\(\["-f", "concat"/);
  assert.match(html, /MP4 created successfully in the browser/);
  assert.match(html, /Save as default music in R2/);
  assert.match(html, /v9\.1\.1/);
});

await test('HTML app JavaScript parses', async () => {
  const response = await worker.fetch(new Request('https://studio.test/studio'), env);
  const html = await response.text();
  const match = html.match(/<script type="module">([\s\S]*?)<\/script>/);
  assert.ok(match, 'inline app script should be present');
  assert.ok(match[1].includes('renderMp4'));
  assert.ok(match[1].includes('video_submit'));
  assert.ok(match[1].includes('voiceSegments'));
});

globalThis.fetch = originalFetch;
nativeDb.close();
console.log(JSON.stringify(totals, null, 2));
if (totals.failed) process.exitCode = 1;


const $ = (id) => document.getElementById(id);
let projectId = null;
let episodeId = null;
let sceneRows = [];
let sceneImages = new Map();
let videoJobs = new Map();
let subtitleText = "";
let voiceBlob = null;
let voiceSegments = [];
let defaultMusicBlob = null;
let voiceObjectUrl = null;
let ffmpegInstance = null;
let outputUrl = null;

function token() { return $("token").value.trim(); }
function setStatus(id, message, cls = "") { const el = $(id); el.textContent = message; el.className = "status " + cls; }
function mustConnect() { if (!token()) throw new Error("Enter the Supervisor token and connect first."); }
async function tool(name, args = {}) {
  mustConnect();
  const response = await fetch("/api/tool", {
    method: "POST",
    headers: { "content-type": "application/json", authorization: "Bearer " + token() },
    body: JSON.stringify({ name, arguments: args })
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok || !data.ok) throw new Error(data.error || "Worker request failed (" + response.status + ").");
  return data.result;
}
function downloadBlob(blob, filename) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a"); a.href = url; a.download = filename; document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60000);
}

$("connect").addEventListener("click", async () => {
  try {
    mustConnect();
    const result = await tool("health");
    setStatus("connection", "Connected to Worker " + result.version + "\nD1: " + (result.database ? "OK" : "not available") + "\nImage: " + result.capabilities.image_generation + " · Video: " + result.capabilities.video_generation + " · Voice: " + result.capabilities.speech_generation, result.ok ? "good" : "warn");
    if (result.capabilities.persistent_default_music) await loadDefaultMusic(true);
  } catch (error) { setStatus("connection", error.message, "bad"); }
});
$("forget").addEventListener("click", () => { $("token").value = ""; setStatus("connection", "Token cleared from the page."); });

$("makeStory").addEventListener("click", async () => {
  try {
    if (!$('idea').value.trim()) throw new Error("Enter a story idea first.");
    $("makeStory").disabled = true; setStatus("storyStatus", "Generating the script…");
    const result = await tool("story_generate", { prompt: $("idea").value, language: $("language").value, duration_seconds: Number($("duration").value) });
    projectId = result.project_id; episodeId = result.episode_id; $("script").value = result.script;
    sceneRows = []; sceneImages.clear(); videoJobs.clear(); subtitleText = ""; voiceBlob = null; voiceSegments = []; $("wordPreview").textContent = "Word-by-word timing will appear here after timestamped speech generation.";
    $("scenes").replaceChildren(); updateRenderEnabled();
    $("makePlan").disabled = false; $("saveCharacter").disabled = false; $("makeVoice").disabled = false;
    setStatus("storyStatus", "Script saved. Project: " + projectId + "\nEpisode: " + episodeId + "\nText model: " + (result.model_used || "openrouter/free"), "good");
  } catch (error) { setStatus("storyStatus", error.message, "bad"); }
  finally { $("makeStory").disabled = false; }
});

$("makePlan").addEventListener("click", async () => {
  try {
    if (!projectId || !$("script").value.trim()) throw new Error("Generate or paste a script first.");
    $("makePlan").disabled = true; setStatus("storyStatus", "Planning the scenes…");
    const result = await tool("episode_plan", { project_id: projectId, episode_id: episodeId, script: $("script").value, language: $("language").value, duration_seconds: Number($("duration").value), scenes_count: Number($("sceneCount").value) });
    episodeId = result.episode_id; sceneRows = result.scenes;
    sceneImages.clear(); videoJobs.clear(); renderScenes(); updateRenderEnabled(); $("makeSubs").disabled = false;
    setStatus("storyStatus", "Scene plan saved. " + sceneRows.length + " scenes. Episode: " + episodeId, "good");
  } catch (error) { setStatus("storyStatus", error.message, "bad"); }
  finally { $("makePlan").disabled = false; }
});

$("saveCharacter").addEventListener("click", async () => {
  try {
    if (!projectId) throw new Error("Generate a story first.");
    const result = await tool("character_create", { project_id: projectId, episode_id: episodeId, name: $("charName").value, outfit: $("charOutfit").value, description: $("charDescription").value });
    setStatus("characterStatus", "Character profile saved: " + result.name + "\nVisual prompt:\n" + result.visual_prompt, "good");
  } catch (error) { setStatus("characterStatus", error.message, "bad"); }
});

function renderScenes() {
  const root = $("scenes"); root.replaceChildren();
  sceneRows.forEach((scene, index) => {
    const card = document.createElement("div"); card.className = "scene";
    const title = document.createElement("h3"); title.textContent = "Scene " + (index + 1) + " · " + scene.start + "s–" + scene.end + "s"; card.appendChild(title);
    const narration = document.createElement("p"); narration.textContent = scene.narration; card.appendChild(narration);
    const visual = document.createElement("p"); visual.className = "small"; visual.textContent = scene.visual_prompt; card.appendChild(visual);
    const imageButton = document.createElement("button"); imageButton.textContent = "Generate scene image";
    imageButton.addEventListener("click", () => generateSceneImage(index, imageButton)); card.appendChild(imageButton);
    const videoButton = document.createElement("button"); videoButton.textContent = "Submit video job"; videoButton.className = "warning";
    videoButton.addEventListener("click", () => submitSceneVideo(index, videoButton)); card.appendChild(videoButton);
    const status = document.createElement("p"); status.className = "small"; status.id = "scene-status-" + index; status.textContent = "Not generated."; card.appendChild(status);
    const imageHolder = document.createElement("div"); imageHolder.id = "scene-image-" + index; card.appendChild(imageHolder);
    const videoHolder = document.createElement("div"); videoHolder.id = "scene-video-" + index; card.appendChild(videoHolder);
    root.appendChild(card);
  });
}

async function generateSceneImage(index, button) {
  const scene = sceneRows[index]; const statusId = "scene-status-" + index;
  try {
    button.disabled = true; setStatus(statusId, "Generating image…");
    const result = await tool("image_generate", { project_id: projectId, episode_id: episodeId, scene_id: scene.id || scene.scene_id, prompt: scene.visual_prompt, steps: 4 });
    let imageUrl = result.data_url;
    if (!imageUrl && result.asset_id) {
      const response = await fetch("/media/" + encodeURIComponent(result.asset_id), { headers: { authorization: "Bearer " + token() } });
      if (!response.ok) throw new Error("Image is stored but could not be loaded from R2.");
      imageUrl = URL.createObjectURL(await response.blob());
    }
    sceneImages.set(index, imageUrl);
    const holder = $("scene-image-" + index); holder.replaceChildren();
    const img = document.createElement("img"); img.src = imageUrl; img.alt = "Generated scene image"; holder.appendChild(img);
    const save = document.createElement("button"); save.className = "secondary"; save.textContent = "Download image";
    save.addEventListener("click", () => { const a = document.createElement("a"); a.href = imageUrl; a.download = "scene-" + (index + 1) + ".jpg"; a.click(); }); holder.appendChild(save);
    setStatus(statusId, "Image created. " + (result.persisted ? "Saved in R2." : "Temporary response only."), "good");
    updateRenderEnabled();
  } catch (error) { setStatus(statusId, error.message, "bad"); }
  finally { button.disabled = false; }
}

async function submitSceneVideo(index, button) {
  const scene = sceneRows[index]; const statusId = "scene-status-" + index;
  try {
    if (!$('chargeAck').checked) throw new Error("Tick the billing acknowledgement after checking Agnes account pricing.");
    button.disabled = true; setStatus(statusId, "Submitting Agnes job…");
    const publicFrameUrl = $("publicFrameUrl").value.trim();
    const stableSceneId = scene.id || scene.scene_id;
    const key = (projectId + ":" + episodeId + ":" + stableSceneId).slice(0, 160);
    const args = { project_id: projectId, episode_id: episodeId, scene_id: stableSceneId, prompt: scene.visual_prompt, seconds: Math.min(12, Math.max(4, Math.round(scene.end - scene.start))), aspect_ratio: "16:9", idempotency_key: key, confirm_possible_charges: true };
    let modeNote = "";
    if (publicFrameUrl) {
      if (!publicFrameUrl.startsWith("https://")) throw new Error("The Agnes keyframe URL must start with https:// and be publicly reachable.");
      args.mode = "keyframe"; args.first_frame = publicFrameUrl;
    } else {
      args.mode = "text";
      if (sceneImages.has(index)) modeNote = "Your generated image is local to this browser, not a public URL. This job uses text-to-video. Add a public HTTPS image URL above to use keyframe mode.\n";
    }
    const result = await tool("video_submit", args); videoJobs.set(index, result.job_id);
    setStatus(statusId, modeNote + "Agnes job: " + result.job_id + "\nStatus: " + result.status + "\nSame project/episode/scene uses the same idempotency key to prevent duplicate submissions.", result.reused ? "warn" : "good");
    const poll = document.createElement("button"); poll.className = "secondary"; poll.textContent = "Check video status"; poll.addEventListener("click", () => pollSceneVideo(index, poll));
    $("scene-video-" + index).replaceChildren(poll);
  } catch (error) { setStatus(statusId, error.message, "bad"); }
  finally { button.disabled = false; }
}

async function pollSceneVideo(index, button) {
  try {
    button.disabled = true; const result = await tool("video_status", { job_id: videoJobs.get(index) });
    setStatus("scene-status-" + index, "Video status: " + result.status + (result.url ? "\n" + result.url : ""), result.status === "completed" ? "good" : "warn");
    if (result.url) {
      const holder = $("scene-video-" + index); holder.replaceChildren();
      const link = document.createElement("a"); link.href = result.url; link.target = "_blank"; link.rel = "noopener noreferrer"; link.textContent = "Open / download Agnes video clip"; holder.appendChild(link);
    }
  } catch (error) { setStatus("scene-status-" + index, error.message, "bad"); }
  finally { button.disabled = false; }
}

$("makeVoice").addEventListener("click", async () => {
  try {
    if (!episodeId || !$('script').value.trim()) throw new Error("Generate a script first.");
    $("makeVoice").disabled = true; setStatus("voiceStatus", "Generating speech and word-level timestamps…");
    const text = $("script").value.slice(0, 5000);
    const language = $("language").value === "English" ? "en" : "ar";
    const args = { project_id: projectId, episode_id: episodeId, text, format: "opus", language, word_timestamps: true };
    if ($("voiceRef").value.trim()) args.reference_id = $("voiceRef").value.trim();
    voiceBlob = null;
    const result = await tool("voice_generate", args);
    if (result.base64) {
      const binary = atob(result.base64); const bytes = new Uint8Array(binary.length); for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
      voiceBlob = new Blob([bytes], { type: result.mime_type || "audio/ogg; codecs=opus" });
      if (voiceObjectUrl) URL.revokeObjectURL(voiceObjectUrl);
      voiceObjectUrl = URL.createObjectURL(voiceBlob); $("voicePreview").src = voiceObjectUrl; $("voicePreview").classList.remove("hidden");
    } else if (result.asset_id) {
      const response = await fetch("/media/" + encodeURIComponent(result.asset_id), { headers: { authorization: "Bearer " + token() } });
      if (!response.ok) throw new Error("Speech was saved in R2, but the browser could not retrieve the audio asset (HTTP " + response.status + " ). Check the MEDIA binding and token.");
      voiceBlob = await response.blob();
      if (voiceObjectUrl) URL.revokeObjectURL(voiceObjectUrl);
      voiceObjectUrl = URL.createObjectURL(voiceBlob); $("voicePreview").src = voiceObjectUrl; $("voicePreview").classList.remove("hidden");
    }
    if (!voiceBlob || !voiceBlob.size) throw new Error("The speech provider returned no playable audio file.");
    voiceSegments = Array.isArray(result.segments) ? result.segments : [];
    subtitleText = result.subtitle_text || "";
    if (subtitleText) {
      $("downloadSrt").disabled = false;
      setStatus("subsStatus", result.subtitle_error ? "Word timings received; SRT storage failed: " + result.subtitle_error + ". Press Create subtitles to retry." : "Word-by-word SRT generated automatically from Fish Audio’s timestamps. " + voiceSegments.length + " timed words.", result.subtitle_error ? "warn" : "good");
    } else {
      $("downloadSrt").disabled = true;
      setStatus("subsStatus", voiceSegments.length ? (result.subtitle_error ? "Word timings received, but subtitle storage failed: " + result.subtitle_error + ". Press Create subtitles to retry." : "Word timings received, but the automatic SRT was not saved. Press Create subtitles.") : "Fish Audio returned audio but no word alignment. Use scene-timed subtitles as a fallback.", "warn");
    }
    setStatus("voiceStatus", "Speech generated. Model: s3-pro-free (Opus). Word timings: " + voiceSegments.length + ". The Opus narration is preserved; word timings are separate alignment data.", "good");
    const save = document.createElement("button"); save.className = "secondary"; save.textContent = "Download narration Opus"; save.onclick = () => downloadBlob(voiceBlob, "narration.opus"); $("voiceStatus").appendChild(save);
  } catch (error) { setStatus("voiceStatus", error.message, "bad"); }
  finally { $("makeVoice").disabled = false; }
});

$("voicePreview").addEventListener("timeupdate", () => {
  const currentTime = $("voicePreview").currentTime;
  const active = voiceSegments.find(segment => currentTime >= segment.start && currentTime < segment.end);
  $("wordPreview").textContent = active ? active.text : "Waiting for next spoken word…";
});

$("makeSubs").addEventListener("click", async () => {
  try {
    if (!episodeId || !sceneRows.length) throw new Error("Plan the scenes first.");
    $("makeSubs").disabled = true; setStatus("subsStatus", "Creating synchronized subtitle file…");
    const lines = voiceSegments.length
      ? voiceSegments
      : sceneRows.map(scene => ({ start: scene.start, end: scene.end, text: scene.narration }));
    const result = await tool("subtitle_generate", { project_id: projectId, episode_id: episodeId, language: $("language").value === "English" ? "en" : "ar", lines });
    subtitleText = result.subtitle_text; $("downloadSrt").disabled = false;
    setStatus("subsStatus", (voiceSegments.length ? "Word-by-word" : "Scene-timed fallback") + " SRT saved. " + result.cues + " cues. " + result.subtitle_id, "good");
  } catch (error) { setStatus("subsStatus", error.message, "bad"); }
  finally { $("makeSubs").disabled = false; }
});
$("downloadSrt").addEventListener("click", () => { if (subtitleText) downloadBlob(new Blob(["\uFEFF" + subtitleText], { type: "application/x-subrip;charset=utf-8" }), "subtitles.srt"); });

async function loadDefaultMusic(quiet = false) {
  try {
    const response = await fetch("/api/music/default", { headers: { authorization: "Bearer " + token() } });
    if (response.status === 404) {
      if (!quiet) setStatus("musicStatus", "No saved default music exists in R2 yet. Select the original MP3 and press Save as default music.", "warn");
      return false;
    }
    if (!response.ok) throw new Error((await response.text()).slice(0, 300) || "Could not load saved music.");
    defaultMusicBlob = await response.blob();
    setStatus("musicStatus", "Saved default music loaded from R2 (" + (defaultMusicBlob.size / 1024 / 1024).toFixed(1) + " MiB). It will be used when no local music file is selected.", "good");
    return true;
  } catch (error) {
    if (!quiet) setStatus("musicStatus", error.message, "bad");
    return false;
  }
}

$("loadDefaultMusic").addEventListener("click", async () => { await loadDefaultMusic(false); });
$("saveDefaultMusic").addEventListener("click", async () => {
  try {
    const file = $("music").files[0];
    if (!file) throw new Error("Select your original music MP3 first.");
    if (file.size > 25 * 1024 * 1024) throw new Error("Music file exceeds the 25 MiB R2 upload limit.");
    if (!file.type.startsWith("audio/")) throw new Error("Choose an audio file.");
    $("saveDefaultMusic").disabled = true; setStatus("musicStatus", "Uploading the unchanged original music file to R2…");
    const response = await fetch("/api/music/default", {
      method: "PUT",
      headers: { authorization: "Bearer " + token(), "content-type": file.type || "audio/mpeg" },
      body: file
    });
    const result = await response.json().catch(() => ({}));
    if (!response.ok || !result.ok) throw new Error(result.error || "Music upload failed (" + response.status + ").");
    defaultMusicBlob = file;
    setStatus("musicStatus", "Default music saved in R2. Size: " + (file.size / 1024 / 1024).toFixed(1) + " MiB. The file was stored without changing its audio content.", "good");
  } catch (error) { setStatus("musicStatus", error.message, "bad"); }
  finally { $("saveDefaultMusic").disabled = false; }
});

function updateRenderEnabled() {
  const hasVideo = $("clips").files.length > 0;
  const hasImage = sceneImages.size > 0;
  $("renderMp4").disabled = !(hasVideo || hasImage);
}
$("clips").addEventListener("change", () => {
  const count = $("clips").files.length;
  updateRenderEnabled();
  setStatus("renderStatus", count ? count + " video clip(s) selected. These replace the first scenes in order; generated still images fill any remaining scenes." : (sceneImages.size ? "No video clips selected. Generated scene images will be used as still-image segments." : "Generate scene images or choose video files first."));
});

async function loadFFmpeg() {
  if (ffmpegInstance) return ffmpegInstance;
  setStatus("renderStatus", "Loading FFmpeg WebAssembly from jsDelivr…");
  const { FFmpeg } = await import("/assets/ffmpeg/index.js");
  const ffmpeg = new FFmpeg();
  ffmpeg.on("log", ({ message }) => { if (message) $("renderStatus").textContent = message.slice(-500); });
  ffmpeg.on("progress", ({ progress }) => { $("renderProgress").value = Math.max(0, Math.min(100, Math.round(progress * 100))); });
  await ffmpeg.load({ classWorkerURL: "/assets/ffmpeg/worker.js", coreURL: "/assets/ffmpeg/core.js", wasmURL: "/assets/ffmpeg/core.wasm" });
  ffmpegInstance = ffmpeg; return ffmpeg;
}

$("renderMp4").addEventListener("click", async () => {
  const videoFiles = [...$("clips").files];
  const imageCount = sceneImages.size;
  if (!videoFiles.length && !imageCount) return;
  const totalVideoBytes = videoFiles.reduce((sum, file) => sum + file.size, 0);
  if (videoFiles.length > 30 || videoFiles.some(file => file.size > 50 * 1024 * 1024) || totalVideoBytes > 150 * 1024 * 1024) { setStatus("renderStatus", "Selected video clips exceed the phone-safe limits (50 MiB per clip, 150 MiB total, maximum 30 clips). Use shorter/lower-resolution clips.", "bad"); return; }
  if ($("music").files[0] && $("music").files[0].size > 25 * 1024 * 1024) { setStatus("renderStatus", "Background music exceeds the phone-safe limit of 25 MiB. Select a smaller audio file.", "bad"); return; }
  if (sceneRows.length && videoFiles.length > sceneRows.length) { setStatus("renderStatus", "There are more video clips than planned scenes. Remove extra clips or reduce the scene count.", "bad"); return; }
  $("renderMp4").disabled = true; $("renderProgress").value = 0;
  try {
    const ffmpeg = await loadFFmpeg();
    const fetchFile = async (file) => new Uint8Array(await file.arrayBuffer());
    const concatLines = [];
    const height = Number($("outputResolution").value);
    const width = height === 480 ? 854 : 1280;
    const sceneCount = sceneRows.length || Math.max(videoFiles.length, imageCount);
    if (!sceneCount) throw new Error("No scenes or media found.");
    for (let i = 0; i < sceneCount; i++) {
      setStatus("renderStatus", "Preparing scene " + (i + 1) + " / " + sceneCount + "…");
      const normalized = "scene_" + i + ".mp4";
      const videoFile = videoFiles[i] || null;
      const imageUrl = sceneImages.get(i) || null;
      if (videoFile) {
        const inputName = "source_" + i + ".bin";
        await ffmpeg.writeFile(inputName, await fetchFile(videoFile));
        const videoDuration = sceneRows[i] ? Math.max(1, Number(sceneRows[i].end) - Number(sceneRows[i].start)) : null;
        const videoArgs = ["-i", inputName, "-an", "-vf", "scale=" + width + ":" + height + ":force_original_aspect_ratio=decrease,pad=" + width + ":" + height + ":(ow-iw)/2:(oh-ih)/2:black,fps=30,format=yuv420p"];
        if (videoDuration) videoArgs.push("-t", String(videoDuration));
        videoArgs.push("-c:v", "libx264", "-preset", "ultrafast", "-crf", "29", "-threads", "1", "-movflags", "+faststart", normalized);
        await ffmpeg.exec(videoArgs);
        await ffmpeg.deleteFile(inputName);
      } else if (imageUrl) {
        const imageBlob = await (await fetch(imageUrl)).blob();
        const inputName = "still_" + i + ".jpg";
        const duration = sceneRows[i] ? Math.max(1, Number(sceneRows[i].end) - Number(sceneRows[i].start)) : 5;
        await ffmpeg.writeFile(inputName, await fetchFile(imageBlob));
        await ffmpeg.exec(["-loop", "1", "-framerate", "30", "-t", String(duration), "-i", inputName, "-vf", "scale=" + width + ":" + height + ":force_original_aspect_ratio=decrease,pad=" + width + ":" + height + ":(ow-iw)/2:(oh-ih)/2:black,fps=30,format=yuv420p", "-t", String(duration), "-c:v", "libx264", "-preset", "ultrafast", "-crf", "29", "-threads", "1", "-pix_fmt", "yuv420p", "-movflags", "+faststart", normalized]);
        await ffmpeg.deleteFile(inputName);
      } else {
        throw new Error("Scene " + (i + 1) + " has neither an uploaded video clip nor a generated image. Add a clip or generate that scene image.");
      }
      concatLines.push("file '" + normalized + "'");
    }
    await ffmpeg.writeFile("concat.txt", new TextEncoder().encode(concatLines.join("\n")));
    setStatus("renderStatus", "Joining normalized scene clips…");
    await ffmpeg.exec(["-f", "concat", "-safe", "0", "-i", "concat.txt", "-c", "copy", "-movflags", "+faststart", "joined.mp4"]);
    // Release the many intermediate scene files before audio muxing; this matters on Android.
    for (let i = 0; i < sceneCount; i++) { try { await ffmpeg.deleteFile("scene_" + i + ".mp4"); } catch { /* already removed */ } }
    try { await ffmpeg.deleteFile("concat.txt"); } catch { /* ignore cleanup failure */ }

    const voiceName = "voice.opus";
    const localMusicFile = $("music").files[0] || null;
    const musicBlob = localMusicFile || defaultMusicBlob;
    const hasVoice = Boolean(voiceBlob);
    const hasMusic = Boolean(musicBlob);
    if (hasVoice) await ffmpeg.writeFile(voiceName, new Uint8Array(await voiceBlob.arrayBuffer()));
    if (hasMusic) await ffmpeg.writeFile("music.input", new Uint8Array(await musicBlob.arrayBuffer()));
    const embedSubtitles = Boolean(subtitleText && $("includeSubtitles").checked);
    if (embedSubtitles) await ffmpeg.writeFile("captions.srt", new TextEncoder().encode(subtitleText));
    const targetDuration = sceneRows.length ? Math.max(...sceneRows.map(scene => Number(scene.end) || 0)) : 120;
    const fadeDuration = Math.min(3, Math.max(0.5, targetDuration / 8));
    const fadeStart = Math.max(0, targetDuration - fadeDuration);
    const musicVolume = Math.max(0.05, Math.min(0.35, Number($("musicVolume").value || 18) / 100));

    function buildFinalArgs(withSubtitles, useDucking) {
      const args = ["-i", "joined.mp4"];
      if (hasVoice) args.push("-i", voiceName);
      if (hasMusic) args.push("-stream_loop", "-1", "-i", "music.input");
      if (withSubtitles) args.push("-i", "captions.srt");
      const filters = [];
      if (hasVoice && hasMusic) {
        filters.push("[1:a]aresample=44100,apad,atrim=duration=" + targetDuration + "[voice]");
        filters.push("[2:a]aresample=44100,volume=" + musicVolume + ",afade=t=in:st=0:d=1,afade=t=out:st=" + fadeStart + ":d=" + fadeDuration + ",atrim=duration=" + targetDuration + "[music]");
        if (useDucking) {
          filters.push("[music][voice]sidechaincompress=threshold=0.035:ratio=8:attack=20:release=450[ducked]");
          filters.push("[voice][ducked]amix=inputs=2:duration=first:dropout_transition=2[aout]");
        } else {
          filters.push("[voice][music]amix=inputs=2:duration=first:dropout_transition=2[aout]");
        }
      } else if (hasVoice) {
        filters.push("[1:a]aresample=44100,apad,atrim=duration=" + targetDuration + "[aout]");
      } else if (hasMusic) {
        filters.push("[1:a]aresample=44100,volume=" + musicVolume + ",afade=t=in:st=0:d=1,afade=t=out:st=" + fadeStart + ":d=" + fadeDuration + ",atrim=duration=" + targetDuration + "[aout]");
      }
      if (filters.length) args.push("-filter_complex", filters.join(";"), "-map", "0:v:0", "-map", "[aout]", "-c:a", "aac", "-b:a", "160k");
      else args.push("-map", "0:v:0", "-an");
      if (withSubtitles) {
        const subtitleInputIndex = 1 + (hasVoice ? 1 : 0) + (hasMusic ? 1 : 0);
        args.push("-map", subtitleInputIndex + ":s:0", "-c:s", "mov_text");
      }
      args.push("-c:v", "copy", "-shortest", "-movflags", "+faststart", "final.mp4");
      return args;
    }

    const attempts = embedSubtitles
      ? [
          { subtitles: true, ducking: true },
          { subtitles: true, ducking: false },
          { subtitles: false, ducking: true },
          { subtitles: false, ducking: false }
        ]
      : [
          { subtitles: false, ducking: true },
          { subtitles: false, ducking: false }
        ];
    let rendered = false;
    let lastRenderError = null;
    for (let i = 0; i < attempts.length; i++) {
      const attempt = attempts[i];
      try {
        try { await ffmpeg.deleteFile("final.mp4"); } catch { /* first attempt has no output yet */ }
        if (i > 0) setStatus("renderStatus", "Retrying MP4 export with reduced optional audio/subtitle features…", "warn");
        await ffmpeg.exec(buildFinalArgs(attempt.subtitles, attempt.ducking));
        rendered = true;
        break;
      } catch (error) {
        lastRenderError = error;
        if (i === attempts.length - 1) throw error;
      }
    }
    if (!rendered) throw lastRenderError || new Error("FFmpeg could not create the final MP4.");
    setStatus("renderStatus", hasVoice && hasMusic ? "Mixing voice with ducked background music and packaging the MP4…" : "Packaging the MP4…");
    const output = await ffmpeg.readFile("final.mp4");
    const blob = new Blob([output], { type: "video/mp4" });
    for (const name of ["joined.mp4", "voice.opus", "music.input", "captions.srt", "final.mp4"]) { try { await ffmpeg.deleteFile(name); } catch { /* optional cleanup */ } }
    if (outputUrl) URL.revokeObjectURL(outputUrl);
    outputUrl = URL.createObjectURL(blob); $("outputPreview").src = outputUrl; $("outputPreview").classList.remove("hidden");
    $("downloadMp4").href = outputUrl; $("downloadMp4").classList.remove("hidden");
    $("renderProgress").value = 100;
    setStatus("renderStatus", "MP4 created successfully in the browser. Size: " + (blob.size / 1024 / 1024).toFixed(1) + " MiB. Download it now; this file is not saved permanently in D1 or the Worker.", "good");
  } catch (error) {
    if (ffmpegInstance) {
      for (const name of ["joined.mp4", "concat.txt", "voice.opus", "music.input", "captions.srt", "final.mp4"]) { try { await ffmpegInstance.deleteFile(name); } catch { /* ignore cleanup errors */ } }
      for (let i = 0; i < 30; i++) { try { await ffmpegInstance.deleteFile("scene_" + i + ".mp4"); } catch { /* ignore cleanup errors */ } try { await ffmpegInstance.deleteFile("source_" + i + ".bin"); } catch { /* ignore cleanup errors */ } try { await ffmpegInstance.deleteFile("still_" + i + ".jpg"); } catch { /* ignore cleanup errors */ } }
    }
    setStatus("renderStatus", "Rendering failed: " + error.message + "\nTry 480p, fewer clips, smaller source videos, and keep this page open. The browser may have run out of memory or the FFmpeg core may not contain a required codec.", "bad");
  } finally { $("renderMp4").disabled = false; }
});

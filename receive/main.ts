import { LTDecoder } from "../shared/fountain";
import { fnv1a, parseFrame } from "../shared/protocol";
import { decryptPayload } from "../shared/crypto";
import { unpackEnvelope, extractFiles } from "../shared/envelope";
import { initGgwave, decodeAudio, getSampleRate } from "../shared/audio";
import { decodeImageFile, decodeImageData } from "../shared/qrImage";
import { unzipSync } from "../shared/zip";
import { audioFileToFloatArray } from "../shared/wav";
import { isLiveFrame, unpackLiveFrame } from "../shared/live";

const OVERHEAD_EST = 1.18;

const stepStart = document.getElementById("step-start")!;
const stepReceive = document.getElementById("step-receive")!;
const stepAudioReceive = document.getElementById("step-audio-receive")!;
const startBtn = document.getElementById("start-btn")!;
const listenBtn = document.getElementById("listen-btn")!;
const stopBtn = document.getElementById("stop-btn")!;
const stopAudioBtn = document.getElementById("stop-audio-btn")!;
const codeOverlay = document.getElementById("code-overlay")!;
const privateCodeInput = document.getElementById("private-code") as HTMLInputElement;
const submitCodeBtn = document.getElementById("submit-code")!;
const resultDiv = document.getElementById("result")!;
const audioResultDiv = document.getElementById("audio-result")!;
const progressEl = document.getElementById("progress")!;
const progressLabel = document.getElementById("progress-label")!;
const audioStatus = document.getElementById("audio-receive-status")!;
const metric = (id: string) => document.getElementById(id)!;
const uploadQrBtn = document.getElementById("upload-qr-btn")!;
const uploadQrInput = document.getElementById("upload-qr-input") as HTMLInputElement;
const uploadAudioBtn = document.getElementById("upload-audio-btn")!;
const uploadAudioInput = document.getElementById("upload-audio-input") as HTMLInputElement;
const uploadStatus = document.getElementById("upload-status")!;

// Live receive
const liveReceiveBtn = document.getElementById("live-receive-btn")!;
const stepLiveReceive = document.getElementById("step-live-receive")!;
const liveRecvCameraBtn = document.getElementById("live-recv-camera-btn")!;
const liveRecvMicBtn = document.getElementById("live-recv-mic-btn")!;
const liveRecvCameraView = document.getElementById("live-recv-camera-view")!;
const liveVideo = document.getElementById("live-video") as HTMLVideoElement;
const liveRecvBubble = document.getElementById("live-recv-bubble")!;
const liveRecvBubbleContent = liveRecvBubble.querySelector(".bubble-content") as HTMLElement;
const liveRecvStopBtn = document.getElementById("live-recv-stop")!;

let stream: MediaStream | null = null;
let audioStream: MediaStream | null = null;
let decoder: LTDecoder | null = null;
let sessionId = 0;
let startTs = 0;
let captureGen = 0;
let done = false;
let needsCode = false;
let encryptedPayload: Uint8Array | null = null;
let headerPayloadFnv = 0;
let headerTotalLen = 0;
let audioContext: AudioContext | null = null;

const workers: Worker[] = [];
const busy: boolean[] = [];
const captureTimes: number[] = [];
const decodeTimes: number[] = [];

// --- QR receive (multi‑symbol) ---
startBtn.onclick = () => void startQR();

async function startQR() {
  if (!navigator.mediaDevices?.getUserMedia) {
    alert("Camera requires HTTPS.");
    return;
  }
  stepStart.style.display = "none";
  stepReceive.style.display = "flex";
  stopBtn.style.display = "block";

  const captureWidth = 1280;
  const captureFps = 60;
  const workerCount = 2;

  const base: MediaTrackConstraints = {
    facingMode: "environment",
    width: { ideal: captureWidth },
    height: { ideal: Math.round((captureWidth * 3) / 4) },
  };
  try {
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: false, video: { ...base, frameRate: { exact: captureFps } } });
    } catch {
      stream = await navigator.mediaDevices.getUserMedia({ audio: false, video: { ...base, frameRate: { ideal: captureFps } } });
    }
  } catch (err) {
    statusText(`✗ camera: ${err}`);
    return;
  }
  const video = document.getElementById("video") as HTMLVideoElement;
  video.srcObject = stream;
  await video.play().catch(() => {});

  for (let i = 0; i < workerCount; i++) {
    const w = new Worker(new URL("./worker.ts", import.meta.url), { type: "module" });
    const slot = i;
    w.onmessage = (e) => {
      const { id, bytesList } = e.data; // now an array of Uint8Array
      if (id === -1) return;
      busy[slot] = false;
      if (bytesList && bytesList.length) {
        for (const bytes of bytesList) {
          onDecoded(bytes);
        }
      }
    };
    workers.push(w);
    busy.push(false);
  }

  captureGen++;
  scheduleFrame(captureGen);
  setInterval(updateStats, 500);
  try { await (navigator as any).wakeLock?.request("screen"); } catch {}
}

type VideoRVFC = HTMLVideoElement & { requestVideoFrameCallback?: (cb: () => void) => number };
function scheduleFrame(gen: number) {
  if (done || gen !== captureGen) return;
  const v = document.getElementById("video") as VideoRVFC;
  const next = () => { if (!done && gen === captureGen) { captureFrame(); scheduleFrame(gen); } };
  if (v.requestVideoFrameCallback) v.requestVideoFrameCallback(next);
  else requestAnimationFrame(next);
}

const grab = document.createElement("canvas");
let frameId = 0;
function captureFrame() {
  const video = document.getElementById("video") as HTMLVideoElement;
  const vw = video.videoWidth, vh = video.videoHeight;
  if (!vw || !vh) return;
  captureTimes.push(performance.now());
  const slot = busy.indexOf(false);
  if (slot === -1) return;
  if (grab.width !== vw || grab.height !== vh) { grab.width = vw; grab.height = vh; }
  const ctx = grab.getContext("2d", { willReadFrequently: true })!;
  ctx.drawImage(video, 0, 0);
  const img = ctx.getImageData(0, 0, vw, vh);
  busy[slot] = true;
  workers[slot]!.postMessage({ id: frameId++, buf: img.data.buffer, w: vw, h: vh }, [img.data.buffer]);
}

function onDecoded(bytes: Uint8Array) {
  decodeTimes.push(performance.now());
  const parsed = parseFrame(bytes);
  if (!parsed || done) return;
  const { header, block } = parsed;

  if (!decoder || sessionId !== header.sessionId) {
    decoder = new LTDecoder(header.k, header.blockLen, header.sessionId, header.totalLen);
    sessionId = header.sessionId;
    startTs = performance.now();
    progressEl.style.display = "block";
    progressLabel.style.display = "block";
    needsCode = (header.flags & 1) === 1;
    headerTotalLen = header.totalLen;
    headerPayloadFnv = header.payloadFnv;
    if (needsCode) codeOverlay.style.display = "flex";
  }
  decoder.addFrame(header.seq, block);

  const progress = Math.min(0.99, decoder.framesNew / (decoder.k * OVERHEAD_EST));
  progressEl.innerHTML = `<div style="width:${(progress*100).toFixed(1)}%; height:100%; background:var(--accent); transition:width 0.2s"></div>`;
  progressLabel.textContent = `Receiving… ${(progress*100).toFixed(0)}%`;

  if (decoder.isComplete) {
    encryptedPayload = decoder.assemble()!;
    if (needsCode) return; // wait for code
    finishTransfer(encryptedPayload, false);
  }
}

// --- Audio receive ---
listenBtn.onclick = () => void startAudio();

async function startAudio() {
  if (!navigator.mediaDevices?.getUserMedia) {
    alert("Microphone requires HTTPS.");
    return;
  }
  stepStart.style.display = "none";
  stepAudioReceive.style.display = "flex";
  stopAudioBtn.style.display = "block";
  audioStatus.textContent = "Listening… No signal yet.";

  try {
    // Explicitly disabled: getUserMedia defaults these to ON, and they're
    // built for human voice calls — echo cancellation and noise suppression
    // are specifically designed to detect and remove repetitive non-voice
    // tones, which is exactly what a ggwave chirp looks like to them. With
    // them on, a human ear hears the chirp fine but the decoder often
    // never sees a clean enough signal. autoGainControl is also disabled
    // since ggwave's FSK decoding is sensitive to amplitude changes.
    audioStream = await navigator.mediaDevices.getUserMedia({
      audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false },
      video: false,
    });
  } catch (err) {
    audioStatus.textContent = "✗ Microphone permission denied.";
    return;
  }

  try {
    audioContext = new AudioContext();
    if (audioContext.state === "suspended") await audioContext.resume();
    await initGgwave(audioContext.sampleRate);
  } catch (err) {
    audioStatus.textContent = `✗ Couldn't start audio: ${err instanceof Error ? err.message : err}`;
    return;
  }
  const sampleRate = audioContext.sampleRate;
  const source = audioContext.createMediaStreamSource(audioStream);
  const scriptNode = audioContext.createScriptProcessor(4096, 1, 1);
  source.connect(scriptNode);
  scriptNode.connect(audioContext.destination);

  let accumulated: Float32Array = new Float32Array(0);
  let lastDecode = performance.now();
  const maxSamples = sampleRate * 5; // keep at most last 5s — ggwave messages are short

  scriptNode.onaudioprocess = (e) => {
    if (done) return;
    const input = e.inputBuffer.getChannelData(0);
    const newArr = new Float32Array(accumulated.length + input.length);
    newArr.set(accumulated);
    newArr.set(input, accumulated.length);
    accumulated = newArr.length > maxSamples
      ? newArr.subarray(newArr.length - maxSamples)
      : newArr;

    // Attempt decode every ~300ms
    if (performance.now() - lastDecode > 300) {
      lastDecode = performance.now();
      try {
        const res = decodeAudio(accumulated);
        if (res) {
          onAudioDecoded(res);
          done = true;
          scriptNode.disconnect();
          audioContext?.close();
        }
      } catch {}
    }
  };

  stopAudioBtn.onclick = () => {
    done = true;
    scriptNode.disconnect();
    audioContext?.close();
    audioStream?.getTracks().forEach(t => t.stop());
    stepStart.style.display = "block";
    stepAudioReceive.style.display = "none";
  };
}

async function onAudioDecoded(payloadWithFlag: Uint8Array) {
  if (payloadWithFlag.length < 1) return;
  const flags = payloadWithFlag[0]!;
  const payload = payloadWithFlag.subarray(1);
  if (flags & 1) {
    // private: show code overlay
    codeOverlay.style.display = "flex";
    privateCodeInput.value = "";
    // Wait for code submit
    submitCodeBtn.onclick = async () => {
      const code = privateCodeInput.value.trim();
      if (!code) return;
      try {
        const plain = await decryptPayload(payload, code);
        codeOverlay.style.display = "none";
        finishAudio(plain);
      } catch {
        alert("That code doesn't match — nothing was saved. Ask the sender to repeat it.");
      }
    };
  } else {
    finishAudio(payload);
  }
}

function finishAudio(plainPayload: Uint8Array) {
  audioStatus.textContent = "Audio received ✓";
  try {
    const text = new TextDecoder().decode(plainPayload);
    audioResultDiv.innerHTML = "";
    const blob = new Blob([text], { type: "text/plain" });
    renderFileResult({ name: "message.txt", blob }, audioResultDiv);
  } catch (err) {
    audioResultDiv.textContent = `✗ Couldn't read that message: ${err}`;
  }
}

// --- Shared result rendering (QR & audio) ---
function finishTransfer(payload: Uint8Array, wasEncrypted: boolean) {
  done = true;
  captureGen++;
  stream?.getTracks().forEach(t => t.stop());
  stopBtn.style.display = "none";
  progressEl.innerHTML = `<div style="width:100%; height:100%; background:var(--success)"></div>`;
  progressLabel.textContent = "Transfer complete ✓";
  const seconds = (performance.now() - startTs) / 1000;
  const fnvOk = fnv1a(payload) === headerPayloadFnv;
  statusText(`Transfer complete · ${(headerTotalLen/1024).toFixed(0)} KB in ${seconds.toFixed(1)}s · hash ${fnvOk ? "✓" : "MISMATCH"}`);
  try {
    const { metadata, payload: content } = unpackEnvelope(payload);
    const files = extractFiles(metadata, content);
    resultDiv.innerHTML = "";
    files.forEach(f => renderFileResult(f, resultDiv));
  } catch (err) {
    resultDiv.textContent = `✗ Failed to unpack: ${err}`;
  }
}

function renderFileResult(f: { name: string; blob: Blob }, container: HTMLElement) {
  const url = URL.createObjectURL(f.blob);
  const isText = f.blob.type === "text/plain";
  const wrapper = document.createElement("div");
  wrapper.className = isText ? "chat-bubble" : "result-item";

  if (isText) {
    f.blob.text().then(text => {
      wrapper.innerHTML = `<div class="bubble-content">${escapeHtml(text)}</div>`;
      const dlBtn = document.createElement("a");
      dlBtn.href = url;
      dlBtn.download = f.name;
      dlBtn.className = "btn";
      dlBtn.textContent = "Download as .txt";
      wrapper.appendChild(dlBtn);
    });
  } else {
    const ext = f.name.split('.').pop()?.toLowerCase();
    const isImage = f.blob.type.startsWith("image/");
    const isVideo = f.blob.type.startsWith("video/");
    const isApk = f.blob.type === "application/vnd.android.package-archive" || ext === "apk";
    if (isImage) {
      const img = document.createElement("img");
      img.src = url; img.style.maxWidth = "200px"; img.style.borderRadius = "6px";
      wrapper.appendChild(img);
    } else if (isVideo) {
      const vid = document.createElement("video");
      vid.src = url; vid.controls = true; vid.style.maxWidth = "200px";
      wrapper.appendChild(vid);
    } else {
      wrapper.innerHTML = `<span style="font-size:2rem">📄</span>`;
    }
    const info = document.createElement("div");
    info.style.flex = "1";
    info.innerHTML = `<strong>${f.name}</strong><br><span style="color:var(--muted);font-size:0.85rem">${formatSize(f.blob.size)}</span>`;
    wrapper.appendChild(info);
    const dlBtn = document.createElement("a");
    dlBtn.href = url;
    dlBtn.download = f.name;
    dlBtn.className = "btn";
    dlBtn.textContent = isApk ? "Install app" : "Download";
    wrapper.appendChild(dlBtn);
  }
  container.appendChild(wrapper);
}

function escapeHtml(text: string) {
  const d = document.createElement("div");
  d.textContent = text;
  return d.innerHTML;
}

function statusText(msg: string) {
  const el = document.createElement("p");
  el.className = "hint";
  el.textContent = msg;
  resultDiv.parentNode?.insertBefore(el, resultDiv);
}

function updateStats() {
  if (done) return;
  const now = performance.now();
  const prune = (a: number[]) => { while (a.length && a[0]! < now-2000) a.shift(); };
  prune(captureTimes); prune(decodeTimes);
  metric("m-cap").textContent = (captureTimes.length / 2).toFixed(0);
  metric("m-dec").textContent = (decodeTimes.length / 2).toFixed(1);
  if (!decoder) return;
  const elapsed = (now - startTs)/1000;
  const kbs = (decoder.framesNew * decoder.blockLen) / OVERHEAD_EST / 1024 / Math.max(0.1, elapsed);
  metric("m-rate").textContent = `${kbs.toFixed(1)} KB/s`;
  metric("m-time").textContent = elapsed.toFixed(0) + "s";
  metric("m-frames").textContent = `${decoder.framesNew}/${decoder.framesDup}`;
  metric("m-k").textContent = String(decoder.k);
}

stopBtn.addEventListener("click", () => {
  done = true;
  captureGen++;
  stream?.getTracks().forEach(t => t.stop());
  stepStart.style.display = "block";
  stepReceive.style.display = "none";
});

function formatSize(b: number) {
  if (b < 1024) return `${b} B`;
  if (b < 1048576) return `${(b/1024).toFixed(1)} KB`;
  return `${(b/1048576).toFixed(2)} MB`;
}

// --- Upload QR image(s) or a .zip of them ---
uploadQrBtn.addEventListener("click", () => uploadQrInput.click());
uploadQrInput.addEventListener("change", async () => {
  const files = Array.from(uploadQrInput.files ?? []);
  if (!files.length) return;
  stepStart.style.display = "none";
  stepReceive.style.display = "flex";
  uploadStatus.style.display = "block";
  uploadStatus.textContent = "Decoding uploaded file(s)…";

  try {
    const images: { name: string; data: Uint8Array }[] = [];
    for (const f of files) {
      if (f.name.toLowerCase().endsWith(".zip")) {
        const buf = new Uint8Array(await f.arrayBuffer());
        const unzipped = unzipSync(buf);
        for (const [name, data] of Object.entries(unzipped)) {
          images.push({ name, data: data as Uint8Array });
        }
      } else {
        images.push({ name: f.name, data: new Uint8Array(await f.arrayBuffer()) });
      }
    }
    let decodedCount = 0;
    for (const img of images) {
      const asFile = new File([img.data as BlobPart], img.name);
      const bytes = await decodeImageFile(asFile);
      if (bytes) {
        decodedCount++;
        onDecoded(bytes); // exact same per-frame handler the camera path uses
      }
    }
    uploadStatus.textContent = decodedCount
      ? `Decoded ${decodedCount}/${images.length} image(s).`
      : "✗ Couldn't read any QR codes in the upload.";
  } catch (err) {
    uploadStatus.textContent = `✗ Couldn't process upload: ${err}`;
  }
  uploadQrInput.value = "";
});

// --- Upload an audio file ---
uploadAudioBtn.addEventListener("click", () => uploadAudioInput.click());
uploadAudioInput.addEventListener("change", async () => {
  const file = uploadAudioInput.files?.[0];
  if (!file) return;
  stepStart.style.display = "none";
  stepAudioReceive.style.display = "flex";
  audioStatus.textContent = "Decoding uploaded audio…";
  try {
    await initGgwave();
    const sampleRate = getSampleRate();
    const samples = await audioFileToFloatArray(file, sampleRate);
    const res = decodeAudio(samples);
    if (res) {
      void onAudioDecoded(res);
    } else {
      audioStatus.textContent = "✗ Couldn't detect a message in that audio file.";
    }
  } catch (err) {
    audioStatus.textContent = `✗ ${err}`;
  }
  uploadAudioInput.value = "";
});

// --- Live receive (separate, self-contained — does not touch the normal
// fountain-transfer flow above) ---
let liveRecvMode: "camera" | "mic" = "camera";
let liveRecvActive = false;
let liveRecvStream: MediaStream | null = null;
let liveRecvAudioStream: MediaStream | null = null;
let liveRecvAudioContext: AudioContext | null = null;
let liveRecvScriptNode: ScriptProcessorNode | null = null;
let liveRecvPollTimer: ReturnType<typeof setInterval> | null = null;

liveReceiveBtn.addEventListener("click", () => {
  stepStart.style.display = "none";
  stepLiveReceive.style.display = "flex";
  liveRecvActive = true;
  void startLiveCamera();
});

liveRecvCameraBtn.addEventListener("click", () => {
  if (liveRecvMode === "camera") return;
  liveRecvMode = "camera";
  liveRecvCameraBtn.classList.add("selected");
  liveRecvMicBtn.classList.remove("selected");
  stopLiveMic();
  void startLiveCamera();
});
liveRecvMicBtn.addEventListener("click", () => {
  if (liveRecvMode === "mic") return;
  liveRecvMode = "mic";
  liveRecvMicBtn.classList.add("selected");
  liveRecvCameraBtn.classList.remove("selected");
  stopLiveCamera();
  void startLiveMic();
});

async function startLiveCamera() {
  liveRecvCameraView.style.display = "block";
  try {
    liveRecvStream = await navigator.mediaDevices.getUserMedia({
      video: { facingMode: "environment" }, audio: false,
    });
  } catch {
    liveRecvBubbleContent.textContent = "✗ Camera permission denied.";
    return;
  }
  liveVideo.srcObject = liveRecvStream;
  await liveVideo.play().catch(() => {});
  const canvas = document.createElement("canvas");
  liveRecvPollTimer = setInterval(async () => {
    if (!liveRecvActive || liveRecvMode !== "camera") return;
    const vw = liveVideo.videoWidth, vh = liveVideo.videoHeight;
    if (!vw || !vh) return;
    canvas.width = vw; canvas.height = vh;
    const ctx = canvas.getContext("2d", { willReadFrequently: true })!;
    ctx.drawImage(liveVideo, 0, 0);
    const imgData = ctx.getImageData(0, 0, vw, vh);
    try {
      const bytes = await decodeImageData(imgData);
      if (bytes && isLiveFrame(bytes)) {
        liveRecvBubbleContent.textContent = unpackLiveFrame(bytes);
      }
    } catch {}
  }, 400); // live text doesn't need camera-speed polling
}

function stopLiveCamera() {
  if (liveRecvPollTimer) { clearInterval(liveRecvPollTimer); liveRecvPollTimer = null; }
  liveRecvStream?.getTracks().forEach(t => t.stop());
  liveRecvStream = null;
  liveRecvCameraView.style.display = "none";
}

async function startLiveMic() {
  try {
    // Same fix as the main audio-receive path — see comment there.
    liveRecvAudioStream = await navigator.mediaDevices.getUserMedia({
      audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false },
      video: false,
    });
  } catch {
    liveRecvBubbleContent.textContent = "✗ Microphone permission denied.";
    return;
  }
  let sampleRate: number;
  try {
    liveRecvAudioContext = new AudioContext();
    if (liveRecvAudioContext.state === "suspended") await liveRecvAudioContext.resume();
    await initGgwave(liveRecvAudioContext.sampleRate);
    sampleRate = liveRecvAudioContext.sampleRate;
  } catch (err) {
    liveRecvBubbleContent.textContent = `✗ ${err instanceof Error ? err.message : err}`;
    return;
  }
  const source = liveRecvAudioContext.createMediaStreamSource(liveRecvAudioStream);
  liveRecvScriptNode = liveRecvAudioContext.createScriptProcessor(4096, 1, 1);
  source.connect(liveRecvScriptNode);
  liveRecvScriptNode.connect(liveRecvAudioContext.destination);

  let accumulated = new Float32Array(0);
  let lastDecode = performance.now();
  const maxSamples = sampleRate * 5;

  liveRecvScriptNode.onaudioprocess = (e) => {
    if (!liveRecvActive || liveRecvMode !== "mic") return;
    const input = e.inputBuffer.getChannelData(0);
    const newArr = new Float32Array(accumulated.length + input.length);
    newArr.set(accumulated);
    newArr.set(input, accumulated.length);
    accumulated = newArr.length > maxSamples ? newArr.subarray(newArr.length - maxSamples) : newArr;

    if (performance.now() - lastDecode > 300) {
      lastDecode = performance.now();
      try {
        const res = decodeAudio(accumulated);
        if (res && isLiveFrame(res)) {
          liveRecvBubbleContent.textContent = unpackLiveFrame(res);
          accumulated = new Float32Array(0); // avoid immediately re-decoding the same chirp
        }
      } catch {}
    }
  };
}

function stopLiveMic() {
  liveRecvScriptNode?.disconnect();
  liveRecvScriptNode = null;
  liveRecvAudioContext?.close();
  liveRecvAudioContext = null;
  liveRecvAudioStream?.getTracks().forEach(t => t.stop());
  liveRecvAudioStream = null;
}

liveRecvStopBtn.addEventListener("click", () => {
  liveRecvActive = false;
  stopLiveCamera();
  stopLiveMic();
  stepLiveReceive.style.display = "none";
  stepStart.style.display = "block";
  liveRecvBubbleContent.textContent = "Waiting for live text…";
});

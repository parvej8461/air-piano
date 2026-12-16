import { createHandLandmarker } from './handTracking.js';
import { PianoAudio } from './audio.js';
import { StringInstrument, drawDraft, midiToName, MAX_STRINGS } from './strings.js';

const TIP_IDS = [8, 12, 16, 20];
const PINCH_START_RATIO = 0.35;
const PINCH_END_RATIO = 0.55;
const PLUCK_MIN_SPEED = 250;
const DRAW_MIN_LENGTH = 100;

const video = document.getElementById('camera');
const overlay = document.getElementById('overlay');
const ctx = overlay.getContext('2d');
const startScreen = document.getElementById('startScreen');
const errorScreen = document.getElementById('errorScreen');
const startBtn = document.getElementById('startBtn');
const loadStatus = document.getElementById('loadStatus');
const hud = document.getElementById('hud');
const hint = document.getElementById('hint');
const stats = document.getElementById('stats');
const clearBtn = document.getElementById('clearBtn');
const muteBtn = document.getElementById('muteBtn');

const audio = new PianoAudio();
const instrument = new StringInstrument();
let landmarker = null;
let lastVideoTime = -1;
let lastFrameTime = 0;
let draft = null;
const hands = new Map();

startBtn.addEventListener('click', start);
clearBtn.addEventListener('click', () => {
  instrument.clear();
  updateStats();
  hint.textContent = 'Pinch thumb + index and move to draw a string, then swipe a fingertip across it to play';
});
muteBtn.addEventListener('click', () => {
  audio.setMuted(!audio.muted);
  muteBtn.textContent = audio.muted ? 'Unmute' : 'Mute';
});

async function start() {
  startBtn.disabled = true;
  try {
    loadStatus.textContent = 'Loading piano samples…';
    try {
      await audio.loadSamples((done, total) => {
        loadStatus.textContent = `Loading piano samples… ${done}/${total}`;
      });
    } catch (err) {
      console.warn('Piano samples unavailable, using synth fallback', err);
      loadStatus.textContent = 'Piano samples unavailable — using built-in synth';
    }

    loadStatus.textContent = 'Loading hand tracking model…';
    landmarker = await createHandLandmarker();

    loadStatus.textContent = 'Starting camera…';
    const stream = await navigator.mediaDevices.getUserMedia({
      video: { facingMode: 'user', width: { ideal: 1280 }, height: { ideal: 720 } },
      audio: false,
    });
    video.srcObject = stream;
    await new Promise((resolve) => {
      if (video.readyState >= 2) return resolve();
      video.onloadedmetadata = resolve;
    });
    await video.play();

    overlay.width = video.videoWidth;
    overlay.height = video.videoHeight;

    startScreen.classList.add('hidden');
    hud.classList.remove('hidden');
    lastFrameTime = performance.now();
    requestAnimationFrame(loop);
  } catch (err) {
    console.error(err);
    showError(`Could not start: ${err.message}. Camera access and an internet connection (for the model) are required.`);
    startBtn.disabled = false;
  }
}

function showError(message) {
  errorScreen.textContent = message;
  errorScreen.classList.remove('hidden');
}

function loop(now) {
  if (video.readyState >= 2 && video.currentTime !== lastVideoTime) {
    lastVideoTime = video.currentTime;
    const dtSec = Math.min(0.1, (now - lastFrameTime) / 1000);
    lastFrameTime = now;
    try {
      const result = landmarker.detectForVideo(video, now);
      handleHands(result, now, dtSec);
    } catch (err) {
      console.error('Detection failed', err);
    }
  }
  render(now);
  requestAnimationFrame(loop);
}

function handleHands(result, now, dtSec) {
  const seen = new Set();
  const allLandmarks = result.landmarks || [];
  const handednesses = result.handednesses || result.handedness || [];

  for (let i = 0; i < allLandmarks.length; i++) {
    const landmarks = allLandmarks[i];
    const label = handednesses[i]?.[0]?.categoryName ?? `hand${i}`;
    seen.add(label);

    const state = getState(label);
    const px = landmarks.map((p) => ({ x: p.x * overlay.width, y: p.y * overlay.height }));
    state.frame = px;

    const handSize = Math.max(20, dist(px[0], px[9]));
    const pinchRatio = dist(px[4], px[8]) / handSize;
    const pinching = state.pinching ? pinchRatio < PINCH_END_RATIO : pinchRatio < PINCH_START_RATIO;

    if (pinching && !state.pinching) {
      state.pinching = true;
      if (!draft) {
        draft = { handLabel: label, points: [midpoint(px[4], px[8])] };
      }
    }

    if (pinching && draft && draft.handLabel === label) {
      const p = midpoint(px[4], px[8]);
      const lastPoint = draft.points[draft.points.length - 1];
      if (dist(p, lastPoint) >= 4) draft.points.push(p);
    }

    if (!pinching && state.pinching) {
      state.pinching = false;
      if (draft && draft.handLabel === label) {
        finishDraft();
      }
    }

    const suppressPluck = state.pinching || (draft && draft.handLabel === label);
    if (!suppressPluck) detectPlucks(state, now, dtSec);
  }

  for (const label of hands.keys()) {
    if (!seen.has(label)) {
      if (draft && draft.handLabel === label) finishDraft();
      hands.delete(label);
    }
  }

  updateHint();
}

function detectPlucks(state, now, dtSec) {
  for (const tipId of TIP_IDS) {
    const raw = state.frame[tipId];
    const prev = state.tips.get(tipId);
    if (!prev) {
      state.tips.set(tipId, { ...raw });
      continue;
    }
    const cur = { x: prev.x + (raw.x - prev.x) * 0.6, y: prev.y + (raw.y - prev.y) * 0.6 };
    state.tips.set(tipId, cur);

    const moveDist = dist(prev, cur);
    const speed = moveDist / Math.max(dtSec, 0.001);
    if (moveDist < 5 || speed < PLUCK_MIN_SPEED) continue;

    const string = instrument.findPluck(prev, cur, now);
    if (string) {
      const velocity = Math.min(1, Math.max(0.2, (speed - PLUCK_MIN_SPEED) / 2200));
      instrument.pluck(string, cur, velocity, now, audio);
    }
  }
}

function finishDraft() {
  const points = draft.points;
  draft = null;
  if (points.length < 2) return;
  let length = 0;
  for (let i = 1; i < points.length; i++) length += dist(points[i - 1], points[i]);
  if (length < DRAW_MIN_LENGTH) return;
  if (instrument.isFull) {
    hint.textContent = `Maximum ${MAX_STRINGS} strings — clear some to draw more`;
    return;
  }
  const string = instrument.addString(points);
  updateStats();
  hint.textContent = `String added: ${midiToName(string.midi)}`;
}

function getState(label) {
  let state = hands.get(label);
  if (!state) {
    state = { pinching: false, tips: new Map(), frame: null };
    hands.set(label, state);
  }
  return state;
}

function updateHint() {
  if (draft) return;
  if (instrument.strings.length === 0) {
    hint.textContent = 'Pinch thumb + index and move to draw a string, then swipe a fingertip across it to play';
  }
}

function updateStats() {
  const notes = instrument.strings.map((s) => midiToName(s.midi)).join(' ');
  stats.textContent = `Strings ${instrument.strings.length}/${MAX_STRINGS}${notes ? ' · ' + notes : ''}`;
}

function render(now) {
  ctx.clearRect(0, 0, overlay.width, overlay.height);
  instrument.draw(ctx, now);
  if (draft) drawDraft(ctx, draft.points);

  for (const state of hands.values()) {
    if (!state.frame) continue;
    for (const tipId of TIP_IDS) {
      const p = state.frame[tipId];
      ctx.save();
      ctx.fillStyle = 'rgba(255, 255, 255, 0.85)';
      ctx.shadowColor = '#6cf';
      ctx.shadowBlur = 12;
      ctx.beginPath();
      ctx.arc(p.x, p.y, 6, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
    if (state.pinching) {
      ctx.save();
      ctx.strokeStyle = 'rgba(140, 220, 255, 0.9)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(state.frame[4].x, state.frame[4].y);
      ctx.lineTo(state.frame[8].x, state.frame[8].y);
      ctx.stroke();
      ctx.restore();
    }
  }
}

function dist(a, b) {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

function midpoint(a, b) {
  return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
}

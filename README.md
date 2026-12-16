# Air Piano

Draw glowing strings in the air with your hands, then pluck them like a harp — all through your webcam, no install required.

## How it works

1. **Start** — open the app and allow camera access. Video is mirrored, from your own point of view.
2. **Draw a string** — pinch your thumb and index finger together and move your hand. The traced path becomes a glowing string floating over the video. Strings are tuned to a C-major pentatonic scale (C4, D4, E4, G4, A4 … up to C6, max 11 strings), so anything you play sounds musical.
3. **Play** — swipe any fingertip quickly across a string to pluck it. Faster swipes play louder. Plucked strings visibly vibrate.

## Running it

The app is fully static — any static file server works. Camera access requires a secure context, so use `localhost` or HTTPS:

```bash
python3 -m http.server 8000
# then open http://localhost:8000
```

Or host it on GitHub Pages, Netlify, Vercel, etc.

Hand tracking and audio run entirely on-device; the only network requests are for the MediaPipe model files and the piano samples, loaded once from CDNs.

## Tech

- [MediaPipe Hand Landmarker](https://ai.google.dev/edge/mediapipe/solutions/vision/hand_landmarker) (WASM, GPU when available) — 21-point hand tracking at video frame rate
- Pinch detection with hysteresis (thumb–index distance normalized by hand size)
- Segment-intersection pluck detection on smoothed fingertip trajectories, with per-string cooldowns
- [Web Audio API](https://developer.mozilla.org/en-US/docs/Web/API/Web_Audio_API) sampler playing real piano recordings ([Salamander piano samples](https://tonejs.github.io/audio/salamander/), via the Tone.js audio CDN), pitch-shifted per note — with a built-in synth fallback if samples can't load

## Project layout

```
index.html        page shell and overlays
style.css         fullscreen camera stage, neon HUD
js/main.js        camera loop, pinch/draw state machine, pluck wiring
js/handTracking.js  MediaPipe HandLandmarker setup
js/strings.js     string model, geometry, vibration rendering
js/audio.js       piano sampler + synth fallback
```

## Browser support

Tested against modern Chrome and Edge (best WASM/GPU support). Firefox and Safari work but may run tracking on CPU.

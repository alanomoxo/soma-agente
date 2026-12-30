---
name: librosa-beat-sync
description: Analyse music with librosa (tempo, beats, onsets, energy and frequency bands) and turn the times into keyframes, markers or cuts, so animation hits the beat in After Effects, Blender, Cinema 4D or Cavalry. Use when the user wants animation, cuts, pulses or text synced to music or sound.
version: 1
---

# Beat sync with librosa

librosa is a Python library (`pip install librosa`, which brings numpy, scipy and soundfile). Ask before installing. Run the analysis where Python runs (Blender or Cinema 4D scripting with a Python that has librosa, or a system Python through `subprocess`), save the result as JSON next to the audio, then apply it in the program.

Convert MP3, M4A or video to WAV first with the `ffmpeg` skill (`-vn -ac 1 -ar 22050`): loading is faster and needs no extra codecs.

## Analysis script

```python
import json, sys
import numpy as np
import librosa

path = sys.argv[1]
y, sr = librosa.load(path, sr=None, mono=True)
tempo, beats = librosa.beat.beat_track(y=y, sr=sr, units="time")
tempo = float(np.atleast_1d(tempo)[0])          # librosa 0.10+ returns an array
onsets = librosa.onset.onset_detect(y=y, sr=sr, units="time", backtrack=True)

hop = 512
rms = librosa.feature.rms(y=y, hop_length=hop)[0]
times = librosa.times_like(rms, sr=sr, hop_length=hop)
rms = rms / (rms.max() or 1)

# Low / mid / high band energy, for kick, snare and hats driven motion
S = np.abs(librosa.stft(y, hop_length=hop))
freqs = librosa.fft_frequencies(sr=sr)
def band(lo, hi):
    e = S[(freqs >= lo) & (freqs < hi)].mean(axis=0)
    return e / (e.max() or 1)
low, mid, high = band(20, 150), band(150, 2000), band(2000, sr / 2)

step = 2  # keep every 2nd analysis frame (~23 ms at 44.1 kHz)
out = {
    "duration": float(len(y) / sr), "tempo": tempo,
    "beats": [round(float(t), 3) for t in beats],
    "downbeats_estimate": [round(float(t), 3) for t in beats[::4]],
    "onsets": [round(float(t), 3) for t in onsets],
    "energy": [[round(float(t), 3), round(float(v), 3)] for t, v in zip(times[::step], rms[::step])],
    "bands": {k: [round(float(v), 3) for v in b[::step]] for k, b in (("low", low), ("mid", mid), ("high", high))},
    "band_times": [round(float(t), 3) for t in times[::step]],
}
json.dump(out, open(path + ".beats.json", "w"), indent=1)
print(tempo, len(beats), "beats", len(onsets), "onsets")
```

librosa does not detect downbeats; `downbeats_estimate` assumes 4/4 starting on the first beat. Check it against the music and shift by one to three beats if the accent is elsewhere.

## Applying the times

Frame of a time: `frame = round(t * fps)` (plus the comp or scene start frame). Avoid keys closer than two frames apart; merge them.

- After Effects: set_keyframes on the property with times in seconds (scale pulse: 100 → 112 on the beat, back to 100 four frames later; use apply_ease_curve with a fast attack and slower release). For continuous motion from energy, write a few hundred keys from `energy` or use the built-in Animation > Keyframe Assistant > Convert Audio to Keyframes and link with an expression. Add comp markers at the downbeats so the user sees the grid.
- Blender: keyframe_insert at each beat frame on the driving property (scale, emission strength, a shape key); for continuous motion, keyframe the energy curve on a custom property and drive other values from it. Timeline markers at downbeats (`scene.timeline_markers.new`).
- Cinema 4D: keys on the parameter at each beat frame through the scripting tool.
- Cavalry: keyframes at the beat frames on the attribute.

## Musical choices

- Big changes (cuts, scene changes, logo hits) on downbeats; small accents (pulses, flickers) on beats; texture (jitter, particles) from `high` energy; weight and camera shake from `low`.
- Let the motion anticipate: start the move 2–4 frames before the beat so the peak lands on it.
- Not every beat: pick a pattern (every beat for 2 bars, then half time) so the piece breathes.

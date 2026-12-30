---
name: whisperx-captions
description: Make captions and word-by-word kinetic subtitles with WhisperX (speech to text with millisecond word timings), as SRT, VTT or JSON, then build them as text layers in After Effects, captions in Premiere Pro or strips in Blender. Use when the user wants subtitles, captions, karaoke-style highlighting or text timed to speech.
version: 1
---

# Captions with WhisperX

WhisperX transcribes with Whisper and then aligns every word to the audio, so each word has a start and an end time. It is a Python package (`pip install whisperx`, with PyTorch; FFmpeg on the PATH; a GPU makes it much faster, CPU works with `--compute_type int8`). Ask before installing.

Soma itself transcribes attached audio with whisper.cpp when it is installed, but only in sentence-sized pieces. Use WhisperX when the user needs per-word timing (karaoke captions, kinetic type, cuts on words).

## Transcribe

```
whisperx audio.wav --model large-v3 --language pt --output_format all --output_dir legendas
whisperx audio.wav --model small --language pt --device cpu --compute_type int8 --output_format json --output_dir legendas
```

- `--language pt` (or `en`, `es`…) avoids a wrong guess on short clips.
- `--output_format srt|vtt|json|all`; the JSON has `segments[].words[]` with `word`, `start`, `end`, `score`.
- `--highlight_words True` makes an SRT that underlines the word being spoken.
- `--max_line_width 32 --max_line_count 2` keeps lines short for vertical video.
- Speaker labels need `--diarize` and a Hugging Face token the user provides; never invent one.

Python API, when a script is better:

```python
import whisperx
device = "cpu"  # or "cuda"
audio = whisperx.load_audio("audio.wav")
model = whisperx.load_model("small", device, compute_type="int8", language="pt")
result = model.transcribe(audio, batch_size=8)
align_model, meta = whisperx.load_align_model(language_code=result["language"], device=device)
result = whisperx.align(result["segments"], align_model, meta, audio, device, return_char_alignments=False)
words = [w for s in result["segments"] for w in s.get("words", []) if "start" in w]
```

A few words (numbers, names) can come back without times; give them the end of the previous word and the start of the next.

## Building the captions

Group words into caption chunks of 1–4 words (vertical social) or one line of up to ~32 characters (horizontal), breaking at punctuation and pauses longer than 0.3 s. Keep each chunk on screen at least 0.6 s.

- After Effects: one text layer per chunk (create_text_layer) with in and out points at the chunk's first word start and last word end; animate the entrance in 3–5 frames (scale 90 → 100 and opacity, apply_ease_curve). For karaoke highlighting, a Text Animator with a range selector keyed per word, or a fill colour change keyed at each word's start. Put them in a "Legendas" precomp.
- Premiere Pro: import the SRT as a caption track and style it with the user's font.
- Blender: one text strip per chunk in the Video Sequencer, or 3D text objects with visibility keys for kinetic type.
- Burned into the final video: the `ffmpeg` skill (subtitles filter).

## Quality

- Read the transcript back to the user for names, brands and numbers before styling; correct the text, keep the times.
- Safe area: captions in the lower third, above platform UI on vertical video (keep 250–300 px clear at the bottom of 1080×1920).
- High contrast: white or the brand colour with a dark outline or a soft box; at least 48 px tall at 1080×1920.

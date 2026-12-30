---
name: soma-motion-pipeline
description: Plan and run an animation from reference to delivery (Recreate, Style, Animate, Sound, Publish) across After Effects, Blender, Cinema 4D, Figma and Cavalry, choosing the right skill and tool for each step. Use when the user asks for a complete animation, video, motion piece or social post, or asks which tool or skill to use.
version: 1
---

# Motion pipeline: Recreate → Style → Animate → Sound → Publish

Use this as the map for a whole piece. Each step names the skills to read (soma_read_skill) and, when one is not installed, the catalog entry to install (soma_install_skill with `catalog`). Read only the skill the next decision needs; do not load everything up front.

Start by saying in one or two lines what you will deliver (format, length, frame rate, aspect ratio) and which program does each part. Defaults when the user says nothing: 1920×1080 at 30 fps for horizontal, 1080×1920 for vertical social, 10–15 s for a social loop or sting.

## 1. Recreate (when there is a reference)

- A video, gif or screen recording attached to the chat arrives as timestamped frames. Measure from them before animating: when each element enters and leaves, how far it moves, how the speed changes (ease in, overshoot, settle). Write those numbers down as a beat list.
- Skill `reanimate` (catalog `reanimate`): the full method for frame-by-frame cloning and verification. It is written for web code; in After Effects or Blender use its measuring and verification method with the program's own keyframe and preview tools.
- Verify against the reference with the program's preview tool (After Effects preview_frames, Blender preview_viewport) at the same timestamps, and fix the largest difference first.

## 2. Style

- Skill `mg-styles-15` (catalog `mg-styles-15`): 15 named motion styles with their full prompts; pick one and keep its signature features.
- Skill `huashu-art-motion` (catalog `huashu-art-motion`): animating paintings and illustrations in art styles (its instructions are in Chinese; translate what you use).
- Skill `motionmaxxing` (catalog `motionmaxxing`): art direction for promos and launch films so they do not look generic.
- State the palette (3–5 colours), type and texture before building, and keep them consistent.

## 3. Animate

- Principles for any program: skill `motion-design` (catalog `motion-design`): timing, easing, choreography, anticipation, follow-through.
- After Effects: the dedicated tools (set_keyframes, apply_ease_curve, set_expression, create_control_layer, precompose_layers) before execute_script.
- Blender: the `blender-*` skills, starting with `blender-core` (catalog `blender-skills`, shown only in Blender): animation, camera framing, lighting, simulation, rendering, geometry nodes.
- Code-made films (React, HTML, Python): skills `remotion-best-practices` and the other `remotion-*` (catalog `remotion`), `cinetic` and `cinetic-studio` (catalog `cinetic`), `anidoodle` (catalog `anidoodle`), `manim` for maths and diagrams. These need Node or Python on the computer and a place to run them; say so before choosing that route.
- Particles: skill `three-quarks` (web) or the program's own particle system.
- Finishing look (bloom, grain, chromatic aberration, depth of field, vignette): skill `react-postprocessing`, which also maps each effect to After Effects and Blender.
- Expose the few values the user will want to tweak (speed, colour, size, delay) as controls: skill `tweakpane` (web) or a control layer with sliders in After Effects.

## 4. Sound

- Find music and sound effects with a licence: skill `openverse-audio`. Always keep the attribution.
- Cut and animate on the beat: skill `librosa-beat-sync` (tempo, beats, onsets and energy as times, then keyframes).
- Captions and word-by-word kinetic type: skill `whisperx-captions` (word timings to the millisecond).

## 5. Publish

- Skill `ffmpeg`: image sequences to MP4, adding the soundtrack, ProRes or WebM with alpha, GIF, vertical crops, loudness for social, burned-in subtitles.
- Before rendering, check: correct duration and frame rate, nothing important outside the safe area, text readable on a phone, the loop point (if it loops) without a jump, audio peaks below −1 dBTP.

## Rules

- Do one step, check it with a preview, then move on. Show the user a frame or two at the end of Style and of Animate.
- Never download, install or render without the user asking for that step; installing a catalog skill is fine when it clearly helps, but tell the user.
- Credit third-party music, sounds and images exactly as their licence requires.

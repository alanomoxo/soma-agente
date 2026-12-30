---
name: manim
description: Turn formulas, graphs, geometry and step-by-step explanations into animations with Manim Community (Python), rendered as video or transparent clips to use in After Effects, Premiere or Blender. Use for maths, physics, data or diagram explainers, equation transforms and animated charts.
version: 1
---

# Manim (Community Edition)

Manim renders a Python `Scene` to video. It needs Python 3.9+ and `pip install manim`; LaTeX (MiKTeX on Windows, MacTeX on the Mac) only for `Tex` and `MathTex`. Without LaTeX, use `Text` and `MathTex` is unavailable. Ask before installing anything.

Run it where Python runs: Blender's or Cinema 4D's scripting tool with `subprocess` calling a system Python that has Manim, or give the user the command. Write the scene file in a project folder the user chose.

## Scene skeleton

```python
from manim import *

class Explainer(Scene):
    def construct(self):
        title = Text("Teorema de Pitágoras", font="Inter").scale(0.9).to_edge(UP)
        eq = MathTex("a^2", "+", "b^2", "=", "c^2").scale(1.6)
        self.play(Write(title), run_time=1)
        self.play(FadeIn(eq, shift=UP * 0.3), run_time=0.8)
        self.wait(0.5)
        eq2 = MathTex("c", "=", r"\sqrt{a^2+b^2}").scale(1.6)
        self.play(TransformMatchingTex(eq, eq2), run_time=1.2)
        self.wait(1)
```

Useful pieces: `Axes` and `NumberPlane` with `axes.plot(lambda x: ...)`, `ValueTracker` plus `always_redraw` for values that drive the drawing, `DecimalNumber` for counters, `Create`, `Write`, `FadeIn/FadeOut`, `Transform`, `TransformMatchingTex`, `Indicate`, `Circumscribe`, `LaggedStart` for staggered entrances, `rate_func=smooth` (default), `there_and_back`, `rush_into`, `rush_from`.

## Render

```
manim -qh scene.py Explainer          # 1080p60
manim -qk scene.py Explainer          # 2160p60
manim -ql -p scene.py Explainer       # quick 480p preview, opens the file
manim -qh -t scene.py Explainer       # transparent background (.mov with alpha)
manim -qh --format=png scene.py Explainer   # PNG sequence
manim -qh --fps 30 -r 1080,1920 scene.py Explainer   # vertical 30 fps
```

Files land in `media/videos/scene/<quality>/` (PNG sequences in `media/images/`). Report the exact path.

## Bringing it into a Soma program

- After Effects: import the transparent `.mov` or PNG sequence (execute_script with `app.project.importFile`, the user asked for it), place it in the comp, then add the program's own type, colour and glow around it.
- Premiere Pro: import into the project and place on a track above the footage.
- Blender: Video Sequencer strip, or an image-sequence texture on a plane for a 3D placement.

## Style

- Match the project: set `config.background_color`, fonts with `Text(..., font=...)`, and colours from the user's palette (`ManimColor("#RRGGBB")`).
- One idea per beat: show, pause (`self.wait`), transform. Keep `run_time` 0.6–1.5 s for most moves and leave 0.5 s of stillness before a key reveal.
- For a voice-over, time the beats to the narration (word timings from the `whisperx-captions` skill).

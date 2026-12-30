---
name: mg-styles-15
description: Fifteen motion design styles (frame-by-frame line boil, isometric 2.5D, flat vector, line art, 3D render, shape morph, sticker explainer, cyberpunk HUD, collage, aurora glass, Bauhaus, synthwave VHS, pixel art, liquid, variety captions), each with the full prompt used to make a 10-second film. Use when the user asks for a style, a look for an animation, or a film in one of these styles.
---

# MG Styles 15

The `.md` files in this folder are the prompts from "15 Motion Design Styles" by Vincentwei1021 on GitHub (MIT licence, github.com/Vincentwei1021/mg-styles-15; the films are at vincentwei1021.github.io/mg-styles-15). Each file opens with a short note in Chinese; the prompt itself is in English. Each prompt describes one style: its signature features, palette, type, motion rules, sound and a creative seed (one specific story).

| Style | File |
| --- | --- |
| Frame-by-frame / line boil | 05-cel-boil.md |
| Isometric 2.5D | 03-isometric.md |
| Flat vector | 01-flat-vector.md |
| Line art | 02-line-art.md |
| 3D render (C4D / Blender look) | 04-3d-render.md |
| Shape morph | 08-morph.md |
| Sticker explainer | 19-paperclip.md |
| Cyberpunk HUD / FUI | 22-hud.md |
| Collage / cut-out | 06-collage.md |
| Aurora and glassmorphism | 12-aurora-glass.md |
| Geometric Bauhaus | 09-bauhaus.md |
| 80s synthwave / VHS | 10-synthwave.md |
| Pixel art | 20-pixel.md |
| Liquid motion | 07-liquid.md |
| Variety show captions (9:16) | 18-hanazi.md |

## How to use them

1. Help the user pick a style (show the table; describe two or three that fit their brief in one line each).
2. Read that style's file with soma_read_skill (name `mg-styles-15`, file `<file>`).
3. Keep the **signature features** exactly: they make the style recognisable. Replace the **creative seed** (story, brand, copy, colours) with the user's, and adapt the output (size, length, frame rate) to their request.
4. The prompts were written for a coding agent that renders a web page frame by frame. In After Effects, Blender, Cinema 4D or Cavalry, translate the features to the program's tools: the palette, the type, the motion rules (holds, easing, boil at 12 fps, stagger), the texture and the camera. Say which features you translated and how.
5. For sound and delivery, follow the `soma-motion-pipeline` skill (Sound and Publish steps).

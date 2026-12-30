---
name: react-postprocessing
description: Add a cinematic finish (bloom, depth of field, chromatic aberration, film grain, vignette, tone mapping, glitch, colour grading with a LUT) with @react-three/postprocessing in React Three Fiber or Remotion, and get the same look in After Effects or Blender's compositor. Use when the user wants a piece to look more cinematic, glowing, filmic or polished.
version: 1
---

# Cinematic post-processing

## In code (React Three Fiber, also inside Remotion with @remotion/three)

```
npm i three @react-three/fiber @react-three/postprocessing postprocessing
```

```jsx
import { EffectComposer, Bloom, DepthOfField, ChromaticAberration, Noise, Vignette, ToneMapping, SMAA } from "@react-three/postprocessing";
import { BlendFunction, ToneMappingMode } from "postprocessing";

<Canvas>
  {/* scene… */}
  <EffectComposer multisampling={0}>
    <SMAA />
    <DepthOfField focusDistance={0.01} focalLength={0.03} bokehScale={3} />
    <Bloom mipmapBlur luminanceThreshold={0.9} luminanceSmoothing={0.2} intensity={1.2} />
    <ChromaticAberration offset={[0.0008, 0.0006]} radialModulation modulationOffset={0.3} />
    <Noise premultiply blendFunction={BlendFunction.SOFT_LIGHT} opacity={0.35} />
    <Vignette offset={0.3} darkness={0.6} />
    <ToneMapping mode={ToneMappingMode.ACES_FILMIC} />
  </EffectComposer>
</Canvas>
```

- Selective bloom: only pixels brighter than `luminanceThreshold` glow. Give glowing materials `emissive` with `emissiveIntensity` above 1 and `toneMapped={false}`; keep the threshold near 0.9–1 so the rest stays clean.
- Order matters: depth of field and bloom before grain and vignette; tone mapping last.
- For frame-exact renders (Remotion), drive every animated effect value from the frame number, not from a clock; `Noise` is random per frame, which reads as film grain.
- Other effects: `Glitch`, `Scanline`, `HueSaturation`, `BrightnessContrast`, `LUT` (a .cube via `LUTCubeLoader`), `GodRays`, `Outline`, `SSAO`/`N8AO` for contact shadows.

## The same look in After Effects

Put the finish on an adjustment layer above everything (or precompose), in this order:
1. Depth of field: a 3D camera with Depth of Field on, or Camera Lens Blur with a depth matte.
2. Bloom: Glow (threshold 70–85 %, radius 30–120, intensity 0.5–1.5); duplicate it with a larger radius and lower intensity for a soft halo.
3. Chromatic aberration: three copies with Shift Channels isolating R, G and B, the red one scaled 100.3 % and the blue 99.7 %, blended with Add; or a channel offset of 1–3 px, stronger at the edges with a radial mask.
4. Grain: Add Grain (or Noise at 2–4 %, animated).
5. Vignette: a solid with an inverted, heavily feathered ellipse mask at 30–50 % opacity in Multiply.
6. Grade: Lumetri Color (contrast, a teal-orange or the brand's look) or Apply Color LUT with a .cube.

Use the dedicated tools (add_effect, set_property_value) and a control layer (create_control_layer) with sliders for Glow intensity and grain amount so the user can tune them.

## The same look in Blender

Compositor (Use Nodes): Render Layers → Defocus (with Z) → Glare (type Bloom or Fog Glow, threshold ~1) → Lens Distortion (Dispersion 0.01–0.03) → Ellipse Mask + Blur + Mix (Multiply) for the vignette → film grain from a Noise texture or an image sequence → Composite. In Eevee, bloom-like glow also comes from emission above 1 plus the Glare node. Use Filmic or AgX view transforms for highlight roll-off.

## Taste

Subtle wins: if the user notices the effect before the content, halve it. Keep chromatic aberration under 2 px at 1080p, grain visible only on flat areas, bloom only on light sources and highlights.

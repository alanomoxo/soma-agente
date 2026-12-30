---
name: tweakpane
description: Give an animation live controls (sliders, colours, easing curves, buttons, presets) with Tweakpane in web and code-made pieces, and the equivalent control layer with sliders in After Effects, so the user can fine-tune timing, colour and size without editing code. Use when the user wants to adjust or experiment with an animation's parameters.
version: 1
---

# Live controls with Tweakpane

Tweakpane is a small GUI panel for JavaScript (`npm i tweakpane`, optional `@tweakpane/plugin-essentials`). Version 4 uses `addBinding`; version 3 used `addInput` - check the installed version.

## Panel

```js
import { Pane } from "tweakpane";
import * as Essentials from "@tweakpane/plugin-essentials";

const P = {
  speed: 1, delay: 0.15, scale: 1, color: "#ff5a36", ease: [0.22, 1, 0.36, 1], grain: 0.3, loop: true,
};

const pane = new Pane({ title: "Animação" });
pane.registerPlugin(Essentials);
const timing = pane.addFolder({ title: "Tempo" });
timing.addBinding(P, "speed", { min: 0.25, max: 3, step: 0.05 });
timing.addBinding(P, "delay", { min: 0, max: 0.5, step: 0.01, label: "stagger" });
timing.addBlade({ view: "cubicbezier", value: P.ease, expanded: true, label: "easing", picker: "inline" })
      .on("change", (ev) => { P.ease = ev.value.toObject(); restart(); });
const look = pane.addFolder({ title: "Visual" });
look.addBinding(P, "scale", { min: 0.5, max: 2 });
look.addBinding(P, "color");
look.addBinding(P, "grain", { min: 0, max: 1 });
pane.addButton({ title: "Replay" }).on("click", restart);
pane.addButton({ title: "Copy settings" }).on("click", () => navigator.clipboard.writeText(JSON.stringify(pane.exportState())));
pane.on("change", () => render());
```

- `pane.exportState()` and `pane.importState(state)` save and load presets; offer the user a "copy settings" button so they can paste the values back to you.
- Expose 5–8 values that change the feel (speed, stagger, easing, size, colour, intensity of an effect), not every number.
- Hide the pane in final renders (`pane.hidden = true` or a `?render` URL flag) so it never appears in the video.
- For Remotion, use its own props and the Studio's input props panel instead of Tweakpane during rendering; Tweakpane is for the live preview.

## Same idea in After Effects

Create a control layer (create_control_layer) with Slider, Color and Checkbox controls named like the Tweakpane values, then link properties with expressions (set_expression), for example:

```
// on a layer's Scale
s = thisComp.layer("Controles").effect("Escala")("Slider"); [s, s]
// time-remapped speed on a precomp
timeRemap = time * thisComp.layer("Controles").effect("Velocidade")("Slider");
// stagger by layer index
d = thisComp.layer("Controles").effect("Atraso")("Slider") * (index - 1); valueAtTime(time - d)
```

Add the controls to Essential Graphics (add_property_to_essential_graphics) when the user wants a template others can adjust.

In Blender, the same role is played by custom properties on a "Controls" empty with drivers, and in Cavalry by attributes connected from a null.

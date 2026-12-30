---
name: three-quarks
description: Build particle effects (sparks, smoke, fire, magic, confetti, trails, dust) with three.quarks for three.js and React Three Fiber, deterministic enough for frame-by-frame video renders, and the equivalent setups in After Effects and Blender. Use when the user wants particles or a VFX burst in a web or code-made piece.
version: 1
---

# Particles with three.quarks

three.quarks is a particle and VFX engine for three.js (`npm i three three.quarks`). Effects can be built in code or in its visual editor (quarks.art) and loaded from JSON.

## Setup

```js
import * as THREE from "three";
import {
  BatchedRenderer, ParticleSystem, ConeEmitter, SphereEmitter, PointEmitter,
  ConstantValue, IntervalValue, ConstantColor, RenderMode,
  SizeOverLife, ColorOverLife, RotationOverLife, ApplyForce, PiecewiseBezier, Bezier, Vector4,
} from "three.quarks";

const batch = new BatchedRenderer();
scene.add(batch);

const texture = new THREE.TextureLoader().load("spark.png");
const sparks = new ParticleSystem({
  duration: 1, looping: false, worldSpace: true, maxParticle: 400,
  startLife: new IntervalValue(0.4, 0.9),
  startSpeed: new IntervalValue(4, 9),
  startSize: new IntervalValue(0.05, 0.15),
  startColor: new ConstantColor(new Vector4(1, 0.8, 0.4, 1)),
  emissionOverTime: new ConstantValue(0),
  emissionBursts: [{ time: 0, count: new ConstantValue(200), cycle: 1, interval: 0.01, probability: 1 }],
  shape: new ConeEmitter({ radius: 0.1, angle: Math.PI / 5 }),
  material: new THREE.MeshBasicMaterial({ map: texture, blending: THREE.AdditiveBlending, transparent: true, depthWrite: false }),
  renderMode: RenderMode.StretchedBillBoard, speedFactor: 0.08,
});
sparks.addBehavior(new SizeOverLife(new PiecewiseBezier([[new Bezier(1, 0.9, 0.5, 0), 0]])));
sparks.addBehavior(new ApplyForce(new THREE.Vector3(0, -1, 0), new ConstantValue(9.8)));
sparks.emitter.position.set(0, 0, 0);
scene.add(sparks.emitter);
batch.addSystem(sparks);

// each frame
batch.update(delta);
```

Constructor options and behaviour names changed between versions (for example the colour gradient classes); check the installed version's examples (`node_modules/three.quarks`) before using `ColorOverLife` or `Gradient`, and match their signatures.

Render modes: `BillBoard` (soft sprites, smoke), `StretchedBillBoard` (sparks, rain, speed lines), `Mesh` (confetti, debris), `Trail` (ribbons, magic trails).

## Frame-exact video (Remotion, a headless renderer)

Particles advance with `update(delta)`, so seeking to frame N must give the same picture every time:
- Use a fixed step: `delta = 1 / fps`.
- On a seek, rebuild the system (or `restart()` it) and step it from frame 0 to N; cache the last frame to step forward one at a time during sequential renders.
- Seed randomness if the version allows it, or create the system with the same code path every time so the order of random calls is identical.

## Looks that sell

- Sparks or impact: one burst, high speed, short life, gravity, additive blend, stretched billboards, plus a bloom pass (skill `react-postprocessing`).
- Smoke or dust: low speed, long life, size growing, opacity fading in and out, normal blend, slow rotation.
- Magic: trail mode, colour shifting over life, a light orbit or noise force.
- Confetti: mesh mode with small planes, random rotation over life, gravity and drag.

## Same effect in the Soma programs

- After Effects: CC Particle World or CC Particle Systems II (built in); for sparks set a short Longevity, a high Velocity and Gravity, Particle Type to Faded Sphere or Motion Polygon, then Glow. Animate Birth Rate to 0 after the burst.
- Blender: a particle system on an emitter (or Geometry Nodes with Distribute Points + Simulation Zone), emission objects with strength above 1 for the glow, and Motion Blur on.
- Cinema 4D: an Emitter with a Gravity or Wind force, or Particles in the Simulation tab.

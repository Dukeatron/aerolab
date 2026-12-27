# AeroLab: build specification

A virtual wind tunnel for the Mac. Drop in **any 3D model**, watch the air move around it live, collect **as much aerodynamic data as the solver can produce**, then switch to a presentation mode that anyone can follow. Cars and race cars are the main use and get extra tools, but nothing in the app may assume the model is a car.

**Reader:** Claude Code. Build the software described here, in the phase order of section 13. Do not start a phase until the previous phase's gate passes.

---

## 0. Rules for the builder

1. **Create `CLAUDE.md` first.** Put in it: the commands, the repo layout, the rules in this section, and a pointer to this file.
2. **The solver scheme in section 5 was prototyped and measured before this spec was written.** Port it as written. Section 5.4 lists simpler variants that were tried and failed; do not "simplify" back to them.
3. **Appendix A is the test oracle.** It is a working C solver. When the GPU result disagrees with it, the GPU code is wrong until shown otherwise.
4. **Never fake a result.** No placeholder coefficients, no smoothing that hides divergence, no hard-coded demo numbers, no loosening a gate to make it pass. If a gate fails after three honest attempts, stop and report what was measured.
5. **Every number on screen has a unit, a source and a status** (settling, converged, or not trustworthy).
6. Do not copy code from FluidX3D. Its licence is non-commercial only.
7. Commit at the end of each phase with the gate results in the commit message.
8. **Three requirements outrank everything except rule 4, the honesty rules in section 6 and the security rules in 3.1:** any model the user uploads must run, record the most data possible, and be a real macOS app.
9. Make ordinary implementation choices yourself. Ask the user only if a choice would change what they can do with the product.

### Assumptions the user can change

| Topic | Assumed |
|---|---|
| Computer | Apple Silicon Mac, macOS 13 or later, 16 GB memory or more. **macOS only**; do not spend effort on Windows or Linux |
| Users | One person, local machine, no accounts, no cloud |
| Cost | Free and open-source parts only |
| Name | "AeroLab" is a placeholder |

---

## 1. What it must do

| # | Requirement | Done when |
|---|---|---|
| R1 | Run **any** 3D model: cars, aircraft, drones, bikes, helmets, buildings, sculptures, scans, fan-made game assets | The import torture test in section 12 passes. A model is never refused because its geometry is messy |
| R2 | Be excellent for cars and race cars | Moving ground, spinning wheels, ride height, rake, yaw, downforce, aero balance |
| R3 | Be easy to use | From dropping a file to moving air takes 3 clicks or fewer with default settings |
| R4 | Give the **most data possible** | Everything in section 7 is recorded by default, browsable and exportable, including the raw fields |
| R5 | Show the test live | Flow and graphs update while the solver runs, with no waiting for a finished result |
| R6 | Present to non-experts | A full-screen mode with plain language and no unexplained jargon (section 9) |
| R7 | Be honest about accuracy | Section 6 is implemented in full |
| R8 | Be a proper Mac app | Section 3.1 is implemented in full |

**Not in version 1:**

- Heat and cooling, automatic shape optimisation, CAD editing, multi-user features.
- Flow above about Mach 0.3 (roughly 360 km/h). Faster cases may still run, with a clear warning that compression and shock waves are not simulated.
- Parts that move through the grid during a run, such as propellers, flapping wings and suspension travel. They are simulated fixed in place, and the app says so.

---

## 2. Two solvers, one interface

| | **Live mode** (core) | **Precision mode** (phase 8) |
|---|---|---|
| Purpose | See the flow, compare designs, present | Get drag and downforce figures you can defend |
| Method | Lattice Boltzmann (LBM) with large-eddy turbulence, on the GPU | OpenFOAM steady RANS, k-omega SST, on the CPU |
| Time | Minutes | Hours |
| Meshing | Automatic voxels, works on messy models | snappyHexMesh, needs a cleaner surface |

Both feed the same `RunResult` format, so every chart, comparison and presentation scene works with either.

---

## 3. Technology

A macOS app built with Electron and WebGPU. Do not use NVIDIA Warp, CUDA, or libraries built on them: they have no GPU acceleration on a Mac. WebGPU runs on Apple's Metal, and lets the solver and the 3D view share GPU memory, so live display needs no copying. Electron adds native file access, helper processes for conversion and OpenFOAM, and a fixed browser engine, so GPU behaviour does not change under the app.

| Part | Choice | Version checked Dec 2026 |
|---|---|---|
| App shell | Electron, arm64 build | 45.8 (needs macOS 13+) |
| Packaging | `electron-builder`, `.app` and `.dmg` | 26.18 |
| Language | TypeScript, strict mode | |
| Compute and 3D rendering | **Raw WebGPU + WGSL**, one shared `GPUDevice` | `@webgpu/types` 0.1.74 |
| Model loaders, camera, maths | `three` (loaders, `OrbitControls`, maths only) | 0.188 |
| CAD files | `occt-import-js`: STEP, IGES, BREP | 0.0.23 (LGPL-2.1) |
| All other mesh files | `assimpjs`: 40+ formats, also used as a second attempt | 0.0.10 |
| Rhino files | `rhino3dm` | 9.2 |
| Ray and closest-point queries | `three-mesh-bvh`, in a worker | 0.10.1 |
| Build and UI | Vite, React, Zustand, plain CSS with variables | Vite 8.4 |
| Charts | uPlot | 1.6.32 |
| Columnar data export | `apache-arrow` | 21.2 |
| Video export | `mediabunny` (not `mp4-muxer`, which is deprecated) | 1.66 |
| Physics tests without a window | `webgpu` npm package (Dawn for Node, prebuilt for Apple Silicon) with Vitest | 0.6.2 / 5.1 |
| UI tests | Playwright, driving Electron | 1.66 |

Do not use three.js `WebGPURenderer`. Binding raw solver buffers into its materials is awkward, and this app needs only a handful of render pipelines.

### 3.1 Mac behaviour

- `npm start` runs it in development. `npm run dist` produces `AeroLab.app` and a `.dmg`. Sign ad hoc for personal use. Document in the README that giving it to other people without security warnings needs a paid Apple Developer ID and notarisation.
- Native menu bar, standard shortcuts (Cmd-O, Cmd-S, Cmd-E, Cmd-comma, Cmd-Ctrl-F), Open Recent, drag onto the window or the Dock icon, and `.aerolab` files that open on double-click. Do not claim other apps' file types as default.
- Trackpad: two-finger orbit, pinch to zoom, Shift plus two fingers to pan. Retina rendering, with resolution reduced automatically if the frame rate drops.
- Light and dark appearance follow the system. Window size and position are restored.
- During a run: progress in the Dock icon, prevent sleep, and notify when finished. On battery, ask once before a run longer than 10 minutes.
- Watch `powerMonitor` for `thermal-state-change`. At *serious*, shorten GPU slices and say "Slowed to keep your Mac cool". At *critical*, pause and save.
- Read the chip name and total memory at start-up. Never plan to use more than 65% of total memory, because the Mac shares it between GPU and everything else.
- Data lives in `~/Library/Application Support/AeroLab`. Projects save wherever the user chooses.
- Works offline. Models never leave the Mac.
- **Security:** `contextIsolation` on, `nodeIntegration` off, sandboxed renderer, a small typed preload API, and a strict content security policy. Uploaded models are untrusted: parse them in worker processes with a memory limit and timeout, and never run scripts they contain.

### 3.2 Layout

```
electron/         main process, preload, menus, power and thermal handling, helpers
src/
  app/            React UI, state store
  import/         format router, loaders, units, orientation, scene clean-up
  geometry/       voxelizer, flood fill, wall distances, wheel fitting (workers)
  solver/         SolverBackend interface, WebGPU LBM, WGSL kernels, force reduction
  record/         accumulators, snapshot writer, data catalogue
  analysis/       coefficients, statistics, spectra, modes, balance, reports (pure functions)
  render/         model, slice, particles, streamlines, volume, surface-map pipelines
  present/        scenes, plain-language text generator
precision/        OpenFOAM case writer and runner (phase 8)
reference/        reference_lbm.c from Appendix A
tests/            physics/  unit/  import/  ui/  fixtures/
```

```ts
interface SolverBackend {
  init(geometry: VoxelModel, settings: RunSettings): Promise<void>;
  step(count: number): Promise<void>;          // queue GPU work, never block the UI
  sampleForces(): Promise<PartForces[]>;       // per part: force, moment, pressure share
  fields(): FieldHandles;                      // GPU handles used directly by render/
  pause(): void; resume(): void; dispose(): void;
}
```

---

## 4. From any file to the wind tunnel

### 4.1 Opening the file

**Rule: if the file contains a shape, it runs.** Try each step until one works:

1. **Direct loaders** (three.js): STL, OBJ, GLB/GLTF (including Draco and Meshopt), PLY, FBX, 3MF, DAE, 3DS, USD/USDZ, WRL, AMF, LWO, VTK, KMZ.
2. **CAD:** STEP, IGES, BREP, and 3DM through `rhino3dm`. Offer a tessellation quality setting.
3. **`assimpjs`** for every other extension, and again for any file where steps 1 or 2 fail.
4. **Blender, if installed:** `.blend`, Alembic, and anything still unopened. Find `/Applications/Blender.app` and run it in the background with `--factory-startup --disable-autoexec` to export GLB. Never install it. Never run scripts stored in the file.
5. **Closed formats** (SLDPRT/SLDASM, CATPart, F3D, IPT, PRT, SKP, Parasolid) cannot be read by free tools. Recognise each by name and show the exact menu path in that program to export STEP. Never show a bare "unsupported file".

Detect the type from file contents, not only the extension. Accept ZIP files and folders, and find textures, `.mtl` and `.bin` files that belong together. For animated or rigged models, bake the pose at frame 0 and offer a frame slider.

**Any geometry is acceptable:** open surfaces, holes, flipped normals, duplicate faces, self-intersections, zero-thickness sheets, interiors, loose parts, millions of triangles. For point clouds and PLY files with no faces, turn points into cells and close the gaps between them, labelled "approximate surface". There is no triangle limit: load in chunks, voxelize in tiles, and show a simplified copy above 4 million triangles while simulating the full one.

Only three things stop a run, each with a plain explanation and a fix: no shape in the file, a damaged or closed-format file, or not enough memory for even the Preview grid.

### 4.2 Understanding the model

- **Scene clean-up:** many files include floors, backdrops, stands and hidden objects. Hide likely ones, list them, and let the user bring them back. Keep part names; offer "split by disconnected pieces".
- **Object type**, guessed from shape and part names, and changeable in one click:

| Type | Examples | Set-up |
|---|---|---|
| Road vehicle | cars, trucks, bikes | Moving ground, wheels, ride height, axle balance |
| Flying object | aircraft, wings, drones, balls, projectiles | No ground, angle of attack and sideslip, lift and pitching moment |
| Standing object | buildings, signs, people, trees | Fixed ground, optional natural wind profile (slower near the ground), base loads |
| Free object | anything else | No ground, any orientation, all forces and moments |

  If unsure, choose *Free object*. All data in section 7 works for all types; the type only changes defaults and wording.
- **Size:** use units from the file when it has them. Otherwise suggest one that suits the object type. Always show the real dimensions beside a familiar outline (a person or a coin) and let the user type the true length.
- **Orientation:** guess up and forward, show the airflow arrow, and give "Turn 90°", "Flip" and free rotation.
- **Speed:** default by type (car 120 km/h, aircraft 200, building 60, free object 50). Check Reynolds and Mach numbers for the chosen size, so that a 5 cm model and a 200 m tower both get suitable settings.

### 4.3 Voxelizing any mesh

Tests for inside and outside based on ray parity fail on real models. Instead:

1. Mark surface cells with a thin (6-separating) triangle voxelization. This keeps zero-thickness sheets one cell thick.
2. Flood-fill the outside air from the tunnel inlet with 6-connectivity.
3. Every cell the fill cannot reach is solid. This fills cabins and closed shells correctly.
4. Optional **Seal gaps** slider (0 to 5 cells, default 1): morphological closing, so air does not leak inside through panel gaps. Show sealed cells in orange, because sealing can also close a real slot in a wing or a cooling inlet. Allow it to be excluded per part.
5. For each air cell with a solid neighbour (a *boundary cell*), store per blocked direction the distance `q` in (0, 1] to the real triangle surface by ray cast. If the ray misses, as on sealed gaps, use 0.5. Also store the surface normal, part ID and wall velocity.

Warn when a feature is under 3 cells thick, naming the part: "The rear wing is only 2 cells thick. Use a finer grid for reliable downforce." If more than half the model is that thin, suggest a finer grid or a crop to one part. Warn; never block.

### 4.4 Tunnel

`S` is the object's longest dimension. Axes: +x is the airflow direction, +y is across, +z is up. With a ground, it is z = 0.

- **Length:** object length + 1.0 S ahead + 2.5 S behind. **Width:** object width + 1.6 S. **Height:** object height + 0.9 S with a ground, or + 1.6 S centred without one. Enlarge width and height until blockage (frontal area / tunnel cross-section) is 5% or less, and always display the blockage.
- **Sides and ceiling:** slip walls. **Inlet:** uniform flow or the wind profile. **Outlet:** constant pressure. **Ground:** moving, fixed or none.
- Rotate the object, not the flow, for yaw, angle of attack and roll. Any angle is allowed.
- **Vehicles:** ride height front and rear, which sets rake. Detect wheels by part name (wheel, tyre, tire, rim) or let the user click them; fit axle and radius. Wall velocity is `omega × r` with `omega = V / radius`. Sink tyres into the ground by about one cell so no false gap forms. For single-mesh models, provide a cylinder selector.
- Any round part of any model can be marked as spinning, with a chosen speed.

### 4.5 Grid presets

`N` is the number of cells along `S`. Memory is about 92 bytes per cell (section 5.3). Run length is 12 S of airflow, which is 120 N steps at lattice speed 0.1. The table is for a typical car (10.8 N³ cells). Other shapes differ: a cube-shaped object needs about twice as many cells. Always compute the real count.

| Preset | N | Cell on a 4.5 m car | Cells | Memory | Time at 400 MLUPS | at 1500 MLUPS |
|---|---|---|---|---|---|---|
| Preview | 64 | 7.0 cm | 2.8 M | 0.26 GB | 1 min | 15 s |
| Standard | 96 | 4.7 cm | 9.6 M | 0.9 GB | 5 min | 1.2 min |
| Fine | 160 | 2.8 cm | 44 M | 4.1 GB | 35 min | 9 min |
| Ultra | 224 | 2.0 cm | 121 M | 11.2 GB | 2.3 h | 36 min |

MLUPS is million cell updates per second. The two speeds are planning estimates for an entry-level and a high-end chip, not measurements. On first launch run a 5-second benchmark and show real estimates for this Mac. Add **Maximum**: the largest grid that fits this Mac and model. If a preset does not fit, offer the nearest one that does.

---

## 5. Live solver

### 5.1 The scheme

D3Q19 lattice. Store **shifted** populations `f_i - w_i`: this keeps precision and makes wall forces relative to ambient pressure, which matters when tyres touch the ground. Every step, for each air cell (Appendix A has the exact code):

1. **Pull** populations from neighbours. Slip walls use mirrored populations. The moving ground uses bounce-back plus `6 w_i (c_i · u_wall)`.
2. **Object surface:** Bouzidi linear interpolated bounce-back using the stored `q`. For spinning wheels add the wall-velocity term: `6 w_i (c_i · u_wall)` when q < 0.5, and that divided by `2q` otherwise.
3. **Forces:** momentum exchange per blocked direction, `(f_out + f_in) c_out`, accumulated per part, with moments taken about a chosen reference point (front contact point for vehicles, centre of the bounding box otherwise).
4. **Wall model, only when switched on (see 5.2):** on large, fast objects the boundary layer is far thinner than a cell. Compute the wanted shear from the log law at half a cell, then set a slip velocity in the bounce-back so the momentum exchanged equals that shear. Clamp the slip between 0 and the local tangential speed (relative to the wall, for wheels).
5. **Collide:** regularised. Rebuild the non-equilibrium part from its second moment only, **with the trace removed**.
6. **Turbulence:** Smagorinsky with constant 0.173. Off below Re 1,000.
7. **Sponge layers:** quadratic, strength 0.1. The inlet layer is 0.6 N long and pulls towards the free stream. The outlet layer is 0.8 N long and pulls density towards 1.

Settings: lattice speed `U = 0.1`, base relaxation time `tau0 = 3 U N / Re + 0.5`, with Re based on S. If tau0 would exceed 1 (tiny or very slow objects), lower U until it does not. Coefficients come from this run; real forces come from section 7.

### 5.2 Measured behaviour of this scheme

**The wall model must match the object.** It assumes the thin layer of air on the surface is turbulent. That suits cars at road speed. On small or slow smooth objects the layer is laminar, separates earlier, and makes much more drag. Measured on a smooth sphere at Re 100,000, where the published Cd is about 0.5:

| Cells across | Wall model off | Wall model on |
|---|---|---|
| 14 | 0.55 to 0.57 | 0.24 |
| 20 | **0.52** | 0.22 (wrong) |

Published sphere drag falls to about 0.2 only above roughly Re 300,000, when the surface layer does turn turbulent. So add a **Surface airflow** setting:

- **Auto** (default): off below Re 300,000, on above it, using Re based on S.
- **Smooth (laminar)**: off. **Turbulent**: on.
- Between Re 100,000 and 1,000,000, mark results "Sensitive to surface finish" and offer **Run both**, reporting the range. For rounded shapes this range is a real physical uncertainty.

**Car-like shape.** Measured with the C prototype. The Ahmed body is a standard simplified car shape; its published wind-tunnel drag coefficient at a 25° slant is about 0.29 (0.2875 as quoted from Ahmed and Ramm 1984, Re = 4.29 million). The prototype used a smaller tunnel (4.5 × 1.6 × 1.0 L, 6 to 7% blockage) and a moving ground, where the experiment had a fixed one.

| Case | Result | Published |
|---|---|---|
| Sphere, Re 100, 14 cells across | Cd 1.17 | about 1.09 in open air |
| Ahmed, N = 48 | Cd 0.64 | 0.29 |
| Ahmed, N = 72 | Cd 0.61 | 0.29 |
| Ahmed, N = 96 | **Cd 0.47** | 0.29 |

**What this means.** The flow pattern is right (stagnation at the nose, suction over the roof, attached flow on the slant, low-pressure wake) and the error shrinks as the grid gets finer. At Standard resolution, however, absolute drag reads far too high, mostly because the suction around the rounded nose is under-resolved. Behaviour at N = 160 and above has not been measured. Section 6 exists because of this table.

### 5.3 WebGPU implementation

- Request `shader-f16` and store populations as `f16` scaled by 32768, with all arithmetic in `f32`. Fall back to `f32` storage at twice the memory. Keep an `f32` build for testing.
- Two copies (A and B), swapped each step. Memory: 2 × 19 × 2 = 76 bytes, plus flags half-resolution display fields and the statistics in section 7, for about 92 bytes per cell.
- **Binding limits:** assume 10 storage buffers per shader stage. Split each copy into 3 buffers (7, 6 and 6 directions). Request the adapter's maximum `maxStorageBufferBindingSize` and `maxBufferSize`: the default is 128 MB and Macs report 0.5 to 2 GB or more. If a grid needs more than one binding allows, split it into slabs along x with one overlapping layer, so memory and not binding size sets the limit.
- Three kernels: `bulk` for ordinary air cells; `boundary` over the boundary-cell list; `forces`, which reduces groups of 256 links to one partial sum. Read the partials back and add them in `f64` on the CPU. WGSL has no float atomics.
- Submit work in slices of 12 ms or less while the user is watching, so the view stays at 30 fps or better. A **Turbo** button uses 50 ms slices with fewer redraws. Never submit one long command buffer: the system may reset the GPU.
- Sample forces in **pairs of consecutive steps and average them**. The scheme has a small ripple that alternates every step.
- Every 200 steps check for NaN or speed above 0.4. On failure, pause, keep the last good picture and explain. Retry once with `tau0` of at least 0.502 and tell the user that this was done.
- Handle `device.lost` by saving settings and offering a restart.

### 5.4 Variants already tried and rejected

| Variant | What happened |
|---|---|
| Plain bounce-back, no sponge, trace kept | Drag about 1.1, swinging by almost ±1: pressure waves trapped in the tunnel |
| Standard BGK collision with Smagorinsky | Strong standing pressure waves above the body |
| Trace removed but no wall model, on the car shape | Flow separates at the nose, Cd 0.89 to 0.94 at N = 48 |
| Wall model always on | Sphere drag less than half the published value (section 5.2) |
| Smagorinsky constant 0.1 or 0.05 | Noisier and worse: Cd 0.82 and 1.02 at N = 48 |
| No turbulence model | Diverged at step 601 |

---

## 6. Honesty about accuracy

This is a product feature, not a disclaimer.

1. **Validation page.** Runs the slow sphere (Re 100), the fast sphere (Re 100,000) and the Ahmed body on this Mac at any preset, and shows the measured error against published values. Results are stored per preset.
2. **Trust badge** beside every coefficient:
   - *Settling*: not converged yet. Numbers are greyed.
   - *Trend only*: converged. Use it for comparing designs at the same settings.
   - *Checked*: from Precision mode with its own gate passed.

   Live mode never shows *Checked*. Clicking the badge explains why in two sentences and quotes the validation error of the closest reference shape, such as "On this grid, the reference car reads 60% too high." If no reference shape resembles the object, say that its error is unknown.
3. **Uncertainty.** Discard the first 4 S of flow. Average the rest in blocks of 1 S and show the 95% interval: `Cd 0.412 ± 0.009`. State that this covers unsteadiness only, not grid error.
4. **Converged** means the interval is under 2% of Cd, and the two halves of the averaging window differ by less than 2%. For lift use an absolute limit of 0.01, because lift can be near zero.
5. **Comparisons** are blocked from showing a percentage unless both runs used the same solver, preset, tunnel, ground, wheel, surface airflow and angle settings. If the difference is smaller than the combined uncertainty, say "No clear difference".
6. **Every quantity in section 7 carries a class:** *Resolved* (computed directly), *Modelled* (depends on the wall or turbulence model) or *Indicative* (the grid is too coarse for more than a rough idea). More data does not mean more accuracy, and the class keeps that visible in tables and exports.
7. **Grid check** button: repeats the run at the next preset down and reports how much Cd and Cl moved.

---

## 7. Data: record everything

**Principle:** if the solver can produce it, record it, list it and let the user export it. The default recording level is **Everything**. The working screen stays simple; depth lives in the Data Explorer (7.6).

Air density and viscosity come from temperature, pressure and humidity (default 15 °C, 1013 hPa, 1.225 kg/m³). Dynamic pressure is `q = ½ ρ V²`. Reference area `A` is measured by projection and can be overridden, as can reference length and moment point; always show `CdA` too.

**Changing speed** rescales forces instantly while the surface-airflow regime stays the same. If the new speed crosses Re 300,000, or falls below Re 10,000, mark the result "Needs a new run". Angle, ride height and geometry changes always need one.

### 7.1 Forces and moments (all objects)

- Drag, lift and side force; roll, pitch and yaw moments. In newtons, kgf, coefficients, and force × area forms (CdA, ClA). In both tunnel axes and object axes.
- Centre of pressure. L/D. Power needed to overcome drag.
- Mean, minimum, maximum, RMS, standard deviation, peak factor, uncertainty and full time history of each.
- **Drag breakdown:** pressure and friction (estimate); per part; per region (front, top, sides, underside, rear); cumulative build-up along x, y and z.
- **Second opinion on drag:** a wake momentum integral compared with the surface force. Show the difference; a large one means the run is not trustworthy.
- Lift-related (vortex) share of drag from cross-flow energy in the wake.
- Force on any box the user draws, and on any painted patch of surface.
- Section loads: force per metre along any axis, for bending and mounting loads.

### 7.2 Extra figures by object type

| Type | Outputs |
|---|---|
| Road vehicle | Front and rear downforce; aero balance %; per-wheel drag and lift; underfloor suction; downforce at any speed; yaw-averaged drag; estimated top speed, coast-down curve and fuel or battery share from user-entered mass, power and Crr |
| Flying object | Cl, Cd and Cm against angle of attack; drag polar; best L/D; stall onset; neutral point; glide angle; spanwise lift distribution; terminal velocity from user-entered mass |
| Standing object | Base shear and overturning moment; pressure on each face; peak suction; speed-up zones around the base; shedding frequency against a user-entered natural frequency |
| Free object | Drag against orientation as a full sphere map; terminal velocity; tumbling tendency |

Vehicle axle loads: rear lift is `(Σ (x - xf) Fz - Σ z Fx) / wheelbase`, where `xf` is the front contact point; front lift is the total minus rear. Balance is the front share of downforce, hidden when the car makes net lift. Top speed solves `P = ½ ρ CdA V³ + Crr m g V`.

### 7.3 On the surface

Mean, live, RMS, minimum and maximum pressure coefficient; near-surface speed and flow direction; wall shear and skin-friction lines; separation and reattachment lines; stagnation points; y+; pressure frequency content, with the dominant frequency at each point; pressure gradient. Virtual pressure taps anywhere, a tap line along any drawn curve, and Cp plots along any cut through the object.

### 7.4 In the air

- **Fields, mean and live:** velocity (three components and size), static and total pressure, total pressure loss, vorticity, Q-criterion, lambda-2, helicity, strain rate, stream lines and particle paths.
- **Turbulence:** RMS of each component, all six Reynolds stresses, turbulent kinetic energy, intensity, skewness of pressure, resolved against modelled share.
- **Tools:** slices at any angle, iso-surfaces, up to 256 point probes, line probes, boundary-layer profiles, planes with integrated flow rate (for ducts, radiators and gaps), volume averages.
- **Vortices:** detected cores with position, strength and size along the wake.
- **Wake survey:** any number of cross-planes, with wake size, velocity deficit, momentum loss, and how these recover downstream.

### 7.5 Over time

Force and probe histories every 2 steps; spectra with confidence bands; dominant frequency and Strouhal number; spectrograms; correlation and coherence between any two signals; phase-averaged flow over a shedding cycle; the strongest repeating flow patterns (snapshot POD) with their energy and frequency; rough low-frequency noise from surface pressure changes (Curle dipole estimate), always labelled *Indicative*.

### 7.6 Recording and the Data Explorer

- Running statistics on the GPU: half resolution in the whole tunnel, **full resolution** in a box reaching 0.25 S around the object. Accumulate in `f32` and flush to `f64` sums on disk at least every 5,000 samples, so long averages stay exact.
- Snapshots: half-resolution velocity and pressure in 16-bit, evenly spaced through the averaging window. At Standard one snapshot is about 10 MB. Default budget 5 GB per run, adjustable to the free disk space. Write on a background worker; if the disk cannot keep up, lower the snapshot rate and report it, never drop data silently.
- Recording levels: **Everything** (default), Standard, Light. Show the size before starting.
- **Data Explorer:** one searchable list of every recorded quantity, with unit, definition, formula, class and a plain-language explanation. Click to plot, tabulate, add to a report or export. Any two quantities can be plotted against each other. A calculator accepts formulas such as `ClA / CdA`.
- **Automatic findings:** ranked observations computed from the data, each linked to its evidence, such as "The rear wheels cause 18% of drag" or "Flow separates 0.4 m ahead of the rear edge". State only what the numbers show.

### 7.7 Many runs

- **Sweeps:** speed, yaw, angle of attack, roll, ride height, wing angle (rotate a chosen part), surface airflow, grid, or a folder of models. One or two variables, with line charts and heat maps. Queue overnight; resume after a restart.
- **Compare:** 2 to 6 runs with linked cameras, difference tables, and difference maps on slices, volumes and surfaces.

### 7.8 Export

CSV, JSON, Apache Arrow, NumPy `.npy`, VTK for ParaView, GLB with surface data as colours, PNG up to 8K, MP4, and a self-contained HTML report that prints to PDF. **Export all data** writes one folder with every quantity, the raw fields, a data dictionary, and a short Python script that opens it. The `.aerolab` project file holds everything needed to reopen the run. Every export carries the settings, solver version, preset, blockage, uncertainty, class and trust badge.

---

## 8. Working screen

One screen, no wizard. The 3D view takes at least 65% of the window.

```
┌──────────────────────────────────────────────────────────────┐
│ AeroLab   GT3 car v2 ▾             [Compare] [Present] [Export]│
├────────────┬──────────────────────────────────┬──────────────┤
│ SETUP      │                                  │ RESULTS      │
│ Speed      │                                  │ Cd  0.41±.01 │
│ Grid       │          live 3D view            │ Downforce    │
│ Angle      │                                  │ Balance bar  │
│ Object type│                                  │ L/D, power   │
│ Ground     │                                  │ [trust badge]│
│ Record     │  View: Air | Slice | Surface |   │ More data ▸  │
│ [ RUN ]    │        Vortices | Wake           │              │
├────────────┴──────────────────────────────────┴──────────────┤
│ ▮▮ Pause   progress and time left     live Cd / Cl graph      │
└──────────────────────────────────────────────────────────────┘
```

- **Empty state:** a drop target and four samples that Claude Code generates from simple shapes: a car, a wing, a tower and a ball.
- Setup and Results change with the object type: ride height, wheels and axle balance appear for vehicles; angle of attack and polar for flying objects; base loads for standing ones.
- **Setup** shows only the items above; the rest sits under one "Advanced" fold. Defaults must give a sensible run.
- **More data** opens the Data Explorer (7.6) with tabs: Forces, Parts, Surface, Air, Wake, Time, Sweeps, Findings, All quantities, Settings used.
- Changing a setting that needs a new run marks the results "From previous settings" instead of silently mixing them.
- Keys: Space pause, 1 to 5 views, P present, S screenshot, F frame object, ? help.

While a run is going, every view, graph, probe and table in the Data Explorer updates live. The user can move slices, add probes and change views without pausing.

### Live views

| View | Contents |
|---|---|
| Air | 50,000 to 200,000 particles moved on the GPU, coloured by speed, plus optional smoke streams from a draggable rake |
| Slice | Draggable x, y or z plane, any field, live or average |
| Surface | Object painted with pressure or near-surface speed |
| Vortices | Q-criterion rendered as a translucent volume |
| Wake | Low-energy air behind the object, shown as a volume |

Colour: perceptually even scales, a diverging scale centred on zero for pressure, safe for colour-blind users, with a legend and units always visible. Lock the range during comparisons.

**Look:** dark neutral interface, one accent colour, system font, tabular figures. Text contrast of at least 4.5:1. No decorative gradients or glow; the flow is the visual interest.

---

## 9. Presentation mode

For customers, sponsors, friends and judges who know nothing about aerodynamics. Full screen, 16:9, readable from the back of a room, controlled by arrow keys or a clicker.

### 9.1 Scenes

| # | Scene | What the audience sees | Line of text (filled from data) |
|---|---|---|---|
| 1 | The object | Slow orbit, no data | "{name} at {speed} km/h" |
| 2 | The air | Particles flowing over it, camera moves front to back | "Air has to move out of the way. Smooth is good." |
| 3 | Where it pushes | Surface pressure in two colours: pushing and pulling | "Red areas are pushed by the air. Blue areas are pulled." |
| 4 | Drag | Wake volume, one large number | "The air pushes back with {drag} kg of force." |
| 5a | Grip (vehicles) | Arrows over each axle, sized by force. If the car makes lift, tell that story instead | "The air presses the car down with {downforce} kg. That means more grip in corners." |
| 5b | Lift (flying objects) | Arrow at the centre of lift | "The air holds it up with {lift} kg of force." |
| 5c | Wind load (standing objects) | Arrow and sway direction | "This wind pushes on it with {force} kg." |
| 6 | Before and after | Two versions with a draggable divider and one headline change | "The new version has {x}% less drag." |
| 7 | Summary | Three figures at most, and a still image | Editable by the user |

Show only the scene 5 that fits the object type, and none for *Free object* unless lift is significant. Scenes can be reordered, hidden, renamed and rewritten. Scene 6 appears only when a valid comparison exists.

### 9.2 Rules

- One idea and at most 20 words per scene, in at least 32 px text at 1080p. Large figures of 96 px or more, rounded (say "38 kg", not "37.62 kg").
- **Banned on screen unless the presenter turns on "Show technical terms":** Cd, Cl, coefficient, vorticity, Reynolds, CFD, turbulence model, pascal.
- Text comes from templates and measured data only. Never state a benefit the data does not support. If the difference is inside the uncertainty, scene 6 says "Both versions perform about the same."
- Comparisons to everyday things must be computed from the result, such as "about the weight of a washing machine", using an editable table with sources.
- A small line, always visible: "Computer simulation. Estimated values." It cannot be turned off.
- For Live-mode results, show absolute forces with "about", and lead with comparisons between versions where one exists.

### 9.3 Behaviour

- Plays from a **saved run**, so it never depends on a live calculation in front of an audience. Particles move through the stored average flow. A "Go live" button resumes the real solver.
- 60 fps on the user's Mac. Reduce particle count automatically before dropping below 45 fps.
- Presenter window on a second display with notes, next scene and technical figures. A laser pointer on mouse hold. B blanks the screen.
- **Autoplay loop** for a stand or showroom, and MP4 export of the whole show at 1080p or 4K.
- Respects the reduced-motion setting.

---

## 10. Saved runs

Each run is a folder in Application Support: settings, a copy of the model and its hash, all histories, mean fields and statistics, snapshots, surface maps, probes, findings and a thumbnail. Store raw populations only if the user asks, which allows a run to be extended later. Save progress every minute, so a crash or restart loses little. Show storage used per run, let the user thin out snapshots or delete runs, and warn below 20 GB free. If a model and settings match an earlier run, offer to open that result.

---

## 11. Precision mode (phase 8)

Live mode alone cannot give absolute drag you can defend, as section 5.2 shows. This mode can get much closer. As a guide, one published mesh study of the same Ahmed body (SimScale, Appendix B) came within 4% on 3.7 to 10 million cells.

- Uses OpenFOAM (openfoam.com line, v2606 or later). Native Apple Silicon builds exist in the `gerlero/openfoam` Homebrew tap. **The app never installs it.** It detects it, and otherwise shows the command for the user to run.
- The Electron main process writes the case, runs the tools and streams progress. Start processes with argument arrays, never with shell strings built from file names. Open no network port.
- Pipeline: clean surface (the original if watertight, otherwise a wrapped surface built from the voxel model) → `blockMesh` → `surfaceFeatureExtract` → `snappyHexMesh` with wake and underbody refinement and wall layers → `checkMesh` → `simpleFoam`, k-omega SST, wall functions, ground and wheels as set for the object type, `forceCoeffs` per part, plus function objects for wall shear, y+, Q, total pressure and residuals, so it fills the same data catalogue.
- Live display here means residuals, coefficients and slices refreshed every 50 iterations.
- *Checked* badge requires: `checkMesh` without fatal errors, average y+ between 30 and 300 on the body, Cd steady within 1% over the last 500 iterations, and the Ahmed gate passed on this machine with the same mesh recipe.
- If a messy model cannot be meshed, say which step failed and keep the Live result. Never present a run on a broken mesh.
- **Gate:** Ahmed 25° within 8% of 0.2875 with a fixed ground. Report the lift too.

---

## 12. Tests

**Physics** (`npm run test:physics`, headless, on the GPU). Compile `reference/reference_lbm.c` with the system C compiler and compare against its output with an identical tunnel and settings.

| Test | Pass |
|---|---|
| Uniform flow in an empty tunnel, 1,000 steps | Speed error under 0.01% (f32) and 0.1% (f16) |
| 2D Taylor-Green decay, turbulence model off | Decay rate within 1% of `exp(-2 ν k² t)` |
| Single step from a random state against the C code | Max difference under 1e-5 (f32) |
| Sphere: N 14, U 0.05, Re 100, T 7 | Within 1% of the C code |
| Fast sphere: N 14, U 0.1, Re 1e5, T 14, turbulence on, wall model off | Within 5% of the C code (Cd 0.57) |
| Same, wall model on | Within 5% of the C code (Cd 0.25) |
| Auto surface airflow | Picks off for the fast sphere, on for the Ahmed body |
| Ahmed: N 48, U 0.1, Re 4.29e6, T 7 | Within 3% of the C code (Cd 0.65) |
| Ahmed: N 96, T 6, prototype tunnel | Cd between 0.44 and 0.50 |
| f16 against f32, Ahmed N 48 | Cd differs by under 2% |
| Mirror-symmetric car at zero yaw | Average side force under 2% of drag |
| Closed box at rest touching the ground | Zero force |

**Import torture test** (`npm run test:import`). At least 40 files, generated by script or freely licensed, all of which must open, voxelize and run 500 stable steps at Preview:

- Every extension in steps 1 and 2 of section 4.1, plus five that only `assimpjs` handles, and `.blend` when Blender is present.
- Cube, sphere, thin wing, tower, bicycle-like frame, drone with thin arms, chair, tree-like shape, text, torus, Möbius strip.
- Single zero-thickness sheet; open shell; mesh with 20% of its triangles removed; flipped normals; self-intersecting parts; 500 loose pieces; nested shells; point cloud; scan with 10 million triangles; model with floor and backdrop; rigged character; missing units; a 2 cm object and a 300 m object; wrong file extension; ZIP with separate textures.
- Damaged, empty and closed-format files must give the right explanation, not a crash.

**Data checks.** Every entry in the catalogue has a unit, definition, class and at least one test. Statistics match a direct calculation from stored steps on a small grid. Report wake drag against surface drag for the fast sphere at Standard, and investigate a gap above 15%. **Export all data** reopens in Python with matching values.

**Trend check.** Run the Ahmed body and a plain box with the same length, width, height and ground clearance at Standard. The box must show clearly higher drag. Then add a simple rear wing at a negative angle to the sample car: rear downforce and drag must both rise. If either fails, comparison claims are not safe, so stop and report.

**Unit:** voxelizing a sphere, an open shell, overlapping boxes and a car with holes; area; units; balance arithmetic; statistics; every presentation template, including lift, zero difference and missing data.

**UI (Playwright):** drop file to running in 3 clicks or fewer, for one model of each object type; pause and resume; compare; full presentation by keyboard; export; corrupt file; GPU not available; thermal slow-down; quit and reopen during a run; the packaged `.app` launches; banned-word check on every presentation scene.

---

## 13. Build phases

| Phase | Build | Gate |
|---|---|---|
| 1 | Electron app, `CLAUDE.md`, GPU start-up, benchmark, reference C code compiling | Packaged `.app` launches on the user's Mac. `shader-f16` and buffer limits are reported from inside Electron. Tests run headless on the GPU |
| 2 | Solver core with analytic shapes, surface-airflow switch, no UI | All physics tests pass |
| 3 | Full import chain, scene clean-up, object types, voxelizer, tunnel, wheels | Import torture test passes, plus every model the user supplies |
| 4 | Working screen, Run, Air and Slice views, live graph | 3-click test passes. 30 fps while solving at Standard |
| 5 | Recording engine, sections 6, 7.1, 7.2 and 7.3, saved runs | Trend check and data checks pass. Validation page works |
| 6 | Sections 7.4 to 7.8: air, time, Data Explorer, sweeps, compare, export | Every catalogue entry is populated for all four object types. Sweep survives a restart |
| 7 | Presentation mode | UI tests pass. Rehearse the full show from a saved run for a car and a non-car, and review a screenshot of each scene |
| 8 | Precision mode | Gate in section 11 |

After each phase, tell the user in a few plain sentences what now works, what was measured, and how to try it. After phase 2, also report the Ahmed result at N = 160 if the Mac can run it, because that is the first real evidence of Fine-preset accuracy. If it is not lower than the N = 96 result, stop and discuss before going on.

---

## Appendix A: reference solver

Save as `reference/reference_lbm.c`. If the Mac's compiler rejects `-march=native`, use `-mcpu=native`. The Ahmed N = 48 run takes several minutes on a CPU, so cache its output for the tests. Verified output (GCC, x86-64; expect small differences elsewhere): `./ref ahmed 48 0.1 4.29e6 7` gives `Cd=0.6493`, `Cl=-0.2328`; `./ref sphere 10 0.05 100 5` gives `Cd=1.2414`; `./ref sphere 14 0.1 1e5 14 1 0` gives `Cd=0.5718`; `./ref sphere 14 0.1 1e5 14 1 1` gives `Cd=0.2452`.

```c
// AeroLab reference solver. CPU, D3Q19, float32. Build: cc -O3 -march=native -ffast-math -fno-finite-math-only reference_lbm.c -o ref -lm
// (add -fopenmp where available). Usage: ./ref sphere|ahmed N U Re T [les wall]   e.g. ./ref ahmed 48 0.1 4.29e6 7
// les = turbulence model 0/1, wall = turbulent wall model 0/1. Default: 1 1 for ahmed, 0 0 for sphere.
// Lattice units: dx = dt = 1. N = cells across the reference length. T = run length in N/U time units.
#include <math.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#define Q 19
static const int C[Q][3]={{0,0,0},{1,0,0},{-1,0,0},{0,1,0},{0,-1,0},{0,0,1},{0,0,-1},{1,1,0},{-1,-1,0},{1,0,1},{-1,0,-1},
  {0,1,1},{0,-1,-1},{1,-1,0},{-1,1,0},{1,0,-1},{-1,0,1},{0,1,-1},{0,-1,1}};       // opposites are paired: (1,2)(3,4)...
static inline int opp(int i){return i==0?0:((i&1)?i+1:i-1);}
static float W[Q]; static int NX,NY,NZ,N,car,les,wall; static float U,nu; static unsigned char*solid; static float*normal;
static inline long id(int x,int y,int z){return ((long)z*NY+y)*NX+x;}
static int dirOf(int a,int b,int c){for(int i=0;i<Q;i++)if(C[i][0]==a&&C[i][1]==b&&C[i][2]==c)return i;return 0;}

static int inside(double px,double py,double pz){                                 // analytic test shapes
  if(!car){double X=px-4*N,Y=py-3*N,Z=pz-3*N;return X*X+Y*Y+Z*Z<0.25*N*N;}
  double h=1.044/N,X=px*h-1.044,Y=fabs((py-NY/2.0)*h),Z=pz*h-0.05,r=.1,H=.288,B=.389,L=1.044,a=25*M_PI/180;
  if(X<0||X>L||Y>B/2||Z<0||Z>H)return 0;
  if(X<r){double d=r-X,e=fmax(0,Y-(B/2-r)),g=fmax(0,fabs(Z-H/2)-(H/2-r));if(d*d+e*e>r*r||d*d+g*g>r*r)return 0;}
  double xs=L-.222*cos(a);return !(X>xs&&Z>H-(X-xs)*tan(a));}

static inline float feq(int i,float d,const float*u){                             // shifted equilibrium: feq - W[i]
  float cu=3*(C[i][0]*u[0]+C[i][1]*u[1]+C[i][2]*u[2]);
  return W[i]*(d+(1+d)*(cu+.5f*cu*cu-1.5f*(u[0]*u[0]+u[1]*u[1]+u[2]*u[2])));}
static inline void moments(const float*g,float*d,float*u){
  *d=0;u[0]=u[1]=u[2]=0;for(int i=0;i<Q;i++){*d+=g[i];for(int a=0;a<3;a++)u[a]+=C[i][a]*g[i];}for(int a=0;a<3;a++)u[a]/=1+*d;}

// One cell update: src -> dst. Adds the force on the body to F.
static void cell(const float*src,float*dst,long n,int x,int y,int z,float tau0,double*F){
  const long k=id(x,y,z); float g[Q],u[3],d; const float uin[3]={U,0,0};
  if(solid[k])return;
  if(x==0){for(int i=0;i<Q;i++)dst[i*n+k]=feq(i,0,uin);return;}                   // inlet
  if(x==NX-1){for(int i=0;i<Q;i++)g[i]=src[i*n+k-1];moments(g,&d,u);for(int i=0;i<Q;i++)dst[i*n+k]=feq(i,0,u);return;} // outlet, rho=1
  int nb=0,bl[Q];
  for(int i=0;i<Q;i++){                                                           // 1. pull
    int X=x-C[i][0],Y=y-C[i][1],Z=z-C[i][2],o=opp(i);
    if(car&&Z<0){g[i]=src[o*n+k]+6*W[i]*C[i][0]*U;continue;}                      // moving ground
    if(Y<0||Y>=NY||Z<0||Z>=NZ){int b=C[i][1],c=C[i][2];if(Y<0||Y>=NY){b=-b;Y=y;}if(Z<0||Z>=NZ){c=-c;Z=z;}
      g[i]=src[dirOf(C[i][0],b,c)*n+id(X,Y,Z)];continue;}                         // slip side walls and ceiling
    if(!solid[id(X,Y,Z)]){g[i]=src[i*n+id(X,Y,Z)];continue;}
    double lo=0,hi=1;for(int b=0;b<12;b++){double m=.5*(lo+hi);if(inside(x+.5-m*C[i][0],y+.5-m*C[i][1],z+.5-m*C[i][2]))hi=m;else lo=m;}
    float q=hi,v=src[o*n+k];                                                      // 2. Bouzidi interpolated bounce-back
    if(q>=.5f)g[i]=v/(2*q)+(1-1/(2*q))*src[i*n+k];
    else{int X2=x+C[i][0],Y2=y+C[i][1],Z2=z+C[i][2];int ok=X2<NX&&Y2>=0&&Y2<NY&&Z2>=0&&Z2<NZ&&!solid[id(X2,Y2,Z2)];
      g[i]=ok?2*q*v+(1-2*q)*src[o*n+id(X2,Y2,Z2)]:v;}
    for(int a=0;a<3;a++)F[a]+=(v+g[i])*C[o][a];                                   // momentum exchange, gauge pressure
    bl[nb++]=i;}
  if(wall&&nb){                                                                    // 3. turbulent wall model
    float p[Q],*m=normal+3*k,t[3],ut=0,un=0;for(int i=0;i<Q;i++)p[i]=src[i*n+k];moments(p,&d,u);
    for(int a=0;a<3;a++)un+=u[a]*m[a];for(int a=0;a<3;a++){t[a]=u[a]-un*m[a];ut+=t[a]*t[a];}ut=sqrtf(ut);
    if(ut>1e-6f){for(int a=0;a<3;a++)t[a]/=ut;
      float us=.05f*ut;for(int s=0;s<4;s++)us=ut/(2.44f*logf(fmaxf(us*.5f/nu,2))+5.2f);   // log law at y = 0.5 cell
      float Ft=0,S=0;for(int j=0;j<nb;j++){int o=opp(bl[j]);float ct=C[o][0]*t[0]+C[o][1]*t[1]+C[o][2]*t[2];
        Ft+=(p[o]+g[bl[j]]-2*W[o]*d)*ct;S+=W[o]*ct*ct;}
      if(S>1e-6f){float Uw=(Ft-(1+d)*us*us)/(6*(1+d)*S);Uw=fminf(fmaxf(Uw,0),ut); // slip speed that yields the wanted shear
        for(int j=0;j<nb;j++){int o=opp(bl[j]);float ct=C[o][0]*t[0]+C[o][1]*t[1]+C[o][2]*t[2],add=-6*W[o]*(1+d)*ct*Uw;
          g[bl[j]]+=add;for(int a=0;a<3;a++)F[a]+=add*C[o][a];}}}}
  moments(g,&d,u);                                                                // 4. collide
  float e[Q],P[6]={0};for(int i=0;i<Q;i++){e[i]=feq(i,d,u);float q=g[i]-e[i];const int*c=C[i];
    P[0]+=c[0]*c[0]*q;P[1]+=c[1]*c[1]*q;P[2]+=c[2]*c[2]*q;P[3]+=c[0]*c[1]*q;P[4]+=c[0]*c[2]*q;P[5]+=c[1]*c[2]*q;}
  float tr=(P[0]+P[1]+P[2])/3;P[0]-=tr;P[1]-=tr;P[2]-=tr;                         // drop the trace: damps sound waves
  float mag=sqrtf(P[0]*P[0]+P[1]*P[1]+P[2]*P[2]+2*(P[3]*P[3]+P[4]*P[4]+P[5]*P[5]));
  float so=(x-(NX-.8f*N))/(.8f*N),si=1-x/(.6f*N);so=so>0?.1f*so*so:0;si=si>0?.1f*si*si:0;  // sponge strengths
  float cs=les?.173f:0,tau=.5f*(tau0+sqrtf(tau0*tau0+18*sqrtf(2)*cs*cs*mag/(1+d)));       // Smagorinsky LES
  for(int i=0;i<Q;i++){const int*c=C[i];
    float ne=4.5f*W[i]*(c[0]*c[0]*P[0]+c[1]*c[1]*P[1]+c[2]*c[2]*P[2]+2*(c[0]*c[1]*P[3]+c[0]*c[2]*P[4]+c[1]*c[2]*P[5]));
    float v=e[i]+(1-1/tau)*ne; dst[i*n+k]=v+si*(feq(i,0,uin)-v)-so*W[i]*d;}}      // 5. sponge

int main(int ac,char**av){
  if(ac<6){puts("usage: ref sphere|ahmed N U Re T [les wall]");return 1;}
  car=!strcmp(av[1],"ahmed");N=atoi(av[2]);U=atof(av[3]);nu=U*N/atof(av[4]);double T=atof(av[5]);les=ac>6?atoi(av[6]):car;wall=ac>7?atoi(av[7]):car;
  for(int i=0;i<Q;i++){int s=abs(C[i][0])+abs(C[i][1])+abs(C[i][2]);W[i]=s==0?1.f/3:s==1?1.f/18:1.f/36;}
  NX=car?4.5*N:12*N;NY=car?1.6*N:6*N;NZ=car?N:6*N;long n=(long)NX*NY*NZ,A=0;
  solid=calloc(n,1);normal=calloc(3*n,4);float*a=malloc(4*Q*n),*b=malloc(4*Q*n);
  for(int z=0;z<NZ;z++)for(int y=0;y<NY;y++){int s=0;for(int x=0;x<NX;x++)s|=solid[id(x,y,z)]=inside(x+.5,y+.5,z+.5);A+=s;}
  for(int z=0;z<NZ;z++)for(int y=0;y<NY;y++)for(int x=0;x<NX;x++){long k=id(x,y,z);float m[3]={0},l=1e-9;     // normals from the mask
    for(int c=-3;c<=3;c++)for(int e=-3;e<=3;e++)for(int f=-3;f<=3;f++)if(f*f+e*e+c*c<=12&&x+f>=0&&x+f<NX&&y+e>=0&&y+e<NY&&z+c>=0&&z+c<NZ&&solid[id(x+f,y+e,z+c)]){m[0]-=f;m[1]-=e;m[2]-=c;}
    for(int q=0;q<3;q++)l+=m[q]*m[q];for(int q=0;q<3;q++)normal[3*k+q]=m[q]/sqrtf(l);
    float u[3]={solid[k]?0:U,0,0};for(int i=0;i<Q;i++)a[i*n+k]=b[i*n+k]=feq(i,0,u);}
  long steps=T*N/U,cnt=0;double S[3]={0},q=.5*U*U*A;
  for(long t=0;t<steps;t++){double fx=0,fy=0,fz=0;
    #pragma omp parallel for reduction(+:fx,fy,fz)
    for(int z=0;z<NZ;z++){double F[3]={0};for(int y=0;y<NY;y++)for(int x=0;x<NX;x++)cell(a,b,n,x,y,z,3*nu+.5f,F);fx+=F[0];fy+=F[1];fz+=F[2];}
    float*s=a;a=b;b=s;if(t>=steps/2){S[0]+=fx;S[1]+=fy;S[2]+=fz;cnt++;}
    if(!isfinite((float)fx)||fabs(fx)>1e6){printf("diverged at step %ld\n",t);return 1;}
    if(t%(steps/7+1)==0)printf("  t=%.1f Cd=%.4f\n",t*U/N,fx/q);}
  printf("%s N=%d U=%g cells=%.2fM blockage=%.3f Cd=%.4f Cs=%.4f Cl=%.4f\n",av[1],N,U,n/1e6,(double)A/(NY*NZ),S[0]/cnt/q,S[1]/cnt/q,S[2]/cnt/q);}
```

## Appendix B: sources

- Ahmed body reference drag and mesh study: https://www.simscale.com/docs/validation-cases/aerodynamics-flow-around-the-ahmed-body/
- Sphere at Re 100: https://arxiv.org/pdf/1601.06984
- 16-bit storage for LBM: https://arxiv.org/pdf/2112.08926
- WebGPU limits seen on real Macs: https://web3dsurvey.com/webgpu/limits/maxStorageBufferBindingSize
- WebGPU for Node: https://www.npmjs.com/package/webgpu
- Warp platform support (CPU only on Mac): https://nvidia.github.io/warp/v1.20/user_guide/installation.html
- OpenFOAM for macOS: https://github.com/gerlero/openfoam-app
- DrivAer car model, for later validation: https://www.epc.ed.tum.de/en/aer/research-groups/automotive/drivaer/
- Sphere drag near 0.5 below the drag crisis: https://arxiv.org/pdf/2607.03878
- Sphere drag crisis near Re 300,000: https://engineering.purdue.edu/~wassgren/teaching/sphere_drag.html
- Electron thermal and power events: https://electronjs.org/docs/latest/api/power-monitor
- `assimpjs` formats: https://www.npmjs.com/package/assimpjs

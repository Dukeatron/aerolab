# Measured solver behaviour

Apple M5 Pro, 24 GB. Prototype tunnel of SPEC 5.2, moving ground, U 0.1, Re 4.29e6, T 6 (N 48: T 7), second half averaged, f16 unless noted.
Reproduce with `scripts/ahmed-fine.ts`, `scripts/ahmed-friction.ts` and `scripts/trend-check.ts` through `scripts/run-ts.sh`.

| N | Ahmed Cd | Ahmed Cl | Box Cd | Box Cl |
|---|---|---|---|---|
| 48 | 0.629 | -0.224 | 1.083 | -0.030 |
| 72 | 0.622 | -0.762 | 0.871 | -0.552 |
| 96 | 0.459 | -0.082 | 0.757 | -0.366 |
| 128 | 0.410 | -0.166 | 0.794 | -0.279 |
| 160 | 0.492 (f32 0.494) | +0.130 (f32 +0.113) | 1.058, still drifting up | +0.268 |

- **Trend check, first half: passes.** The box has clearly more drag at every grid. The rear-wing half needs the sample car (phase 5).
- **Drag does not converge with the grid**, and lift changes sign. Published Ahmed Cd is about 0.29. Do not describe Fine as more
  accurate than Standard, and flag lift and downforce from Live mode as unreliable until this is resolved.
- The scheme, C oracle included, amplifies tiny disturbances in free air at about Re 10,000 and above. Raising tau0 to 0.502 at N 160
  lowers Cd only to 0.467.
- At N 96, friction applied along the body's long edges is 4.6 times what the wall model asks for (about 0.016 of Cd). The main cause
  of the excess drag has not been found.
- **One addition to the SPEC 5.1 scheme.** With the wall model on, a box car diverged by step 28 in an inside corner between body and
  cabin (12 of 18 directions blocked). The wall model is now skipped in cells with 9 or more blocked directions. The sphere, Ahmed body
  and box have at most 8 at every grid tried, so results against the C oracle are unchanged.
- **Second limit on the wall model.** It is also skipped where a blocked direction points away from the estimated surface normal (dot product
  above 0.1). Ragged and very thin shapes (a ball with 20% of its triangles missing, a Möbius strip) diverged without this. Oracle shapes
  reach at most 0.062, so they are unaffected.
- **Gentle start.** Some shapes, such as an open shell, pass 0.4 lattice speed for a few steps when the flow starts (0.43 at step 60, 0.17 once
  settled). The first retry leaves the wall model off for the first body length, which is never averaged. The second also sets tau0 to 0.502.

## Phase 4: working screen (2026-12-23, Apple M5 Pro)

- One click from a dropped file to moving air for a wing, tower, ball, unnamed shape and car.
- 120 fps in the Air and Slice views while solving at Standard; slowest 1% of frames 9 ms.
- Sample car at Standard, 120 km/h: Cd 0.788 ± 0.010, Cl 0.514 ± 0.022, 12 S in about 65 s. The packaged and development apps give the same numbers. The ± covers unsteady air only.
- **Pocket cells.** The sample car with spinning wheels diverged by step 28 at N 64, with and without the wall model, and gentle starts did not help. One air cell between tyre, body and road had 17 of 18 directions blocked; moving walls pumped it empty. The voxelizer now makes one-cell dead ends (five of six faces closed) solid and counts them as sealed. The car then passes 1,000 steps at N 56, 64, 72, 80, 96, 112 and 128.
- At N 48, below the coarsest preset, the same car still passes the 0.4 speed limit near step 680: the underbody gap is about two cells high.
- Lift swings widely at the start of a run (standard deviation about 1 in the first body length at N 64) and falls to about 0.02 by the end. The first 4 S are not counted.

## Trend check, second half: rear wing (2026-12-23). NOT PASSED

Sample car at Standard, 120 km/h, a 0.40 x 1.5 m plate at 12 degrees. Force x area in m2; positive ClA is lift. The third and fourth columns are changes from the car with no wing in the same scheme.

| Scheme | Wing | Drag CdA | Drag change | Rear downforce change |
|---|---|---|---|---|
| Reference wall model (T 12) | downforce 12 | 2.316 | +0.632 | -0.080 (wrong way) |
| Leak closed on thin parts (T 12) | downforce 12 | 1.955 | +0.267 | +1.811 |
| same (T 8, against the T 12 baseline) | flat | 1.877 | +0.19 | +1.38 |
| same (T 8, against the T 12 baseline) | reversed, 12 for lift | 1.828 | +0.14 | +1.13 |
| Leak closed everywhere (T 8) | downforce 12 | 1.293 | +0.023 (noise is 0.039) | +0.339 |
| same | reversed | 1.278 | +0.008 | +0.166 |

The second row passes the check as the spec words it, but the control shows why it must not count: a wing built to make lift also "adds" 1.13 m2 of rear downforce, nearly twice the wing's own area. `scripts/wing-check.ts` now includes the reversed wing. These runs used a thin limit of 8 cells; it is now 5.

**Cause found, in the reference scheme itself.** At edges only some directions are blocked, so the wall model's slip term adds or removes air. A flat plate at 0 degrees, which must have no lift, gives Cl 1.50 (1.35 cells thick) and 0.87 (3.6 cells). Taking the average out of the slip term gives 0.02 and 0.01.

**Why it is closed only on thin parts.** Closing it everywhere departs from `reference_lbm.c`: the fast sphere goes from 0.261 to 0.457 (the C code gives 0.245), outside the 5% gate. The reference shapes have no walls under 5 cells, so they are unaffected.

**Closing it everywhere on the Ahmed body:** Cd 0.684, 0.686, 0.623, 0.601 and Cl +0.24, +0.17, +0.05, +0.11 at N 72, 96, 128, 160. Lift no longer changes sign and drag falls with the grid, but it is still about twice the published 0.2875. The leak is one cause of the bad convergence, not the only one.

## Wall model corrected (2026-12-23, agreed with the user). Trend check PASSED at Standard

The slip term is now taken from the resting population (`g[0] -= add`), in the GPU code and in `reference_lbm.c`. The friction the log law asks for is delivered in full and no air is created or removed. This replaces the thin-part workaround and every table above that used the wall model.

| N | Ahmed Cd before | Ahmed Cd now | Ahmed Cl now |
|---|---|---|---|
| 48 | 0.629 | 0.629 | +0.24 |
| 72 | 0.622 | 0.571 | +0.16 |
| 96 | 0.459 | 0.527 (C code 0.526) | -0.01 |
| 128 | 0.410 | 0.503 | +0.06 |
| 160 | 0.492 | 0.476 | 0.00 |

- Drag now falls at every step. It is still far above 0.2875, and at N 96 it is further away than before: the old value was lower by a cancelling error, not by accuracy.
- Flat plate at 0 degrees: Cl 0.004 (1.35 cells thick) and -0.020 (3.6 cells). At plus and minus 12 degrees and 9 cells of chord: -0.10 and +0.36, where thin-wing theory gives about 0.85 either way. Wing forces read low and unevenly.
- Sphere, wall model on: Re 1e5 0.334 (C code 0.334); Re 1e6 at 24 cells 0.368, published about 0.2 or less.
- Alternatives measured: removing the average of the slip (Ahmed 0.683 at N 96, and too little friction), and the same with its strength corrected (0.458, but the thicker flat plate has Cl 0.134 and drag bounces with the grid). The form was chosen on the flat plate and on grid convergence, before the wing check was run.

**Trend check at Standard (`scripts/wing-check.ts`, T 12).** Box Cd 0.924 against Ahmed 0.527. Rear wing: drag +0.055 +/- 0.008 m2 and rear downforce +0.420 +/- 0.029 m2. Controls: against the same wing fitted flat, tilting for downforce adds 0.138 m2 and tilting for lift removes 0.094 m2.
Most of the wing's effect (0.283 m2) comes from any plate standing above the tail. An earlier control, that a reversed wing must not raise downforce at all, failed (+0.189) and was replaced by the flat-wing baseline for that reason.
**At Preview (N 64) the control fails**: the wing is one cell thick and tilting it for lift changes nothing.

## Phase 5: recorded data and saved runs (2026-12-23)

**Two independent drag measurements** (force on the surface, and momentum lost in the wake; gate: within 15%).

| Shape | Grid | Surface Cd | Wake Cd | Gap |
|---|---|---|---|---|
| Fast sphere, Re 1e5 | Standard | 0.636 | 0.647 | 1.6% |
| Sample car | N 64 | 0.680 | 0.694 | 2.1% |
| Wing | N 64 | 1.092 | 1.141 | 4.5% |
| Tower | N 64 | 1.218 | 1.230 | 0.9% |
| Ball | N 64 | 0.659 | 0.670 | 1.7% |

The wake balance includes the push of the road on the air. Without its unit conversion the car's gap was 29%. Agreement shows that the bookkeeping is right, not that the drag is.

**Published shapes at Preview (N 64), in the app:** slow sphere 1.421 (+30%), fast sphere 0.656 (+31%), Ahmed body 0.656 (+128%).

**The tunnel of the spec is short ahead of the object, and this raises drag.** Sphere, Re 100, N 24, published 1.09:

| Tunnel | Cd |
|---|---|
| 1 S ahead (SPEC, used by the app) | 1.464 |
| 4 S ahead | 1.205 |
| 4 S ahead, 7 behind, 6 wide | 1.166 |
| 4 S ahead, 7 behind, 8 wide | 1.156 |

The spec tunnel is kept. A longer one needs several times the cells.

Statistics on the GPU match the same sums on the processor to 4.2e-7. A Preview run saves about 603 MB in 210 files.
Not yet exercised through the interface: split pieces, wheels in one mesh, per-part sealing, spinning parts, wind profile, grid check, Run both, battery and thermal handling.

## Phase 6: data window, sweeps, compare, export (2026-12-23)

- All 126 quantities that apply to a car open without a missing or invalid value; 61 ms each once the first list is worked out.
- Export all data: 83 files at N 48. All 49 single numbers reopen in Python exactly equal; surface forces in the table add up to the drag within 1%.
- A sweep of wind angle 0, 4, 8 degrees, with the app killed during the second run, continued and finished: drag 992, 968, 1,065 N at Preview.
- Found by looking at screenshots, now tested: the force inside a box around the whole car read 513 N of 992 N, because the recording cells just outside the surface were left out.

## Phase 7: presentation mode (2026-12-23)

- Full rehearsals from saved Preview runs, car and tower: 120 fps in five of six scenes, 83 (tower) and 93 (car) in the wake scene.
- No banned word on screen in any template, for four object types, five drag levels and four lift levels; none in either rehearsal.
- Two car versions with the same settings: "about 20% less drag" for a lower roof. Runs with different settings are not offered for comparison.
- A 40 s show films in 5 s at 1080p. Second display not tested: this Mac had one screen, so the presenter window opened on the same one.

## Phase 8: Precision mode (2026-12-24, OpenFOAM v2612, Apple M5 Pro, 10 processes)

Reference car (Ahmed body, 25° slant, fixed ground, Re 4.29e6), started from the app. Published Cd 0.2875; the gate is within 8%.

| Grid | Surface cells per length | Cells | Cd | Error | Gate |
|---|---|---|---|---|---|
| Coarse | 64 | 0.10 million | 0.338 | +17.7% | Fails |
| Normal | 128 | 0.44 million | 0.299 | +4.0% | **Passes** |
| Fine | 256 | 2.00 million | 0.305 | +5.9% | **Unreliable**: the same settings passed once and failed once (2026-12-27) |

- At Normal: Cl 0.354, y+ 71 on average, drag steady within 0.02% over the last 500 iterations, no grid faults. Two runs gave 0.2994 and 0.299.
- **Fine (2026-12-27), first run:** Cd 0.3045, Cl 0.321, y+ 49 on average, no grid faults, 1,500 iterations in 12 min 39 s. Drag steady within 0.5% over the last 500 iterations in averages of 100; single iterations still swing between about 0.295 and 0.311.
- **The Fine pass was partly luck (found later the same day).** The same settings run again gave Cd 0.3053 (+6.2%) but drag still moved by 1.2%, over the 1% limit. Five Fine runs, two with these settings and three with a different process count or cell order, read Cd 0.303 to 0.307 (+5% to +7%), and two of the five passed. Ending each run at other points after iteration 1,000 would have passed only 8% to 37% of the time. The drag value repeats; its steadiness does not. At Normal three new runs all passed, moving by 0.04% or less (Cd 0.2986 to 0.2991), and in the one checked this way every window did.
- **Normal and Fine agree within 2%, but this is not proof of grid independence.** Cd fell by 0.039 from Coarse to Normal, then rose by 0.005 to Fine. Because it changed direction, no grid-free value can be worked out from these three grids. Fine is further from the published value than Normal (+5.9% against +4.0%), so part of the agreement at Normal is luck. y+ also changes between the grids. Cl fell from 0.354 to 0.321 (9%) and has not settled with the grid.
- A grid that has not passed on this Mac never gives the Checked badge. Coarse cannot.
- Sample car at Normal: Cd 0.340, Cl 0.088, y+ 176, 0.39 million cells, 2 minutes. Its drag still wandered by 1.9% and 2.9% in two runs over the last 500 iterations (limit 1%), so it is marked Not settled, not Checked. The same car reads about 0.68 in Live mode at Preview.
- Ball with holes at Coarse: wrapped in a closed skin, Cd 0.165, not settled. The flow behind a ball swings, which a steady method cannot follow.
- Wall layers are only partly built at Coarse on the sample car (45% of the layer cells; y+ 350, outside 30 to 300).
- Relaxation of 0.9 (tutorial setting) diverged within 21 iterations. With U 0.7, k and omega 0.5 all runs since have been stable.
- Found while checking and fixed: wheel positions went to OpenFOAM in cells instead of metres (sample car Cl 1.28 before, 0.04 after; the reference car has no wheels). A unit test now holds this.
- 42 of 126 quantities do not apply to a steady average. They say so instead of showing a value.
- Not supported: wind profile near the ground, spinning parts other than wheels, wheels set by the axle sliders. The app says so.
- Also found: the Vortices and Wake views slowed a live run to a tenth of its speed or less (0.5 to 0.9% of the run per second against 10%). During a run they now draw at up to 40 fps and half sharpness, which restores 9%. `tests/ui/speed.spec.ts` holds this.

## Faster, same answers (2026-12-27, sample car, Apple M5 Pro, branch `optimisations`)

Reproduce with `scripts/run-ts.sh scripts/bench.ts` and, after `npm run build`, `AEROLAB_PROFILE=Standard npx playwright test profile`. Other programs were open, so times vary by a few per cent.

| Whole run in the app | Before | After |
|---|---|---|
| Preview | 11.1 s | 9.7 to 10.3 s |
| Standard | 67 and 70 s | 46 to 51 s |
| Fine | 515 s | 382 s |

- **The solver now walks memory in one line of 256 cells per work group instead of blocks of 32 × 2 × 2.** Blocks read memory out of order. Solver alone: 2,280 to 3,000 million cell updates per second at N 96, 2,380 to 3,040 at N 160, no real change at N 64. Every stored value and force equals the old kernel's in eight cases (car, Ahmed body, spheres; f16, f32, three slabs, wind profile; 200 to 1,000 steps).
- **What is left is small.** A kernel that only moves the data, with no physics, reaches about 3,550. No rewrite of this scheme on this grid can be much more than 1.2 times faster than now. Several times faster needs fewer cells, such as nested grids, which is a different method and needs a new oracle.
- Tried, no gain: scalars instead of arrays, sizes written into the shader, work groups of 128, 512 and 1,024. Switching off the shader's bounds checks gave 2% and is not worth it.
- Tried and dropped: sharing the code of the inlet and outlet planes (another 6% to 9%). It rounds differently there, so after 200 steps about half the stored values differ in their last digits.
- Import of 600 parts: 4,234 to 16 ms. Checking 1.2 million triangles for holes: 6,827 to 280 ms. One spectrum: 2.7 to 0.65 ms. Results equal the old code's; `tests/unit/faster.test.ts` holds this.

OpenFOAM, tried on the reference car at Fine and the sample car at Normal:

| Change | Speed | Result |
|---|---|---|
| Keep all gradients (`cache`) | 1.05 times | Identical forces. **Kept** |
| 14 processes instead of 10 | 1.2 times | 1 of 12 short runs of the sample car blew up, 0 of 12 with 10. Dropped |
| `renumberMesh` | 1.1 times | 3 of 9 runs of the sample car blew up. Both Fine runs failed the gate. Dropped |
| `renumber` in GAMG, `DICGaussSeidel`, larger coarsest level | none or slower | Dropped |

The mesher does not give exactly the same grid twice, so repeated runs differ slightly.

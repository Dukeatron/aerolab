# AeroLab

Virtual wind tunnel for macOS (Electron + raw WebGPU). **The full specification is [SPEC.md](SPEC.md)**; read the relevant section before changing anything. Build in the phase order of section 13; do not start a phase until the previous gate passes.

## Commands

| Command | Does |
|---|---|
| `npm start` | Run the app in development |
| `npm run dist` | Build `AeroLab.app` and `.dmg` (ad hoc signed) |
| `npm run typecheck` | Strict TypeScript check |
| `npm run ref:build` / `npm run ref:cache` | Compile the C oracle / cache its results |
| `npm run test:unit` | Unit tests |
| `npm run test:physics` | Headless GPU physics tests against the C oracle |
| `npm run test:import` | Import torture test |
| `npm run test:ui` | Playwright driving Electron |
| `scripts/run-ts.sh scripts/bench.ts` | Solver speed. `AEROLAB_PROFILE=Standard npx playwright test profile` times a whole run |

## Layout

```
electron/     main process, preload, menus, power and thermal handling, helpers
src/app       React UI, state store          src/import    format router, loaders, units, clean-up
src/geometry  voxelizer, flood fill, wheels  src/solver    SolverBackend, WebGPU LBM, WGSL, forces
src/record    accumulators, snapshots        src/analysis  pure functions: coefficients, statistics
src/render    render pipelines               src/present   scenes, plain-language text
precision/    OpenFOAM (phase 8)             reference/    reference_lbm.c, the test oracle
tests/        physics/ unit/ import/ ui/ fixtures/
```

## Rules

1. Port the solver scheme of SPEC section 5 as written. Section 5.4 lists simplifications that failed; do not go back to them.
2. `reference/reference_lbm.c` (SPEC Appendix A) is the oracle. If the GPU disagrees, the GPU code is wrong until shown otherwise.
3. Never fake a result: no placeholder coefficients, no smoothing that hides divergence, no hard-coded demo numbers, no loosened gates. If a gate fails after three honest attempts, stop and report what was measured.
4. Every number on screen has a unit, a source and a status (settling, converged, not trustworthy).
5. Do not copy code from FluidX3D (non-commercial licence).
6. Commit at the end of each phase with gate results in the message.
7. Above everything except rule 3, SPEC section 6 and SPEC section 3.1 security: any uploaded model must run, record the most data possible, be a real macOS app.
8. Make ordinary implementation choices without asking. Ask only if the choice changes what the user can do.
9. Nothing may assume the model is a car. Never install Blender or OpenFOAM; detect them.
10. Uploaded models are untrusted: parse in worker processes with memory limit and timeout; never run scripts in them.

## Known limits

Read [docs/measurements.md](docs/measurements.md) before making any accuracy claim in the app. Absolute drag reads far too high (Ahmed Cd 0.53 at Standard against 0.29) but falls steadily with the grid. Same-grid comparisons passed both halves of the trend check at Standard. At Preview the rear-wing control fails, so small add-on parts must not be judged there.

Precision mode (OpenFOAM): the reference car passes the gate at Normal (Cd 0.299, +4.0%) every time and fails at Coarse (+17.7%). At Fine the value repeats (+5% to +7%) but its steadiness is luck: the same settings passed once and failed once, so do not claim that Fine passes. Drag fell and then rose with the grid, so do not claim grid independence or that Fine is more accurate than Normal. Raise `RECIPE` in `src/app/precise.ts` whenever `precision/case.ts` changes the mesh or solver settings.

The wall model differs from SPEC section 5 and Appendix A in one line, agreed with the user on 2026-12-23: its slip is taken from the resting population so that edges conserve mass.

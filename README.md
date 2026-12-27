# AeroLab

A virtual wind tunnel for Apple silicon Macs. Drop in a 3D model, press **Run**, and watch the air move. It works offline, and your models never leave the Mac.

## Try it

You need an Apple silicon Mac with macOS 13 or later. To build it you also need Node.js.

- In development: `npm install`, then `npm start`.
- As an app: `npm run dist`, then open `release/AeroLab-0.1.0-arm64.dmg` and drag AeroLab to Applications.

## First launch on another Mac

The app is signed only for local use, not with a paid Apple Developer ID. A Mac that received it by download or AirDrop will block it the first time. To allow it, try to open the app once, then go to **System Settings, Privacy & Security** and choose **Open Anyway**. To avoid this step for others, sign and notarize it with an Apple Developer ID.

## What the numbers mean

Live results are marked **Trend only**. Use them to compare designs run with the same settings at Standard or finer, not as exact values. Drag on the reference car reads well above the published value (about 80% at Standard), and comes down steadily with a finer grid.

**Precision mode** gives drag closer to the real value. It uses [OpenFOAM](https://www.openfoam.com), which AeroLab finds but never installs; the Setup panel shows the command. On the reference car it reads 4% high at the Normal grid, 6% high at Fine and 18% high at Coarse. Fine takes several times as long as Normal and is not more accurate on that car. Its drag often does not settle within the 1% limit: with the same settings the reference car passed once and failed once. Use Normal. A result is marked **Checked** only when its grid is sound, its drag is steady, and the reference car has passed on your Mac at the same grid.

The measurements are in [docs/measurements.md](docs/measurements.md).

## Working on it

The full specification is [SPEC.md](SPEC.md).

| Command | Does |
|---|---|
| `npm run typecheck` | Strict TypeScript check |
| `npm run test:unit` | Unit tests |
| `npm run test:import` | Opens and runs difficult models on the GPU |
| `npm run ref:build`, then `npm run ref:cache` | Builds the C reference solver and stores its results |
| `npm run test:physics` | Compares the GPU solver with the C reference |
| `npm run build`, then `npm run test:ui` | Drives the app itself. The Precision tests need OpenFOAM |

## Licence

[MIT](LICENSE). The libraries AeroLab uses keep their own licences.

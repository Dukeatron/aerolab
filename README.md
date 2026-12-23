# AeroLab

A virtual wind tunnel for Apple silicon Macs. Drop in a 3D model, press **Run**, and watch the air move. It works offline, and your models never leave the Mac.

## Try it

- In development: `npm install`, then `npm start`.
- As an app: `npm run dist`, then open `release/AeroLab-0.1.0-arm64.dmg` and drag AeroLab to Applications.

## First launch on another Mac

The app is signed only for local use, not with a paid Apple Developer ID. A Mac that received it by download or AirDrop will block it the first time. To allow it, try to open the app once, then go to **System Settings, Privacy & Security** and choose **Open Anyway**. To avoid this step for others, sign and notarize it with an Apple Developer ID.

## What the numbers mean

Live results are marked **Trend only**. Use them to compare designs run with the same settings at Standard or finer, not as exact values. Drag on the reference car reads well above the published value (about 80% at Standard), and comes down steadily with a finer grid. 

**Precision mode** gives drag closer to the real value. It uses [OpenFOAM](https://www.openfoam.com), which AeroLab finds but never installs; the Setup panel shows the command. On the reference car it reads 4% high at the Normal grid and 18% high at Coarse. A result is marked **Checked** only when its grid is sound, its drag is steady, and the reference car has passed on your Mac at the same grid.

The measurements are in [docs/measurements.md](docs/measurements.md).

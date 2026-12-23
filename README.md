# AeroLab

A virtual wind tunnel for Apple silicon Macs. Drop in a 3D model, press **Run**, and watch the air move. It works offline, and your models never leave the Mac.

## Try it

- In development: `npm install`, then `npm start`.
- As an app: `npm run dist`, then open `release/AeroLab-0.1.0-arm64.dmg` and drag AeroLab to Applications.

## First launch on another Mac

The app is signed only for local use, not with a paid Apple Developer ID. A Mac that received it by download or AirDrop will block it the first time. To allow it, try to open the app once, then go to **System Settings, Privacy & Security** and choose **Open Anyway**. To avoid this step for others, sign and notarize it with an Apple Developer ID.

## What the numbers mean

Live results are marked **Trend only**. Use them to compare designs run with the same settings, not as exact values: drag on the reference car reads well above the published value, and lift can even change direction between grids. The measurements are in [docs/measurements.md](docs/measurements.md).

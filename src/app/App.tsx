import { useEffect, useState } from 'react';
import type { MacInfo } from '../../electron/api';
import { type GpuReport, runBenchmark, startGpu } from './gpu';

export function App() {
  const [info, setInfo] = useState<MacInfo | null>(null), [gpu, setGpu] = useState<GpuReport | null>(null);
  useEffect(() => {
    void (async () => {
      setInfo(await window.aero.info());
      const g = await startGpu(); setGpu(g);
      if (g.ok) { g.mlups = await runBenchmark(); setGpu({ ...g }); }
      window.aero.gpuReport({ ...g });
    })();
  }, []);
  return <main className="boot">
    <h1>AeroLab</h1>
    {info && <p>{info.chip}, {(info.totalMemory / 2 ** 30).toFixed(0)} GB memory</p>}
    {gpu && (gpu.ok ? <p>16-bit storage {gpu.f16 ? 'available' : 'not available'}, largest binding {(gpu.maxBinding / 2 ** 30).toFixed(1)} GB. {gpu.mlups ? `${gpu.mlups.toFixed(0)} million cell updates per second.` : 'Measuring speed…'}</p> : <p>{gpu.reason}</p>)}
  </main>;
}

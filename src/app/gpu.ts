import { benchmark } from '../solver/benchmark';
import { openDevice } from '../solver/lbm';

export interface GpuReport {
  ok: boolean; reason?: string; name: string; f16: boolean; maxBinding: number; maxBuffer: number; storageBuffers: number; mlups?: number;
}
let device: Promise<GPUDevice> | null = null;
export const getDevice = (): Promise<GPUDevice> => (device ??= openDevice(navigator.gpu));

export async function startGpu(): Promise<GpuReport> {
  const none = { ok: false, name: '', f16: false, maxBinding: 0, maxBuffer: 0, storageBuffers: 0 };
  if (!navigator.gpu) return { ...none, reason: 'WebGPU is not available on this Mac.' };
  try {
    const d = await getDevice(), i = d.adapterInfo, l = d.limits;
    return { ok: true, name: [i.vendor, i.architecture, i.description].filter(Boolean).join(' '), f16: d.features.has('shader-f16'),
      maxBinding: l.maxStorageBufferBindingSize, maxBuffer: l.maxBufferSize, storageBuffers: l.maxStorageBuffersPerShaderStage };
  } catch (e) { return { ...none, reason: e instanceof Error ? e.message : String(e) }; }
}
export const runBenchmark = async (): Promise<number> => benchmark(await getDevice());

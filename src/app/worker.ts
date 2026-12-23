// One helper thread for all geometry work.
import type { Answer, Ask } from './geometry.worker';

let worker: Worker | null = null, nextId = 0;
const waiting = new Map<number, { ok: (a: Answer) => void; bad: (e: Error) => void }>();
export function ask<T extends Answer>(a: Ask, move: Transferable[] = []): Promise<T> {
  if (!worker) {
    worker = new Worker(new URL('./geometry.worker.ts', import.meta.url), { type: 'module' });
    worker.onmessage = (e: MessageEvent<{ id: number; out?: Answer; error?: string }>) => { const w = waiting.get(e.data.id); waiting.delete(e.data.id); if (e.data.out) w?.ok(e.data.out); else w?.bad(new Error(e.data.error)); };
    worker.onerror = (e) => { for (const w of waiting.values()) w.bad(new Error(e.message || 'The geometry worker stopped')); waiting.clear(); worker = null; };
  }
  const id = nextId++; return new Promise((ok, bad) => { waiting.set(id, { ok: ok as (x: Answer) => void, bad }); worker!.postMessage({ id, ask: a }, move); });
}

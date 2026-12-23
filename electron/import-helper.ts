// Parses untrusted model files in its own process, so a hostile or broken file can only take this process down.
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { loadModel } from '../src/import/load';
import { ImportError, type ImportedModel } from '../src/import/types';
import { understand } from '../src/import/understand';

export interface ImportRequest { files: [string, Uint8Array][]; deflection?: number; time?: number }
export type ImportReply = { ok: true; model: ImportedModel; understanding: ReturnType<typeof understand> } | { ok: false; reason: string; message: string; fix: string };

process.parentPort.once('message', async (e: { data: ImportRequest }) => {
  let reply: ImportReply;
  try {
    const { files, ...o } = e.data, model = await loadModel(new Map(files), { ...o, require: createRequire(__filename), draco: join(__dirname, 'draco_decoder.js') });
    reply = { ok: true, model, understanding: understand(model, files[0]?.[0]) };
  } catch (x) {
    reply = x instanceof ImportError ? { ok: false, reason: x.reason, message: x.message, fix: x.fix }
      : { ok: false, reason: 'damaged', message: 'This file could not be read.', fix: 'Export it again, if possible as STL, GLB or STEP.' };
  }
  process.parentPort.postMessage(reply);
});

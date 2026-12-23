// In-process Draco decoding for GLTFLoader. DRACOLoader itself needs web workers, and import already runs in a helper.
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname } from 'node:path';
import { BufferAttribute, BufferGeometry } from 'three';

/* eslint-disable @typescript-eslint/no-explicit-any */
let lib: Promise<any> | null = null;
// three.js marks its folder as ES modules, but this file is CommonJS, so require() would find no exports.
const library = (req: NodeJS.Require, file?: string): Promise<any> => (lib ??= (async () => {
  const path = file ?? req.resolve('three/examples/jsm/libs/draco/gltf/draco_decoder.js'), mod: { exports: any } = { exports: {} };
  new Function('module', 'exports', 'require', '__dirname', '__filename', readFileSync(path, 'utf8'))(mod, mod.exports, req, dirname(path), path);
  return mod.exports({});
})());

export class InlineDraco {
  constructor(private readonly req: NodeJS.Require = createRequire(import.meta.url), private readonly file?: string) {}
  preload(): this { return this; }
  dispose(): void {}
  decodeDracoFile(buffer: ArrayBuffer, done: (g: BufferGeometry) => void, ids: Record<string, number>, _types: unknown, _space: unknown, fail: (e: unknown) => void = () => {}): Promise<void> {
    return this.decode(buffer, ids).then(done).catch(fail);
  }
  private async decode(buffer: ArrayBuffer, ids: Record<string, number>): Promise<BufferGeometry> {
    const d = await library(this.req, this.file), dec = new d.Decoder(), mesh = new d.Mesh(), bytes = new Int8Array(buffer);
    try {
      const st = dec.DecodeArrayToMesh(bytes, bytes.byteLength, mesh);
      if (!st.ok() || !mesh.ptr) throw new Error('Draco: ' + st.error_msg());
      const g = new BufferGeometry(), n = mesh.num_points(), faces = mesh.num_faces();
      for (const [name, id] of Object.entries(ids)) {
        const a = dec.GetAttributeByUniqueId(mesh, id), size = a.num_components(), bytesOut = n * size * 4, p = d._malloc(bytesOut);
        dec.GetAttributeDataArrayForAllPoints(mesh, a, d.DT_FLOAT32, bytesOut, p);
        g.setAttribute(name, new BufferAttribute(new Float32Array(d.HEAPF32.buffer, p, n * size).slice(), size)); d._free(p);
      }
      const p = d._malloc(faces * 12); dec.GetTrianglesUInt32Array(mesh, faces * 12, p);
      g.setIndex(new BufferAttribute(new Uint32Array(d.HEAPF32.buffer, p, faces * 3).slice(), 1)); d._free(p);
      return g;
    } finally { d.destroy(mesh); d.destroy(dec); }
  }
}

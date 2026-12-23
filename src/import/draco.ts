// In-process Draco decoding for GLTFLoader. DRACOLoader itself needs web workers, and import already runs in a helper.
import { createRequire } from 'node:module';
import { BufferAttribute, BufferGeometry } from 'three';

/* eslint-disable @typescript-eslint/no-explicit-any */
let lib: Promise<any> | null = null;
const library = (req: NodeJS.Require): Promise<any> => (lib ??= Promise.resolve(req('three/examples/jsm/libs/draco/gltf/draco_decoder.js')({})));

export class InlineDraco {
  constructor(private readonly req: NodeJS.Require = createRequire(import.meta.url)) {}
  preload(): this { return this; }
  dispose(): void {}
  decodeDracoFile(buffer: ArrayBuffer, done: (g: BufferGeometry) => void, ids: Record<string, number>, _types: unknown, _space: unknown, fail: (e: unknown) => void = () => {}): Promise<void> {
    return this.decode(buffer, ids).then(done).catch(fail);
  }
  private async decode(buffer: ArrayBuffer, ids: Record<string, number>): Promise<BufferGeometry> {
    const d = await library(this.req), dec = new d.Decoder(), mesh = new d.Mesh(), bytes = new Int8Array(buffer);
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

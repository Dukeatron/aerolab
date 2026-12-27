import { ImportError } from './types';

export const extension = (name: string): string => /\.([a-z0-9]+)$/i.exec(name)?.[1]?.toLowerCase() ?? '';
export const DIRECT = ['stl', 'obj', 'glb', 'gltf', 'ply', 'fbx', '3mf', 'dae', '3ds', 'usd', 'usda', 'usdc', 'usdz', 'wrl', 'amf', 'lwo', 'vtk', 'vtp', 'kmz'];
export const CAD = ['step', 'stp', 'iges', 'igs', 'brep', '3dm'];

const step = (menu: string) => `Open it there, choose ${menu}, and drop the exported file here.`;
const CLOSED: Record<string, [program: string, fix: string]> = {
  sldprt: ['SOLIDWORKS', step('File > Save As and pick STEP AP214 (*.step)')],
  sldasm: ['SOLIDWORKS', step('File > Save As and pick STEP AP214 (*.step)')],
  catpart: ['CATIA', step('File > Save As and pick stp')],
  catproduct: ['CATIA', step('File > Save As and pick stp')],
  f3d: ['Fusion', step('File > Export and pick STEP Files (*.step)')],
  f3z: ['Fusion', step('File > Export and pick STEP Files (*.step)')],
  ipt: ['Autodesk Inventor', step('File > Export > CAD Format and pick STEP Files')],
  iam: ['Autodesk Inventor', step('File > Export > CAD Format and pick STEP Files')],
  prt: ['Creo or Siemens NX', step('File > Save As (Creo) or File > Export > STEP (NX)')],
  asm: ['Creo or Solid Edge', step('File > Save As and pick STEP')],
  skp: ['SketchUp', step('File > Export > 3D Model and pick STL or COLLADA (.dae)')],
  x_t: ['a Parasolid program', step('File > Export or Save As and pick STEP')],
  x_b: ['a Parasolid program', step('File > Export or Save As and pick STEP')],
};
export function closedFormat(name: string): ImportError | null {
  const key = /\.(x_[tb])$/i.exec(name)?.[1]?.toLowerCase() ?? extension(name), c = Object.hasOwn(CLOSED, key) ? CLOSED[key] : undefined;
  return c ? new ImportError('closed', `This file is in a private format that only ${c[0]} can read.`, c[1]) : null;
}

/** File type from its contents, falling back to the extension. */
export function detect(name: string, b: Uint8Array): string {
  const ext = extension(name), v = new DataView(b.buffer, b.byteOffset, b.byteLength);
  const latin = (n: number) => new TextDecoder('latin1').decode(b.subarray(0, n));
  const head = latin(4096), t = head.replace(/^\u00ef\u00bb\u00bf/, '').trimStart();
  if (head.startsWith('glTF')) return 'glb';
  if (head.startsWith('PK\u0003\u0004')) return ['3mf', 'usdz', 'kmz', 'amf'].includes(ext) || closedFormat(name) ? ext : 'zip';
  if (head.startsWith('PXR-USDC')) return 'usdc';
  if (t.startsWith('#usda')) return 'usda';
  if (head.startsWith('BLENDER') || (ext === 'blend' && (v.byteLength > 4 && (v.getUint32(0) === 0x28b52ffd || v.getUint16(0) === 0x1f8b)))) return 'blend';
  if (head.startsWith('Kaydara FBX Binary') || /^;\s*FBX/.test(t)) return 'fbx';
  if (head.startsWith('3D Geometry File Format')) return '3dm';
  if (t.startsWith('ISO-10303-21')) return 'step';
  if (/^ply\s/.test(t)) return 'ply';
  if (/^#VRML/.test(t)) return 'wrl';
  if (t.startsWith('# vtk DataFile') || /<VTKFile/.test(t)) return 'vtk';
  if (/^(DBRep_DrawableShape|CASCADE Topology)/.test(t)) return 'brep';
  if (/<COLLADA/i.test(t)) return 'dae';
  if (/<amf/i.test(t)) return 'amf';
  if (/^FORM....(LWO|LXO)/s.test(head)) return 'lwo';
  if (b.length > 80 && head[72] === 'S' && /^S\s*1/.test(head.slice(72, 80)) && ['igs', 'iges', ''].includes(ext)) return 'iges';
  if (/^\{/.test(t) && /"asset"\s*:|"meshes"\s*:/.test(new TextDecoder().decode(b))) return 'gltf';
  if (b.length >= 84 && b.length === 84 + 50 * v.getUint32(80, true)) return 'stl';
  if (/^solid\b/.test(t) && /facet|endsolid/.test(t)) return 'stl';
  if (b.length > 6 && v.getUint16(0, true) === 0x4d4d && v.getUint32(2, true) <= b.length) return '3ds';
  if (/^\s*(v|vn|vt|o|g|mtllib)\s+\S/m.test(head) && /^\s*v\s+-?[\d.]/m.test(new TextDecoder('latin1').decode(b.subarray(0, 1 << 20)))) return 'obj';
  const other = { stp: 'step', igs: 'iges', vrml: 'wrl', vtp: 'vtk', usd: 'usdc' } as Record<string, string>; return Object.hasOwn(other, ext) ? other[ext]! : ext;
}

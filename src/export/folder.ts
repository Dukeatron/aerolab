// "Export all data": every quantity, the raw fields, a dictionary, and a script that opens them (SPEC 7.8).
import { classIn, recorded } from '../analysis/run';
import { tableFromArrays, tableToIPC } from 'apache-arrow';
import { CATALOGUE, Context, entriesFor, fieldScale, findings, airKey } from '../analysis/catalogue';
import { field, FIELDS } from '../analysis/fields';
import { column } from '../analysis/forces';
import { metresOf, type RunMeta } from '../analysis/run';
import { surfaceField, SURFACES } from '../analysis/surface';
import { asTable, csv, json, npy, vti, vtp } from './formats';

export type Badge = 'Trend only' | 'Not settled' | 'Checked';
/** What must travel with every exported number. */
export const provenance = (m: RunMeta, badge: Badge): string[] => [`AeroLab ${m.mode} run "${m.name}", ${m.created}`, `Solver ${m.solver}, ${m.preset} grid (N ${m.N}), ${m.kmh} km/h, ground ${m.ground}, surface air ${m.airflow}, wall model ${m.wallModel ? 'on' : 'off'}`, `Blockage ${(m.blockage * 100).toFixed(1)}%, trust: ${badge}. The ± covers unsteady air only, not grid error.`, 'Computer simulation. Estimated values.'];
const AXIS_FILES = 'x runs along the airflow, y across, z up. Arrays are indexed [z, y, x].';
export interface MeshIn { positions: Float32Array; index: Uint32Array; /** The mesh is a simpler copy of a very detailed model. */ simpler?: boolean }
export const SIMPLER = 'The surface mesh is a simpler copy of this very detailed model. The simulation used the full model.';
/** Values of per-cell surface fields at each mesh vertex, from the nearest boundary cells. All fields at once, because finding the cells is the slow part. */
export function onMesh(x: Context, fields: readonly Float32Array[], mesh: Float32Array): Float32Array[] {
  const m = x.r.meta, [X, Y] = m.dims, cells = x.r.surface.cells, n = mesh.length / 3, out = fields.map(() => new Float32Array(n)); if (!cells.length) return out;
  const lo = [Infinity, Infinity, Infinity], hi = [-1, -1, -1], place = (k: number): [number, number, number] => [k % X, Math.floor(k / X) % Y, Math.floor(k / X / Y)];
  for (const k of cells) place(k).forEach((v, a) => { if (v < lo[a]!) lo[a] = v; if (v > hi[a]!) hi[a] = v; });
  const A = hi[0]! - lo[0]! + 1, B = hi[1]! - lo[1]! + 1, at = new Int32Array(A * B * (hi[2]! - lo[2]! + 1)); cells.forEach((k, c) => { const [a, b, d] = place(k); at[((d - lo[2]!) * B + b - lo[1]!) * A + a - lo[0]!] = c + 1; });
  const s = new Float64Array(fields.length), last = new Float64Array(fields.length);
  for (let i = 0; i < n; i++) {
    const px = mesh[3 * i]! / m.cell + m.shift[0]! - 0.5, py = mesh[3 * i + 1]! / m.cell + m.shift[1]! - 0.5, pz = mesh[3 * i + 2]! / m.cell + m.shift[2]! - 0.5, bx = Math.round(px), by = Math.round(py), bz = Math.round(pz); let w = 0; s.fill(0);
    for (let R = 1; R < 5 && !w; R++) for (let z = Math.max(lo[2]!, bz - R); z <= Math.min(hi[2]!, bz + R); z++) for (let y = Math.max(lo[1]!, by - R); y <= Math.min(hi[1]!, by + R); y++) for (let q = Math.max(lo[0]!, bx - R); q <= Math.min(hi[0]!, bx + R); q++) {
      const c = at[((z - lo[2]!) * B + y - lo[1]!) * A + q - lo[0]!]!; if (!c) continue; const g = Math.exp(-((q - px) ** 2 + (y - py) ** 2 + (z - pz) ** 2)); w += g; for (let f = 0; f < s.length; f++) s[f]! += g * fields[f]![c - 1]!;
    }
    for (let f = 0; f < s.length; f++) last[f] = out[f]![i] = w ? s[f]! / w : last[f]!;
  }
  return out;
}
/** Yields one file at a time, so nothing but the current one is in memory. */
export function* everything(x: Context, badge: Badge, mesh: MeshIn): Generator<[string, Uint8Array]> {
  const r = x.r, m = r.meta, notes = [...provenance(m, badge), ...(mesh.simpler ? [SIMPLER] : [])], used = entriesFor(m.type), dictionary: Record<string, unknown>[] = [], numbers: (string | number)[][] = [];
  for (const e of used) {
    const v = e.value(x), row: Record<string, unknown> = { id: e.id, name: e.name, group: e.group, unit: e.unit, class: classIn(r.meta, e.id, e.cls), definition: e.plain, formula: e.formula };
    if (v.kind === 'none') row.missing = v.why; else if (v.kind === 'field') row.file = v.where === 'air' ? `air_${v.id}.npy` : `surface.csv, column ${v.id}`; else if (v.kind === 'number') { row.file = 'numbers.csv'; row.value = v.value; if (v.error !== undefined) row.plus_minus = v.error; numbers.push([e.id, e.name, v.value, v.error ?? '', e.unit, e.cls, badge]); }
    else { const t = asTable(v, e.unit)!; row.file = `${e.id}.csv`; yield [`${e.id}.csv`, csv(t.head, t.rows, [`${e.name}. ${e.plain} Class: ${classIn(r.meta, e.id, e.cls)}.`, ...notes])]; } dictionary.push(row);
  }
  yield ['numbers.csv', csv(['id', 'name', 'value', 'plus_minus', 'unit', 'class', 'trust'], numbers, notes)];
  const s = r.surface, defs = SURFACES.filter((d) => recorded(r.meta, d.id)).map((d) => ({ d, v: surfaceField(d.id, r) })), k = (u: string) => fieldScale(u, x);
  yield ['surface.csv', csv(['x_m', 'y_m', 'z_m', 'part', ...defs.map(({ d }) => d.id), 'fx_N', 'fy_N', 'fz_N'], Array.from(s.cells, (c, i) => [...metresOf(m, c), s.part[i]!, ...defs.map(({ d, v }) => v[i]! * k(d.unit)), ...[4, 5, 6].map((q) => s.data[12 * i + q]! * x.s.F)]), notes)];
  const [X, Y, Z] = r.half.region.size;
  for (const f of FIELDS) { if (!recorded(r.meta, f.id)) continue; const v = x.kept<Float32Array>(airKey(f.id)) ?? field(f.id, r.half, m.N), u = k(f.unit), o = new Float32Array(v.length); for (let i = 0; i < v.length; i++) o[i] = v[i]! * u; yield [`air_${f.id}.npy`, npy(o, [Z, Y, X])]; }
  yield ['raw_half.npy', npy(r.half.data, [Z, Y, X, 12])]; if (r.near) { const q = r.near.region.size; yield ['raw_near_object.npy', npy(r.near.data, [q[2], q[1], q[0], 12])]; }
  const P = r.history.partCount; yield ['history_total.npy', npy(r.history.total, [r.history.steps.length, 9])]; yield ['history_parts.npy', npy(r.history.parts, [r.history.steps.length, P, 9])]; yield ['taps.npy', npy(r.taps.data, [r.taps.count, r.taps.width])]; if (r.probes.count) yield ['probes.npy', npy(r.probes.data, [r.probes.count, r.probes.width / 4, 4])];
  yield ['history.arrow', tableToIPC(tableFromArrays({ time_s: Float64Array.from(r.history.steps, (q) => q * x.s.dt), ...Object.fromEntries(['drag_N', 'side_N', 'lift_N'].map((n, a) => [n, Float64Array.from(column(r.history.total, 9, a), (v) => v * x.s.F)])), ...Object.fromEntries(['roll_Nm', 'pitch_Nm', 'yaw_Nm'].map((n, a) => [n, Float64Array.from(column(r.history.total, 9, 3 + a), (v) => v * x.s.F * x.s.h)])) }), 'file')];
  const half = r.half.data, n = X * Y * Z, vel = new Float32Array(3 * n), cp = new Float32Array(n); for (let i = 0; i < n; i++) { for (let a = 0; a < 3; a++) vel[3 * i + a] = half[12 * i + a]! * x.s.V; cp[i] = half[12 * i + 3]! * x.s.q; }
  yield ['air.vti', vti([X, Y, Z], m.shift.map((c) => -c * m.cell), 2 * m.cell, [{ name: 'velocity_m_s', comps: 3, data: vel }, { name: 'pressure_Pa', comps: 1, data: cp }])];
  yield ['surface.vtp', vtp(mesh.positions, mesh.index, onMesh(x, defs.map(({ v }) => v), mesh.positions).map((w, q) => { const { d } = defs[q]!, u = k(d.unit); for (let i = 0; i < w.length; i++) w[i]! *= u; return { name: d.id, data: w }; }))];
  yield ['settings.json', json({ ...m, trust: badge, notes })]; yield ['findings.json', json(findings(x))];
  yield ['dictionary.json', json({ about: notes, axes: AXIS_FILES, raw: { half_and_near: 'Channels: mean u, v, w (share of wind speed), mean Cp, then means of uu, vv, ww, pp, uv, uw, vw, ppp.', half_cell_m: 2 * m.cell, near_cell_m: m.cell, near_first_cell: r.near?.region.min, object_corner_cell: m.shift, history: `Columns: force x y z, moment x y z, pressure share x y z, in lattice units. Newtons = value x ${x.s.F}. Time step ${x.s.dt} s.` }, quantities: dictionary })];
  yield ['open_in_python.py', new TextEncoder().encode(PYTHON)]; yield ['READ ME.txt', new TextEncoder().encode([...notes, '', 'dictionary.json lists every quantity with its unit, meaning, formula and class.', 'Class: Resolved is computed directly, Modelled depends on the wall or turbulence model, Indicative is a rough idea only.', 'Run: python3 open_in_python.py', 'Open air.vti and surface.vtp in ParaView.', AXIS_FILES].join('\n') + '\n')];
}
/** Needs only Python itself; uses NumPy when it is installed. */
const PYTHON = `"""Opens an AeroLab export. Usage: python3 open_in_python.py [folder]"""
import ast, csv, json, struct, sys
from pathlib import Path

folder = Path(sys.argv[1]) if len(sys.argv) > 1 else Path(__file__).parent
dictionary = json.loads((folder / "dictionary.json").read_text())
settings = json.loads((folder / "settings.json").read_text())


def table(name):
    """A CSV file as a list of rows. Lines starting with # are notes."""
    with open(folder / name, newline="") as f:
        return list(csv.DictReader(line for line in f if not line.startswith("#")))


def array(name):
    """An .npy file. Returns a NumPy array, or (shape, flat array) without NumPy."""
    try:
        import numpy
        return numpy.load(folder / name)
    except ImportError:
        import array as arrays
        raw = (folder / name).read_bytes()
        size = struct.unpack("<H", raw[8:10])[0]
        head = ast.literal_eval(raw[10:10 + size].decode())
        return head["shape"], arrays.array({"<f4": "f", "<f8": "d"}[head["descr"]], raw[10 + size:])


if __name__ == "__main__":
    print(settings["name"], settings["preset"], settings["kmh"], "km/h,", settings["trust"])
    for row in table("numbers.csv"):
        print(f'{row["name"]:42} {float(row["value"]):12.5g} {row["unit"]:8} {row["class"]}')
    speed = array("air_speed.npy")
    print("air speed array:", speed.shape if hasattr(speed, "shape") else speed[0])
`;
export const dictionaryIds = (): string[] => CATALOGUE.map((e) => e.id);

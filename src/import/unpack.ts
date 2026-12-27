// Unpacks ZIP files, including ZIPs inside ZIPs, within fixed limits. Contents are untrusted: nothing is written to disk.
import { unzipSync, type UnzipFileInfo } from 'fflate';
import { detect } from './detect';
import { type Files, ImportError } from './types';

const MOST_BYTES = 4 * 2 ** 30, DEEPEST = 4;
const UNPACK = 'Unpack it with the app that made it and drop the folder here.';
/** Files that systems add on their own: resource forks, .DS_Store, Thumbs.db. */
const litter = (path: string): boolean => /(^|\/)(__MACOSX\/|\.[^/]*$|thumbs\.db$|desktop\.ini$)/i.test(path);
/** Files that never hold a shape, so leaving one out needs no mention. */
export const aside = (path: string): boolean => /\.(png|jpe?g|tga|dds|tiff?|bmp|webp|gif|hdr|exr|txt|md|pdf|html?|mtl)$/i.test(path);
/** Bytes an entry can really take. The declared size may be forged, and stored entries are copied at their packed size. */
export const weight = (f: Pick<UnzipFileInfo, 'size' | 'originalSize'>): number => Math.max(f.size, f.originalSize);
/** What a ZIP would unpack to, without unpacking it. */
function unpackedSize(b: Uint8Array): number { let n = 0; try { unzipSync(b, { filter: (f) => { n += weight(f); return false; } }); } catch { /* the reader for this format explains damage */ } return n; }

/** Whether any entry needs a password, read from the archive's own table of contents. */
function locked(b: Uint8Array): boolean {
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength);
  let end = b.length - 22; const stop = Math.max(0, end - 65_535);
  while (end >= stop && v.getUint32(end, true) !== 0x06054b50) end--;
  if (end < stop) return false;
  for (let at = v.getUint32(end + 16, true), n = v.getUint16(end + 10, true); n > 0 && at + 46 <= b.length && v.getUint32(at, true) === 0x02014b50; n--) {
    if (v.getUint16(at + 8, true) & 1) return true;
    at += 46 + v.getUint16(at + 28, true) + v.getUint16(at + 30, true) + v.getUint16(at + 32, true);
  }
  return false;
}

export interface Unpacked { files: Files; /** Paths of the files that came out of a ZIP. */ zipped: Set<string>; /** What was left out and why. */ skipped: { path: string; why: ImportError }[] }
/** Replaces every ZIP by its contents. */
export function unpack(input: Files, most = MOST_BYTES): Unpacked {
  const files: Files = new Map(), taken = new Set<string>(), zipped = new Set<string>(), skipped: Unpacked['skipped'] = []; let bytes = 0;
  const skip = (path: string, reason: 'damaged' | 'closed', message: string, fix: string): void => { skipped.push({ path, why: new ImportError(reason, message, fix) }); };
  const tooBig = (path: string): void => skip(path, 'damaged', `This file unpacks to more than ${most / 2 ** 30} GB, which is too much to open at once.`, 'Unpack it in Finder and drop only the model here.');
  const place = (entries: [string, Uint8Array][], folder: string, depth: number): void => {
    // Files whose names are taken move together into a folder of their own, so a model keeps the files that belong to it.
    let to = folder; for (let i = 2; entries.some(([n]) => taken.has((to + n).toLowerCase())); i++) to = `${i}/${folder}`;
    const inside: [string, Uint8Array][] = [];
    for (const [n, b] of entries) {
      const path = to + n, pk = b[0] === 0x50 && b[1] === 0x4b && b[2] === 3 && b[3] === 4;
      if (pk && detect(path, b) === 'zip') { inside.push([path, b]); continue; }
      if (pk && unpackedSize(b) > most) { tooBig(path); continue; } // 3MF, USDZ, KMZ and AMF are ZIPs that their own readers unpack in full
      files.set(path, b); taken.add(path.toLowerCase()); if (depth) zipped.add(path);
    }
    for (const [path, b] of inside) open(path, b, depth + 1);
  };
  const open = (path: string, b: Uint8Array, depth: number): void => {
    if (depth > DEEPEST) { skip(path, 'damaged', 'This ZIP file has too many ZIP files inside each other.', UNPACK); return; }
    if (locked(b)) { skip(path, 'closed', 'This ZIP file is locked with a password.', 'Unpack it with the app that made it, using the password, and drop the folder here.'); return; }
    let inner: Record<string, Uint8Array>; const left: (() => void)[] = [];
    try {
      inner = unzipSync(b, { filter: (f) => {
        const name = f.name.replace(/\\/g, '/'); if (name.endsWith('/') || litter(name)) return false;
        if (f.compression !== 0 && f.compression !== 8) { left.push(() => skip(f.name, 'closed', 'This ZIP file is packed in a way AeroLab cannot read.', UNPACK)); return false; }
        if (bytes + weight(f) > most) { left.push(() => tooBig(f.name)); return false; }
        bytes += weight(f); return true;
      } });
    } catch { skip(path, 'damaged', 'This ZIP file is damaged and cannot be unpacked.', 'Download or create the ZIP again.'); return; }
    for (const f of left) f();
    // Contents land in the folder that held the ZIP, as if unpacked in place.
    place(Object.entries(inner).map(([k, v]) => [k.replace(/\\/g, '/'), v]), path.replace(/[^/]*$/, ''), depth);
  };
  place([...input], '', 0);
  return { files, zipped, skipped };
}
/** Tells the user which possible models were left out, when something else in the same drop opened. */
export function skippedNote(skipped: Unpacked['skipped']): string[] {
  const s = skipped.filter((q) => !aside(q.path)); if (!s.length) return [];
  const name = s[0]!.path.split('/').pop()!; return [`${s.length === 1 ? `${name} was` : `${s.length} files, such as ${name}, were`} left out. ${s[0]!.why.message} ${s[0]!.why.fix}`];
}

/** One named piece of a model: triangle corners, or bare points when the file has no faces. */
export interface Part { name: string; positions: Float32Array; index: Uint32Array | null; points?: boolean }
export interface ImportedModel {
  parts: Part[];
  /** Metres per file unit, or null when the file does not say. */
  unit: number | null;
  /** The file's up axis, or null when the format does not define one. */
  up: 'y' | 'z' | null;
  format: string;
  via: 'three' | 'occt' | 'rhino' | 'assimp' | 'blender';
  notes: string[];
}
export type Files = Map<string, Uint8Array>;
export type ImportReason = 'empty' | 'damaged' | 'closed' | 'no-shape';
/** Only for the three cases SPEC 4.1 allows to stop a run. The message is shown to the user as written. */
export class ImportError extends Error {
  constructor(readonly reason: ImportReason, message: string, readonly fix: string) { super(message); this.name = 'ImportError'; }
}

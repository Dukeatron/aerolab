// The three.js loaders expect a browser. This gives the import helper the few pieces they use for geometry, and
// makes every texture request resolve to nothing: images do not affect the air, and no URL is ever fetched.
import { DOMParser } from 'linkedom';
import { LoadingManager, Texture, TextureLoader } from 'three';

export function installDom(): void {
  const g = globalThis as Record<string, unknown>;
  g.DOMParser ??= DOMParser;
  g.self ??= globalThis;
  g.ProgressEvent ??= class extends Event { constructor(type: string, init: object) { super(type); Object.assign(this, init); } };
  g.window ??= { innerWidth: 1, innerHeight: 1, URL };
  TextureLoader.prototype.load = function load() { return new Texture() as never; };
}
export const offline = (): LoadingManager => new LoadingManager();

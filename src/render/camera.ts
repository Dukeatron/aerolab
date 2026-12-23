import { Matrix4, PerspectiveCamera, Vector3, WebGPUCoordinateSystem } from 'three';

export interface Pose { az: number; el: number; dist: number; target: [number, number, number]; scale: number }
/** Orbit camera, z up. Mouse drag or two fingers orbit, pinch zooms, Shift pans. */
export class OrbitCamera {
  readonly eye = new Vector3(); readonly matrix = new Matrix4();
  private readonly target = new Vector3(); private az = -2.3; private el = 0.32; private dist = 5; private scale = 1;
  private readonly cam = new PerspectiveCamera(38, 1, 0.01, 1000); private readonly off: (() => void)[] = [];
  constructor(private readonly el0: HTMLElement) {
    this.cam.up.set(0, 0, 1); this.cam.coordinateSystem = WebGPUCoordinateSystem;
    const on = <K extends keyof HTMLElementEventMap>(k: K, f: (e: HTMLElementEventMap[K]) => void) => { el0.addEventListener(k, f, { passive: false }); this.off.push(() => el0.removeEventListener(k, f)); };
    on('pointerdown', (e) => { el0.setPointerCapture(e.pointerId); });
    on('pointermove', (e) => { if (!e.buttons || !el0.hasPointerCapture(e.pointerId)) return; if (e.shiftKey || e.buttons & 2) this.pan(-e.movementX, e.movementY); else this.orbit(-e.movementX, e.movementY); });
    on('contextmenu', (e) => e.preventDefault());
    on('wheel', (e) => {
      e.preventDefault();
      if (e.ctrlKey) this.zoom(e.deltaY * 0.01);                      // macOS reports a pinch as Ctrl + wheel
      else if (e.shiftKey) this.pan(e.deltaX, -e.deltaY);
      else if (e.deltaMode === 0 && (e.deltaX !== 0 || Math.abs(e.deltaY) < 60)) this.orbit(e.deltaX, -e.deltaY);
      else this.zoom(Math.sign(e.deltaY) * 0.12);                     // a mouse wheel
    });
  }
  orbit(dx: number, dy: number): void { this.az += dx * 0.006; this.el = Math.max(-1.5, Math.min(1.5, this.el + dy * 0.006)); }
  zoom(f: number): void { this.dist = Math.max(this.scale * 0.15, Math.min(this.scale * 12, this.dist * Math.exp(f))); }
  pan(dx: number, dy: number): void {
    const k = (this.dist * 0.7) / Math.max(1, this.el0.clientHeight), r = new Vector3(-Math.sin(this.az), Math.cos(this.az), 0), f = this.eye.clone().sub(this.target).normalize();
    this.target.addScaledVector(r, dx * k).addScaledVector(new Vector3().crossVectors(f, r), dy * k);
  }
  frame(size: readonly number[]): void {
    this.scale = Math.hypot(size[0]!, size[1]!, size[2]!); this.target.set(size[0]! / 2, size[1]! / 2, size[2]! / 2); this.dist = this.scale * 1.75; this.az = -2.3; this.el = 0.32;
  }
  update(aspect: number): void {
    this.eye.set(Math.cos(this.el) * Math.cos(this.az), Math.cos(this.el) * Math.sin(this.az), Math.sin(this.el)).multiplyScalar(this.dist).add(this.target);
    this.cam.aspect = aspect; this.cam.near = this.dist * 0.01; this.cam.far = this.dist + this.scale * 20; this.cam.position.copy(this.eye); this.cam.lookAt(this.target);
    this.cam.updateProjectionMatrix(); this.cam.updateMatrixWorld(); this.matrix.multiplyMatrices(this.cam.projectionMatrix, this.cam.matrixWorldInverse);
  }
  /** Everything that sets the picture, so views can be linked and shots repeated. */
  get pose(): Pose { return { az: this.az, el: this.el, dist: this.dist, target: this.target.toArray() as Pose['target'], scale: this.scale }; }
  set pose(p: Pose) { this.az = p.az; this.el = p.el; this.dist = p.dist; this.scale = p.scale; this.target.fromArray(p.target); }
  /** Which way +x, the airflow, points on screen, in degrees clockwise from right. */
  windAngle(): number { return (Math.atan2(-Math.cos(this.az) * Math.sin(this.el), -Math.sin(this.az)) * 180) / Math.PI; }
  dispose(): void { for (const f of this.off) f(); }
}

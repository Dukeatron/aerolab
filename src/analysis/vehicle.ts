/**
 * Lift at each axle (SPEC 7.2). `moment` is about the front contact point, so its y part is sum(z Fx - (x - xf) Fz)
 * and rear lift is -My / wheelbase. Any units, as long as the moment is force times the unit of `wheelbase`.
 */
export function axleLift(force: readonly number[], moment: readonly number[], wheelbase: number): { front: number; rear: number } {
  const rear = -moment[1]! / wheelbase; return { rear, front: force[2]! - rear };
}
/** Front share of downforce, 0 to 1, or null when the car makes net lift. */
export const aeroBalance = (a: { front: number; rear: number }): number | null => (a.front + a.rear < 0 ? a.front / (a.front + a.rear) : null);

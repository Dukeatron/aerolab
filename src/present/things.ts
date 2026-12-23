// Everyday weights for comparisons. Users can edit the list; every entry says where its weight comes from.
export interface Thing { one: string; many: string; kg: number; source: string }
export const THINGS: Thing[] = [
  { one: 'a golf ball', many: 'golf balls', kg: 0.0459, source: 'Rules of Golf: at most 45.93 g' }, { one: 'a tennis ball', many: 'tennis balls', kg: 0.058, source: 'ITF rules: 56.0 to 59.4 g' }, { one: 'a football', many: 'footballs', kg: 0.43, source: 'IFAB Laws of the Game: 410 to 450 g' },
  { one: 'a litre of water', many: 'litres of water', kg: 1, source: 'Density of water' }, { one: "a men's shot put", many: 'shot puts', kg: 7.26, source: 'World Athletics rules: 7.26 kg' }, { one: 'a bucket of water', many: 'buckets of water', kg: 10, source: '10 litres of water' },
  { one: 'an Olympic lifting bar', many: 'Olympic lifting bars', kg: 20, source: "IWF rules: men's bar, 20 kg" }, { one: 'a full bath of water', many: 'full baths of water', kg: 150, source: '150 litres of water' }, { one: 'a concert grand piano', many: 'concert grand pianos', kg: 480, source: 'Steinway Model D: 480 kg' }, { one: 'a cubic metre of water', many: 'cubic metres of water', kg: 1000, source: 'Density of water' },
];
const COUNT = ['', '', 'two', 'three', 'four', 'five'];
/** The best match within 12%, with as few objects as possible. Null when nothing fits. */
export function closest(kg: number, list: Thing[]): string | null {
  for (let n = 1; n <= 5; n++) { const fit = list.filter((t) => t.kg > 0).map((t) => ({ t, off: Math.abs((n * t.kg) / kg - 1) })).filter((q) => q.off <= 0.12).sort((a, b) => a.off - b.off)[0]; if (fit) return `About the weight of ${n === 1 ? fit.t.one : `${COUNT[n]} ${fit.t.many}`}.`; } return null;
}

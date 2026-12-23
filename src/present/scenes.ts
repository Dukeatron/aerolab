// What each scene says (SPEC 9). Pure: only templates and measured numbers, never a benefit the data do not show.
import { difference, obstacles } from '../analysis/compare';
import type { RunMeta } from '../analysis/run';
import { closest, type Thing } from './things';

export type SceneId = 'object' | 'air' | 'pressure' | 'drag' | 'force' | 'compare' | 'summary';
export interface Figure { value: string; label: string }
export interface Scene { id: SceneId; title: string; line: string; figure?: string; compare?: string; figures?: Figure[]; /** Shown only with technical terms on. */ technical?: string; notes: string; hidden: boolean; /** What was replaced because it held a banned word. */ held?: string }
export interface Edit { hidden?: boolean; title?: string; line?: string; notes?: string; figures?: Figure[] }
export interface Plan { before: string | null; technical: boolean; order: SceneId[]; edits: Partial<Record<SceneId, Edit>>; seconds: number }
export const PLAN: Plan = { before: null, technical: false, order: [], edits: {}, seconds: 8 };
export const SMALL = 'Computer simulation. Estimated values.';
const BANNED = /\b(cd|cl|cda|cla|coefficients?|vorticity|vortices|reynolds|cfd|turbulence|turbulent|pascals?|pa)\b/i;
export const banned = (s: string): string | null => BANNED.exec(s.replace(/_/g, ' '))?.[0] ?? null;
export const words = (s: Scene): number => [s.line, s.figure, s.compare, ...(s.figures ?? []).flatMap((f) => [f.value, f.label])].join(' ').split(/\s+/).filter(Boolean).length;
const two = (v: number): string => { const p = 10 ** (Math.floor(Math.log10(v)) - 1); return Math.round(Math.round(v / p) * p).toLocaleString('en'); };
/** A weight as people say it: 38 kg, 140 kg, 2.4 kg, 85 g. */
export function weight(kg: number): string { const a = Math.abs(kg); return !(a > 0) ? '0 kg' : a >= 9950 ? `${two(a / 1000)} tonnes` : a >= 99.5 ? `${two(a)} kg` : a >= 9.95 ? `${Math.round(a)} kg` : a >= 0.995 ? `${+a.toFixed(1)} kg` : a >= 0.00995 ? `${Math.round(a * 1000)} g` : 'under 10 g'; }
const G = 9.80665, value = (m: RunMeta, id: string): number => m.numbers[id]?.[0] ?? NaN, sure = (m: RunMeta, id: string): boolean => { const q = m.numbers[id]; return !!q && Math.abs(q[0]) > (q[1] ?? 0); };
/** Whether two runs can honestly be shown as before and after. */
export const comparable = (now: RunMeta, before: RunMeta): boolean => now.type === before.type && now.kmh === before.kmh && now.settled && before.settled && !obstacles(before, now).length;
export function change(now: RunMeta, before: RunMeta): { line: string; figure?: string } {
  const d = difference(before, now, 'drag'); if (!d || !d.clear || d.percent === null || Math.abs(d.percent) < 0.5) return { line: 'Both versions perform about the same.' }; const p = Math.abs(d.percent), t = p < 10 ? String(+p.toFixed(1)) : String(Math.round(p)), way = d.percent < 0 ? 'less' : 'more'; return { line: `The new version has about ${t}% ${way} drag.`, figure: `${t}% ${way}` };
}
function force(m: RunMeta): Omit<Scene, 'id' | 'hidden'> | null {
  const N = value(m, 'lift'), kg = weight(N / G), clear = sure(m, 'lift'), rough = m.N < 96 ? ' This grid is too coarse to trust lift: use Standard or finer before quoting it.' : ' Lift is a rough figure in Live mode.';
  if (m.type === 'vehicle') { const notes = `Arrows show each axle.${rough}`; return !clear ? { title: 'Grip', line: 'The air hardly lifts it or presses it down.', notes } : N < 0 ? { title: 'Grip', line: `The air presses the car down with about ${kg}. That means more grip in corners.`, notes } : { title: 'Grip', line: `The air lifts the car with about ${kg}. That means less grip in corners.`, notes: `It makes lift, so the story is told that way round. ${notes}` }; }
  if (m.type === 'flying') return !clear ? { title: 'Lift', line: 'At this angle, the air hardly lifts it.', notes: rough.trim() } : N > 0 ? { title: 'Lift', line: `The air holds it up with about ${kg} of force.`, figure: kg, notes: rough.trim() } : { title: 'Lift', line: `The air presses it down with about ${kg} of force.`, figure: kg, notes: rough.trim() };
  if (m.type === 'standing') { const w = weight(value(m, 'drag') / G); return { title: 'Wind load', line: `This wind pushes on it with about ${w}.`, figure: w, notes: 'The arrow shows where the wind pushes. The dashed line shows the way it can sway.' }; }
  return clear && Math.abs(N) > 0.25 * Math.abs(value(m, 'drag')) ? { title: 'Lift', line: `The air ${N > 0 ? 'lifts it up' : 'presses it down'} with about ${kg} of force.`, figure: kg, notes: rough.trim() } : null;
}
/** All scenes that fit the run, in the user's order, with the user's words where they are allowed. */
export function scenes(m: RunMeta, before: RunMeta | null, plan: Plan, things: Thing[]): Scene[] {
  const free = (s: string): boolean => plan.technical || !banned(s), kg = value(m, 'drag') / G, w = weight(kg), name = free(m.name) ? m.name.replace(/_/g, ' ').replace(/^./, (c) => c.toUpperCase()) : 'This object', out: Omit<Scene, 'hidden'>[] = [], diff = before && comparable(m, before) ? change(m, before) : null, load = force(m), cd = m.numbers.cd, like = closest(kg, things), settled = m.settled ? '' : ' This run did not settle, so treat its numbers with care.';
  out.push({ id: 'object', title: 'The object', line: `${name} at ${Math.round(m.kmh)} km/h`, notes: `Introduce the object. No data yet.${settled}` });
  out.push({ id: 'air', title: 'The air', line: 'Air has to move out of the way. Smooth is good.', notes: 'Each line follows the air. Point at places where the lines curl or slow down.' });
  out.push({ id: 'pressure', title: 'Where it pushes', line: 'Red areas are pushed by the air. Blue areas are pulled.', notes: 'Pulling at the back holds it back as much as pushing at the front.' });
  out.push({ id: 'drag', title: 'Drag', line: `The air pushes back with about ${w} of force.`, figure: w, ...(like ? { compare: like } : {}), technical: cd ? `Cd ${cd[0].toFixed(3)} ± ${(cd[1] ?? 0).toFixed(3)}` : undefined, notes: `The cloud is air that lost energy.${m.mode === 'live' ? ' Live mode reads drag of car-like shapes far too high, so lead with comparisons where you can.' : ''}${settled}` });
  if (load) out.push({ id: 'force', ...load });
  if (diff) out.push({ id: 'compare', title: 'Before and after', ...diff, notes: `Drag the divider. Left is before (${before!.name}), right is the new version. Both ran with the same settings.` });
  const figures: Figure[] = [...(diff?.figure ? [{ value: diff.figure, label: 'drag than before' }] : []), { value: w, label: 'push from the air' }, { value: `${Math.round(m.kmh)} km/h`, label: 'air speed' }, ...(load && m.type !== 'standing' && sure(m, 'lift') ? [{ value: weight(value(m, 'lift') / G), label: value(m, 'lift') > 0 ? 'lift' : 'press down' }] : [])].slice(0, 3);
  out.push({ id: 'summary', title: 'Summary', line: name, figures, notes: 'You can change these figures.' });
  const done = out.map((s): Scene => {
    const e = plan.edits[s.id] ?? {}, bad = e.line === undefined || plan.technical ? null : banned(e.line), figs = e.figures?.filter((f) => f.value || f.label).slice(0, 3), badFig = figs && !plan.technical ? figs.map((f) => banned(`${f.value} ${f.label}`)).find(Boolean) ?? null : null;
    const r: Scene = { ...s, title: e.title || s.title, line: e.line?.trim() && !bad ? e.line : s.line, notes: e.notes ?? s.notes, hidden: !!e.hidden, ...(s.figures ? { figures: figs && !badFig ? figs : s.figures } : {}), ...(bad || badFig ? { held: bad ?? badFig! } : {}) }; if (!plan.technical) delete r.technical; if (words(r) > 20) delete r.compare; return r;
  });
  const at = (id: SceneId): number => { const i = plan.order.indexOf(id); return i < 0 ? 99 : i; }; return plan.order.length ? done.sort((a, b) => at(a.id) - at(b.id)) : done;
}

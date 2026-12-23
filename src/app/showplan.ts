// The saved plan of a show, and what the show window and the presenter window tell each other.
import type { RunMeta } from '../analysis/run';
import { comparable, type Plan, PLAN, type Scene, scenes } from '../present/scenes';
import { type Thing, THINGS } from '../present/things';
import { get } from './store';

export interface Told { scene: Scene; next: Scene | null; at: number; total: number; since: number; facts: [string, string][]; blank: boolean }
export type Command = 'next' | 'back' | 'blank' | 'exit' | 'hello';
export const channel = (): BroadcastChannel => new BroadcastChannel('aerolab-show');
export async function loadPlan(id: string): Promise<Plan> { try { const d = await window.aero.runs.read(id, 'show.json'); return d ? { ...PLAN, ...(JSON.parse(new TextDecoder().decode(d)) as Partial<Plan>) } : PLAN; } catch { return PLAN; } }
export const savePlan = (id: string, p: Plan): Promise<void> => window.aero.runs.write(id, 'show.json', new TextEncoder().encode(JSON.stringify(p)));
export const loadThings = (): Thing[] => { try { const v = JSON.parse(localStorage.getItem('things') ?? '') as Thing[]; return Array.isArray(v) ? v.filter((t) => t && typeof t.one === 'string' && typeof t.many === 'string' && Number.isFinite(t.kg)) : THINGS; } catch { return THINGS; } };
export const saveThings = (t: Thing[]): void => localStorage.setItem('things', JSON.stringify(t));
export const metaOf = (id: string | null): RunMeta | null => get().runs.find((r) => r.id === id)?.meta ?? null;
/** Earlier runs that may honestly stand as "before" for this one. */
export const befores = (m: RunMeta): RunMeta[] => get().runs.map((r) => r.meta).filter((b) => b.id !== m.id && b.status === 'done' && comparable(m, b));
export const scenesOf = (m: RunMeta, p: Plan): Scene[] => scenes(m, metaOf(p.before), p, loadThings());

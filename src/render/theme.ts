// Colour scales. Speed is one hue from quiet to strong; pressure has two hues around a neutral middle.
export type Scale = 'speed' | 'pressure';
const SPEED = ['#0e3d7e', '#1757ac', '#257de0', '#6aabf1', '#cce3fd'];
const PRESSURE = { dark: ['#6aabf1', '#2370cd', '#383838', '#d0403f', '#f59a90'], light: ['#0f4a96', '#6aabf1', '#efefef', '#f08a80', '#b3261e'] };
export const stops = (s: Scale, dark: boolean): string[] => (s === 'speed' ? (dark ? SPEED : [...SPEED].reverse()) : PRESSURE[dark ? 'dark' : 'light']);
export const rgb = (h: string): [number, number, number] => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255) as [number, number, number];
export const SCENE = { dark: { back: '#121416', body: '#a9adb3', line: '#2b2f34', sealed: '#e76624', wheel: '#338ced' }, light: { back: '#eceeef', body: '#8b9096', line: '#cfd3d6', sealed: '#d95f1e', wheel: '#1b64be' } };
/** Shown range: speed as a multiple of the oncoming air, pressure as a coefficient either side of zero. */
export const RANGE = { speed: [0, 1.6], pressure: [-1, 1] } as const;

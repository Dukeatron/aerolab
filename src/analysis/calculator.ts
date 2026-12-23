// Small formula reader for the Data Explorer: numbers, quantity names, + - * / ^, brackets and a few functions. Nothing is ever evaluated as code.
const key = (s: string): string => s.toLowerCase().replace(/[^a-z0-9]/g, '');
const FN: Record<string, (...v: number[]) => number> = { sqrt: Math.sqrt, abs: Math.abs, min: Math.min, max: Math.max, log: Math.log10, sin: (d) => Math.sin((d * Math.PI) / 180), cos: (d) => Math.cos((d * Math.PI) / 180) };
export function calculate(text: string, values: Record<string, number>): number {
  const names = new Map(Object.entries(values).map(([k, v]) => [key(k), v])), t = text.match(/\d+\.?\d*(?:e[+-]?\d+)?|\.\d+|[A-Za-z][A-Za-z0-9_]*|[-+*/^(),]|\S/gi) ?? []; let i = 0;
  const fail = (m: string): never => { throw new Error(m); }, eat = (s: string): void => { if (t[i++] !== s) fail(`Expected "${s}"`); };
  const atom = (): number => { const a = t[i++]; if (a === undefined) return fail('The formula stops too early'); if (a === '(') { const v = sum(); eat(')'); return v; } if (a === '-') return -power(); if (a === '+') return power(); if (/^[\d.]/.test(a)) return Number(a);
    if (/^[A-Za-z]/.test(a)) { if (t[i] === '(') { const f = (Object.hasOwn(FN, a.toLowerCase()) ? FN[a.toLowerCase()] : undefined) ?? fail(`Unknown function "${a}"`); i++; const v = [sum()]; while (t[i] === ',') { i++; v.push(sum()); } eat(')'); return f(...v); } const v = names.get(key(a)); return v ?? fail(`Unknown quantity "${a}"`); } return fail(`"${a}" is not allowed here`); };
  const power = (): number => { const a = atom(); if (t[i] !== '^') return a; i++; return a ** power(); };
  const product = (): number => { let v = power(); while (t[i] === '*' || t[i] === '/') v = t[i++] === '*' ? v * power() : v / power(); return v; };
  const sum = (): number => { let v = product(); while (t[i] === '+' || t[i] === '-') v = t[i++] === '+' ? v + product() : v - product(); return v; };
  if (!t.length) fail('Type a formula'); const v = sum(); if (i < t.length) fail(`"${t[i]}" is not expected here`); return v;
}

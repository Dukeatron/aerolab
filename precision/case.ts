// Writes an OpenFOAM case for steady air around any closed shape (SPEC 11). Pure: shapes and settings in, text files out.
// Lengths are metres from the object's lowest corner, x along the airflow, z up. No name typed by a user ever reaches a file.
export interface Solid { positions: Float32Array; index: Uint32Array }
export interface CaseIn {
  parts: Solid[]; size: [number, number, number]; /** Gap under the lowest point. */ clearance: number; ground: 'moving' | 'fixed' | 'none'; /** Air speed, m/s. */ V: number; nu: number; rho: number; area: number;
  /** Wheels that turn with the road. */ wheels: { part: number; center: [number, number, number]; radius: number }[]; /** Surface cells along the longest side. */ fine: number; iterations: number; procs: number; /** Point moments are taken about. */ about: [number, number, number];
  /** Regular grid the results are read back on: one step before the first point, points and spacing. */ grid?: { origin: [number, number, number]; points: [number, number, number]; step: number };
}
const v3 = (p: readonly number[]): string => `(${p.map((v) => +v.toPrecision(9)).join(' ')})`;
const head = (object: string, cls = 'dictionary'): string => `FoamFile\n{\n    version 2.0;\n    format ascii;\n    class ${cls};\n    object ${object};\n}\n`;
/** Written piece by piece, because millions of triangles do not fit in one piece of text. */
export function* stl(s: Solid, name: string): Generator<string> {
  let o: string[] = [`solid ${name}`]; const p = s.positions, f = (i: number): string => `${p[i]!.toPrecision(9)} ${p[i + 1]!.toPrecision(9)} ${p[i + 2]!.toPrecision(9)}`;
  for (let t = 0; t < s.index.length; t += 3) { const [a, b, c] = [3 * s.index[t]!, 3 * s.index[t + 1]!, 3 * s.index[t + 2]!], u = [0, 1, 2].map((i) => p[b + i]! - p[a + i]!), w = [0, 1, 2].map((i) => p[c + i]! - p[a + i]!), n = [u[1]! * w[2]! - u[2]! * w[1]!, u[2]! * w[0]! - u[0]! * w[2]!, u[0]! * w[1]! - u[1]! * w[0]!], l = Math.hypot(...n); if (!(l > 0)) continue; o.push(`facet normal ${n.map((q) => (q / l).toPrecision(6)).join(' ')}\nouter loop\nvertex ${f(a)}\nvertex ${f(b)}\nvertex ${f(c)}\nendloop\nendfacet`); if (o.length > 5000) { yield `${o.join('\n')}\n`; o = []; } }
  o.push(`endsolid ${name}\n`); yield o.join('\n');
}
/** Thickness of the first cell so that its centre sits near y+ 45, and how many layers reach the surface cell size. */
export function layers(V: number, L: number, nu: number, cell: number): { first: number; n: number } {
  const Re = Math.max(1e3, (V * L) / nu), tau = V * Math.sqrt(0.0135 / Re ** (1 / 7)), first = Math.min((90 * nu) / tau, 0.5 * cell); return { first, n: Math.max(2, Math.min(10, 1 + Math.round(Math.log((0.45 * cell) / first) / Math.log(1.25)))) };
}
export interface Case { files: Record<string, string | Iterable<string>>; base: number; surfaceCell: number; first: number }
export function writeCase(c: CaseIn): Case {
  const S = Math.max(...c.size), top = Math.round(Math.log2(c.fine / 4)), cell = S / 4 / 2 ** top, b = S / 4, [lx, ly, lz] = c.size, rolls = c.ground !== 'none' && c.clearance < cell, z0 = c.ground === 'none' ? lz / 2 - 3 * S : rolls ? 0.75 * cell : -c.clearance, mid = ly / 2, first = layers(c.V, S, c.nu, cell);
  // An object that stands on the ground touches it in points or slivers no mesh can follow, so the ground is raised by part of a cell.
  const span = (lo: number, hi: number): number => Math.ceil((hi - lo) / b - 1e-6), nx1 = span(-4 * S, -S), nx2 = span(-S, lx + 8 * S), ny = 2 * Math.ceil((ly / 2 + 2.75 * S) / b), nz = span(z0, c.ground === 'none' ? lz / 2 + 3 * S : z0 + lz + 3 * S), x0 = -4 * S, x1 = -S, x2 = x1 + nx2 * b, y0 = mid - (ny * b) / 2, y1 = mid + (ny * b) / 2, z1 = z0 + nz * b, names = c.parts.map((_, i) => `p${i}`), xs = [x0, x1, x2];
  const pts = [z0, z1].flatMap((z) => [y0, y1].flatMap((y) => xs.map((x) => v3([x, y, z])))), at = (x: number, y: number, z: number): number => z * 6 + y * 3 + x, hex = (x: number): string => `(${[at(x, 0, 0), at(x + 1, 0, 0), at(x + 1, 1, 0), at(x, 1, 0), at(x, 0, 1), at(x + 1, 0, 1), at(x + 1, 1, 1), at(x, 1, 1)].join(' ')})`, q = (...n: number[]): string => `(${n.join(' ')})`, under = (x: number): string => q(at(x, 0, 0), at(x, 1, 0), at(x + 1, 1, 0), at(x + 1, 0, 0)), over = (x: number): string => q(at(x, 0, 1), at(x + 1, 0, 1), at(x + 1, 1, 1), at(x, 1, 1));
  const patch = (n: string, type: string, faces: string[]): string => `${n} { type ${type}; faces (${faces.join(' ')}); }`, F: Case['files'] = {}, add = (path: string, body: string, cls?: string): void => { F[path] = `${head(path.split('/').pop()!, cls)}\n${body}\n`; };
  add('system/blockMeshDict', `scale 1;\nvertices (\n${pts.join('\n')}\n);\nblocks (\nhex ${hex(0)} (${nx1} ${ny} ${nz}) simpleGrading (1 1 1)\nhex ${hex(1)} (${nx2} ${ny} ${nz}) simpleGrading (1 1 1)\n);\nedges ();\nboundary (\n${[patch('inlet', 'patch', [q(at(0, 0, 0), at(0, 0, 1), at(0, 1, 1), at(0, 1, 0))]), patch('outlet', 'patch', [q(at(2, 0, 0), at(2, 1, 0), at(2, 1, 1), at(2, 0, 1))]), patch('sides', 'patch', [0, 1].flatMap((x) => [q(at(x, 0, 0), at(x + 1, 0, 0), at(x + 1, 0, 1), at(x, 0, 1)), q(at(x, 1, 0), at(x, 1, 1), at(x + 1, 1, 1), at(x + 1, 1, 0))])), patch('top', 'patch', [over(0), over(1)]), patch('approach', 'patch', [under(0)]), patch('ground', c.ground === 'none' ? 'patch' : 'wall', [under(1)])].join('\n')}\n);`);
  c.parts.forEach((p, i) => { F[`constant/triSurface/p${i}.stl`] = { [Symbol.iterator]: () => stl(p, `p${i}`) }; });
  add('system/surfaceFeatureExtractDict', names.map((n) => `${n}.stl { extractionMethod extractFromSurface; includedAngle 150; subsetFeatures { nonManifoldEdges no; openEdges yes; } writeObj no; }`).join('\n'));
  const box = (n: string, lo: number[], hi: number[]): string => `${n} { type box; min ${v3(lo)}; max ${v3(hi)}; }`, inside = (n: string, l: number): string => `${n} { mode inside; levels ((1E15 ${l})); }`, wide = 0.12 * S;
  add('system/snappyHexMeshDict', `castellatedMesh true; snap true; addLayers true;
geometry
{
${names.map((n) => `${n}.stl { type triSurfaceMesh; name ${n}; }`).join('\n')}
${box('wake', [0.75 * lx, -wide, z0 - b], [lx + 0.9 * S, ly + wide, lz + wide])}
${box('around', [-0.35 * S, -2 * wide, z0 - b], [lx + 2.5 * S, ly + 2 * wide, lz + 2 * wide])}
}
castellatedMeshControls
{
maxLocalCells 4000000; maxGlobalCells 24000000; minRefinementCells 10; maxLoadUnbalance 0.10; nCellsBetweenLevels 3;
features (${names.map((n) => `{ file "${n}.eMesh"; level ${top}; }`).join(' ')});
refinementSurfaces { ${names.map((n) => `${n} { level (${top} ${top}); patchInfo { type wall; inGroups (object); } }`).join(' ')} }
resolveFeatureAngle 30;
refinementRegions { ${names.map((n) => `${n} { mode distance; levels ((${+(0.012 * S).toPrecision(4)} ${top}) (${+(0.05 * S).toPrecision(4)} ${top - 1}) (${+(0.16 * S).toPrecision(4)} ${top - 2})); }`).join(' ')} ${inside('wake', top - 1)} ${inside('around', top - 2)} }
locationInMesh ${v3([x0 + 0.37 * b, y0 + 0.41 * b, z1 - 0.43 * b])};
allowFreeStandingZoneFaces true;
}
snapControls { nSmoothPatch 3; tolerance 2.0; nSolveIter 50; nRelaxIter 5; nFeatureSnapIter 10; implicitFeatureSnap false; explicitFeatureSnap true; multiRegionFeatureSnap ${names.length > 1}; }
addLayersControls
{
relativeSizes false; layers { "p[0-9]+" { nSurfaceLayers ${first.n}; } } expansionRatio 1.25; firstLayerThickness ${first.first.toPrecision(5)}; minThickness ${(0.3 * first.first).toPrecision(5)};
nGrow 0; featureAngle 130; slipFeatureAngle 30; nRelaxIter 5; nSmoothSurfaceNormals 1; nSmoothNormals 3; nSmoothThickness 10; maxFaceThicknessRatio 0.5; maxThicknessToMedialRatio 0.3; minMedialAxisAngle 90; nBufferCellsNoExtrude 0; nLayerIter 50; nRelaxedIter 20;
}
meshQualityControls { #includeEtc "caseDicts/mesh/generation/meshQualityDict.cfg"
minFaceWeight 0.02; }
mergeTolerance 1e-6;`);
  add('system/decomposeParDict', `numberOfSubdomains ${c.procs};\nmethod scotch;`);
  add('system/fvSchemes', 'ddtSchemes { default steadyState; }\ngradSchemes { default Gauss linear; grad(U) cellLimited Gauss linear 1; }\ndivSchemes { default none; div(phi,U) bounded Gauss linearUpwindV grad(U); div(phi,k) bounded Gauss upwind; div(phi,omega) bounded Gauss upwind; div((nuEff*dev2(T(grad(U))))) Gauss linear; }\nlaplacianSchemes { default Gauss linear limited 0.5; }\ninterpolationSchemes { default linear; }\nsnGradSchemes { default limited 0.5; }\nwallDist { method meshWave; }');
  const smooth = 'solver smoothSolver; smoother GaussSeidel; tolerance 1e-8; relTol 0.1; nSweeps 1;'; add('system/fvSolution', `solvers { p { solver GAMG; smoother GaussSeidel; tolerance 1e-7; relTol 0.05; } Phi { $p; relTol 0.01; } U { ${smooth} } k { ${smooth} } omega { ${smooth} } }\nSIMPLE { nNonOrthogonalCorrectors 0; consistent yes; }\npotentialFlow { nNonOrthogonalCorrectors 5; }\nrelaxationFactors { equations { U 0.7; k 0.5; omega 0.5; } }\ncache { grad(U); grad(p); grad(k); grad(omega); }`);
  const force = (n: string, p: string): string => `${n} { type forces; libs (forces); patches (${p}); rho rhoInf; rhoInf ${c.rho}; CofR ${v3(c.about)}; writeControl timeStep; writeInterval 1; log no; }`, end = 'writeControl writeTime;', every = 'writeControl timeStep; writeInterval 50;', g = c.grid;
  add('system/controlDict', `application simpleFoam; startFrom latestTime; startTime 0; stopAt endTime; endTime ${c.iterations}; deltaT 1; writeControl timeStep; writeInterval ${c.iterations}; purgeWrite 1; writeFormat binary; writePrecision 8; timeFormat general; timePrecision 6; runTimeModifiable true;
functions
{
${force('total', 'object')}
${names.map((n) => force(`force_${n}`, n)).join('\n')}
yPlus { type yPlus; libs (fieldFunctionObjects); executeControl timeStep; executeInterval 50; writeControl timeStep; writeInterval 50; log no; }
wallShearStress { type wallShearStress; libs (fieldFunctionObjects); ${end} log no; }
residuals { type solverInfo; libs (utilityFunctionObjects); fields (U p k omega); writeControl timeStep; writeInterval 1; }
skin { type surfaces; libs (sampling); ${end} surfaceFormat vtk; formatOptions { vtk { legacy true; format ascii; precision 8; } } fields (p wallShearStress yPlus); interpolationScheme cell; surfaces { object { type patch; patches (object); interpolate false; } } }
slice { type surfaces; libs (sampling); ${every} surfaceFormat raw; fields (U); interpolationScheme cell; surfaces { side { type cuttingPlane; planeType pointAndNormal; pointAndNormalDict { point ${v3([0, mid + 1e-4 * S, 0])}; normal (0 1 0); } interpolate false; } } }
${g ? `air { type sets; libs (sampling); ${end} setFormat raw; interpolationScheme cellPoint; fields (U p k nut); sets { grid { type array; axis xyz; origin ${v3(g.origin)}; rotation { type axes; e1 (1 0 0); e2 (0 1 0); } pointsDensity (${g.points.join(' ')}); spanBox ${v3(g.points.map((n) => (n + 1) * g.step))}; } } }` : ''}
}`);
  add('constant/transportProperties', `transportModel Newtonian;\nnu ${c.nu};`); add('constant/turbulenceProperties', 'simulationType RAS;\nRAS { RASModel kOmegaSST; turbulence on; printCoeffs on; }');
  const k = 1.5 * (0.005 * c.V) ** 2, omega = k / (10 * c.nu), field = (name: string, dim: string, inner: string, b: Record<string, string>, cls = 'volScalarField'): void => add(`0/${name}`, `dimensions [${dim}];\ninternalField uniform ${inner};\nboundaryField\n{\n#includeEtc "caseDicts/setConstraintTypes"\n${Object.entries(b).map(([n, t]) => `${n} { ${t} }`).join('\n')}\n}`, cls), U = v3([c.V, 0, 0]), slip = { sides: 'type slip;', top: 'type slip;', approach: 'type slip;' }, none = c.ground === 'none', fixed = (s: string): string => `type fixedValue; value uniform ${s};`, out = (s: string): string => `type inletOutlet; inletValue uniform ${s}; value uniform ${s};`, wheel = new Map(c.wheels.map((w) => [w.part, w]));
  field('U', '0 1 -1 0 0 0 0', U, { inlet: fixed(U), outlet: `type inletOutlet; inletValue uniform (0 0 0); value uniform ${U};`, ...slip, ground: none ? 'type slip;' : c.ground === 'moving' ? fixed(U) : 'type noSlip;', ...Object.fromEntries(names.map((n, i) => { const w = wheel.get(i); return [n, w && c.ground === 'moving' ? `type rotatingWallVelocity; origin ${v3(w.center)}; axis (0 1 0); omega ${(-c.V / w.radius).toPrecision(7)};` : 'type noSlip;']; })) }, 'volVectorField');
  field('p', '0 2 -2 0 0 0 0', '0', { inlet: 'type zeroGradient;', outlet: fixed('0'), ...slip, ground: none ? 'type slip;' : 'type zeroGradient;', '"p[0-9]+"': 'type zeroGradient;' });
  field('k', '0 2 -2 0 0 0 0', k.toPrecision(6), { inlet: fixed(k.toPrecision(6)), outlet: out(k.toPrecision(6)), ...slip, ground: none ? 'type slip;' : `type kqRWallFunction; value uniform ${k.toPrecision(6)};`, '"p[0-9]+"': `type kqRWallFunction; value uniform ${k.toPrecision(6)};` });
  field('omega', '0 0 -1 0 0 0 0', omega.toPrecision(6), { inlet: fixed(omega.toPrecision(6)), outlet: out(omega.toPrecision(6)), ...slip, ground: none ? 'type slip;' : `type omegaWallFunction; value uniform ${omega.toPrecision(6)};`, '"p[0-9]+"': `type omegaWallFunction; value uniform ${omega.toPrecision(6)};` });
  const calc = 'type calculated; value uniform 0;'; field('nut', '0 2 -1 0 0 0 0', '0', { inlet: calc, outlet: calc, sides: calc, top: calc, approach: calc, ground: none ? calc : 'type nutUSpaldingWallFunction; value uniform 0;', '"p[0-9]+"': 'type nutUSpaldingWallFunction; value uniform 0;' });
  return { files: F, base: b, surfaceCell: cell, first: first.first };
}
/** The tools in order. `mpi` steps run on all processes. */
// Tried and dropped: renumberMesh (10% faster) and more processes (14 of 15 cores, 1.2 times faster). The sample car then sometimes blew up, see docs/measurements.md.
export const STEPS: { id: string; say: string; args: string[]; mpi: boolean }[] = [
  { id: 'edges', say: 'Finding sharp edges', args: ['surfaceFeatureExtract'], mpi: false }, { id: 'block', say: 'Making the outer grid', args: ['blockMesh'], mpi: false }, { id: 'split', say: 'Sharing the work between cores', args: ['decomposePar', '-force'], mpi: false }, { id: 'mesh', say: 'Fitting the grid to the object', args: ['snappyHexMesh', '-overwrite', '-parallel'], mpi: true },
  { id: 'check', say: 'Checking the grid', args: ['checkMesh', '-constant', '-parallel'], mpi: true }, { id: 'start', say: 'Making a first guess', args: ['potentialFoam', '-parallel'], mpi: true }, { id: 'solve', say: 'Solving', args: ['simpleFoam', '-parallel'], mpi: true },
];

// OpenFOAM case writer for a steady incompressible flow job (kind "flow"): a box of air around the bodies, meshed by blockMesh and
// snappyHexMesh, solved with simpleFoam and k-omega SST. The flow through the job's planes is measured afterwards from the mesh and
// the face flux (lib/foamread.mjs), not by a function object.
//
// History (CX-10). This was written in A5 without OpenFOAM to test against. Commissioning it against a real OpenFOAM (ESI v1912 from
// Ubuntu 24.04's archive, the build the CI pins) found three faults, all fixed here: (1) the STL was copied in millimetres into a case in
// metres, so the body was a thousand times too large and snappyHexMesh kept a slab of air under it; the STL is now written in metres;
// (2) ESI OpenFOAM reads constant/turbulenceProperties with `RASModel`, the Foundation's constant/momentumTransport with `model`; both
// are written; (3) every function object fails to start in that build ("error in IOstream "sha1""), so the controlDict has none and
// the planes are measured by the runner. Units: the case is in metres; job geometry is in mm and is scaled here.
import { FACES } from './tetmesh.mjs';
import { parseStl, writeStlBinary } from './stl.js';

const HEAD = (cls, obj, loc = '') => `FoamFile\n{\n    version     2.0;\n    format      ascii;\n    class       ${cls};\n${loc ? `    location    "${loc}";\n` : ''}    object      ${obj};\n}\n`;
const AXIS = { x: 0, y: 1, z: 2 };
const num = (v) => (Math.abs(v) < 1e-12 ? '0' : String(+v.toPrecision(8)));
const vec = (a) => `(${a.map(num).join(' ')})`;
// The flow through the planes is sampled every SAMPLE_EVERY iterations and the last SAMPLES are kept (purgeWrite): a bluff body's wake
// can keep simpleFoam's residuals from falling to their targets while the planes' flows no longer change, so the runner also reads
// the last samples (lib/foamread.mjs, adapters/openfoam.mjs SETTLE_SPREAD).
export const SAMPLE_EVERY = 100, SAMPLES = 5;
export const SURFACE_LEVEL = 2; // snappyHexMesh refines the background cells twice at the bodies and inside the box around them

/** A body's STL (mm, as sent) rewritten in metres, binary, for constant/triSurface. */
export function metreStl(bytes) { const m = parseStl(bytes); const p = Float32Array.from(m.positions, (v) => v * 1e-3); return writeStlBinary(p, m.indices); }

/**
 * The box of air in mm: the bounding box of the bodies plus the margin. Upstream and the four sides get `margin_mm` (automatic: 0.35 of
 * the largest dimension), downstream gets `downstream_mm` when given, else twice the margin. Returns { lo, hi, size, margin, downstream }.
 */
export function flowBox(bodies, flow) {
  const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
  for (const b of bodies) for (let k = 0; k < 3; k++) { lo[k] = Math.min(lo[k], b.stats.min[k]); hi[k] = Math.max(hi[k], b.stats.max[k]); }
  const size = Math.max(...[0, 1, 2].map((k) => hi[k] - lo[k])), m = flow.margin_mm > 0 ? flow.margin_mm : 0.35 * size, ax = AXIS[flow.dir[1]], sgn = flow.dir[0] === '+' ? 1 : -1;
  const down = flow.downstream_mm > 0 ? flow.downstream_mm : 2 * m;
  const L = lo.map((v) => v - m), H = hi.map((v) => v + m); if (sgn > 0) H[ax] += down - m; else L[ax] -= down - m;
  return { lo: L, hi: H, size, margin: m, downstream: down, bodyLo: lo, bodyHi: hi };
}

/**
 * The case. `h` is the cell size at the bodies in mm (job.options.mesh_size_mm, else automatic: the largest body dimension / 48). The
 * background cells are 4 h (blockMesh), refined twice by snappyHexMesh at the bodies and inside the bodies' bounding box grown by 2 h,
 * so the inside of an enclosure and the air just around it are meshed at h. A mesh study refines h, everything else scales with it.
 */
export function foamFiles(job, bodies, { h: hIn } = {}) {
  const flow = job.flow, box = flowBox(bodies, flow), ax = AXIS[flow.dir[1]], sgn = flow.dir[0] === '+' ? 1 : -1;
  const nu = flow.nu_m2s, U = flow.speed_ms, dirv = FACES.includes(flow.dir) ? [0, 0, 0].map((_, i) => (i === ax ? sgn : 0)) : [1, 0, 0];
  const h = hIn > 0 ? hIn : job.options.mesh_size_mm > 0 ? job.options.mesh_size_mm : Math.max(box.size / 48, 0.25);
  const bg = h * 2 ** SURFACE_LEVEL, n = [0, 1, 2].map((k) => Math.max(4, Math.round((box.hi[k] - box.lo[k]) / bg)));
  const iters = Math.max(SAMPLE_EVERY, Math.round((flow.iterations > 0 ? flow.iterations : 2000) / SAMPLE_EVERY) * SAMPLE_EVERY), I = 0.05, k0 = 1.5 * (U * I) ** 2, w0 = Math.sqrt(k0) / (0.09 ** 0.25 * 0.07 * box.size * 1e-3);
  const laminar = flow.turbulence === 'laminar';
  const f = {};
  const lo = box.lo, hi = box.hi, v8 = [[0, 0, 0], [1, 0, 0], [1, 1, 0], [0, 1, 0], [0, 0, 1], [1, 0, 1], [1, 1, 1], [0, 1, 1]].map((c) => c.map((s, k) => (s ? hi[k] : lo[k])));
  const faces = { '-x': [0, 4, 7, 3], '+x': [1, 2, 6, 5], '-y': [0, 1, 5, 4], '+y': [3, 7, 6, 2], '-z': [0, 3, 2, 1], '+z': [4, 5, 6, 7] };
  const inletFace = (sgn > 0 ? '-' : '+') + flow.dir[1], outletFace = (sgn > 0 ? '+' : '-') + flow.dir[1], sides = FACES.filter((x) => x !== inletFace && x !== outletFace);
  f['system/blockMeshDict'] = `${HEAD('dictionary', 'blockMeshDict')}convertToMeters 0.001;\nvertices\n(\n${v8.map((p) => `    ${vec(p)}`).join('\n')}\n);\nblocks\n(\n    hex (0 1 2 3 4 5 6 7) (${n.join(' ')}) simpleGrading (1 1 1)\n);\nedges ();\nboundary\n(\n` +
    [['inlet', 'patch', [inletFace]], ['outlet', 'patch', [outletFace]], ['sides', 'patch', sides]].map(([nm, ty, fs]) => `    ${nm}\n    {\n        type ${ty};\n        faces\n        (\n${fs.map((q) => `            (${faces[q].join(' ')})`).join('\n')}\n        );\n    }`).join('\n') + '\n);\n';
  const grow = 2 * h, rlo = box.bodyLo.map((v, k) => Math.max(lo[k], v - grow) * 1e-3), rhi = box.bodyHi.map((v, k) => Math.min(hi[k], v + grow) * 1e-3);
  const geom = bodies.map((b, i) => `        body_${i}\n        {\n            type triSurfaceMesh;\n            file "body_${i}.stl";\n            name body_${i};\n        }`).join('\n') + `\n        around\n        {\n            type searchableBox;\n            min ${vec(rlo)};\n            max ${vec(rhi)};\n        }`;
  const refs = bodies.map((b, i) => `            body_${i} { level (${SURFACE_LEVEL} ${SURFACE_LEVEL}); patchInfo { type wall; } }`).join('\n');
  // a point of the free air a quarter of a margin from the upstream face, in the middle of the cross-section's lower corner region
  const inside = [0, 1, 2].map((k) => (k === ax ? (sgn > 0 ? lo[k] + 0.25 * box.margin + 0.0137 * bg : hi[k] - 0.25 * box.margin - 0.0137 * bg) : lo[k] + 0.25 * box.margin + 0.137 * bg));
  f['system/snappyHexMeshDict'] = `${HEAD('dictionary', 'snappyHexMeshDict')}castellatedMesh true;\nsnap true;\naddLayers false;\ngeometry\n{\n${geom}\n}\ncastellatedMeshControls\n{\n    maxLocalCells 8000000;\n    maxGlobalCells 16000000;\n    minRefinementCells 0;\n    nCellsBetweenLevels 3;\n    features ();\n    refinementSurfaces\n    {\n${refs}\n    }\n    resolveFeatureAngle 30;\n    refinementRegions\n    {\n        around { mode inside; levels ((1e15 ${SURFACE_LEVEL})); }\n    }\n    locationInMesh ${vec(inside.map((v) => v * 1e-3))};\n    allowFreeStandingZoneFaces true;\n}\nsnapControls\n{\n    nSmoothPatch 3;\n    tolerance 2.0;\n    nSolveIter 30;\n    nRelaxIter 5;\n    nFeatureSnapIter 10;\n    implicitFeatureSnap true;\n    explicitFeatureSnap false;\n}\naddLayersControls { relativeSizes true; layers {} expansionRatio 1.0; finalLayerThickness 0.3; minThickness 0.1; nGrow 0; featureAngle 60; nRelaxIter 3; nSmoothSurfaceNormals 1; nSmoothNormals 3; nSmoothThickness 10; maxFaceThicknessRatio 0.5; maxThicknessToMedialRatio 0.3; minMedialAxisAngle 90; nBufferCellsNoExtrude 0; nLayerIter 50; }\nmeshQualityControls\n{\n    maxNonOrtho 65;\n    maxBoundarySkewness 20;\n    maxInternalSkewness 4;\n    maxConcave 80;\n    minVol 1e-13;\n    minTetQuality 1e-15;\n    minArea -1;\n    minTwist 0.02;\n    minDeterminant 0.001;\n    minFaceWeight 0.05;\n    minVolRatio 0.01;\n    minTriangleTwist -1;\n    nSmoothScale 4;\n    errorReduction 0.75;\n}\nmergeTolerance 1e-6;\ndebug 0;\n`;
  // no function objects: they do not start in the pinned build (see the top of this file); the planes are measured from the mesh and phi
  f['system/controlDict'] = `${HEAD('dictionary', 'controlDict')}application simpleFoam;\nstartFrom startTime;\nstartTime 0;\nstopAt endTime;\nendTime ${iters};\ndeltaT 1;\nwriteControl timeStep;\nwriteInterval ${SAMPLE_EVERY};\npurgeWrite ${SAMPLES + 1};\nwriteFormat ascii;\nwriteCompression off;\nwritePrecision 10;\ntimeFormat general;\ntimePrecision 6;\nrunTimeModifiable false;\nfunctions\n{\n}\n`;
  f['system/fvSchemes'] = `${HEAD('dictionary', 'fvSchemes')}ddtSchemes { default steadyState; }\ngradSchemes { default Gauss linear; }\ndivSchemes\n{\n    default none;\n    div(phi,U) bounded Gauss linearUpwind grad(U);\n    div(phi,k) bounded Gauss upwind;\n    div(phi,omega) bounded Gauss upwind;\n    div((nuEff*dev2(T(grad(U))))) Gauss linear;\n}\nlaplacianSchemes { default Gauss linear corrected; }\ninterpolationSchemes { default linear; }\nsnGradSchemes { default corrected; }\nwallDist { method meshWave; }\n`;
  f['system/fvSolution'] = `${HEAD('dictionary', 'fvSolution')}solvers\n{\n    p { solver GAMG; smoother GaussSeidel; tolerance 1e-7; relTol 0.1; }\n    "(U|k|omega)" { solver smoothSolver; smoother symGaussSeidel; tolerance 1e-8; relTol 0.1; }\n}\nSIMPLE\n{\n    nNonOrthogonalCorrectors 1;\n    consistent yes;\n    residualControl { p 1e-5; U 1e-6; "(k|omega)" 1e-6; }\n}\nrelaxationFactors\n{\n    equations { U 0.7; ".*" 0.7; }\n}\n`;
  f['constant/transportProperties'] = `${HEAD('dictionary', 'transportProperties')}transportModel Newtonian;\nnu ${num(nu)};\n`;
  const turb = laminar ? 'simulationType laminar;\n' : 'simulationType RAS;\nRAS { model kOmegaSST; RASModel kOmegaSST; turbulence on; printCoeffs on; }\n';
  f['constant/turbulenceProperties'] = `${HEAD('dictionary', 'turbulenceProperties')}${turb}`; // ESI OpenFOAM (RASModel)
  f['constant/momentumTransport'] = `${HEAD('dictionary', 'momentumTransport')}${turb}`; // OpenFOAM Foundation 8 and later (model)
  const velocitySides = flow.sides === 'velocity';
  const field = (cls, name, dims, internal, inl, out, wall, side) => `${HEAD(cls, name)}dimensions ${dims};\ninternalField uniform ${internal};\nboundaryField\n{\n    inlet { ${inl} }\n    outlet { ${out} }\n    sides { ${side} }\n    ".*body_.*" { ${wall} }\n}\n`;
  const Uin = vec(dirv.map((v) => v * U));
  f['0/U'] = field('volVectorField', 'U', '[0 1 -1 0 0 0 0]', Uin, `type fixedValue; value uniform ${Uin};`, 'type inletOutlet; inletValue uniform (0 0 0); value uniform (0 0 0);', 'type noSlip;', velocitySides ? `type fixedValue; value uniform ${Uin};` : 'type slip;');
  f['0/p'] = field('volScalarField', 'p', '[0 2 -2 0 0 0 0]', '0', 'type zeroGradient;', 'type fixedValue; value uniform 0;', 'type zeroGradient;', 'type zeroGradient;');
  if (!laminar) {
    f['0/k'] = field('volScalarField', 'k', '[0 2 -2 0 0 0 0]', num(k0), `type fixedValue; value uniform ${num(k0)};`, 'type inletOutlet; inletValue uniform ' + num(k0) + '; value uniform ' + num(k0) + ';', `type kqRWallFunction; value uniform ${num(k0)};`, 'type zeroGradient;');
    f['0/omega'] = field('volScalarField', 'omega', '[0 0 -1 0 0 0 0]', num(w0), `type fixedValue; value uniform ${num(w0)};`, 'type inletOutlet; inletValue uniform ' + num(w0) + '; value uniform ' + num(w0) + ';', `type omegaWallFunction; value uniform ${num(w0)};`, 'type zeroGradient;');
    f['0/nut'] = field('volScalarField', 'nut', '[0 2 -1 0 0 0 0]', '0', 'type calculated; value uniform 0;', 'type calculated; value uniform 0;', 'type nutkWallFunction; value uniform 0;', 'type calculated; value uniform 0;');
  }
  return { files: f, info: { cells_background: n, cell_mm: h, background_mm: bg, box_mm: { lo: box.lo, hi: box.hi }, margin_mm: box.margin, downstream_mm: box.downstream, sides: velocitySides ? 'velocity' : 'slip', turbulence: laminar ? 'laminar' : 'kOmegaSST', iterations: iters, k: k0, omega: w0 } };
}

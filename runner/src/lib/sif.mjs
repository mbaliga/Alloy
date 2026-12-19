// Elmer solver input files (.sif), SI units throughout (the mesh is written in metres, see tetmesh.writeElmerMesh).
// Generated from the Elmer documentation. The unit tests check them as text; RN-1 (docs/status/CX-8.md) ran them through the real Elmer 9.0
// in CI on simple cases with hand answers (test/elmer-real.test.mjs). Nothing more complex has been compared.
import { FACE_N } from './tetmesh.mjs';

const num = (v) => { if (!Number.isFinite(v)) throw new Error(`sif: ${v} is not a finite number`); return Number(v.toPrecision(12)).toString(); };
const vec = (a) => a.map(num).join(' ');

const HEADER = (out) => `Header
  CHECK KEYWORDS Warn
  Mesh DB "." "mesh"
  Include Path ""
  Results Directory "${out}"
End

Simulation
  Max Output Level = 4
  Coordinate System = Cartesian
  Coordinate Mapping(3) = 1 2 3
  Simulation Type = Steady state
  Steady State Max Iterations = 1
  Output Intervals = 1
End
`;

const OUTPUT_SOLVER = (n) => `
Solver ${n}
  Exec Solver = After Simulation
  Equation = "ResultOutput"
  Procedure = "ResultOutputSolve" "ResultOutputSolver"
  Output File Name = "result"
  Vtu Format = Logical True
  Ascii Output = Logical True
  Single Precision = Logical False
End
`;

const LINSYS = `  Linear System Solver = Iterative
  Linear System Iterative Method = CG
  Linear System Max Iterations = 20000
  Linear System Convergence Tolerance = 1.0e-10
  Linear System Preconditioning = ILU1
  Linear System Residual Output = 50
  Steady State Convergence Tolerance = 1.0e-6`;

/**
 * Structural case. bodies[i]: { E_Pa, nu, rho, accel: [ax, ay, az] m/s^2 | null }. bcs: [{ id (boundary id in the mesh), fixed: [bool,bool,bool], traction: [tx,ty,tz] Pa | null }].
 */
export function structuralSif({ bodies, bcs, resultsDir = '.' }) {
  let s = HEADER(resultsDir) + `
Solver 1
  Equation = "Linear elasticity"
  Procedure = "StressSolve" "StressSolver"
  Variable = -dofs 3 Displacement
  Calculate Stresses = Logical True
  Calculate Principal = Logical False
  Displace Mesh = Logical False
  Exec Solver = Always
${LINSYS}
End
` + OUTPUT_SOLVER(2) + `
Equation 1
  Active Solvers(2) = 1 2
End
`;
  bodies.forEach((b, i) => {
    s += `
Material ${i + 1}
  Density = ${num(b.rho)}
  Youngs modulus = ${num(b.E_Pa)}
  Poisson ratio = ${num(b.nu)}
End
`;
    if (b.accel) s += `
Body Force ${i + 1}
  Stress Bodyforce 1 = ${num(b.rho * b.accel[0])}
  Stress Bodyforce 2 = ${num(b.rho * b.accel[1])}
  Stress Bodyforce 3 = ${num(b.rho * b.accel[2])}
End
`;
    s += `
Body ${i + 1}
  Target Bodies(1) = ${i + 1}
  Name = "${b.name || 'body' + (i + 1)}"
  Equation = 1
  Material = ${i + 1}${b.accel ? `\n  Body Force = ${i + 1}` : ''}
End
`;
  });
  for (const bc of bcs) {
    s += `
Boundary Condition ${bc.id}
  Target Boundaries(1) = ${bc.id}
  Name = "${bc.name || 'bc' + bc.id}"
`;
    bc.fixed.forEach((f, c) => { if (f) s += `  Displacement ${c + 1} = Real 0.0\n`; });
    if (bc.traction) bc.traction.forEach((t, c) => { if (t !== 0) s += `  Force ${c + 1} = Real ${num(t)}\n`; });
    s += 'End\n';
  }
  return s;
}

/** The conductivity lines of a thermal material: a scalar `k`, a diagonal tensor `k_xyz` [kx, ky, kz], or a table `k_table` [[T_K, k], ...] against temperature. */
export function conductivityLines(b) {
  if (b.k_table) return `  Heat Conductivity = Variable Temperature\n    Real\n${b.k_table.map(([T, k]) => `      ${num(T)} ${num(k)}`).join('\n')}\n    End`;
  if (b.k_xyz) { const [x, y, z] = b.k_xyz; return `  Heat Conductivity(3,3) = ${num(x)} 0 0  0 ${num(y)} 0  0 0 ${num(z)}`; }
  return `  Heat Conductivity = ${num(b.k)}`;
}

/**
 * Thermal case. bodies[i]: { k, k_xyz?, k_table?, rho, cp, source_W_per_kg }. bcs: [{ id, h, T_ext }] Robin conditions (convection, contact
 * conductance to a sink). A conductivity that depends on temperature makes the problem nonlinear: then Elmer iterates (Picard) until the
 * relative change of the temperature is below 1e-8, at most 50 times. `T0` (K, the ambient) is the initial temperature of every body: Elmer
 * starts from 0 K otherwise, where a k(T) table extrapolated linearly can give a negative conductivity on the first iteration (CX-9: the
 * conjugate gradients then fail with "Too many iterations"). Body forces are numbered 1, 2, ... in the order of the bodies that have one.
 * `order` 2 (A2-ref, options.element_order) adds `Element = "p:2"`: Elmer's hierarchic second-order elements on the same linear tetrahedra
 * (edge functions added; the vertex values are still the temperatures at the mesh nodes, which is what the VTU carries). Order 1 writes
 * the file exactly as before.
 */
export function thermalSif({ bodies, bcs, resultsDir = '.', T0 = null, order = 1 }) {
  const nonlinear = bodies.some((b) => b.k_table);
  let s = HEADER(resultsDir) + `
Solver 1
  Equation = "Heat Equation"
  Procedure = "HeatSolve" "HeatSolver"
  Variable = Temperature
  Exec Solver = Always${order === 2 ? '\n  Element = "p:2"' : ''}
${LINSYS}
${nonlinear ? '  Nonlinear System Max Iterations = 50\n  Nonlinear System Convergence Tolerance = 1.0e-8\n  Nonlinear System Relaxation Factor = 1.0' : '  Nonlinear System Max Iterations = 1'}
End
` + OUTPUT_SOLVER(2) + `
Equation 1
  Active Solvers(2) = 1 2
End
`;
  if (Number.isFinite(T0)) s += `
Initial Condition 1
  Temperature = ${num(T0)}
End
`;
  let nf = 0;
  bodies.forEach((b, i) => {
    const f = b.source_W_per_kg > 0 ? ++nf : 0;
    s += `
Material ${i + 1}
  Density = ${num(b.rho)}
${conductivityLines(b)}
  Heat Capacity = ${num(b.cp)}
End
`;
    if (f) s += `
Body Force ${f}
  Heat Source = ${num(b.source_W_per_kg)}
End
`;
    s += `
Body ${i + 1}
  Target Bodies(1) = ${i + 1}
  Name = "${b.name || 'body' + (i + 1)}"
  Equation = 1
  Material = ${i + 1}${f ? `\n  Body Force = ${f}` : ''}${Number.isFinite(T0) ? '\n  Initial Condition = 1' : ''}
End
`;
  });
  for (const bc of bcs) s += `
Boundary Condition ${bc.id}
  Target Boundaries(1) = ${bc.id}
  Name = "${bc.name || 'bc' + bc.id}"
  Heat Transfer Coefficient = ${num(bc.h)}
  External Temperature = ${num(bc.T_ext)}
End
`;
  return s;
}

/** Traction vector (Pa) of a uniform pressure p (Pa, positive pushes into the face) on a face with outward direction `face`. */
export const pressureTraction = (p, face) => FACE_N[face].map((n) => -p * n);
export { vec };

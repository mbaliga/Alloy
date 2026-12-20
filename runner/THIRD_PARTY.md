# Third-party software used by the Alloy Runner

The runner's own code (this folder) is under the [Alloy Paid Commercial Licence](LICENSE). It has **no npm
dependencies**; it uses Node's standard library only.

The programs below are installed in the container image (or on the host) and started as **separate processes** that read and write
files. They are not linked into, bundled with, or distributed inside Forge, and no code of theirs is copied into this repository.
Each keeps its own licence; if you distribute the container image you are distributing them and must follow their terms.

| Program | Used for | Licence | How it is started |
|---|---|---|---|
| gmsh (https://gmsh.info) | STL surface to tetrahedral volume mesh | GPL-2.0-or-later (with an exception for linking against some libraries; see gmsh's own text) | `gmsh body.geo -3 -format msh2` |
| Elmer FEM (https://www.elmerfem.org, ElmerSolver) | structural (linear elasticity) and thermal (heat equation) solves | GPL-2.0-or-later (ElmerSolver; some libraries LGPL) | `ElmerSolver case.sif` |
| OpenFOAM (https://www.openfoam.com; CI installs ESI OpenCFD's v1912 as Ubuntu 24.04 packages it, `openfoam` and `libopenfoam` 1912.200626-2build3) | flow (A5, CX-10): blockMesh, snappyHexMesh and simpleFoam on the case the runner writes; the runner reads the mesh and the face flux they write back as text. Run as separate processes, never linked | GPL-3.0-or-later | `blockMesh`, `snappyHexMesh -overwrite`, `simpleFoam` in the case folder; installed in CI by `runner/ci/install-openfoam.sh`, not in the image |
| Node.js (https://nodejs.org) | runs the service | MIT | the container's entry point |

No file produced by these programs is copied into the repository. A reference result stored under `forge/analysis-validation/reference/`
is a handful of numbers with the solver and version named in its `source`.

Their own dependencies (MUMPS, UMFPACK, OpenCASCADE and others, depending on the packages you install) have their own licences; see
the package metadata (`dpkg -L`, `apt show`) of the image you build.

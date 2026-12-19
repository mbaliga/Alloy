#!/usr/bin/env bash
# CI only (.github/workflows/runner-elmer.yml, the airflow job): install EXACTLY the pinned OpenFOAM build (CX-10).
#
# What: OpenFOAM from Ubuntu 24.04's own archive (noble/universe), packages `openfoam` and `libopenfoam`, version OPENFOAM_PIN. It is
# ESI OpenCFD's OpenFOAM v1912 as Debian packages it (GPL-3.0-or-later). The runner starts blockMesh, snappyHexMesh and simpleFoam as
# separate processes; nothing is linked into Forge or the runner, and nothing of OpenFOAM is copied into the repository.
#
# Why this build: it is the only OpenFOAM in Ubuntu's archive (the release pocket does not change), so the version cannot move under
# the reference; the hosts of the OpenFOAM Foundation's and OpenCFD's own apt repositories could not be reached from the build sandbox
# where the runner's OpenFOAM path was commissioned, so this is the build the runner was checked against.
#
# How, as for Elmer (install-elmer.sh):
#   1. OPENFOAM_PIN is the package version; OPENFOAM_DEB_SHA256 and LIBOPENFOAM_DEB_SHA256 are the sha256 of the two .debs as Ubuntu's
#      archive lists them (apt-cache show, 2026-12-19). Both hashes are REQUIRED here.
#   2. OPENFOAM_DEB_DIR holds the two .debs. The workflow keeps it in the Actions cache (key = the pin); without a cached copy they are
#      downloaded with `apt-get download <package>=<pin>`, which fails if the archive no longer offers exactly that version.
#   3. Both .debs must have the recorded hashes, and the installed versions are checked against the pin afterwards. The other
#      dependencies (MPI, Scotch and so on) come from Ubuntu's archive, as Elmer's do.
set -euo pipefail
: "${OPENFOAM_PIN:?OPENFOAM_PIN (the openfoam package version to install) is not set}"
: "${OPENFOAM_DEB_SHA256:?OPENFOAM_DEB_SHA256 is not set}"
: "${LIBOPENFOAM_DEB_SHA256:?LIBOPENFOAM_DEB_SHA256 is not set}"
dir="${OPENFOAM_DEB_DIR:-$HOME/openfoam-deb}"
mkdir -p "$dir"
fail() { echo "::error title=Pinned OpenFOAM build::$1"; echo "$1" >&2; exit 1; }

sudo apt-get update
shopt -s nullglob
for pkg in libopenfoam openfoam; do
  debs=("$dir"/${pkg}_*.deb)
  if [ "${#debs[@]}" -eq 0 ]; then
    echo "No cached $pkg .deb: taking $OPENFOAM_PIN from Ubuntu's archive"
    (cd "$dir" && apt-get download "$pkg=$OPENFOAM_PIN") || fail "Ubuntu's archive no longer offers $pkg $OPENFOAM_PIN and no cached copy exists. Nothing else was installed on purpose: to move the pin, set OPENFOAM_PIN and the two hashes in .github/workflows/runner-elmer.yml, re-run the workflow, make the airflow reference again and record the new version and numbers in runner/README.md and the status file."
  fi
done
check() {
  local pkg="$1" want="$2" debs=("$dir"/${1}_*.deb)
  [ "${#debs[@]}" -eq 1 ] || fail "expected one $pkg .deb in $dir, found ${#debs[@]}"
  local deb="${debs[0]}" ver sha
  ver="$(dpkg-deb -f "$deb" Version)"; [ "$ver" = "$OPENFOAM_PIN" ] || fail "the .deb in $dir is $pkg $ver, not the pinned $OPENFOAM_PIN"
  sha="$(sha256sum "$deb" | cut -d' ' -f1)"; echo "$pkg $ver .deb sha256 $sha"
  [ "$sha" = "$want" ] || fail "the $pkg $ver .deb has sha256 $sha, not the recorded $want"
}
check libopenfoam "$LIBOPENFOAM_DEB_SHA256"
check openfoam "$OPENFOAM_DEB_SHA256"

sudo apt-get install -y --no-install-recommends "$dir"/libopenfoam_*.deb "$dir"/openfoam_*.deb
for pkg in libopenfoam openfoam; do
  got="$(dpkg-query -W -f='${Version}' "$pkg")"; [ "$got" = "$OPENFOAM_PIN" ] || fail "installed $pkg is $got, not the pinned $OPENFOAM_PIN"
done
command -v blockMesh snappyHexMesh simpleFoam
dpkg-query -W -f='${Package} ${Version}\n' openfoam libopenfoam
# The programs read their defaults from the project folder's etc/ (WM_PROJECT_DIR); Ubuntu installs it at /usr/share/openfoam and
# the runner finds it there (runner/src/adapters/openfoam.mjs projectDir).
test -f /usr/share/openfoam/etc/controlDict || fail "/usr/share/openfoam/etc/controlDict is missing: the runner could not run OpenFOAM"
echo "OpenFOAM $OPENFOAM_PIN installed"

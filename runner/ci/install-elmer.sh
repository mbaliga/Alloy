#!/usr/bin/env bash
# CI only (.github/workflows/runner-elmer.yml): install gmsh from Ubuntu 24.04's archive and EXACTLY the pinned ElmerSolver build.
#
# Why a pin: the Elmer CSC PPA (ppa:elmer-csc-ubuntu/elmer-csc-ppa) publishes dated nightly builds of Elmer 9.0, and its package index
# lists only the newest one, so a plain `apt-get install elmerfem-csc` takes whatever was built last night and results can move without
# any change here. The owner chose to pin (CX-8, 2026-12-17).
#
# How:
#   1. ELMER_PIN is the elmerfem-csc version the reference cases and the bracket reference were checked with.
#   2. ELMER_DEB_DIR holds that build's .deb. The workflow keeps it in the Actions cache (key = the pin), so the pin keeps working after
#      the PPA has moved on, for as long as the cache entry lives (GitHub drops an entry that is not used for 7 days).
#   3. Without a cached .deb it is downloaded from the PPA, but only if the PPA still offers exactly ELMER_PIN. If not, this FAILS with
#      a message; it never takes a newer build. To move to a newer build, change the pin, re-run this workflow and record the new
#      numbers (docs/status, runner/README.md).
#   4. If ELMER_DEB_SHA256 is set, the .deb must have that hash. The installed version is checked against the pin afterwards.
set -euo pipefail
: "${ELMER_PIN:?ELMER_PIN (the elmerfem-csc version to install) is not set}"
dir="${ELMER_DEB_DIR:-$HOME/elmer-deb}"
mkdir -p "$dir"
fail() { echo "::error title=Pinned Elmer build::$1"; echo "$1" >&2; exit 1; }

sudo apt-get update
sudo apt-get install -y --no-install-recommends gmsh

shopt -s nullglob
debs=("$dir"/elmerfem-csc_*.deb)
if [ "${#debs[@]}" -eq 0 ]; then
  echo "No cached elmerfem-csc .deb: taking $ELMER_PIN from the Elmer CSC PPA"
  sudo add-apt-repository -y ppa:elmer-csc-ubuntu/elmer-csc-ppa
  offered="$(apt-cache madison elmerfem-csc | awk -F'|' '{gsub(/ /, "", $2); print $2}' | paste -sd ' ' -)"
  if ! printf '%s\n' $offered | grep -qxF "$ELMER_PIN"; then
    # The PPA's index drops a build the night after, but Launchpad keeps a superseded build's file for a while under the archive's
    # +files path. Take it from there only with the recorded sha256 (checked below), so it is exactly the pinned .deb or nothing.
    if [ -n "${ELMER_DEB_SHA256:-}" ]; then
      name="elmerfem-csc_${ELMER_PIN}_amd64.deb"
      url="https://launchpad.net/~elmer-csc-ubuntu/+archive/ubuntu/elmer-csc-ppa/+files/$(printf '%s' "$name" | sed 's/~/%7E/g')"
      echo "$ELMER_PIN is no longer in the PPA's index; trying Launchpad's copy of the superseded build: $url"
      if curl -fsSL --retry 3 -o "$dir/$name" "$url"; then
        got_sha="$(sha256sum "$dir/$name" | cut -d' ' -f1)"
        [ "$got_sha" = "$ELMER_DEB_SHA256" ] || { rm -f "$dir/$name"; fail "Launchpad's copy of elmerfem-csc $ELMER_PIN has sha256 $got_sha, not the recorded $ELMER_DEB_SHA256"; }
        offered="$ELMER_PIN"
      else
        rm -f "$dir/$name"; echo "Launchpad no longer serves $name"
      fi
    fi
  fi
  debs=("$dir"/elmerfem-csc_*.deb)
  if [ "${#debs[@]}" -eq 0 ] && ! printf '%s\n' $offered | grep -qxF "$ELMER_PIN"; then
    fail "elmerfem-csc $ELMER_PIN is no longer offered by the Elmer CSC PPA (it offers: ${offered:-nothing}) and no cached copy exists. The PPA keeps only its newest nightly. Nothing newer was installed on purpose: to move the pin, set ELMER_PIN in .github/workflows/runner-elmer.yml to a new build, re-run this workflow, check the reference cases and the bracket reference again, and record the new version and numbers in runner/README.md and the status file."
  fi
  if [ "${#debs[@]}" -eq 0 ]; then (cd "$dir" && apt-get download "elmerfem-csc=$ELMER_PIN"); fi
  debs=("$dir"/elmerfem-csc_*.deb)
fi
[ "${#debs[@]}" -eq 1 ] || fail "expected one elmerfem-csc .deb in $dir, found ${#debs[@]}"
deb="${debs[0]}"
ver="$(dpkg-deb -f "$deb" Version)"
[ "$ver" = "$ELMER_PIN" ] || fail "the .deb in $dir is elmerfem-csc $ver, not the pinned $ELMER_PIN"
sha="$(sha256sum "$deb" | cut -d' ' -f1)"
echo "elmerfem-csc $ver .deb sha256 $sha"
if [ -n "${ELMER_DEB_SHA256:-}" ] && [ "$sha" != "$ELMER_DEB_SHA256" ]; then
  fail "the elmerfem-csc $ver .deb has sha256 $sha, not the recorded $ELMER_DEB_SHA256"
fi

# Its dependencies all come from Ubuntu's archive.
sudo apt-get install -y --no-install-recommends "$deb"
got="$(dpkg-query -W -f='${Version}' elmerfem-csc)"
[ "$got" = "$ELMER_PIN" ] || fail "installed elmerfem-csc is $got, not the pinned $ELMER_PIN"
command -v ElmerSolver
gmsh --version
dpkg-query -W -f='${Package} ${Version}\n' elmerfem-csc gmsh

# Elmer's own banner may name the source revision; the pin's version string carries it after the first "~". The pinned build does not:
# it prints "Version: 26.2-unknown (Rev: unknown, ...)", so for it the package version and the .deb's sha256 are the pin.
rev="$(printf '%s' "$ELMER_PIN" | cut -d'~' -f2)"
banner="$(cd "$(mktemp -d)" && timeout 20 ElmerSolver 2>&1 < /dev/null | head -n 20 || true)"
printf '%s\n' "$banner"
said="$(printf '%s' "$banner" | sed -n 's/.*Rev: *\([0-9a-f]*\).*/\1/p' | head -n 1)"
if [ -n "$said" ]; then
  # either may be the shorter abbreviation of the same commit
  case "$rev" in "$said"*) ;; *) case "$said" in "$rev"*) ;; *) fail "ElmerSolver reports revision $said, not $rev (the pin's)";; esac;; esac
  echo "ElmerSolver reports revision $said, as pinned ($rev)"
else
  echo "ElmerSolver does not report its revision; the package version and the .deb's sha256 are what was checked"
fi

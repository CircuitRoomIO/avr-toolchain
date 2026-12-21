#!/bin/bash
# SPDX-FileCopyrightText: 2026 CircuitRoom contributors
# SPDX-License-Identifier: GPL-3.0-or-later
# Run from the isolated source snapshot. Keep the two build trees separate.
set -euo pipefail
cd "$(dirname "$0")"
test -f SHA256SUMS
shasum -a 256 -c SHA256SUMS
mkdir out
docker build --tag circuitroom/avr-toolchain:local - < Dockerfile
build_component() {
  local component=$1
  docker run --rm --network none --security-opt=no-new-privileges --memory=8g \
    --mount "type=bind,src=$PWD,dst=/recipe,readonly" \
    --mount "type=bind,src=$PWD/sources,dst=/inputs,readonly" \
    --mount "type=bind,src=$PWD/out,dst=/out" \
    circuitroom/avr-toolchain:local bash "/recipe/$component.sh"
}
# Two isolated build trees with disjoint outputs. Wait for both even if
# one fails. Sequential builds remain the default on smaller hosts.
if [[ ${AVR_PARALLEL:-0} == 1 ]]; then
  build_component native >native.log 2>&1 &
  native_pid=$!
  build_component wasm >wasm.log 2>&1 &
  wasm_pid=$!
  status=0
  wait "$native_pid" || { echo 'See native.log' >&2; status=1; }
  wait "$wasm_pid" || { echo 'See wasm.log' >&2; status=1; }
  if ((status)); then exit 1; fi
else
  for stage in native wasm; do
    echo "Building $stage. See $stage.log"
    build_component "$stage" >"$stage.log" 2>&1 || { tail -20 "$stage.log" >&2; exit 1; }
  done
fi
node bundle.mjs out dist

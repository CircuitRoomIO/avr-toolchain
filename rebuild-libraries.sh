#!/bin/bash
# SPDX-FileCopyrightText: 2026 CircuitRoom contributors
# SPDX-License-Identifier: GPL-3.0-or-later
# Run after build.sh, with a new directory for the modified output.
set -euo pipefail
test "$#" = 2 || { echo "Usage: $0 BUILD NEW_DIRECTORY" >&2; exit 2; }
src=$(cd "$1" && pwd)
(cd "$src" && shasum -a 256 -c SHA256SUMS)
mkdir "$2"
dest=$(cd "$2" && pwd)
docker run --rm --pull=never --network none --security-opt=no-new-privileges --memory=8g \
  --mount "type=bind,src=$src,dst=/recipe,readonly" \
  --mount "type=bind,src=$src/sources,dst=/inputs,readonly" \
  --mount "type=bind,src=$dest,dst=/out" \
  circuitroom/avr-toolchain:local bash -euc '
    bash /recipe/native.sh
    diff -qr /recipe/out/sysroot /out/sysroot
    # Change one called function per library. Each extra AVR instruction
    # should reach the final flash image when its archive is substituted.
    cd /work/src
    change() {
      sed -i "/^$1/ { n; s/^{/{ __asm__ __volatile__(\"nop\");/; }" "$2"
      grep -q "__volatile__.*nop" "$2"
    }
    change "void digitalWrite(" ArduinoCore-avr/cores/arduino/wiring_digital.c
    change "void SPIClass::begin()" ArduinoCore-avr/libraries/SPI/src/SPI.cpp
    change "void TwoWire::begin(void)" ArduinoCore-avr/libraries/Wire/src/Wire.cpp
    change "uint8_t Servo::attach(int pin)$" Servo/src/avr/Servo.cpp
    cd /work
    PATH=/opt/native/bin:$PATH bash /recipe/uno.sh
    libdir=sysroot/arduino/lib/atmega328p-uno
    for lib in core Servo Wire SPI; do
      if cmp -s "/recipe/out/$libdir/lib$lib.a" "/out/$libdir/lib$lib.a"; then
        echo "Unchanged archive: $lib" >&2
        exit 1
      fi
    done
    echo "Rebuilt core, Servo, Wire, SPI"
  '

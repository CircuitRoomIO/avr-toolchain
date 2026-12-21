#!/bin/bash
# SPDX-FileCopyrightText: 2026 CircuitRoom contributors
# SPDX-License-Identifier: GPL-3.0-or-later
# Called with the native compiler on PATH. The SDK only serves the Uno R3.
set -euo pipefail
export LC_ALL=C
board=/work/src/ArduinoCore-avr
servo=/work/src/Servo/src
core=$board/cores/arduino
variant=$board/variants/standard
libs=$board/libraries
root=/out/sysroot
target=$root/arduino
libdir=$target/lib/atmega328p-uno
mkdir -p "$libdir" "$target/cores/arduino"
cp "$core"/*.h "$core/new" "$target/cores/arduino/"
install -Dm644 "$variant/pins_arduino.h" "$target/variants/standard/pins_arduino.h"
for h in SPI/src/SPI.h Wire/src/Wire.h Wire/src/utility/twi.h; do
  install -Dm644 "$libs/$h" "$target/libraries/$h"
done
for h in Servo.h avr/ServoTimers.h; do
  install -Dm644 "$servo/$h" "$target/libraries/Servo/src/$h"
done

# Compile each translation unit separately and keep members replaceable.
archive() {
  local lib=$1 unit obj
  shift
  local opts=(-c -Os -mmcu=atmega328p -DF_CPU=16000000L -DARDUINO_AVR_UNO -DARDUINO_ARCH_AVR
    -DARDUINO=10819 -ffunction-sections -fdata-sections -I"$core" -I"$variant" -I"$servo"
    -I"$libs/SPI/src" -I"$libs/Wire/src" -I"$libs/Wire/src/utility")
  local dir=/work/objects/$lib
  local members=()
  mkdir -p "$dir"
  for unit in "$@"; do
    obj="$dir/${unit##*/}.o"
    case "$unit" in
      *.cpp) avr-g++ -std=gnu++11 -fno-threadsafe-statics -fno-exceptions -fpermissive "${opts[@]}" "$unit" -o "$obj" ;;
      *.c|*.S) avr-gcc "${opts[@]}" "$unit" -o "$obj" ;;
      *) exit 2 ;;
    esac
    members+=("$obj")
  done
  avr-ar rcsD "$dir/lib.a" "${members[@]}"
  install -m644 "$dir/lib.a" "$libdir/lib$lib.a"
}
archive core "$core"/*.{c,cpp,S}
archive Servo "$servo/avr/Servo.cpp"
archive SPI "$libs/SPI/src/SPI.cpp"
archive Wire "$libs/Wire/src/Wire.cpp" "$libs/Wire/src/utility/twi.c"

# Use the driver's search paths for the selected MCU, including the CRT.
gccdir=$(dirname "$(avr-gcc -print-libgcc-file-name)")
mkdir -p "$root/gcc-include" "$root/avr/include"
# Some GCC builds need no corrected system headers.
shopt -s nullglob
cp "$gccdir"/{include,include-fixed}/*.h "$root/gcc-include/"
test -f "$root/gcc-include/stddef.h"
for f in /opt/native/avr/include/{,avr/,compat/,sys/,util/}*.h; do
  [[ -f "$f" ]] || continue
  case "${f##*/}" in io.h|iom328p.h) ;; io*.h) continue ;; esac
  install -Dm644 "$f" "$root/${f#/opt/native/}"
done
for file in crtatmega328p.o libc.a libm.a libatmega328p.a libgcc.a; do
  filedir=avr/lib/avr5
  if [[ "$file" == libgcc.a ]]; then filedir=libgcc/avr5; fi
  input=$(avr-gcc -mmcu=atmega328p -print-file-name="$file")
  install -Dm644 "$input" "$root/$filedir/$file"
done
install -Dm644 /opt/native/avr/lib/ldscripts/avr5.x "$root/avr/lib/ldscripts/avr5.x"

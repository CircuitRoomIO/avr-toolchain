#!/bin/bash
# SPDX-FileCopyrightText: 2026 CircuitRoom contributors
# SPDX-License-Identifier: GPL-3.0-or-later
# Build the host tools and AVR libraries, then only the Uno board profile.
source /recipe/common.sh
extract gcc binutils avr-libc ArduinoCore-avr Servo
export PATH=/opt/native/bin:$PATH

assembler() {
  "$src/binutils/configure" "${cross[@]}" --prefix=/opt/native --enable-deterministic-archives
  make -j"$jobs" all-binutils all-gas all-ld
  make install-binutils install-gas install-ld
}
driver() {
  "$src/gcc/configure" "${cross[@]}" "${gcc_options[@]}" --prefix=/opt/native \
    --with-dwarf2 CFLAGS="-O1 -g0" CXXFLAGS="-O1 -g0" MAKEINFO=missing
  make -j"$jobs" all-gcc all-target-libgcc
  make -j"$jobs" install-gcc install-target-libgcc
}
runtime() {
  "$src/avr-libc/configure" --host=avr --build="$(gcc -dumpmachine)" --prefix=/opt/native
  make -j"$jobs"
  make -j"$jobs" install
}
stage assembler assembler
stage driver driver
stage libc runtime
bash /recipe/uno.sh

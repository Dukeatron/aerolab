#!/bin/sh
# Compiles the C oracle (and its single-step wrapper), with OpenMP when Homebrew's libomp is present.
set -e
cd "$(dirname "$0")/../reference"
F="-O3 -mcpu=native -ffast-math -fno-finite-math-only"
O=/opt/homebrew/opt/libomp
[ -d "$O" ] && F="$F -Xpreprocessor -fopenmp -I$O/include -L$O/lib -lomp"
fresh() { [ -f "$1" ] && [ "$1" -nt reference_lbm.c ] && [ "$1" -nt step_dump.c ]; }
fresh ref || cc $F reference_lbm.c -o ref -lm
# The single-step comparison needs the arithmetic as written: -ffast-math moves exact ties in the wall distance.
fresh step || cc -O2 -ffp-contract=off -Wno-return-type step_dump.c -o step -lm
[ -f seeded ] && [ seeded -nt seeded_ref.c ] && [ seeded -nt reference_lbm.c ] || cc $F -Wno-return-type seeded_ref.c -o seeded -lm

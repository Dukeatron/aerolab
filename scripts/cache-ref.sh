#!/bin/sh
# Runs the oracle cases the physics tests compare against, four at a time. Slow: only needed if the oracle changes.
sh "$(dirname "$0")/build-ref.sh"
cd "$(dirname "$0")/../reference"; mkdir -p cache
export OMP_NUM_THREADS=3
run() { n=$1; shift; ./ref "$@" > "cache/$n.txt" & }
run ahmed48 ahmed 48 0.1 4.29e6 7
run sphere14_slow sphere 14 0.05 100 7
run sphere14_fast sphere 14 0.1 1e5 14 1 0
run sphere14_wall sphere 14 0.1 1e5 14 1 1
wait
export OMP_NUM_THREADS=5
./seeded ahmed 48 0.1 4.29e6 7 1 1 1e-5 > cache/ahmed48_seeded.txt &
./seeded sphere 14 0.1 1e5 14 1 1 1e-5 > cache/sphere14_wall_seeded.txt &
wait
export OMP_NUM_THREADS=12
./seeded ahmed 96 0.1 4.29e6 6 1 1 1e-5 > cache/ahmed96_seeded.txt
tail -n 1 cache/*.txt

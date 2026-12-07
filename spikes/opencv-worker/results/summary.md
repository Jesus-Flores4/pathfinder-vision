# Phase 3 raw-results summary

Generated from 8 run files. Pass/fail logic: `scripts/lib/gates.mjs`.

## Per run

| Mode | Browser | OpenCV | G1 init | init ms | cv shape | WASM instantiation | .wasm requests | G1 bad URL → error | G1 stale reply (A cancelled, late reply dropped, B delivered) | G1 hard cancel settles pending | G1 restart | G3 bitmap | G3 buffer | G4 corners ≤6px | G4 aspect ≤3% | G4 no-doc rejected | G5 heap MB (0→200) | G5 probe Δ bytes | G5 leak control heap MB | G6 | G7 png/jpeg/webp | G7 bad inputs rejected |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| build | chrome 158.0.8127.108 | 4.13.0 | PASS | 841 | thenable-object | instantiate(ArrayBuffer) | 0 | NetworkError | PASS | PASS (0 ms) | PASS (912 ms) | PASS | PASS | PASS (max 2.11) | PASS (max 0.16%) | PASS | 128→128 (0 failures, 24897 ms) | 0 | 128→256 | PASS (persist=false) | PASS (AVIF encoder: false) | PASS |
| build | chrome 158.0.8127.108 | 5.1.0 | PASS | 1775 | thenable-object | instantiate(ArrayBuffer) | 0 | NetworkError | PASS | PASS (0 ms) | PASS (1277 ms) | PASS | PASS | PASS (max 2.11) | PASS (max 0.16%) | PASS | 128→128 (0 failures, 30485 ms) | 0 | 128→256 | PASS (persist=false) | PASS (AVIF encoder: false) | PASS |
| build | msedge 158.0.4370.61 | 4.13.0 | PASS | 1244 | thenable-object | instantiate(ArrayBuffer) | 0 | NetworkError | PASS | PASS (0 ms) | PASS (926 ms) | PASS | PASS | PASS (max 2.11) | PASS (max 0.16%) | PASS | 128→128 (0 failures, 25398 ms) | 0 | 128→256 | PASS (persist=false) | PASS (AVIF encoder: false) | PASS |
| build | msedge 158.0.4370.61 | 5.1.0 | PASS | 1861 | thenable-object | instantiate(ArrayBuffer) | 0 | NetworkError | PASS | PASS (0 ms) | PASS (1329 ms) | PASS | PASS | PASS (max 2.11) | PASS (max 0.16%) | PASS | 128→128 (0 failures, 30336 ms) | 0 | 128→256 | PASS (persist=false) | PASS (AVIF encoder: false) | PASS |
| dev | chrome 158.0.8127.108 | 4.13.0 | PASS | 422 | thenable-object | instantiate(ArrayBuffer) | 0 | NetworkError | PASS | PASS (0 ms) | PASS (1316 ms) | PASS | PASS | PASS (max 2.11) | PASS (max 0.16%) | PASS | 128→128 (0 failures, 27058 ms) | 0 | 128→256 | PASS (persist=false) | PASS (AVIF encoder: false) | PASS |
| dev | chrome 158.0.8127.108 | 5.1.0 | PASS | 849 | thenable-object | instantiate(ArrayBuffer) | 0 | NetworkError | PASS | PASS (0 ms) | PASS (1357 ms) | PASS | PASS | PASS (max 2.11) | PASS (max 0.16%) | PASS | 128→128 (0 failures, 30617 ms) | 0 | 128→256 | PASS (persist=false) | PASS (AVIF encoder: false) | PASS |
| dev | msedge 158.0.4370.61 | 4.13.0 | PASS | 516 | thenable-object | instantiate(ArrayBuffer) | 0 | NetworkError | PASS | PASS (0 ms) | PASS (1021 ms) | PASS | PASS | PASS (max 2.11) | PASS (max 0.16%) | PASS | 128→128 (0 failures, 25361 ms) | 0 | 128→256 | PASS (persist=false) | PASS (AVIF encoder: false) | PASS |
| dev | msedge 158.0.4370.61 | 5.1.0 | PASS | 741 | thenable-object | instantiate(ArrayBuffer) | 0 | NetworkError | PASS | PASS (0 ms) | PASS (1415 ms) | PASS | PASS | PASS (max 2.11) | PASS (max 0.16%) | PASS | 128→128 (0 failures, 29264 ms) | 0 | 128→256 | PASS (persist=false) | PASS (AVIF encoder: false) | PASS |

## Gates across all runs (automated scope only)

| Gate | Runs passed |
|---|---|
| G1 | 8/8 |
| G2 | 8/8 |
| G3 | 8/8 |
| G4 | 8/8 |
| G5 | 8/8 |
| G6 | 8/8 |
| G7 | 8/8 |

G7 here covers only what was automated (PNG, JPEG, WebP, invalid inputs). AVIF and HEIC were not tested, so G7 overall is partial.

## 4.13.0 vs 5.1.0 (G4)

| Mode | Browser | Case | 4.13.0 found | 5.1.0 found | max corner diff px | warped size 4.13 / 5.1 | warped pixels identical | Laplacian var 4.13 / 5.1 | ms 4.13 / 5.1 |
|---|---|---|---|---|---|---|---|---|---|
| build | chrome | id-card-rotated | true | true | 0.00 | 769×485 / 769×485 | false | 300.8 / 300.1 | 67.7 / 82.6 |
| build | chrome | passport-rotated | true | true | 0.00 | 749×528 / 749×528 | false | 325.8 / 325.4 | 59.4 / 82.8 |
| build | chrome | letter-portrait | true | true | 0.00 | 611×792 / 611×792 | false | 247.4 / 247.2 | 71.5 / 87.4 |
| build | chrome | perspective | true | true | 0.00 | 720×697 / 720×697 | false | 180.2 / 179.6 | 71.5 / 76.1 |
| build | chrome | no-document | false | false | n/a | - / - | true | - / - | 35.1 / 75 |
| build | msedge | id-card-rotated | true | true | 0.00 | 769×485 / 769×485 | false | 300.8 / 300.1 | 59 / 85.1 |
| build | msedge | passport-rotated | true | true | 0.00 | 749×528 / 749×528 | false | 325.8 / 325.4 | 69.2 / 77.7 |
| build | msedge | letter-portrait | true | true | 0.00 | 611×792 / 611×792 | false | 247.4 / 247.2 | 67.7 / 164.8 |
| build | msedge | perspective | true | true | 0.00 | 720×697 / 720×697 | false | 180.2 / 179.6 | 65.8 / 176.3 |
| build | msedge | no-document | false | false | n/a | - / - | true | - / - | 31.7 / 75.4 |
| dev | chrome | id-card-rotated | true | true | 0.00 | 769×485 / 769×485 | false | 300.8 / 300.1 | 56.2 / 104.1 |
| dev | chrome | passport-rotated | true | true | 0.00 | 749×528 / 749×528 | false | 325.8 / 325.4 | 63.1 / 76.6 |
| dev | chrome | letter-portrait | true | true | 0.00 | 611×792 / 611×792 | false | 247.4 / 247.2 | 67.9 / 95.9 |
| dev | chrome | perspective | true | true | 0.00 | 720×697 / 720×697 | false | 180.2 / 179.6 | 67.9 / 161.4 |
| dev | chrome | no-document | false | false | n/a | - / - | true | - / - | 29.7 / 44.7 |
| dev | msedge | id-card-rotated | true | true | 0.00 | 769×485 / 769×485 | false | 300.8 / 300.1 | 59.2 / 73 |
| dev | msedge | passport-rotated | true | true | 0.00 | 749×528 / 749×528 | false | 325.8 / 325.4 | 55.9 / 72.2 |
| dev | msedge | letter-portrait | true | true | 0.00 | 611×792 / 611×792 | false | 247.4 / 247.2 | 62 / 80.5 |
| dev | msedge | perspective | true | true | 0.00 | 720×697 / 720×697 | false | 180.2 / 179.6 | 75.6 / 82.6 |
| dev | msedge | no-document | false | false | n/a | - / - | true | - / - | 35.9 / 38.5 |

## Init timing (ms, first init in page)

- build chrome 4.13.0: 841 ms; restart 912 ms; parallel framework: "none"; crossOriginIsolated=false; console errors: ["Failed to load resource: the server responded with a status of 404 (Not Found)"]
- build chrome 5.1.0: 1775 ms; restart 1277 ms; parallel framework: "none"; crossOriginIsolated=false; console errors: []
- build msedge 4.13.0: 1244 ms; restart 926 ms; parallel framework: "none"; crossOriginIsolated=false; console errors: ["Failed to load resource: the server responded with a status of 404 (Not Found)"]
- build msedge 5.1.0: 1861 ms; restart 1329 ms; parallel framework: "none"; crossOriginIsolated=false; console errors: []
- dev chrome 4.13.0: 422 ms; restart 1316 ms; parallel framework: "none"; crossOriginIsolated=false; console errors: ["Failed to load resource: the server responded with a status of 404 (Not Found)"]
- dev chrome 5.1.0: 849 ms; restart 1357 ms; parallel framework: "none"; crossOriginIsolated=false; console errors: []
- dev msedge 4.13.0: 516 ms; restart 1021 ms; parallel framework: "none"; crossOriginIsolated=false; console errors: ["Failed to load resource: the server responded with a status of 404 (Not Found)"]
- dev msedge 5.1.0: 741 ms; restart 1415 ms; parallel framework: "none"; crossOriginIsolated=false; console errors: []

## Result

**PASS**: all 8 runs passed every required automated check.

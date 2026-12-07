# Phase 3 raw-results summary

Generated from 8 run files.

## Per run

| Mode | Browser | OpenCV | G1 init | init ms | cv shape | WASM instantiation | .wasm requests | G1 bad URL → error | G1 restart | G3 bitmap | G3 buffer | G4 corners ≤6px | G4 aspect ≤3% | G4 no-doc rejected | G5 heap MB (0→200) | G5 probe Δ bytes | G5 leak control heap MB | G6 | G7 png/jpeg/webp | G7 bad inputs rejected |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| build | chrome 158.0.8127.108 | 4.13.0 | PASS | 933 | thenable-object | instantiate(ArrayBuffer) | 0 | NetworkError | PASS (476 ms, stale dropped: true) | PASS | PASS | PASS (max 2.11) | PASS (max 0.16%) | PASS | 128→128 (0 failures, 11524 ms) | 0 | 128→256 | PASS (persist=false) | PASS (AVIF encoder: false) | PASS |
| build | chrome 158.0.8127.108 | 5.1.0 | PASS | 1616 | thenable-object | instantiate(ArrayBuffer) | 0 | NetworkError | PASS (680 ms, stale dropped: true) | PASS | PASS | PASS (max 2.11) | PASS (max 0.16%) | PASS | 128→128 (0 failures, 14230 ms) | 0 | 128→256 | PASS (persist=false) | PASS (AVIF encoder: false) | PASS |
| build | msedge 158.0.4370.61 | 4.13.0 | PASS | 992 | thenable-object | instantiate(ArrayBuffer) | 0 | NetworkError | PASS (456 ms, stale dropped: true) | PASS | PASS | PASS (max 2.11) | PASS (max 0.16%) | PASS | 128→128 (0 failures, 12442 ms) | 0 | 128→256 | PASS (persist=false) | PASS (AVIF encoder: false) | PASS |
| build | msedge 158.0.4370.61 | 5.1.0 | PASS | 1387 | thenable-object | instantiate(ArrayBuffer) | 0 | NetworkError | PASS (688 ms, stale dropped: true) | PASS | PASS | PASS (max 2.11) | PASS (max 0.16%) | PASS | 128→128 (0 failures, 13782 ms) | 0 | 128→256 | PASS (persist=false) | PASS (AVIF encoder: false) | PASS |
| dev | chrome 158.0.8127.108 | 4.13.0 | PASS | 479 | thenable-object | instantiate(ArrayBuffer) | 0 | NetworkError | PASS (536 ms, stale dropped: true) | PASS | PASS | PASS (max 2.11) | PASS (max 0.16%) | PASS | 128→128 (0 failures, 11715 ms) | 0 | 128→256 | PASS (persist=false) | PASS (AVIF encoder: false) | PASS |
| dev | chrome 158.0.8127.108 | 5.1.0 | PASS | 773 | thenable-object | instantiate(ArrayBuffer) | 0 | NetworkError | PASS (676 ms, stale dropped: true) | PASS | PASS | PASS (max 2.11) | PASS (max 0.16%) | PASS | 128→128 (0 failures, 14261 ms) | 0 | 128→256 | PASS (persist=false) | PASS (AVIF encoder: false) | PASS |
| dev | msedge 158.0.4370.61 | 4.13.0 | PASS | 466 | thenable-object | instantiate(ArrayBuffer) | 0 | NetworkError | PASS (458 ms, stale dropped: true) | PASS | PASS | PASS (max 2.11) | PASS (max 0.16%) | PASS | 128→128 (0 failures, 12171 ms) | 0 | 128→256 | PASS (persist=false) | PASS (AVIF encoder: false) | PASS |
| dev | msedge 158.0.4370.61 | 5.1.0 | PASS | 765 | thenable-object | instantiate(ArrayBuffer) | 0 | NetworkError | PASS (789 ms, stale dropped: true) | PASS | PASS | PASS (max 2.11) | PASS (max 0.16%) | PASS | 128→128 (0 failures, 14582 ms) | 0 | 128→256 | PASS (persist=false) | PASS (AVIF encoder: false) | PASS |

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

## 4.13.0 vs 5.1.0 (G4)

| Mode | Browser | Case | 4.13.0 corners | 5.1.0 corners | max corner diff px | warped size 4.13 / 5.1 | warped pixels identical | Laplacian var 4.13 / 5.1 | ms 4.13 / 5.1 |
|---|---|---|---|---|---|---|---|---|---|
| build | chrome | id-card-rotated | true | true | 0.00 | 769×485 / 769×485 | false | 300.8 / 300.1 | 62.8 / 64 |
| build | chrome | passport-rotated | true | true | 0.00 | 749×528 / 749×528 | false | 325.8 / 325.4 | 62.2 / 87.3 |
| build | chrome | letter-portrait | true | true | 0.00 | 611×792 / 611×792 | false | 247.4 / 247.2 | 70.6 / 76.8 |
| build | chrome | perspective | true | true | 0.00 | 720×697 / 720×697 | false | 180.2 / 179.6 | 93.9 / 81.1 |
| build | chrome | no-document | false | false | n/a | - / - | true | - / - | 30.7 / 37.3 |
| build | msedge | id-card-rotated | true | true | 0.00 | 769×485 / 769×485 | false | 300.8 / 300.1 | 60.1 / 73.1 |
| build | msedge | passport-rotated | true | true | 0.00 | 749×528 / 749×528 | false | 325.8 / 325.4 | 62 / 65.4 |
| build | msedge | letter-portrait | true | true | 0.00 | 611×792 / 611×792 | false | 247.4 / 247.2 | 87.7 / 73 |
| build | msedge | perspective | true | true | 0.00 | 720×697 / 720×697 | false | 180.2 / 179.6 | 69.5 / 74.6 |
| build | msedge | no-document | false | false | n/a | - / - | true | - / - | 34.9 / 29.4 |
| dev | chrome | id-card-rotated | true | true | 0.00 | 769×485 / 769×485 | false | 300.8 / 300.1 | 80.5 / 66.5 |
| dev | chrome | passport-rotated | true | true | 0.00 | 749×528 / 749×528 | false | 325.8 / 325.4 | 71.8 / 64 |
| dev | chrome | letter-portrait | true | true | 0.00 | 611×792 / 611×792 | false | 247.4 / 247.2 | 74 / 88.1 |
| dev | chrome | perspective | true | true | 0.00 | 720×697 / 720×697 | false | 180.2 / 179.6 | 69.2 / 95.6 |
| dev | chrome | no-document | false | false | n/a | - / - | true | - / - | 38 / 36 |
| dev | msedge | id-card-rotated | true | true | 0.00 | 769×485 / 769×485 | false | 300.8 / 300.1 | 57.2 / 68 |
| dev | msedge | passport-rotated | true | true | 0.00 | 749×528 / 749×528 | false | 325.8 / 325.4 | 58.6 / 63.7 |
| dev | msedge | letter-portrait | true | true | 0.00 | 611×792 / 611×792 | false | 247.4 / 247.2 | 63.2 / 73.2 |
| dev | msedge | perspective | true | true | 0.00 | 720×697 / 720×697 | false | 180.2 / 179.6 | 90.1 / 84.8 |
| dev | msedge | no-document | false | false | n/a | - / - | true | - / - | 29.8 / 30.8 |

## Init timing (ms, first init in page)

- build chrome 4.13.0: 933 ms; restart 476 ms; parallel framework: "none"; crossOriginIsolated=false; console errors: ["Failed to load resource: the server responded with a status of 404 (Not Found)"]
- build chrome 5.1.0: 1616 ms; restart 680 ms; parallel framework: "none"; crossOriginIsolated=false; console errors: []
- build msedge 4.13.0: 992 ms; restart 456 ms; parallel framework: "none"; crossOriginIsolated=false; console errors: ["Failed to load resource: the server responded with a status of 404 (Not Found)"]
- build msedge 5.1.0: 1387 ms; restart 688 ms; parallel framework: "none"; crossOriginIsolated=false; console errors: []
- dev chrome 4.13.0: 479 ms; restart 536 ms; parallel framework: "none"; crossOriginIsolated=false; console errors: ["Failed to load resource: the server responded with a status of 404 (Not Found)"]
- dev chrome 5.1.0: 773 ms; restart 676 ms; parallel framework: "none"; crossOriginIsolated=false; console errors: []
- dev msedge 4.13.0: 466 ms; restart 458 ms; parallel framework: "none"; crossOriginIsolated=false; console errors: ["Failed to load resource: the server responded with a status of 404 (Not Found)"]
- dev msedge 5.1.0: 765 ms; restart 789 ms; parallel framework: "none"; crossOriginIsolated=false; console errors: []

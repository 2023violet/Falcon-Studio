# TECH-01 — Scope and Data Path Lab

Disposable experiment, not product code. No packages, no device access, no live telemetry or physical motor. See [geometry evidence](../../docs/evidence/2026-11-26-tech-01a.md), [data path evidence](../../docs/evidence/2026-11-26-tech-01b.md), [binary bridge evidence](../../docs/evidence/2026-11-26-tech-01c.md) and [benchmark contract](../../docs/engineering/workflow.md).

## Run

From this directory with Node.js 22 or compatible:

    node --test core.test.mjs stream.test.mjs bridge.test.mjs
    node --check lab.mjs
    node bench.mjs D01 D02 D03 D04 D05
    node stream-bench.mjs D03 D05

The Node tests (Python 3 required for the bridge test), syntax check and CPU probes were executed on Linux. The probe reports individual timings in JSON. For the browser prototype, start a loopback server from this directory using Python 3:

    python -m http.server 8765 --bind 127.0.0.1

Open http://127.0.0.1:8765/ in a compatible browser. Choose D02 or D03 and Canvas/WebGPU; Load / redraw, pan and Run 120-frame probe. Copy the JSON result. WebGPU needs a supported secure context and GPU adapter. Local navigation was blocked in the authoring environment, so browser runtime, shader compilation, pixels, interaction and GPU performance remain unverified. Do not weaken local security policy to run it.

## Boundaries

- core.mjs: deterministic per-channel Float32Array history, index-preserving finite-run envelope, shared normalized geometry, separate ingress anomaly fixture.
- core.test.mjs: Node built-in test runner; independent exhaustive oracle for small envelopes, fixture checks and geometry invariants.
- bench.mjs: CPU-only history navigation geometry probe, 10 warmup + 120 measured windows per dataset, 2-second view, 960 buckets. It does not measure render FPS.
- index.html and lab.mjs: dependency-free Canvas/WebGPU candidate paths consuming the same line-list geometry. GPU buffer grows to observed size; no acquisition or recording; no absolute timestamps or production session handling.

D04/D05 allocate substantial history; use D02 initially. The finite-run algorithm retains first/last/min/max in chronological order and breaks at invalid samples. Singletons are represented by a display tick, not a new measurement. Raw samples remain unchanged. Fixed sampling interval and synthetic units only. Geometry is allocated per frame; pathological alternating gaps can increase output toward O(N). No claim of production memory, timing or recording guarantees. Browser probe measures submission CPU and rAF intervals; GPU waits for queue completion while Canvas has no equivalent fence, so these are not equivalent GPU execution measures.

## Bounded data path (independent of browser)

- stream.mjs: fixed-capacity HistoryRing with copied column batches, sequence/time admission and explicit epoch/gap boundaries; IndexedEnvelope for immutable borrowed static columns and optional break markers. The ring retains at most 256 MiB of typed arrays; snapshots and query outputs allocate separately. Caller supplies a trusted increasing epoch and regular microsecond ticks; half-range ambiguity is rejected. No actual device protocol, concurrency, recorder or clock synchronization.
- stream.test.mjs: additional tests for eviction, ingress, snapshots, gap-safe queries and equality with the scan path.
- stream-bench.mjs: three rounds of paired alternating-order envelope-only queries, exact result comparison outside timed sections, and accelerated synthetic ring append. No renderer, IPC, real-time input or disk I/O. Index benefits wide windows but can regress narrow windows; not enabled in the browser prototype. Static index inputs must remain immutable; no incremental maintenance or multilevel LOD yet.

## Cross-language pipe and recording experiment

From this directory with Python 3 and Node.js 22, use a new output path (existing files are refused):

    node bridge-bench.mjs capture.lab 16 600000
    node bridge-bench.mjs wide.lab 64 100000

If Python is named differently on the host, set the PYTHON environment variable to the interpreter path. The benchmark launches a real Python child, decodes a bounded little-endian stream, copies batches into HistoryRing, awaits each file write, syncs and then verifies replay. These commands were executed on Linux. The lab frame is not the firmware wire contract, production SDK, MCAP or Tauri IPC. It has no checksum, indexing, crash recovery or schema generation; SHA256 verifies full captured/replayed bytes after the fact. Sink failure rejects capture and may leave a partial file; the in-memory ring may already contain the failed batch. No physical device or live motion.

Production renderer, buffer, transport and schema choices remain open. Do not promote these lab files into product modules without ARCH-01 review.

# W.A.T.C.H. 2.0 Comprehensive Repair Audit

## Scope

This branch is based on `main` at `cc84e593b8509e86be075f3fc2c37eb423ac98af`. The `main` branch has not been modified. Findings were derived from source inspection and the GitHub Actions run for that commit.

## Changes applied

- Replaced the removed `next lint` command with ESLint CLI and added an ESLint flat configuration.
- Added a TypeScript `typecheck` script and wired lint/typecheck into CI.
- Updated the web CI runtime from Node 22 to Node 24 to match the Node engine requirement reported by the resolved Firebase packages (`>=24.12.0`).
- Made Ultralytics a declared AI-service dependency so a clean installation can support the YOLO inference path. A model weights file is still required at runtime.
- Made the AI service fail at startup in production when `AI_SERVICE_TOKEN` is missing; development remains usable without a token.
- Made the web AI proxy reject production inference when its service token is missing and ensured its abort timeout is cleared on fetch errors.
- Removed a hard-coded, non-demo in-memory camera record so an unconfigured instance no longer presents a sample camera as real hardware.
- Corrected registered camera stream URLs to use the firmware's port 81.
- Changed device heartbeat handling to require prior registration; unknown devices are no longer auto-created by heartbeat.
- Forwarded serial frame sequence numbers from the USB bridge to the ingest API for the API's duplicate-sequence handling.

## Findings requiring additional work

1. **Dependency vulnerability remains to be remediated.** The latest `main` CI run failed `npm audit --omit=dev` because the lockfile resolved a vulnerable `semver` version (7.0.0–7.8.5). The audit identified a moderate ReDoS advisory and suggested `npm audit fix`. The lockfile has not been regenerated in this branch because a safe dependency resolution requires running npm with registry access and then validating the full lockfile. Do not bypass this audit gate.
2. **Rate limiting is process-local.** Replace the in-memory limiter with a shared Redis/managed implementation before multi-instance or serverless production deployment.
3. **USB event payloads remain broadly typed.** Add per-event Zod schemas, payload size limits, and tests for every event type.
4. **USB preview forwarding is not throttled.** The bridge currently flushes each completed preview immediately; add a bounded latest-frame queue and a fixed maximum send rate.
5. **AI model quality is not proven.** Base COCO weights do not provide specialist wildlife taxonomy. Supply and evaluate trained wildlife weights and document precision/recall per species.
6. **Physical hardware validation is outstanding.** ESP32 camera, PIR, DHT11, SD card, Wi-Fi, USB reconnect, stream authentication, and OTA behavior require bench tests.
7. **Production persistence and storage need deployment validation.** Verify Firestore rules/credentials, private object storage ACLs, backup/retention, and multi-instance behavior.
8. **Browser streaming authentication needs end-to-end verification.** The firmware expects `X-Device-Token`; confirm the browser/proxy path never exposes permanent device secrets.

## Baseline CI evidence

The latest workflow on `main` (run `50042086467`, commit `cc84e593`) failed in the web job at `npm audit --omit=dev`. Vitest and the Next.js production build were skipped as a result. The Wildlife AI and USB bridge jobs passed; the USB bridge pytest suite passed. These are baseline results, not test results for this repair branch.

## Validation status

No claim is made that the branch has passed a fresh build or hardware test. A pull request should trigger CI against this branch. Review any lint/type errors and the dependency audit result before merging. Model weights, Firebase credentials, device secrets, and physical hardware are not included in this repository change.

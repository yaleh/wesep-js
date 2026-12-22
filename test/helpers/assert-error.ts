/**
 * Fail-closed assertions for the failure-path suite.
 *
 * A failure path is only "fail-closed" when BOTH properties hold:
 *
 *   1. the call rejects with one of the six structured errors — it never
 *      resolves with a result (no audio fallback), and
 *   2. the error carries its class-specific `code` discriminator.
 *
 * These helpers make both properties explicit so a test cannot pass merely
 * because "something threw".
 */

import assert from 'node:assert/strict';

import { WeSepError, type WeSepErrorCode } from '../../src/errors.ts';
import type { ExtractOptions, WeSepExtractor } from '../../src/index.ts';

/** Runtime counters shared by the fixture runtimes used in this suite. */
export interface InferenceCounters {
  /** Sessions actually created. A validation failure creates none. */
  readonly sessionsCreated: number;
  /** `run()` invocations. A validation failure performs none. */
  readonly runCalls: number;
}

/**
 * Await `call` and require that it rejects with a structured {@link WeSepError}
 * whose `code` is `expectedCode`.
 *
 * A resolved promise — even with `undefined` — fails the test, because the
 * contract for every failure path is "reject, return nothing". The narrowed
 * error is returned so the caller can assert its concrete class and details.
 */
export async function rejectsWithCode(
  call: Promise<unknown>,
  expectedCode: WeSepErrorCode,
): Promise<WeSepError> {
  let resolved = false;
  let result: unknown;
  let rejection: unknown;
  try {
    result = await call;
    resolved = true;
  } catch (error) {
    rejection = error;
  }

  assert.equal(
    resolved,
    false,
    `call must reject with ${expectedCode}, but it resolved with ${describe(result)}`,
  );
  assert.ok(
    rejection instanceof WeSepError,
    `rejection must be a structured WeSepError, got ${describe(rejection)}`,
  );
  assert.equal(rejection.code, expectedCode, 'the error must carry its class-specific code');
  return rejection;
}

/**
 * Drive `extractor.extract(options)` and require a fail-closed rejection with
 * `expectedCode`; no {@link ExtractResult} may be returned.
 */
export async function assertExtractRejects(
  extractor: WeSepExtractor,
  options: ExtractOptions,
  expectedCode: WeSepErrorCode,
): Promise<WeSepError> {
  return rejectsWithCode(extractor.extract(options), expectedCode);
}

/**
 * Require that a rejected validation path did not reach inference at all:
 * no session was created and the runtime was never run.
 */
export function assertNoInference(counters: InferenceCounters): void {
  assert.equal(counters.sessionsCreated, 0, 'a fail-closed validation path must not create a session');
  assert.equal(counters.runCalls, 0, 'a fail-closed validation path must not run inference');
}

function describe(value: unknown): string {
  if (value instanceof Error) return `${value.name}: ${value.message}`;
  if (value === undefined) return 'undefined';
  if (value === null) return 'null';
  return typeof value;
}

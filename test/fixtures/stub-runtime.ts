/**
 * Deterministic in-memory runtime used by the extractor tests.
 *
 * It mirrors the production contract that matters for lazy loading: sessions are
 * created once per model revision and cached; `sessionsCreated` therefore counts
 * actual `InferenceSession` creations, not `extract()` calls.
 */

import type { Runtime, RuntimeInput, RuntimeOutput, RuntimeSession, SessionRequest } from '../../src/index.ts';

export interface StubRuntime extends Runtime {
  /** Number of sessions actually created (cache misses only). */
  readonly sessionsCreated: number;
  /** Number of `session.run` / `run` invocations. */
  readonly runCalls: number;
  /** Every `createSession` call, including cache hits. */
  readonly sessionRequests: readonly SessionRequest[];
  /** Every inference input, in order. */
  readonly runs: readonly RuntimeInput[];
  /** Revisions for which a session was actually created. */
  readonly createdRevisions: readonly string[];
}

export interface StubRuntimeOptions {
  /** Maps a validated input to an output waveform. Defaults to a 0.5 gain. */
  readonly transform?: (input: RuntimeInput) => ArrayLike<number>;
  /** Omit `createSession` to exercise the stateless `run` fallback. */
  readonly stateless?: boolean;
}

export function stubRuntime(options: StubRuntimeOptions = {}): StubRuntime {
  let sessionsCreated = 0;
  let runCalls = 0;
  const sessionRequests: SessionRequest[] = [];
  const runs: RuntimeInput[] = [];
  const createdRevisions: string[] = [];
  const cache = new Map<string, RuntimeSession>();
  const transform = options.transform ?? ((input: RuntimeInput): ArrayLike<number> => input.mixture.map((s) => s * 0.5));

  const invoke = (input: RuntimeInput): RuntimeOutput => {
    runCalls += 1;
    runs.push(input);
    return { audio: transform(input), sampleRate: input.sampleRate };
  };

  const runtime: StubRuntime = {
    name: 'stub-runtime',
    version: 'stub-1.0.0',
    get sessionsCreated() {
      return sessionsCreated;
    },
    get runCalls() {
      return runCalls;
    },
    get sessionRequests() {
      return sessionRequests;
    },
    get runs() {
      return runs;
    },
    get createdRevisions() {
      return createdRevisions;
    },
    createSession(request: SessionRequest): RuntimeSession {
      sessionRequests.push(request);
      const cached = cache.get(request.revision);
      if (cached !== undefined) {
        return cached;
      }
      sessionsCreated += 1;
      createdRevisions.push(request.revision);
      const session: RuntimeSession = { run: invoke };
      cache.set(request.revision, session);
      return session;
    },
    run: invoke,
  };

  if (options.stateless === true) {
    delete runtime.createSession;
  }
  return runtime;
}

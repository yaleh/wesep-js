/**
 * Type declarations for the plain-ESM demo server (`server.mjs`).
 *
 * The demo itself stays dependency-free JavaScript so `node demo/web/server.mjs`
 * runs without a build step; these declarations let the TypeScript test suite
 * import it with real types instead of `any`.
 */

import type { Server } from 'node:http';

import type { ExtractorInfo, Runtime } from '../../src/index.ts';

export interface StartServerOptions {
  /** Absolute path to a verified model package. */
  readonly modelDir: string;
  /** Inference backend injected by tests; defaults to `onnxruntime-node`. */
  readonly runtime?: Runtime;
  /** Requested inference threads (default 1). */
  readonly threads?: number;
  /** Must stay loopback; anything else is refused. Defaults to `127.0.0.1`. */
  readonly host?: string;
  /** TCP port; 0 (default) lets the kernel assign and reports the real one. */
  readonly port?: number;
  /** Private temp root for request bodies; defaults to a fresh `mkdtemp`. */
  readonly tempRoot?: string;
}

export interface DemoServer {
  readonly server: Server;
  readonly extractor: unknown;
  readonly info: ExtractorInfo;
  readonly host: string;
  readonly boundHost: string;
  readonly port: number;
  readonly url: string;
  readonly tempRoot: string;
  /** Every file the server has written (request bodies under `tempRoot`). */
  readonly writeLog: string[];
  readonly limits: Readonly<{
    referenceMinSeconds: number;
    referenceMaxSeconds: number;
    maxInputSeconds: number;
  }>;
  /** Files still present under `tempRoot` (empty between requests). */
  tempFiles(): Promise<string[]>;
  /** Stop listening and remove the temp root. */
  close(): Promise<void>;
}

export interface MultipartField {
  readonly filename: string | null;
  readonly bytes: Buffer;
}

export interface SelfCheckResult {
  readonly boundHost: string;
  readonly port: number;
  readonly modelSha256: string;
  readonly modelRevision: string;
  readonly threads: number;
  readonly maxInputSeconds: number;
  readonly line: string;
}

export function startServer(options: StartServerOptions): Promise<DemoServer>;

export function runSelfCheck(options: StartServerOptions): Promise<SelfCheckResult>;

export function parseMultipart(
  buffer: Buffer | Uint8Array,
  contentType: string | undefined,
): Map<string, MultipartField>;

/** CLI entry; returns an exit code, or `null` while serving until a signal. */
export function main(argv: readonly string[]): Promise<number | null>;

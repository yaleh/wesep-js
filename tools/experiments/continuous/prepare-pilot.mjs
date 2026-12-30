#!/usr/bin/env node
// Offline local construction only. Media/ownership labels are private, never uploaded.
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { pilotMain, preparePilot } from './pilot-contract.mjs';
export { preparePilot };
export async function main(args = process.argv.slice(2)) {
  return pilotMain('prepare', ['--profile', 'exploratory-pilot', ...args]);
}
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) process.exitCode = await main();

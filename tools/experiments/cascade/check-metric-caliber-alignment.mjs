#!/usr/bin/env node
import { parseArgs } from 'node:util';
import { check, mutations, safeError } from './metric-caliber-alignment.mjs';
try {
  const { values: v } = parseArgs({ strict: true, options: { report: { type: 'string' }, 'private-cache': { type: 'string' }, mutate: { type: 'boolean' } } });
  if (v.mutate && v.report) throw new Error('CAUSE=metric-alignment-incompatible-options');
  console.log(JSON.stringify(v.mutate ? await mutations({ privateCache: v['private-cache'] }) : await check({ reportPath: v.report, privateCache: v['private-cache'] })));
} catch (error) { console.error(safeError(error)); process.exitCode = 1; }

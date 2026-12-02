#!/usr/bin/env node
/**
 * What moved between two runs of the real-document checks.
 *
 *   node .claude/skills/test-ibid/compare-reports.mjs <directory holding the previous reports>
 *
 * Both reports are gitignored and overwritten by every run, so the previous ones have to be
 * copied aside before running. This compares corpus-report.json's totals and
 * answer-key-report.json's per-document counts in the repository root against those copies,
 * and prints every figure that changed. A file missing on either side is reported, not skipped.
 */
import { existsSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

const previousDir = process.argv[2];
if (!previousDir) {
  console.error('usage: compare-reports.mjs <directory holding the previous reports>');
  process.exit(2);
}
const root = resolve(import.meta.dirname, '../../..');
const read = (file) => (existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : undefined);
const say = (line) => process.stdout.write(`${line}\n`);

function compare(name, flatten) {
  const before = read(join(previousDir, name));
  const after = read(join(root, name));
  if (!before || !after) {
    say(`${name}: ${before ? 'no current report' : 'no previous report'}, nothing to compare`);
    return;
  }
  const a = flatten(before);
  const b = flatten(after);
  const changed = [...new Set([...Object.keys(a), ...Object.keys(b)])]
    .filter((key) => a[key] !== b[key])
    .map((key) => `  ${key}: ${a[key] ?? 0} -> ${b[key] ?? 0}`);
  say(changed.length ? `${name}: ${changed.length} figure(s) changed\n${changed.join('\n')}` : `${name}: no change`);
}

compare('corpus-report.json', (report) => ({
  ...report.totals,
  'documents read': report.documents.filter((document) => !document.skipped).length,
  'documents skipped': report.documents.filter((document) => document.skipped).length,
}));

compare('answer-key-report.json', (report) =>
  Object.fromEntries(report.documents.flatMap((document) => [
    ...Object.entries(document.counts).map(([outcome, count]) => [`${document.id} ${outcome}`, count]),
    [`${document.id} problems`, document.problems.length],
  ])));

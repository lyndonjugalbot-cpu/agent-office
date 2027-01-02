#!/usr/bin/env node
// Plays GitHub's tool in tests. Writes what it was given as one JSON line to $STAND_IN_LOG, then gives the first answer in
// $STAND_IN_ANSWERS whose `match` is in its arguments: { match, out?, outFile?, err?, code?, hang? }.
import { appendFileSync, readFileSync } from 'node:fs';

const args = process.argv.slice(2);
const stdin = args.includes('--input') ? readFileSync(0, 'utf8') : null;
appendFileSync(process.env.STAND_IN_LOG, `${JSON.stringify({ args, stdin, cwd: process.cwd(), pid: process.pid, env: process.env })}\n`);
const answer = JSON.parse(readFileSync(process.env.STAND_IN_ANSWERS, 'utf8')).find((a) => args.join(' ').includes(a.match));
if (!answer) {
  process.stderr.write(`no answer for: ${args.join(' ')}\n`);
  process.exit(99);
}
if (answer.err) process.stderr.write(answer.err);
if (answer.outFile) process.stdout.write(readFileSync(answer.outFile));
if (answer.out !== undefined) process.stdout.write(typeof answer.out === 'string' ? answer.out : JSON.stringify(answer.out));
if (answer.hang) setInterval(() => {}, 1_000);
else process.exitCode = answer.code ?? 0;

import { readFileSync, writeFileSync } from 'node:fs';
const args = process.argv.slice(2);
const settings = JSON.parse(readFileSync(args[args.indexOf('--settings') + 1], 'utf8'));
const input = await new Promise((resolve) => {
  let text = '';
  process.stdin.on('data', (chunk) => text += chunk);
  process.stdin.on('end', () => resolve(text));
});
writeFileSync(process.env.AGY_FAKE_CAPTURE, JSON.stringify({ args, settings, input }));
process.stdout.write(readFileSync(process.env.AGY_FAKE_REPLAY, 'utf8'));

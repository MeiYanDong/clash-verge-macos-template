#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import { ROOT, json, readPrivate, writeNew, requireThat as ok } from '../src/common.mjs';
import { renderMobile } from '../src/mobile.mjs';

function main() {
  const [command, ...args] = process.argv.slice(2);
  const allowed = { init: ['--out'], render: ['--config', '--out', '--demo'], help: [] };
  ok(Object.hasOwn(allowed, command), 'MOBILE_UNKNOWN_COMMAND');
  const options = {};
  for (let i = 0; i < args.length; i++) {
    const key = args[i];
    ok(allowed[command].includes(key) && !Object.hasOwn(options, key), 'MOBILE_ARGUMENTS_INVALID');
    if (key === '--demo') options[key] = true;
    else {
      ok(typeof args[i + 1] === 'string' && !args[i + 1].startsWith('--'), 'MOBILE_ARGUMENTS_INVALID');
      options[key] = args[++i];
    }
  }
  if (command === 'help') return { commands: ['init', 'render'], guide: 'docs/MOBILE.md', networkAccess: false };
  ok(typeof options['--out'] === 'string', 'MOBILE_OUTPUT_REQUIRED');
  const out = path.resolve(options['--out']);
  const example = path.join(ROOT, 'examples/mobile.example.json');
  if (command === 'init') {
    // Keep secret input/output out of tracked source, even if an option is mistyped.
    ok(out.startsWith(path.join(ROOT, '.private') + path.sep), 'MOBILE_PRIVATE_INPUT_PATH_REQUIRED');
    writeNew(out, fs.readFileSync(example));
    return { created: true, mode: '0600', next: 'Edit this private copy and set demo to false.' };
  }
  ok(typeof options['--config'] === 'string', 'MOBILE_CONFIG_REQUIRED');
  ok(out.endsWith('.private.js'), 'MOBILE_PRIVATE_OUTPUT_SUFFIX_REQUIRED');
  const file = path.resolve(options['--config']), demo = options['--demo'] === true;
  const bytes = file === example && demo ? fs.readFileSync(file) : readPrivate(file);
  const source = renderMobile(JSON.parse(bytes), { demo });
  writeNew(out, source);
  return { rendered: true, demo, mode: '0600', installed: false, networkAccess: false,
    privateFile: true, next: demo ? 'Offline example only; do not import into a live profile.' : 'Import locally and select this script in the phone profile.' };
}

try { console.log(json(main())); }
catch (error) {
  // Parser excerpts and paths may contain secrets; never print them.
  console.error(/^[A-Z][A-Z_]{2,100}$/.test(error.message) ? error.message : 'MOBILE_OPERATION_FAILED_REDACTED');
  process.exitCode = 1;
}

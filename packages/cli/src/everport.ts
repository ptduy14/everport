import { createEverport } from '@everport/agent';
import { WRANGLER_VERSION } from '@everport/core';
import { copyToClipboard } from './clipboard.js';
import { editLine } from './edit-line.js';
import { useColor } from './paint.js';
import { run } from './program.js';
import { resolveRuntimeFiles } from './runtime-files.js';

const code = await run(process.argv.slice(2), {
  version: __EVERPORT_VERSION__,
  wranglerVersion: WRANGLER_VERSION,
  // The Worker name only matters for the first tunnel: after that the name stored in the configuration wins.
  createManager: async () =>
    createEverport({
      ...resolveRuntimeFiles(import.meta.url),
      ...(process.env['EVERPORT_WORKER_NAME'] ? { workerName: process.env['EVERPORT_WORKER_NAME'] } : {}),
    }),
  out: (line) => console.log(line),
  err: (line) => console.error(line),
  copy: copyToClipboard,
  ...(process.stdin.isTTY && process.stderr.isTTY ? { edit: editLine } : {}),
  debug: process.env['EVERPORT_DEBUG'] === '1',
  color: useColor(process.stdout.isTTY && process.stderr.isTTY, process.env),
});
process.exitCode = code;

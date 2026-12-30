import { createInterface } from 'node:readline';

export interface EditStreams {
  input: NodeJS.ReadableStream;
  output: NodeJS.WritableStream;
}

/**
 * Shows `value` on a line for the person to edit, with the cursor at `cursor`. Resolves to the line on Enter and to
 * undefined on Ctrl+C. Drawn on stderr, so stdout stays clean for results.
 */
export function editLine(
  value: string,
  cursor: number,
  { input, output }: EditStreams = { input: process.stdin, output: process.stderr },
): Promise<string | undefined> {
  return new Promise((resolve) => {
    const rl = createInterface({ input, output, terminal: true, prompt: '> ' });
    let answer: string | undefined;
    rl.on('line', (line) => {
      answer = line;
      rl.close();
    });
    rl.on('close', () => resolve(answer));
    rl.prompt();
    rl.write(value);
    for (let i = value.length; i > cursor; i--) rl.write(null, { name: 'left' });
  });
}

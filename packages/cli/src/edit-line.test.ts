import { PassThrough } from 'node:stream';
import { describe, expect, it } from 'vitest';
import { editLine } from './edit-line.js';

const BACKSPACE = '\x7f';
const URL = 'https://fe-everport.example.workers.dev';

function edit(keys: string) {
  const input = new PassThrough();
  const output = new PassThrough();
  output.resume();
  const answer = editLine(URL, 'https://fe'.length, { input, output });
  input.write(keys);
  return answer;
}

describe('editLine', () => {
  it('starts with the value and the cursor in place, so only the middle needs typing', async () => {
    expect(await edit(`${BACKSPACE}${BACKSPACE}cms\r`)).toBe('https://cms-everport.example.workers.dev');
  });

  it('gives the value back when Enter is pressed at once', async () => {
    expect(await edit('\r')).toBe(URL);
  });

  it('gives undefined on Ctrl+C', async () => {
    expect(await edit('x\x03')).toBeUndefined();
  });
});

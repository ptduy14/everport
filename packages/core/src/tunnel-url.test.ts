import { describe, expect, it } from 'vitest';
import { typedUrlName, urlFixedText, urlInput } from './tunnel-url.js';

const fe = { name: 'fe', url: 'https://fe-everport.derrick.workers.dev' };

describe('editing a tunnel URL', () => {
  it('starts from the current URL with only its name selected', () => {
    const { value, valueSelection } = urlInput(fe);
    expect(value).toBe(fe.url);
    expect(value.slice(...valueSelection)).toBe('fe');
    expect(urlFixedText(fe)).toBe('Only the part before "-everport" can change.');
  });

  it('reads the name from the edited URL, or from a name typed alone', () => {
    const name = (input: string) => typedUrlName(input, fe);
    expect(name('https://cms-everport.derrick.workers.dev')).toBe('cms');
    expect(name(' https://My CMS-everport.derrick.workers.dev/ ')).toBe('My CMS');
    expect(name('cms')).toBe('cms');
    expect(name('https://-everport.derrick.workers.dev')).toBe('');
    expect(name('')).toBe('');
  });

  it.each([
    'https://cms-other.derrick.workers.dev',
    'https://cms-everport.derrick.workers.de',
    'https://cms',
    'http://cms-everport.derrick.workers.dev',
    'cms-everport.derrick.workers.dev',
  ])('gives no name when a fixed part was edited: %s', (input) => {
    expect(typedUrlName(input, fe)).toBeUndefined();
  });
});

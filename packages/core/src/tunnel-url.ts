// Editing a tunnel's public URL in place: only the tunnel's name in it can change. Shared by the CLI and VS Code.

interface NamedUrl {
  name: string;
  url: string;
}

/** The URL around the name: "https://", then the name, then "-everport.<you>.workers.dev". */
const aroundName = (t: NamedUrl): { before: string; after: string } => {
  const { protocol, host } = new URL(t.url);
  return { before: `${protocol}//`, after: host.slice(t.name.length) };
};

/** What an input for a new URL starts with: the current one, and where the only part that can change is in it. */
export function urlInput(t: NamedUrl): { value: string; valueSelection: [number, number] } {
  const { before, after } = aroundName(t);
  return {
    value: `${before}${t.name}${after}`,
    valueSelection: [before.length, before.length + t.name.length],
  };
}

export const urlFixedText = (t: NamedUrl): string =>
  `Only the part before "${aroundName(t).after.split('.')[0]}" can change.`;

/** The name in an edited URL, or undefined when a fixed part was edited too. A name alone is fine as well. */
export function typedUrlName(input: string, t: NamedUrl): string | undefined {
  const typed = input.trim().replace(/\/$/, '');
  const { before, after } = aroundName(t);
  if (typed.startsWith(before) && typed.endsWith(after) && typed.length >= before.length + after.length) {
    return typed.slice(before.length, typed.length - after.length).trim();
  }
  return /[/:.]/.test(typed) ? undefined : typed;
}

const ALLOWED_TAGS = new Set([
  'b',
  'i',
  'em',
  'strong',
  'u',
  'br',
  'p',
  'ul',
  'ol',
  'li',
  'h2',
  'h3',
  'blockquote',
  'a',
]);

const SAFE_HREF = /^(https?:\/\/|mailto:)[^\s"'<>`]+$/i;
const TAG =
  /<!--[\s\S]*?-->|<(script|style|iframe|object|embed|svg|math|form)\b[\s\S]*?(?:<\/\1\s*>|$)|<\/?([a-zA-Z][a-zA-Z0-9]*)\b[^>]*>/gi;

const escapeText = (text: string) => text.replace(/</g, '&lt;');

function hrefOf(tag: string): string | null {
  const m = /\bhref\s*=\s*(?:"([^"]*)"|'([^']*)')/i.exec(tag);
  const value = (m?.[1] ?? m?.[2] ?? '').trim();
  return SAFE_HREF.test(value) ? value : null;
}

/**
 * Event description and policy text: light rich text, never trusted HTML. Dangerous blocks are dropped with
 * their content; tags outside the allowlist are removed; surviving tags lose every attribute except a
 * checked http(s)/mailto `href` on `<a>`, which gets `rel="noopener noreferrer nofollow"`. Every other `<` in the
 * text is escaped, so the output can only contain tags this function wrote.
 */
export function sanitiseRichText(input: string): string {
  let out = '';
  let last = 0;
  for (const match of input.matchAll(TAG)) {
    const index = match.index ?? 0;
    out += escapeText(input.slice(last, index));
    last = index + match[0].length;
    const name = match[2]?.toLowerCase();
    if (!name || !ALLOWED_TAGS.has(name)) continue;
    if (match[0].startsWith('</')) {
      out += `</${name}>`;
    } else if (name === 'a') {
      const href = hrefOf(match[0]);
      out += href
        ? `<a href="${href.replace(/&/g, '&amp;')}" rel="noopener noreferrer nofollow">`
        : '<a>';
    } else {
      out += `<${name}>`;
    }
  }
  out += escapeText(input.slice(last));
  // Markdown links with script-capable schemes.
  out = out.replace(
    /\]\(\s*(javascript|data|vbscript):(?:[^()]|\([^)]*\))*\)/gi,
    ']()',
  );
  return out.trim();
}

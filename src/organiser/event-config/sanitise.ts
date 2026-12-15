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
]);

/**
 * Tab bodies are plain text or light markup, never trusted HTML. Dangerous blocks are dropped with
 * their content, every tag outside a small allowlist is removed, and surviving tags lose all attributes.
 */
export function sanitiseTabBody(input: string): string {
  let out = input
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/<(script|style|iframe|object|embed)\b[\s\S]*?(<\/\1\s*>|$)/gi, '')
    .replace(/<\/?([a-zA-Z][a-zA-Z0-9]*)\b[^>]*>/g, (match, name: string) => {
      const tag = name.toLowerCase();
      if (!ALLOWED_TAGS.has(tag)) return '';
      return match.startsWith('</') ? `</${tag}>` : `<${tag}>`;
    });
  // Markdown links and stray tags: neutralise script-capable schemes and any leftover angle bracket opener.
  out = out.replace(
    /\]\(\s*(javascript|data|vbscript):(?:[^()]|\([^)]*\))*\)/gi,
    ']()',
  );
  out = out.replace(/<(?![/]?(?:b|i|em|strong|u|br|p|ul|ol|li)>)/gi, '&lt;');
  return out.trim();
}

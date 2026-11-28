import yaml from 'js-yaml';

export interface ParsedMarkdown {
  frontmatter: Record<string, unknown>;
  body: string;
}

/**
 * Parse YAML frontmatter delimited by `---` at the start of a markdown document,
 * preserving the markdown body verbatim.
 */
export function parseMarkdown(content: string): ParsedMarkdown {
  const normalized = content.replace(/^\uFEFF/, '');
  const match = normalized.match(/^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n([\s\S]*))?$/);
  if (!match) {
    // Also handle empty frontmatter `---\n---`
    const emptyMatch = normalized.match(/^---\r?\n---(?:\r?\n([\s\S]*))?$/);
    if (emptyMatch) {
      return { frontmatter: {}, body: emptyMatch[1] ?? '' };
    }
    return { frontmatter: {}, body: normalized };
  }
  const rawYaml = match[1];
  const body = match[2] ?? '';
  const loaded = yaml.load(rawYaml);
  const frontmatter =
    loaded && typeof loaded === 'object' && !Array.isArray(loaded)
      ? (loaded as Record<string, unknown>)
      : {};
  return { frontmatter, body };
}

/**
 * Serialize frontmatter object and body into a markdown note.
 * - Inline flow array for `tags: [a, b]`
 * - Wikilinks `[[Name]]` are always double-quoted so Obsidian/YAML parses them as strings.
 * - Empty/undefined/null fields (except explicit booleans or numbers like 0) are omitted.
 */
export function serializeMarkdown(frontmatter: Record<string, unknown>, body = ''): string {
  const cleaned: Record<string, unknown> = {};
  for (const [key, val] of Object.entries(frontmatter)) {
    if (val === undefined || val === null || val === '') continue;
    if (Array.isArray(val) && val.length === 0 && key !== 'tags') continue;
    cleaned[key] = val;
  }

  const lines: string[] = ['---'];
  for (const [key, val] of Object.entries(cleaned)) {
    if (key === 'tags' && Array.isArray(val)) {
      const items = val.map((item) => formatScalar(String(item), true));
      lines.push(`tags: [${items.join(', ')}]`);
      continue;
    }
    if (Array.isArray(val)) {
      if (val.length === 0) {
        lines.push(`${key}: []`);
      } else {
        const dumped = yaml.dump({ [key]: val }, {
          lineWidth: -1,
          noRefs: true,
          quotingType: '"',
          forceQuotes: false,
        });
        lines.push(forceQuoteWikilinksInYaml(dumped.trimEnd()));
      }
      continue;
    }
    if (typeof val === 'object') {
      const dumped = yaml.dump({ [key]: val }, {
        lineWidth: -1,
        noRefs: true,
        quotingType: '"',
      });
      lines.push(forceQuoteWikilinksInYaml(dumped.trimEnd()));
      continue;
    }
    lines.push(`${key}: ${formatScalar(val, false, key === 'time')}`);
  }
  lines.push('---');

  const trimmedBody = body.replace(/^\r?\n/, '');
  if (trimmedBody.length > 0) {
    return `${lines.join('\n')}\n\n${trimmedBody.endsWith('\n') ? trimmedBody : `${trimmedBody}\n`}`;
  }
  return `${lines.join('\n')}\n`;
}

function formatScalar(val: unknown, isTag = false, forceQuote = false): string {
  if (typeof val === 'number' || typeof val === 'boolean') {
    return String(val);
  }
  const str = String(val);
  if (isTag) {
    if (/^[A-Za-z0-9_-]+$/.test(str)) return str;
    return JSON.stringify(str);
  }
  if (forceQuote || (str.startsWith('[[') && str.endsWith(']]'))) {
    return JSON.stringify(str);
  }
  // Safe unquoted YAML string if simple identifier/date/word without special YAML chars
  if (
    /^[A-Za-z0-9][A-Za-z0-9 ._\-/()]*$/.test(str) &&
    !/^(true|false|null|yes|no|on|off|~)$/i.test(str) &&
    !/^\d+(\.\d+)?$/.test(str) &&
    !str.includes(': ') &&
    !str.includes(' #')
  ) {
    return str;
  }
  return JSON.stringify(str);
}

function forceQuoteWikilinksInYaml(yamlBlock: string): string {
  // Replace unquoted [[...]] values in YAML lines with "[[...]]"
  return yamlBlock.replace(/(:\s*)(\[\[[^\]]+\]\])(\s*)$/gm, '$1"$2"$3');
}

/**
 * Parse a wikilink or plain string into plain target name.
 * Accepts "[[Education Loan]]", "[[Education Loan|Alias]]", or "Education Loan".
 */
export function parseWikilink(value: unknown): string | undefined {
  if (value === undefined || value === null) return undefined;
  const s = String(value).trim();
  if (!s) return undefined;
  const match = s.match(/^\[\[([^\]|]+)(?:\|[^\]]+)?\]\]$/);
  if (match) {
    return match[1].trim();
  }
  return s;
}

/**
 * Format a plain name as an Obsidian wikilink string `[[Name]]`.
 */
export function toWikilink(name: string | undefined): string | undefined {
  if (!name) return undefined;
  const clean = parseWikilink(name);
  if (!clean) return undefined;
  return `[[${clean}]]`;
}

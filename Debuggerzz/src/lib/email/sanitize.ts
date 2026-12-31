const ALLOWED_TAGS = new Set([
  'p',
  'br',
  'b',
  'strong',
  'i',
  'em',
  'u',
  's',
  'h1',
  'h2',
  'h3',
  'h4',
  'ul',
  'ol',
  'li',
  'a',
  'blockquote',
  'code',
  'pre',
  'span',
  'div',
  'hr',
  'table',
  'thead',
  'tbody',
  'tr',
  'td',
  'th',
]);

const VOID_TAGS = new Set(['br', 'hr']);

const DROP_CONTENT_TAGS = new Set([
  'script',
  'style',
  'iframe',
  'object',
  'embed',
  'svg',
  'math',
  'noscript',
  'template',
  'head',
  'title',
  'form',
]);

/**
 * Strip CR/LF control characters to prevent SMTP/email header injection.
 */
export function sanitizeHeaderText(value: string | null | undefined, maxLength = 200): string {
  return String(value ?? '')
    .replace(/[\r\n\0]+/g, ' ')
    .replace(/\s{2,}/g, ' ')
    .trim()
    .slice(0, maxLength);
}

/**
 * Validate an href URL for email links (allows https:, http:, mailto:, or safe relative /path).
 */
export function sanitizeEmailHref(rawUrl: string | null | undefined): string | null {
  if (!rawUrl || typeof rawUrl !== 'string') return null;
  const trimmed = rawUrl.trim();
  if (!trimmed) return null;
  if (trimmed.startsWith('/') && !trimmed.startsWith('//')) {
    return trimmed;
  }
  try {
    const parsed = new URL(trimmed);
    if (
      parsed.protocol === 'https:' ||
      parsed.protocol === 'http:' ||
      parsed.protocol === 'mailto:'
    ) {
      return parsed.toString();
    }
    return null;
  } catch {
    return null;
  }
}

function escapeAttr(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function sanitizeSafeInlineStyle(rawStyle: string): string {
  const safeDecls: string[] = [];
  const allowedProps = new Set([
    'color',
    'background',
    'background-color',
    'font-size',
    'font-weight',
    'font-style',
    'text-align',
    'text-decoration',
    'line-height',
    'margin',
    'margin-top',
    'margin-bottom',
    'padding',
    'border',
    'border-radius',
    'border-left',
    'border-bottom',
  ]);
  for (const part of rawStyle.split(';')) {
    const colon = part.indexOf(':');
    if (colon <= 0) continue;
    const prop = part.slice(0, colon).trim().toLowerCase();
    const val = part.slice(colon + 1).trim();
    if (!allowedProps.has(prop)) continue;
    const lowerVal = val.toLowerCase();
    if (
      lowerVal.includes('url(') ||
      lowerVal.includes('expression(') ||
      lowerVal.includes('javascript:') ||
      lowerVal.includes('behavior:') ||
      lowerVal.includes('@import')
    ) {
      continue;
    }
    safeDecls.push(`${prop}:${val}`);
  }
  return safeDecls.join(';');
}

/**
 * Pure-JS zero-DOM allowlist HTML sanitizer safe for Node serverless runtimes.
 * Strips dangerous elements, all event handlers, javascript:/data: URLs, and unsafe CSS.
 */
export function sanitizeEmailHtml(rawHtml: string | null | undefined): string {
  if (!rawHtml || typeof rawHtml !== 'string') return '';

  // Remove HTML comments first
  let cleaned = rawHtml.replace(/<!--[\s\S]*?-->/g, '');

  // Strip dangerous container elements along with their inner content
  for (const tag of DROP_CONTENT_TAGS) {
    const pairRegex = new RegExp(`<${tag}\\b[^>]*>[\\s\\S]*?<\\/${tag}>`, 'gi');
    const openRegex = new RegExp(`<${tag}\\b[^>]*\\/?>`, 'gi');
    cleaned = cleaned.replace(pairRegex, '').replace(openRegex, '');
  }

  // Filter every remaining tag through strict allowlist
  cleaned = cleaned.replace(/<\/?([a-zA-Z0-9-]+)([^>]*)>/g, (full, rawTagName: string, rawAttrs: string) => {
    const tag = rawTagName.toLowerCase();
    if (!ALLOWED_TAGS.has(tag)) return '';
    const isClosing = full.startsWith('</');
    if (isClosing) {
      return VOID_TAGS.has(tag) ? '' : `</${tag}>`;
    }
    if (VOID_TAGS.has(tag)) {
      return `<${tag} />`;
    }

    const attrsOut: string[] = [];
    // Extract double-quoted, single-quoted, or unquoted attributes
    const attrRegex = /([a-zA-Z_:][a-zA-Z0-9_.:-]*)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g;
    let m: RegExpExecArray | null;
    while ((m = attrRegex.exec(rawAttrs)) !== null) {
      const name = m[1].toLowerCase();
      const val = m[2] ?? m[3] ?? m[4] ?? '';

      if (name.startsWith('on')) continue;

      if (tag === 'a' && name === 'href') {
        const safeHref = sanitizeEmailHref(val);
        if (safeHref) {
          attrsOut.push(`href="${escapeAttr(safeHref)}"`);
          attrsOut.push('rel="noopener noreferrer"');
        }
        continue;
      }

      if (name === 'style') {
        const safeStyle = sanitizeSafeInlineStyle(val);
        if (safeStyle) attrsOut.push(`style="${escapeAttr(safeStyle)}"`);
        continue;
      }

      if (tag === 'a' && name === 'target' && val === '_blank') {
        attrsOut.push('target="_blank"');
        continue;
      }

      if ((tag === 'td' || tag === 'th') && (name === 'colspan' || name === 'rowspan' || name === 'align')) {
        if (/^[0-9a-zA-Z]{1,10}$/.test(val)) {
          attrsOut.push(`${name}="${escapeAttr(val)}"`);
        }
      }
    }

    return `<${tag}${attrsOut.length ? ` ${attrsOut.join(' ')}` : ''}>`;
  });

  return cleaned.trim();
}

/**
 * Convert plain-text newlines or sanitized HTML into a clean plain-text email fallback.
 */
export function stripHtmlToText(html: string): string {
  return String(html || '')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(p|div|h[1-4]|li|tr|blockquote)>/gi, '\n\n')
    .replace(/<li[^>]*>/gi, '- ')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

const PREVIEW_NO_SCROLLBAR_STYLE =
  '<style data-preview-no-scrollbar>html,body,*{scrollbar-width:none!important;-ms-overflow-style:none!important;}html::-webkit-scrollbar,body::-webkit-scrollbar,*::-webkit-scrollbar{display:none!important;width:0!important;height:0!important;}</style>';

/**
 * Inject scrollbar-hiding CSS strictly into an email preview iframe `srcDoc`.
 * Never alters production templates or outgoing email payloads.
 */
export function withHiddenPreviewScrollbars(html: string): string {
  const source = String(html || '');
  if (!source) return '';
  if (source.includes('data-preview-no-scrollbar')) return source;
  if (/<\/head>/i.test(source)) {
    return source.replace(/<\/head>/i, `${PREVIEW_NO_SCROLLBAR_STYLE}</head>`);
  }
  if (/<\/body>/i.test(source)) {
    return source.replace(/<\/body>/i, `${PREVIEW_NO_SCROLLBAR_STYLE}</body>`);
  }
  return `${PREVIEW_NO_SCROLLBAR_STYLE}${source}`;
}


// eslint-disable-next-line no-control-regex
const CONTROL = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g;

/** Remove control characters and normalise whitespace edges. Keeps newlines/tabs. */
export function cleanText(s: string): string {
  return s.replace(CONTROL, '').replace(/\r\n?/g, '\n').trim();
}

/** Single-line plain text: no HTML tags, no control chars, collapsed whitespace. */
export function plainLine(s: string): string {
  return stripHtml(s).replace(/\s+/g, ' ').trim();
}

const ENTITIES: Record<string, string> = {
  '&amp;': '&', '&lt;': '<', '&gt;': '>', '&quot;': '"', '&#39;': "'", '&apos;': "'", '&nbsp;': ' ',
};

/** Convert HTML (e.g. job descriptions from APIs) into safe plain text. */
export function stripHtml(html: string): string {
  return cleanText(
    html
      .replace(/<(script|style)[\s\S]*?<\/\1>/gi, '')
      .replace(/<br\s*\/?>/gi, '\n')
      .replace(/<\/(p|div|li|h[1-6]|tr)>/gi, '\n')
      .replace(/<li[^>]*>/gi, '• ')
      .replace(/<[^>]+>/g, '')
      .replace(/&(amp|lt|gt|quot|#39|apos|nbsp);/g, (m) => ENTITIES[m] ?? m)
      .replace(/\n{3,}/g, '\n\n'),
  );
}

/** Only allow http(s) URLs; returns undefined for anything else (javascript:, data:, ...). */
export function safeUrl(u: unknown): string | undefined {
  if (typeof u !== 'string') return undefined;
  try {
    const url = new URL(u.trim());
    return url.protocol === 'http:' || url.protocol === 'https:' ? url.toString() : undefined;
  } catch {
    return undefined;
  }
}

export function truncate(s: string, max: number): string {
  return s.length <= max ? s : s.slice(0, max - 1) + '…';
}

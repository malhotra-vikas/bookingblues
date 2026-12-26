const E164 = /\+[1-9]\d{6,10}(\d{4})(?!\d)/g;
const US_PHONE = /(?<![\w-])(?:1[\s.-]?)?\(?\d{3}\)?[\s.-]?\d{3}[\s.-]?(\d{4})(?![\w-])/g;
const EMAIL = /([\w%+.-])[\w%+.-]*@([\w-]+(?:\.[\w-]+)+)/g;
const SECRET_KEY = /(secret|token|password|authorization|cookie|signature|api[-_]?key)/i;
const CONTACT_KEY = /^(from|to|body|name|address)$|phone|email|caller_name/i;

/** Phone numbers keep the last 4 digits, emails the first letter and domain (CLAUDE.md §2). */
export function maskText(text: string): string {
  return text
    .replace(EMAIL, '$1•••@$2')
    .replace(E164, '+•••$1')
    .replace(US_PHONE, '•••$1');
}

/**
 * A copy that is safe to keep and to email. Pino's redaction works on fixed paths, so an
 * error message that quotes a phone number gets through it.
 */
export function maskDeep(value: unknown, depth = 0): unknown {
  if (typeof value === 'string') return maskText(value).slice(0, 4000);
  if (value === null || typeof value !== 'object') return value;
  if (depth >= 5) return '[…]';
  if (Array.isArray(value)) return value.slice(0, 20).map((v) => maskDeep(v, depth + 1));
  return Object.fromEntries(
    Object.entries(value).map(([key, v]) => [
      key,
      SECRET_KEY.test(key) || (CONTACT_KEY.test(key) && typeof v === 'string')
        ? '[REDACTED]'
        : maskDeep(v, depth + 1),
    ]),
  );
}

/**
 * Sanitizes PostgreSQL connection strings copied from .env files, Neon CLI
 * snippets, or dashboards that preserve outer quotes.
 */
export function sanitizeDatabaseUrl(raw?: string): string | undefined {
  if (raw === undefined) return undefined;
  let value = raw.trim();
  if (value.length === 0) return undefined;

  if (/^psql\s+/i.test(value)) {
    value = value.replace(/^psql\s+/i, '').trim();
  }

  if (
    value.length >= 2 &&
    ((value.startsWith("'") && value.endsWith("'")) ||
      (value.startsWith('"') && value.endsWith('"')))
  ) {
    value = value.slice(1, -1).trim();
  }

  return value.length > 0 ? value : undefined;
}

export function isPostgresUrl(url: string): boolean {
  return url.startsWith('postgresql://') || url.startsWith('postgres://');
}

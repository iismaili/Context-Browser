export type LogLevel = 'error' | 'warn' | 'info' | 'debug';

const LEVEL_PRIORITY: Record<LogLevel, number> = {
  error: 0,
  warn: 1,
  info: 2,
  debug: 3,
};

function resolveConfiguredLevel(): LogLevel {
  const raw = process.env['CONTEXT_BROWSER_LOG_LEVEL']?.toLowerCase();
  if (raw === 'error' || raw === 'warn' || raw === 'info' || raw === 'debug') {
    return raw;
  }
  return 'info';
}

/**
 * Strips credentials, query parameters, and fragments from a URL before logging
 * so sensitive tokens or search terms are never written to logs.
 */
export function sanitizeUrlForLog(rawUrl: string): string {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
      return `${parsed.protocol}//${parsed.host}${parsed.pathname}`;
    }
    return `${parsed.protocol}<redacted>`;
  } catch {
    return '<invalid-url>';
  }
}

/**
 * Produces a safe error summary without stack traces or local filesystem paths.
 */
export function sanitizeErrorMessage(error: unknown): string {
  if (error instanceof Error) {
    return error.message.replace(/(?:\/[\w.-]+)+/g, '<path>');
  }
  if (typeof error === 'string') {
    return error.replace(/(?:\/[\w.-]+)+/g, '<path>');
  }
  return 'Unexpected error';
}

export interface Logger {
  error(message: string, meta?: Record<string, string | number | boolean>): void;
  warn(message: string, meta?: Record<string, string | number | boolean>): void;
  info(message: string, meta?: Record<string, string | number | boolean>): void;
  debug(message: string, meta?: Record<string, string | number | boolean>): void;
}

export function createLogger(scope: string, level: LogLevel = resolveConfiguredLevel()): Logger {
  const minPriority = LEVEL_PRIORITY[level];

  const log = (
    targetLevel: LogLevel,
    message: string,
    meta?: Record<string, string | number | boolean>,
  ): void => {
    if (LEVEL_PRIORITY[targetLevel] > minPriority) {
      return;
    }

    const prefix = `[${targetLevel.toUpperCase()}][${scope}]`;
    const suffix = meta && Object.keys(meta).length > 0 ? ` ${JSON.stringify(meta)}` : '';
    const line = `${prefix} ${message}${suffix}`;

    if (targetLevel === 'error') {
      console.error(line);
    } else if (targetLevel === 'warn') {
      console.warn(line);
    } else {
      console.log(line);
    }
  };

  return {
    error: (message, meta) => log('error', message, meta),
    warn: (message, meta) => log('warn', message, meta),
    info: (message, meta) => log('info', message, meta),
    debug: (message, meta) => log('debug', message, meta),
  };
}

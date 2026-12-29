import {
  markAndCheckDuplicateNgaRoute,
  resolveIncomingNgaTarget,
  sanitizeInternalNgaRoute,
} from '@/services/deepLinkState';

const INTERNAL_ROUTE_PREFIXES = ['/thread/', '/board/'] as const;

export function redirectSystemPath({
  path,
  initial,
}: {
  path: string;
  initial: boolean;
}): string | null {
  try {
    const raw = (path || '').trim();
    if (!raw || raw === '/' || /^ngamobileapp:\/{2,3}$/i.test(raw)) {
      return '/';
    }

    const normalizedPrefix = raw
      .replace(/^ngamobileapp:\/\/\/+/i, '/')
      .replace(/^ngamobileapp:\/\/(?=(?:thread|board)\/)/i, '/');

    if (INTERNAL_ROUTE_PREFIXES.some((prefix) => normalizedPrefix.startsWith(prefix))) {
      const safeRoute = sanitizeInternalNgaRoute(raw);
      if (!safeRoute) {
        return initial ? '/' : null;
      }
      if (markAndCheckDuplicateNgaRoute(safeRoute)) {
        return null;
      }
      return safeRoute;
    }

    const resolved = resolveIncomingNgaTarget(raw);
    if (resolved) {
      const safeRoute = sanitizeInternalNgaRoute(resolved.route);
      if (!safeRoute) {
        return initial ? '/' : null;
      }
      if (markAndCheckDuplicateNgaRoute(safeRoute)) {
        return null;
      }
      return safeRoute;
    }

    return initial ? '/' : null;
  } catch {
    return initial ? '/' : null;
  }
}

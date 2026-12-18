import {
  markAndCheckDuplicateNgaRoute,
  resolveIncomingNgaTarget,
} from '@/services/deepLinkState';

const INTERNAL_ROUTE_PREFIXES = [
  '/(tabs)',
  '/thread/',
  '/board/',
  '/pm/',
  '/user/',
  '/compose',
  '/login',
];

export function redirectSystemPath({
  path,
}: {
  path: string;
  initial: boolean;
}): string {
  try {
    const raw = (path || '').trim();
    if (!raw || raw === '/') return '/';

    if (INTERNAL_ROUTE_PREFIXES.some((prefix) => raw.startsWith(prefix))) {
      markAndCheckDuplicateNgaRoute(raw);
      return raw;
    }

    const resolved = resolveIncomingNgaTarget(raw);
    if (resolved) {
      markAndCheckDuplicateNgaRoute(resolved.route);
      return resolved.route;
    }

    return '/';
  } catch {
    return '/';
  }
}

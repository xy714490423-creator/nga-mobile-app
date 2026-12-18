import {
  buildNgaRouteFromShare,
  parseNgaShareLink,
  type NgaShareTarget,
} from '@/services/ngaJson';

let lastHandledRoute = '';
let lastHandledAt = 0;

export function markAndCheckDuplicateNgaRoute(route: string, windowMs = 2600): boolean {
  const now = Date.now();
  if (route === lastHandledRoute && now - lastHandledAt < windowMs) {
    return true;
  }
  lastHandledRoute = route;
  lastHandledAt = now;
  return false;
}

export function resolveIncomingNgaTarget(
  rawInput: string
): { target: NgaShareTarget; route: string } | null {
  const trimmed = rawInput.trim();
  if (!trimmed) return null;
  const parsed = parseNgaShareLink(trimmed);
  if (!parsed) return null;
  return { target: parsed, route: buildNgaRouteFromShare(parsed) };
}

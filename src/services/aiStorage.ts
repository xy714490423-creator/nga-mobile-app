import AsyncStorage from '@react-native-async-storage/async-storage';
import { Buffer } from 'buffer';
import { useEffect, useState } from 'react';

import {
  deleteSecureItemNative,
  getSecureItemNative,
  isSecureStorageAvailable,
  setSecureItemNative,
} from '../../modules/nga-native-tools';
import {
  clampAiFloorLimit,
  createProfileSlotKey,
  DEFAULT_AI_PROFILES,
  getActiveRoute,
  getProviderById,
  getRouteModels,
  isModelVisionCapable,
  makeSlotKey,
  resolveSlotModelValue,
  stripLegacyBuiltInProfiles,
  type AiBillingRoute,
  type AiProtocol,
  type AiProviderDefinition,
  type AiProviderId,
  type AiSavedProfile,
} from '../constants/aiProviders';
import type { AiImageInput, AiRuntimeEndpoint } from './aiAssistant';

const STORAGE_KEY = 'nga_ai_assistant_config_v1';
const SECURE_KEYS_STORAGE_KEY = 'nga_ai_secret_keys_v1';

export interface AiSlotConfig {
  apiKey: string;
  customUrl?: string;
  model: string;
  recentModels: string[];
  fetchedModels: string[];
  lastVerifiedAt?: number;
}

export interface AiAssistantConfig {
  enabled: boolean;
  activeProviderId: AiProviderId;
  activeProfileId: string | null;
  floorLimit: number;
  autoVision: boolean;
  selectedRoutes: Record<string, string>;
  slots: Record<string, AiSlotConfig>;
  profiles: AiSavedProfile[];
}

export interface EffectiveAiRuntime extends AiRuntimeEndpoint {
  provider: AiProviderDefinition;
  route: AiBillingRoute | null;
  slotKey: string;
  slot: AiSlotConfig;
  supportsVision: boolean;
  isConfigured: boolean;
  displayLabel: string;
  shortLabel: string;
}

export function createDefaultAiConfig(): AiAssistantConfig {
  return {
    enabled: true,
    activeProviderId: 'google_ai_studio',
    activeProfileId: null,
    floorLimit: 50,
    autoVision: true,
    selectedRoutes: {
      volcengine: 'plan',
      zhipu: 'coding',
      minimax: 'cn_token_plan',
      qwen: 'payg',
      moonshot: 'payg',
    },
    slots: {},
    profiles: [...DEFAULT_AI_PROFILES],
  };
}

function normalizeSlotEntry(raw: unknown): AiSlotConfig | null {
  if (!raw || typeof raw !== 'object') return null;
  const sv = raw as Record<string, unknown>;
  return {
    apiKey: typeof sv.apiKey === 'string' ? sv.apiKey : '',
    customUrl: typeof sv.customUrl === 'string' ? sv.customUrl : undefined,
    model: typeof sv.model === 'string' ? sv.model : '',
    recentModels: Array.isArray(sv.recentModels)
      ? sv.recentModels.filter((m): m is string => typeof m === 'string' && Boolean(m.trim()))
      : [],
    fetchedModels: Array.isArray(sv.fetchedModels)
      ? sv.fetchedModels.filter((m): m is string => typeof m === 'string' && Boolean(m.trim()))
      : [],
    lastVerifiedAt: typeof sv.lastVerifiedAt === 'number' ? sv.lastVerifiedAt : undefined,
  };
}

interface HydratedConfigResult {
  config: AiAssistantConfig;
  migratedProfileBases: Array<{
    slotId: string;
    baseSlotKey: string;
    providerId: AiProviderId;
  }>;
}

function mergeHydratedConfigWithMeta(raw: unknown): HydratedConfigResult {
  const base = createDefaultAiConfig();
  if (!raw || typeof raw !== 'object') {
    return { config: base, migratedProfileBases: [] };
  }
  const obj = raw as Record<string, unknown>;

  const provider = getProviderById(
    typeof obj.activeProviderId === 'string' ? obj.activeProviderId : base.activeProviderId
  );

  const slots: Record<string, AiSlotConfig> = {};
  if (obj.slots && typeof obj.slots === 'object') {
    for (const [k, v] of Object.entries(obj.slots as Record<string, unknown>)) {
      const normalized = normalizeSlotEntry(v);
      if (normalized) {
        slots[k] = normalized;
      }
    }
  }

  const migratedProfileBases: HydratedConfigResult['migratedProfileBases'] = [];
  const rawProfiles = Array.isArray(obj.profiles)
    ? stripLegacyBuiltInProfiles(obj.profiles as AiSavedProfile[])
    : [];

  const mergedProfiles: AiSavedProfile[] = rawProfiles.map((p, idx) => {
    const profProvider = getProviderById(p.providerId);
    const rawRouteId =
      typeof p.routeId === 'string' && p.routeId.trim() ? p.routeId.trim() : undefined;
    const profRoute = getActiveRoute(profProvider, rawRouteId);
    const effectiveRouteId = profRoute?.id;
    const existingSlotId =
      typeof p.keySlotId === 'string' && p.keySlotId.trim() ? p.keySlotId.trim() : undefined;
    const stableProfileId = p.id.trim() || `legacy_${idx}`;
    const resolvedSlotId =
      existingSlotId || createProfileSlotKey(profProvider.id, effectiveRouteId, stableProfileId);

    if (!existingSlotId) {
      const baseSlotKey = makeSlotKey(profProvider.id, effectiveRouteId);
      migratedProfileBases.push({
        slotId: resolvedSlotId,
        baseSlotKey,
        providerId: profProvider.id,
      });

      if (!slots[resolvedSlotId]) {
        const baseSlot =
          slots[baseSlotKey] || (effectiveRouteId ? slots[profProvider.id] : undefined);
        const profCustomUrl =
          typeof p.customUrl === 'string' && p.customUrl.trim() ? p.customUrl.trim() : undefined;
        const profModel = typeof p.model === 'string' ? p.model : '';
        slots[resolvedSlotId] = {
          apiKey: baseSlot?.apiKey || '',
          customUrl: profCustomUrl ?? baseSlot?.customUrl,
          model: profModel.trim() ? profModel : baseSlot?.model || '',
          recentModels: baseSlot ? [...baseSlot.recentModels] : [],
          fetchedModels: baseSlot ? [...baseSlot.fetchedModels] : [],
          lastVerifiedAt: baseSlot?.lastVerifiedAt,
        };
      }
    }

    return {
      ...p,
      providerId: profProvider.id,
      routeId: effectiveRouteId,
      keySlotId: resolvedSlotId,
    };
  });

  const validProfileIds = new Set(mergedProfiles.map((p) => p.id));

  const nextActiveProfileId =
    typeof obj.activeProfileId === 'string' && validProfileIds.has(obj.activeProfileId)
      ? obj.activeProfileId
      : null;

  return {
    config: {
      enabled: typeof obj.enabled === 'boolean' ? obj.enabled : base.enabled,
      activeProviderId: provider.id,
      activeProfileId: nextActiveProfileId,
      floorLimit:
        typeof obj.floorLimit === 'number'
          ? clampAiFloorLimit(obj.floorLimit)
          : base.floorLimit,
      autoVision: typeof obj.autoVision === 'boolean' ? obj.autoVision : base.autoVision,
      selectedRoutes: {
        ...base.selectedRoutes,
        ...(obj.selectedRoutes && typeof obj.selectedRoutes === 'object'
          ? (obj.selectedRoutes as Record<string, string>)
          : {}),
      },
      slots,
      profiles: mergedProfiles,
    },
    migratedProfileBases,
  };
}

export function mergeHydratedConfig(raw: unknown): AiAssistantConfig {
  return mergeHydratedConfigWithMeta(raw).config;
}

function canUseSecureKeyStore(): boolean {
  try {
    const availability: unknown = isSecureStorageAvailable;
    if (typeof availability === 'function') {
      return Boolean((availability as () => unknown)());
    }
    return Boolean(availability);
  } catch {
    return false;
  }
}

function stripApiKeysForAsyncStorage(config: AiAssistantConfig): AiAssistantConfig {
  const strippedSlots: Record<string, AiSlotConfig> = {};
  for (const [slotKey, slot] of Object.entries(config.slots)) {
    strippedSlots[slotKey] = {
      ...slot,
      apiKey: '',
    };
  }
  return {
    ...config,
    slots: strippedSlots,
  };
}

function extractSecretKeyMap(slots: Record<string, AiSlotConfig>): Record<string, string> {
  const keyMap: Record<string, string> = {};
  for (const [slotKey, slot] of Object.entries(slots)) {
    if (typeof slot.apiKey === 'string' && slot.apiKey.length > 0) {
      keyMap[slotKey] = slot.apiKey;
    }
  }
  return keyMap;
}

async function readSecretKeyMapFromKeyStore(): Promise<Record<string, string>> {
  const raw = await getSecureItemNative(SECURE_KEYS_STORAGE_KEY);
  if (!raw) return {};
  try {
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return {};
    const out: Record<string, string> = {};
    for (const [k, v] of Object.entries(parsed as Record<string, unknown>)) {
      if (typeof v === 'string' && v.length > 0) {
        out[k] = v;
      }
    }
    return out;
  } catch {
    return {};
  }
}

async function writeSecretKeyMapToKeyStore(slots: Record<string, AiSlotConfig>): Promise<boolean> {
  const keyMap = extractSecretKeyMap(slots);
  if (Object.keys(keyMap).length === 0) {
    const deleted = await deleteSecureItemNative(SECURE_KEYS_STORAGE_KEY).catch(() => false);
    if (deleted) return true;
    // Fallback if delete failed: overwrite KeyStore vault with an empty map so stale keys cannot resurrect
    return setSecureItemNative(SECURE_KEYS_STORAGE_KEY, '{}').catch(() => false);
  }
  return setSecureItemNative(SECURE_KEYS_STORAGE_KEY, JSON.stringify(keyMap)).catch(() => false);
}

function findMatchingActiveProfile(
  config: AiAssistantConfig,
  providerId: AiProviderId,
  routeId?: string | null
): AiSavedProfile | null {
  if (!config.activeProfileId) return null;
  const prof = config.profiles.find((p) => p.id === config.activeProfileId);
  if (!prof || prof.providerId !== providerId) return null;
  const provider = getProviderById(providerId);
  if (provider.routes && provider.routes.length > 0) {
    const expectedRoute = getActiveRoute(provider, routeId ?? undefined)?.id;
    const profRoute = getActiveRoute(provider, prof.routeId)?.id;
    if (profRoute !== expectedRoute) return null;
  }
  return prof;
}

function applyProfileSlotIsolation(
  prev: AiAssistantConfig,
  next: AiAssistantConfig
): AiAssistantConfig {
  const prevIds = new Set(prev.profiles.map((p) => p.id));
  const nextIds = new Set(next.profiles.map((p) => p.id));
  let slotsChanged = false;
  let profilesChanged = false;
  const nextSlots: Record<string, AiSlotConfig> = { ...next.slots };
  const prevActiveRuntime = resolveEffectiveAiRuntime(prev);

  const nextProfiles = next.profiles.map((prof) => {
    const hasExistingSlotId = typeof prof.keySlotId === 'string' && Boolean(prof.keySlotId.trim());
    if (prevIds.has(prof.id) && hasExistingSlotId) {
      return prof;
    }

    const profProvider = getProviderById(prof.providerId);
    const profRoute = getActiveRoute(
      profProvider,
      typeof prof.routeId === 'string' && prof.routeId.trim() ? prof.routeId.trim() : undefined
    );
    const effectiveRouteId = profRoute?.id;

    // Newly added or legacy un-isolated profile: ensure it has its own deterministic keySlotId
    // so multiple profiles of the same provider (e.g. openai_custom) never share/overwrite keys.
    const slotId = hasExistingSlotId
      ? prof.keySlotId!.trim()
      : createProfileSlotKey(profProvider.id, effectiveRouteId, prof.id);

    if (slotId !== prof.keySlotId || effectiveRouteId !== prof.routeId) {
      profilesChanged = true;
    }

    if (!nextSlots[slotId]) {
      const baseSlotKey = makeSlotKey(profProvider.id, effectiveRouteId);
      const sourceSlot =
        (prevActiveRuntime.provider.id === profProvider.id &&
        (prevActiveRuntime.route?.id || undefined) === (effectiveRouteId || undefined)
          ? nextSlots[prevActiveRuntime.slotKey] || prev.slots[prevActiveRuntime.slotKey]
          : undefined) ||
        nextSlots[baseSlotKey] ||
        prev.slots[baseSlotKey] ||
        (effectiveRouteId ? nextSlots[profProvider.id] || prev.slots[profProvider.id] : undefined);

      nextSlots[slotId] = {
        apiKey: sourceSlot?.apiKey || '',
        customUrl: prof.customUrl ?? sourceSlot?.customUrl,
        model: prof.model || sourceSlot?.model || '',
        recentModels: sourceSlot ? [...sourceSlot.recentModels] : [],
        fetchedModels: sourceSlot ? [...sourceSlot.fetchedModels] : [],
        lastVerifiedAt: sourceSlot?.lastVerifiedAt,
      };
      slotsChanged = true;
    }

    return slotId !== prof.keySlotId || effectiveRouteId !== prof.routeId
      ? { ...prof, routeId: effectiveRouteId, keySlotId: slotId }
      : prof;
  });

  // Clean up orphaned profile-scoped slots when their profile is deleted
  for (const oldProf of prev.profiles) {
    if (!nextIds.has(oldProf.id) && oldProf.keySlotId && oldProf.keySlotId.includes('::profile::')) {
      const stillReferenced = nextProfiles.some((p) => p.keySlotId === oldProf.keySlotId);
      if (!stillReferenced && oldProf.keySlotId in nextSlots) {
        delete nextSlots[oldProf.keySlotId];
        slotsChanged = true;
      }
    }
  }

  if (!profilesChanged && !slotsChanged) return next;
  return {
    ...next,
    profiles: profilesChanged ? nextProfiles : next.profiles,
    slots: slotsChanged ? nextSlots : next.slots,
  };
}

let currentConfig: AiAssistantConfig = createDefaultAiConfig();
let hydrated = false;
let hydratePromise: Promise<AiAssistantConfig> | null = null;
let updateChain: Promise<AiAssistantConfig> = Promise.resolve(currentConfig);
let pendingAsyncUpdates = 0;
let persistChain: Promise<void> = Promise.resolve();
let latestSnapshotToPersist: AiAssistantConfig | null = null;
let persistQueued = false;

const listeners = new Set<(cfg: AiAssistantConfig) => void>();

function notifyListeners() {
  for (const fn of Array.from(listeners)) {
    try {
      fn(currentConfig);
    } catch {
      // ignore subscriber errors
    }
  }
}

async function writeConfigSnapshotToStorage(snapshot: AiAssistantConfig): Promise<void> {
  if (canUseSecureKeyStore()) {
    const secretOk = await writeSecretKeyMapToKeyStore(snapshot.slots);
    if (!secretOk) {
      // KeyStore write/delete failed: never wipe any legacy plaintext keys in AsyncStorage
      // and never fall back to writing plaintext secrets into AsyncStorage
      return;
    }
    const stripped = stripApiKeysForAsyncStorage(snapshot);
    await AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(stripped));
    return;
  }
  // Non-native / web / unit-test graceful fallback
  await AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(snapshot));
}

function enqueuePersist(snapshot: AiAssistantConfig): Promise<void> {
  latestSnapshotToPersist = snapshot;
  if (persistQueued) {
    return persistChain;
  }
  persistQueued = true;

  const flush = async () => {
    while (latestSnapshotToPersist) {
      const target = latestSnapshotToPersist;
      latestSnapshotToPersist = null;
      try {
        await writeConfigSnapshotToStorage(target);
      } catch {
        // Ignore transient write errors while keeping memory state consistent
      }
    }
    persistQueued = false;
  };

  persistChain = persistChain.then(flush, flush);
  return persistChain;
}

export async function hydrateAiConfig(): Promise<AiAssistantConfig> {
  if (hydrated) return currentConfig;
  if (hydratePromise) return hydratePromise;

  hydratePromise = (async () => {
    try {
      const raw = await AsyncStorage.getItem(STORAGE_KEY);
      let parsedConfig: AiAssistantConfig;
      let migratedProfileBases: HydratedConfigResult['migratedProfileBases'] = [];
      if (raw) {
        try {
          const hydratedResult = mergeHydratedConfigWithMeta(JSON.parse(raw));
          parsedConfig = hydratedResult.config;
          migratedProfileBases = hydratedResult.migratedProfileBases;
        } catch {
          // Corrupted JSON cannot be recovered; treat as default without wiping until next write
          parsedConfig = createDefaultAiConfig();
        }
      } else {
        parsedConfig = createDefaultAiConfig();
      }

      if (canUseSecureKeyStore()) {
        const secureKeys = await readSecretKeyMapFromKeyStore();
        let hasLegacyPlaintextKeys = false;
        let needsKeyStoreMigration = false;
        const mergedSlots: Record<string, AiSlotConfig> = { ...parsedConfig.slots };

        // Detect legacy plaintext apiKeys in AsyncStorage
        for (const [slotKey, slot] of Object.entries(mergedSlots)) {
          if (slot.apiKey && slot.apiKey.length > 0) {
            hasLegacyPlaintextKeys = true;
            if (!secureKeys[slotKey]) {
              needsKeyStoreMigration = true;
            }
          }
        }

        // Overlay encrypted keys from AndroidKeyStore (Keystore takes precedence)
        for (const [slotKey, secretKey] of Object.entries(secureKeys)) {
          const existing = mergedSlots[slotKey];
          if (existing) {
            mergedSlots[slotKey] = { ...existing, apiKey: secretKey };
          } else {
            mergedSlots[slotKey] = {
              apiKey: secretKey,
              model: '',
              recentModels: [],
              fetchedModels: [],
            };
          }
        }

        // Complete legacy profile slot isolation after KeyStore overlay so migrated profiles
        // inherit encrypted base-slot keys seamlessly into their new isolated slots
        for (const { slotId, baseSlotKey, providerId } of migratedProfileBases) {
          if (secureKeys[slotId]) continue;
          const currentTarget = mergedSlots[slotId];
          if (currentTarget?.apiKey) continue;
          const inheritedKey =
            mergedSlots[baseSlotKey]?.apiKey || mergedSlots[providerId]?.apiKey || '';
          if (inheritedKey) {
            mergedSlots[slotId] = {
              ...(currentTarget || {
                apiKey: '',
                model: '',
                recentModels: [],
                fetchedModels: [],
              }),
              apiKey: inheritedKey,
            };
            needsKeyStoreMigration = true;
          }
        }

        parsedConfig = {
          ...parsedConfig,
          slots: mergedSlots,
        };

        // One-time seamless migration: move plaintext / newly isolated keys into Keystore, then scrub AsyncStorage
        if (hasLegacyPlaintextKeys || needsKeyStoreMigration) {
          try {
            const saved = await writeSecretKeyMapToKeyStore(parsedConfig.slots);
            if (saved) {
              const stripped = stripApiKeysForAsyncStorage(parsedConfig);
              await AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(stripped));
            }
          } catch {
            // Keep plaintext intact in AsyncStorage if migration write failed so user keys are not lost
          }
        }
      }

      currentConfig = parsedConfig;
      hydrated = true;
      notifyListeners();
      return currentConfig;
    } catch {
      // Storage I/O failed: DO NOT mark hydrated = true and DO NOT overwrite disk with defaults.
      // Clear hydratePromise so a subsequent call can retry reading real persisted data.
      hydratePromise = null;
      return currentConfig;
    }
  })();

  return hydratePromise;
}

export function getAiConfigSnapshot(): AiAssistantConfig {
  return currentConfig;
}

export async function updateAiConfig(
  updater: (prev: AiAssistantConfig) => AiAssistantConfig
): Promise<AiAssistantConfig> {
  // Fast path when already hydrated and no pre-hydration async updates are queued:
  // update memory immediately (keeps controlled TextInput responsive) and serialize disk writes.
  if (hydrated && pendingAsyncUpdates === 0) {
    const next = applyProfileSlotIsolation(currentConfig, updater(currentConfig));
    currentConfig = next;
    notifyListeners();
    await enqueuePersist(next);
    return next;
  }

  // Serialized path: wait for hydration before merging onto the latest state
  pendingAsyncUpdates += 1;
  const task = updateChain
    .catch(() => currentConfig)
    .then(async () => {
      if (!hydrated) {
        await hydrateAiConfig();
      }
      const next = applyProfileSlotIsolation(currentConfig, updater(currentConfig));
      currentConfig = next;
      notifyListeners();
      // Only persist if hydration succeeded — never overwrite disk with empty default after read failure
      if (hydrated) {
        await enqueuePersist(next);
      }
      return next;
    })
    .finally(() => {
      pendingAsyncUpdates = Math.max(0, pendingAsyncUpdates - 1);
    });

  updateChain = task;
  return task;
}

export function useAiConfig(): {
  config: AiAssistantConfig;
  runtime: EffectiveAiRuntime;
  ready: boolean;
  updateConfig: (updater: (prev: AiAssistantConfig) => AiAssistantConfig) => Promise<AiAssistantConfig>;
} {
  const [state, setState] = useState<AiAssistantConfig>(currentConfig);
  const [ready, setReady] = useState<boolean>(hydrated);

  useEffect(() => {
    let mounted = true;
    const onChange = (next: AiAssistantConfig) => {
      if (mounted) setState(next);
    };
    listeners.add(onChange);
    if (!hydrated) {
      hydrateAiConfig()
        .then((cfg) => {
          if (!mounted) return;
          setState(cfg);
          setReady(true);
        })
        .catch(() => {
          if (mounted) setReady(true);
        });
    } else {
      setState(currentConfig);
      setReady(true);
    }
    return () => {
      mounted = false;
      listeners.delete(onChange);
    };
  }, []);

  const runtime = resolveEffectiveAiRuntime(state);
  return { config: state, runtime, ready, updateConfig: updateAiConfig };
}

export function getSlotForConfig(
  config: AiAssistantConfig,
  providerId: AiProviderId,
  routeId?: string | null,
  explicitSlotKey?: string | null
): AiSlotConfig {
  const provider = getProviderById(providerId);
  const route = getActiveRoute(provider, routeId ?? config.selectedRoutes[provider.id]);
  const defaultModel = getRouteModels(provider, route)[0] || provider.models[0] || '';
  const baseKey = makeSlotKey(provider.id, route?.id);

  const trimmedExplicit = explicitSlotKey?.trim() || '';
  const activeProfile = findMatchingActiveProfile(config, provider.id, route?.id);
  const matchingProfile = trimmedExplicit
    ? config.profiles.find((p) => p.keySlotId?.trim() === trimmedExplicit) ||
      (activeProfile && activeProfile.keySlotId?.trim() === trimmedExplicit ? activeProfile : null)
    : activeProfile;

  const resolvedKey =
    trimmedExplicit ||
    (activeProfile?.keySlotId && activeProfile.keySlotId.trim()) ||
    baseKey;

  const existing = config.slots[resolvedKey];
  if (existing) {
    return {
      ...existing,
      model: resolveSlotModelValue(existing.model, defaultModel),
    };
  }

  // Safely fall back to base provider/route slot when isolated profile slot is not materialized yet
  if (resolvedKey !== baseKey) {
    const baseSlot =
      config.slots[baseKey] || (route?.id ? config.slots[provider.id] : undefined);
    if (baseSlot) {
      const profileModel =
        matchingProfile && typeof matchingProfile.model === 'string' && matchingProfile.model.trim()
          ? matchingProfile.model
          : undefined;
      return {
        ...baseSlot,
        customUrl: matchingProfile?.customUrl ?? baseSlot.customUrl,
        model: resolveSlotModelValue(profileModel ?? baseSlot.model, defaultModel),
        recentModels: [...baseSlot.recentModels],
        fetchedModels: [...baseSlot.fetchedModels],
      };
    }
  }

  return {
    apiKey: '',
    customUrl: matchingProfile?.customUrl,
    model: matchingProfile
      ? resolveSlotModelValue(matchingProfile.model, defaultModel)
      : defaultModel,
    recentModels: [],
    fetchedModels: [],
  };
}

export function resolveEffectiveAiRuntime(config: AiAssistantConfig): EffectiveAiRuntime {
  const provider = getProviderById(config.activeProviderId);
  const route = getActiveRoute(provider, config.selectedRoutes[provider.id]);
  const activeProfile = findMatchingActiveProfile(config, provider.id, route?.id);
  const baseKey = makeSlotKey(provider.id, route?.id);
  const slotKey =
    (activeProfile?.keySlotId && activeProfile.keySlotId.trim()) || baseKey;
  const slot = getSlotForConfig(config, provider.id, route?.id, slotKey);

  const protocol: AiProtocol = route ? route.protocol : provider.protocol;
  const defaultUrl = route ? route.baseUrl : provider.defaultBaseUrl;
  const hasExplicitSlotUrl = slot.customUrl !== undefined;
  const baseUrl = hasExplicitSlotUrl
    ? slot.customUrl!.trim() || defaultUrl
    : (activeProfile?.customUrl && activeProfile.customUrl.trim()) || defaultUrl;
  const apiKey = slot.apiKey.trim();
  const model = slot.model.trim();
  const isConfigured = Boolean(baseUrl && model && (apiKey || provider.keyOptional));
  const routeSuffix = route ? `(${route.shortTag})` : '';
  const shortLabel = `${provider.shortName}${routeSuffix} · ${model || '未填写模型'}`;
  const displayLabel = `${provider.name}${route ? ` · ${route.shortTag}` : ''}`;

  return {
    provider,
    route,
    slotKey,
    slot,
    protocol,
    baseUrl,
    apiKey,
    model,
    keyOptional: provider.keyOptional,
    supportsVision: isModelVisionCapable(provider.id, model),
    isConfigured,
    displayLabel,
    shortLabel,
  };
}

/**
 * Pure state helper for switching to a saved profile without ever mutating
 * the shared provider base slot or leaking keys across profiles.
 */
export function applyProfileToConfig(
  config: AiAssistantConfig,
  profileId: string
): AiAssistantConfig {
  const profile = config.profiles.find((p) => p.id === profileId);
  if (!profile) return config;

  const provider = getProviderById(profile.providerId);
  const route = getActiveRoute(
    provider,
    typeof profile.routeId === 'string' && profile.routeId.trim()
      ? profile.routeId.trim()
      : undefined
  );
  const effectiveRouteId = route?.id;
  const baseSlotKey = makeSlotKey(provider.id, effectiveRouteId);

  const existingSlotId =
    typeof profile.keySlotId === 'string' && profile.keySlotId.trim()
      ? profile.keySlotId.trim()
      : undefined;
  const slotKey =
    existingSlotId || createProfileSlotKey(provider.id, effectiveRouteId, profile.id);

  const nextProfiles =
    slotKey !== profile.keySlotId || effectiveRouteId !== profile.routeId
      ? config.profiles.map((p) =>
          p.id === profile.id ? { ...p, routeId: effectiveRouteId, keySlotId: slotKey } : p
        )
      : config.profiles;

  const nextSelectedRoutes =
    effectiveRouteId && config.selectedRoutes[provider.id] !== effectiveRouteId
      ? { ...config.selectedRoutes, [provider.id]: effectiveRouteId }
      : config.selectedRoutes;

  let nextSlots = config.slots;
  const existingTarget = config.slots[slotKey];
  const defaultModel = getRouteModels(provider, route)[0] || provider.models[0] || '';
  if (!existingTarget) {
    const baseSlot =
      config.slots[baseSlotKey] || (effectiveRouteId ? config.slots[provider.id] : undefined);
    nextSlots = {
      ...config.slots,
      [slotKey]: {
        apiKey: baseSlot?.apiKey || '',
        customUrl:
          profile.customUrl !== undefined ? profile.customUrl : baseSlot?.customUrl,
        model:
          typeof profile.model === 'string' && profile.model.trim()
            ? profile.model
            : resolveSlotModelValue(baseSlot?.model, defaultModel),
        recentModels: baseSlot ? [...baseSlot.recentModels] : [],
        fetchedModels: baseSlot ? [...baseSlot.fetchedModels] : [],
        lastVerifiedAt: baseSlot?.lastVerifiedAt,
      },
    };
  }

  return {
    ...config,
    activeProviderId: provider.id,
    activeProfileId: profile.id,
    selectedRoutes: nextSelectedRoutes,
    profiles: nextProfiles,
    slots: nextSlots,
  };
}

/**
 * Pure state helper for updating the currently active slot (isolated profile slot
 * when a profile is active, or provider+route base slot otherwise) directly from
 * the latest config snapshot without stale closure bugs.
 */
export function updateActiveSlotInConfig(
  config: AiAssistantConfig,
  patch: Partial<AiSlotConfig>
): AiAssistantConfig {
  const runtime = resolveEffectiveAiRuntime(config);
  const nextSlot: AiSlotConfig = {
    ...runtime.slot,
    ...patch,
  };

  let nextProfiles = config.profiles;
  if (config.activeProfileId && ('model' in patch || 'customUrl' in patch)) {
    const activeProfile = findMatchingActiveProfile(
      config,
      runtime.provider.id,
      runtime.route?.id
    );
    if (activeProfile) {
      nextProfiles = config.profiles.map((p) => {
        if (p.id !== activeProfile.id) return p;
        return {
          ...p,
          ...('model' in patch && typeof patch.model === 'string' ? { model: patch.model } : {}),
          ...('customUrl' in patch
            ? {
                customUrl:
                  typeof patch.customUrl === 'string' && patch.customUrl.trim()
                    ? patch.customUrl.trim()
                    : undefined,
              }
            : {}),
        };
      });
    }
  }

  return {
    ...config,
    profiles: nextProfiles,
    slots: {
      ...config.slots,
      [runtime.slotKey]: nextSlot,
    },
  };
}

export async function recordVerifiedModel(
  slotKey: string,
  model: string,
  _providerId: AiProviderId
): Promise<void> {
  const cleanModel = model.trim();
  if (!cleanModel) return;
  await updateAiConfig((prev) => {
    const existing = prev.slots[slotKey] || {
      apiKey: '',
      model: cleanModel,
      recentModels: [],
      fetchedModels: [],
    };
    const nextRecent = [
      cleanModel,
      ...existing.recentModels.filter((m) => m !== cleanModel),
    ].slice(0, 12);
    return {
      ...prev,
      slots: {
        ...prev.slots,
        [slotKey]: {
          ...existing,
          model: existing.model.trim() || cleanModel,
          recentModels: nextRecent,
          lastVerifiedAt: Date.now(),
        },
      },
    };
  });
}

const ALLOWED_IMAGE_MIMES = new Set([
  'image/jpeg',
  'image/png',
  'image/gif',
  'image/webp',
]);

function normalizeImageMime(rawHeader: string): string {
  const base = rawHeader.split(';')[0].trim().toLowerCase();
  if (base === 'image/jpg') return 'image/jpeg';
  return base;
}

function isBlockedIpv4Octets(a: number, b: number, c: number): boolean {
  if (a === 0) return true; // 0.0.0.0/8
  if (a === 10) return true; // 10.0.0.0/8 RFC1918 private
  if (a === 127) return true; // 127.0.0.0/8 loopback
  if (a === 169 && b === 254) return true; // 169.254.0.0/16 link-local / cloud metadata
  if (a === 172 && b >= 16 && b <= 31) return true; // 172.16.0.0/12 RFC1918 private
  if (a === 192 && b === 168) return true; // 192.168.0.0/16 RFC1918 private
  if (a === 100 && b >= 64 && b <= 127) return true; // 100.64.0.0/10 CGNAT / Alibaba metadata
  if (a === 192 && b === 0 && (c === 0 || c === 2)) return true; // IETF / TEST-NET-1
  // Note: intentionally allow 198.18.0.0/15 so Clash/Mihomo TUN Fake-IP users are not false-positived
  if (a >= 224) return true; // multicast / reserved / broadcast
  return false;
}

function isBlockedIpv4(host: string): boolean {
  // Reject integer / hex single-label IP forms (e.g. 2130706433, 0x7f000001)
  if (/^(?:\d+|0x[0-9a-f]+)$/i.test(host)) return true;

  // Reject octal / hex / shortened dotted IP forms (e.g. 0177.0.0.1, 0x7f.0.0.1, 127.1)
  if (/^(?:0x[0-9a-f]+|0[0-7]+|\d+)(?:\.(?:0x[0-9a-f]+|0[0-7]+|\d+)){1,3}$/i.test(host)) {
    const m = host.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
    if (!m) return true;
    const parts = [Number(m[1]), Number(m[2]), Number(m[3]), Number(m[4])];
    if (parts.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) return true;
    // Block leading zeros (octal ambiguity)
    if (m.slice(1).some((seg) => seg.length > 1 && seg.startsWith('0'))) return true;

    const [a, b, c] = parts;
    return isBlockedIpv4Octets(a, b, c);
  }

  return false;
}

function parseIpv6ToHextets(rawHost: string): number[] | null {
  let addr = rawHost.toLowerCase();
  const lastColon = addr.lastIndexOf(':');
  if (lastColon >= 0 && addr.slice(lastColon + 1).includes('.')) {
    const ipv4Part = addr.slice(lastColon + 1);
    const m = ipv4Part.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
    if (!m) return null;
    const octets = m.slice(1).map(Number);
    if (octets.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) return null;
    if (m.slice(1).some((seg) => seg.length > 1 && seg.startsWith('0'))) return null;
    const hi = ((octets[0] << 8) | octets[1]).toString(16);
    const lo = ((octets[2] << 8) | octets[3]).toString(16);
    addr = `${addr.slice(0, lastColon + 1)}${hi}:${lo}`;
  }

  const parts = addr.split('::');
  if (parts.length > 2) return null;

  const parseGroups = (segment: string): number[] | null => {
    if (!segment) return [];
    const groups = segment.split(':');
    const out: number[] = [];
    for (const g of groups) {
      if (!/^[0-9a-f]{1,4}$/.test(g)) return null;
      out.push(parseInt(g, 16));
    }
    return out;
  };

  if (parts.length === 2) {
    const left = parseGroups(parts[0]);
    const right = parseGroups(parts[1]);
    if (!left || !right) return null;
    const missing = 8 - (left.length + right.length);
    if (missing < 1) return null;
    return [...left, ...new Array<number>(missing).fill(0), ...right];
  }

  const full = parseGroups(addr);
  if (!full || full.length !== 8) return null;
  return full;
}

function isBlockedIpv6(host: string): boolean {
  if (!host.includes(':')) return false;
  const h = parseIpv6ToHextets(host);
  // Malformed IPv6 literal fails closed
  if (!h) return true;

  const zeroPrefix = (count: number) => {
    for (let i = 0; i < count; i++) {
      if (h[i] !== 0) return false;
    }
    return true;
  };

  // Unspecified (::), loopback (::1), and ALL deprecated IPv4-compatible IPv6 (::/96 e.g. ::7f00:1, ::a9fe:a9fe, ::c0a8:101)
  if (zeroPrefix(6)) return true;
  // IPv4-mapped IPv6 (::ffff:0:0/96)
  if (zeroPrefix(5) && h[5] === 0xffff) return true;
  // IPv4-translated IPv6 (::ffff:0:0:0/96)
  if (zeroPrefix(4) && h[4] === 0xffff && h[5] === 0) return true;
  // Discard prefix (100::/64)
  if (h[0] === 0x0100 && h[1] === 0 && h[2] === 0 && h[3] === 0) return true;
  // NAT64 (64:ff9b::/96 and 64:ff9b:1::/48)
  if (h[0] === 0x0064 && h[1] === 0xff9b) return true;
  // Unique Local Addresses fc00::/7
  if ((h[0] & 0xfe00) === 0xfc00) return true;
  // Link-Local fe80::/10
  if ((h[0] & 0xffc0) === 0xfe80) return true;
  // Deprecated Site-Local fec0::/10
  if ((h[0] & 0xffc0) === 0xfec0) return true;
  // Multicast ff00::/8
  if ((h[0] & 0xff00) === 0xff00) return true;
  // Documentation 2001:db8::/32
  if (h[0] === 0x2001 && h[1] === 0x0db8) return true;
  // 6to4 (2002::/16) wrapping blocked IPv4 targets
  if (h[0] === 0x2002) {
    const a = (h[1] >> 8) & 0xff;
    const b = h[1] & 0xff;
    const c = (h[2] >> 8) & 0xff;
    if (isBlockedIpv4Octets(a, b, c)) return true;
  }

  return false;
}

/**
 * Strict SSRF guard for untrusted post image URLs fetched before sending to AI models.
 */
export function isSafeRemoteImageUrl(rawUrl: string): boolean {
  const trimmed = rawUrl.trim();
  if (!trimmed) return false;
  // Reject raw userinfo markers in authority even when empty (e.g. https://:@host/)
  if (/^https?:\/\/[^/?#]*@/i.test(trimmed)) return false;

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return false;
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return false;
  if (parsed.username || parsed.password) return false;

  let host = parsed.hostname.trim().toLowerCase().replace(/\.+$/, '');
  if (!host) return false;
  if (host.startsWith('[') && host.endsWith(']')) {
    host = host.slice(1, -1);
  }
  const zoneIdx = host.indexOf('%');
  if (zoneIdx >= 0) {
    host = host.slice(0, zoneIdx);
  }
  if (!host) return false;

  // Block single-label intranet hostnames (no '.' and no ':', e.g. http://router/a.png)
  if (!host.includes('.') && !host.includes(':')) {
    return false;
  }

  if (
    host === 'localhost' ||
    host === 'ip6-localhost' ||
    host === 'ip6-loopback' ||
    host.endsWith('.localhost') ||
    host.endsWith('.local') ||
    host.endsWith('.internal')
  ) {
    return false;
  }

  if (isBlockedIpv6(host)) return false;
  if (isBlockedIpv4(host)) return false;

  return true;
}

function detectImageMimeFromBytes(bytes: Uint8Array): string | null {
  if (bytes.length < 3) return null;
  // JPEG: FF D8 FF
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return 'image/jpeg';
  }
  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    bytes.length >= 8 &&
    bytes[0] === 0x89 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x4e &&
    bytes[3] === 0x47 &&
    bytes[4] === 0x0d &&
    bytes[5] === 0x0a &&
    bytes[6] === 0x1a &&
    bytes[7] === 0x0a
  ) {
    return 'image/png';
  }
  // GIF: GIF87a / GIF89a
  if (
    bytes.length >= 6 &&
    bytes[0] === 0x47 &&
    bytes[1] === 0x49 &&
    bytes[2] === 0x46 &&
    bytes[3] === 0x38 &&
    (bytes[4] === 0x37 || bytes[4] === 0x39) &&
    bytes[5] === 0x61
  ) {
    return 'image/gif';
  }
  // WebP: RIFF....WEBP
  if (
    bytes.length >= 12 &&
    bytes[0] === 0x52 &&
    bytes[1] === 0x49 &&
    bytes[2] === 0x46 &&
    bytes[3] === 0x46 &&
    bytes[8] === 0x57 &&
    bytes[9] === 0x45 &&
    bytes[10] === 0x42 &&
    bytes[11] === 0x50
  ) {
    return 'image/webp';
  }
  return null;
}

function isCommunityRefererHost(url: string, referer?: string): boolean {
  if (!referer) return false;
  let host = '';
  try {
    host = new URL(url).hostname.toLowerCase();
  } catch {
    return false;
  }
  if (referer.includes('nga.cn')) {
    return (
      host === 'img.nga.cn' ||
      host.endsWith('.nga.cn') ||
      host.endsWith('.ngabbs.com') ||
      host.endsWith('.178.com')
    );
  }
  if (referer.includes('baidu.com')) {
    return (
      host.endsWith('.baidu.com') ||
      host.endsWith('.bdimg.com') ||
      host.endsWith('.bcebos.com')
    );
  }
  return false;
}

async function cancelResponseBody(resp: Response): Promise<void> {
  try {
    await resp.body?.cancel?.();
  } catch {
    // ignore cancel errors
  }
}

const MAX_IMAGE_REDIRECTS = 3;
const REDIRECT_STATUSES = new Set([301, 302, 303, 307, 308]);

type ReadBytesResult =
  | { bytes: Uint8Array; reason: null }
  | { bytes: null; reason: 'aborted' | 'oversized' | 'missing_length' | 'empty' };

function parseDeclaredContentLength(resp: Response): number | null {
  const raw = resp.headers?.get?.('content-length');
  if (raw === null || raw === undefined) return null;
  const trimmed = raw.trim();
  if (!/^\d+$/.test(trimmed)) return NaN;
  return Number(trimmed);
}

async function readResponseBytesWithinLimit(
  resp: Response,
  maxBytes: number,
  signal: AbortSignal
): Promise<ReadBytesResult> {
  if (signal.aborted) {
    await cancelResponseBody(resp);
    return { bytes: null, reason: 'aborted' };
  }

  // Prefer streaming reader when available so oversized chunked bodies abort before OOM
  const body = resp.body as { getReader?: () => ReadableStreamDefaultReader<Uint8Array> } | null;
  if (body && typeof body.getReader === 'function') {
    const reader = body.getReader();
    const chunks: Uint8Array[] = [];
    let total = 0;

    const onAbort = () => {
      reader.cancel().catch(() => undefined);
    };
    signal.addEventListener('abort', onAbort, { once: true });

    try {
      while (true) {
        if (signal.aborted) {
          await reader.cancel().catch(() => undefined);
          return { bytes: null, reason: 'aborted' };
        }
        const { done, value } = await reader.read();
        if (done) break;
        if (!value || value.byteLength === 0) continue;
        total += value.byteLength;
        if (total > maxBytes) {
          await reader.cancel().catch(() => undefined);
          return { bytes: null, reason: 'oversized' };
        }
        chunks.push(value);
      }
      if (total === 0) return { bytes: null, reason: 'empty' };
      const merged = new Uint8Array(total);
      let offset = 0;
      for (const chunk of chunks) {
        merged.set(chunk, offset);
        offset += chunk.byteLength;
      }
      return { bytes: merged, reason: null };
    } finally {
      signal.removeEventListener('abort', onAbort);
    }
  }

  // Fallback for React Native fetch implementations without ReadableStream body:
  // STRICTLY require a valid Content-Length within maxBytes BEFORE buffering via arrayBuffer()
  const declaredLength = parseDeclaredContentLength(resp);
  if (declaredLength === null || !Number.isFinite(declaredLength)) {
    await cancelResponseBody(resp);
    return { bytes: null, reason: 'missing_length' };
  }
  if (declaredLength <= 0 || declaredLength > maxBytes) {
    await cancelResponseBody(resp);
    return { bytes: null, reason: declaredLength <= 0 ? 'empty' : 'oversized' };
  }

  let onAbort: (() => void) | null = null;
  const abortPromise = new Promise<never>((_, reject) => {
    onAbort = () => {
      cancelResponseBody(resp).catch(() => undefined);
      reject(new Error('Aborted'));
    };
    signal.addEventListener('abort', onAbort, { once: true });
  });

  try {
    const buf = await Promise.race([resp.arrayBuffer(), abortPromise]);
    if (buf.byteLength === 0) return { bytes: null, reason: 'empty' };
    if (buf.byteLength > maxBytes) return { bytes: null, reason: 'oversized' };
    return { bytes: new Uint8Array(buf), reason: null };
  } finally {
    if (onAbort) {
      signal.removeEventListener('abort', onAbort);
    }
  }
}

async function fetchSingleImageAsBase64(
  rawUrl: string,
  opts: { referer?: string; maxBytes: number; timeoutMs: number; signal?: AbortSignal }
): Promise<{ input: AiImageInput; byteLength: number } | null> {
  if (opts.signal?.aborted) return null;
  const url = rawUrl.trim();
  if (!isSafeRemoteImageUrl(url)) return null;

  const isOwnedHost = isCommunityRefererHost(url, opts.referer);
  const attempts: Array<{ uri: string; referer?: string; isMediumVariant: boolean }> = [];

  if (isOwnedHost && opts.referer) {
    // Prefer lightweight NGA .medium.jpg when available so 12 images stay fast & compact
    const isNgaAttachment =
      /img\d*\.nga\.cn\/attachments\//i.test(url) &&
      !/\.(medium|thumb|thumb_s|thumb_ss)\.jpg$/i.test(url) &&
      /\.(jpe?g|png|webp)$/i.test(url);
    if (isNgaAttachment) {
      attempts.push({ uri: `${url}.medium.jpg`, referer: opts.referer, isMediumVariant: true });
    }
    attempts.push({ uri: url, referer: opts.referer, isMediumVariant: false });
    attempts.push({ uri: url, isMediumVariant: false });
  } else {
    // External hosts: NEVER retry with NGA Referer (prevents leaking Referer and duplicate large downloads)
    attempts.push({ uri: url, isMediumVariant: false });
  }

  for (const attempt of attempts) {
    if (opts.signal?.aborted) return null;
    if (!isSafeRemoteImageUrl(attempt.uri)) return null;

    const controller = new AbortController();
    const onExternalAbort = () => controller.abort();
    opts.signal?.addEventListener('abort', onExternalAbort, { once: true });
    const timer = setTimeout(() => controller.abort(), opts.timeoutMs);

    try {
      let currentUri = attempt.uri;
      let currentReferer = attempt.referer;
      let redirectCount = 0;
      let resp: Response | null = null;

      // Manually follow up to MAX_IMAGE_REDIRECTS hops, validating EVERY Location target BEFORE requesting
      while (true) {
        if (opts.signal?.aborted || controller.signal.aborted) return null;
        if (!isSafeRemoteImageUrl(currentUri)) return null;

        const headers: Record<string, string> = {};
        if (currentReferer && isCommunityRefererHost(currentUri, currentReferer)) {
          headers.Referer = currentReferer;
        }

        const hopResp = await fetch(currentUri, {
          headers,
          redirect: 'manual',
          signal: controller.signal,
        });

        // Fail closed on opaque redirects whose target URL cannot be inspected
        if ((hopResp as { type?: string }).type === 'opaqueredirect') {
          await cancelResponseBody(hopResp);
          return null;
        }

        // Defense-in-depth if an underlying runtime still auto-followed a redirect
        if (hopResp.url && !isSafeRemoteImageUrl(hopResp.url)) {
          await cancelResponseBody(hopResp);
          return null;
        }

        if (
          REDIRECT_STATUSES.has(hopResp.status) ||
          (hopResp.status >= 300 && hopResp.status < 400)
        ) {
          const location = hopResp.headers.get('location');
          await cancelResponseBody(hopResp);
          if (!location || !location.trim() || redirectCount >= MAX_IMAGE_REDIRECTS) {
            return null;
          }
          let nextUri: string;
          try {
            nextUri = new URL(location.trim(), currentUri).toString();
          } catch {
            return null;
          }
          // Validate redirect target BEFORE issuing the next network request (blocks 302 blind SSRF)
          if (!isSafeRemoteImageUrl(nextUri)) {
            return null;
          }
          if (currentReferer && !isCommunityRefererHost(nextUri, currentReferer)) {
            currentReferer = undefined;
          }
          currentUri = nextUri;
          redirectCount += 1;
          continue;
        }

        resp = hopResp;
        break;
      }

      if (!resp) return null;

      if (!resp.ok) {
        await cancelResponseBody(resp);
        // Allow fallback from .medium.jpg to original, or retry without Referer on 403/401 hotlink rejection
        if (attempt.isMediumVariant) continue;
        if ((resp.status === 403 || resp.status === 401) && attempt.referer) continue;
        return null;
      }

      // Pre-check Content-Type BEFORE reading body (never bypasses real magic-byte verification below)
      const headerMime = normalizeImageMime(resp.headers.get('content-type') || '');
      if (!ALLOWED_IMAGE_MIMES.has(headerMime)) {
        await cancelResponseBody(resp);
        // If an owned NGA .medium.jpg variant returned HTML/text error page, allow fallback to original
        if (attempt.isMediumVariant) continue;
        return null;
      }

      // Pre-check Content-Length BEFORE allocating/reading body to prevent OOM
      const declaredLength = parseDeclaredContentLength(resp);
      if (declaredLength !== null && Number.isFinite(declaredLength)) {
        if (declaredLength > opts.maxBytes) {
          await cancelResponseBody(resp);
          return null;
        }
        if (declaredLength <= 0) {
          await cancelResponseBody(resp);
          if (attempt.isMediumVariant) continue;
          return null;
        }
      }

      const readResult = await readResponseBytesWithinLimit(resp, opts.maxBytes, controller.signal);
      if (!readResult.bytes) {
        // Oversized, missing Content-Length (non-streaming), or aborted: stop immediately, do NOT re-download
        if (readResult.reason === 'empty' && attempt.isMediumVariant) {
          continue;
        }
        return null;
      }

      // Strict real magic-byte verification (JPEG/PNG/GIF/WebP); NEVER trust headerMime alone
      const detectedMime = detectImageMimeFromBytes(readResult.bytes);
      if (!detectedMime || !ALLOWED_IMAGE_MIMES.has(detectedMime)) {
        if (attempt.isMediumVariant) continue;
        return null;
      }

      return {
        input: {
          mimeType: detectedMime,
          base64: Buffer.from(
            readResult.bytes.buffer as ArrayBuffer,
            readResult.bytes.byteOffset,
            readResult.bytes.byteLength
          ).toString('base64'),
        },
        byteLength: readResult.bytes.byteLength,
      };
    } catch {
      if (opts.signal?.aborted) return null;
      if (!attempt.isMediumVariant && controller.signal.aborted) return null;
      // Try next candidate if any (e.g. .medium.jpg fallback or Referer retry on network failure)
    } finally {
      clearTimeout(timer);
      opts.signal?.removeEventListener('abort', onExternalAbort);
    }
  }
  return null;
}

export async function fetchLabeledImagesAsBase64(
  items: Array<{ url: string; label: string }>,
  opts?: {
    referer?: string;
    maxImages?: number;
    maxBytesPerImage?: number;
    maxTotalBytes?: number;
    timeoutMs?: number;
    signal?: AbortSignal;
  }
): Promise<{ images: AiImageInput[]; labels: string[]; failedCount: number }> {
  if (opts?.signal?.aborted) {
    return { images: [], labels: [], failedCount: 0 };
  }

  const limit = opts?.maxImages ?? 12;
  const maxTotalBytes = opts?.maxTotalBytes ?? 12_000_000;
  const maxBytes = Math.min(opts?.maxBytesPerImage ?? 4_500_000, maxTotalBytes);
  const timeoutMs = opts?.timeoutMs ?? 10000;

  const deduped: Array<{ url: string; label: string }> = [];
  const seen = new Set<string>();
  for (const item of items) {
    const u = item.url.trim();
    if (!isSafeRemoteImageUrl(u) || seen.has(u)) continue;
    seen.add(u);
    deduped.push({ url: u, label: item.label });
    if (deduped.length >= limit) break;
  }

  const fetched = new Array<{ input: AiImageInput; byteLength: number; label: string } | null>(
    deduped.length
  ).fill(null);

  const concurrency = 4;
  let cursor = 0;
  let usedBytes = 0;
  let reservedBytes = 0;
  const budgetWaiters: Array<() => void> = [];

  const notifyBudgetWaiters = () => {
    while (budgetWaiters.length > 0) {
      budgetWaiters.shift()?.();
    }
  };

  const acquireBudgetReservation = async (): Promise<number> => {
    while (true) {
      if (opts?.signal?.aborted) return 0;
      const remainingTotal = maxTotalBytes - usedBytes;
      if (remainingTotal <= 0) return 0;

      const desired = Math.min(maxBytes, remainingTotal);
      if (desired <= 0) return 0;
      const available = maxTotalBytes - usedBytes - reservedBytes;
      if (available >= desired) {
        reservedBytes += desired;
        return desired;
      }

      if (reservedBytes <= 0) return 0;

      // Wait until an in-flight worker finishes and releases unused reserved budget
      await new Promise<void>((resolve) => {
        const onAbort = () => {
          const idx = budgetWaiters.indexOf(wake);
          if (idx >= 0) budgetWaiters.splice(idx, 1);
          resolve();
        };
        const wake = () => {
          opts?.signal?.removeEventListener('abort', onAbort);
          resolve();
        };
        budgetWaiters.push(wake);
        opts?.signal?.addEventListener('abort', onAbort, { once: true });
      });
    }
  };

  const releaseBudgetReservation = (reservation: number, actualBytes: number) => {
    reservedBytes = Math.max(0, reservedBytes - reservation);
    usedBytes += actualBytes;
    notifyBudgetWaiters();
  };

  const workers = Array.from({ length: Math.min(concurrency, deduped.length) }, async () => {
    while (true) {
      if (opts?.signal?.aborted) return;
      const idx = cursor++;
      if (idx >= deduped.length) return;

      const reservation = await acquireBudgetReservation();
      if (reservation <= 0) {
        // Total byte budget exhausted or aborted; leave fetched[idx] = null so it counts in failedCount
        return;
      }

      let actualBytes = 0;
      try {
        const res = await fetchSingleImageAsBase64(deduped[idx].url, {
          referer: opts?.referer,
          maxBytes: reservation,
          timeoutMs,
          signal: opts?.signal,
        });
        if (res && usedBytes + res.byteLength <= maxTotalBytes) {
          actualBytes = res.byteLength;
          fetched[idx] = { ...res, label: deduped[idx].label };
        }
      } finally {
        releaseBudgetReservation(reservation, actualBytes);
      }
    }
  });
  await Promise.all(workers);

  const images: AiImageInput[] = [];
  const labels: string[] = [];
  let totalBytes = 0;
  let failedCount = 0;

  for (const entry of fetched) {
    if (!entry) {
      failedCount += 1;
      continue;
    }
    if (totalBytes + entry.byteLength > maxTotalBytes) {
      failedCount += 1;
      continue;
    }
    totalBytes += entry.byteLength;
    images.push(entry.input);
    labels.push(entry.label);
  }

  return { images, labels, failedCount };
}

export async function fetchImagesAsBase64(
  urls: string[],
  opts?: {
    referer?: string;
    maxImages?: number;
    maxBytesPerImage?: number;
    maxTotalBytes?: number;
    timeoutMs?: number;
    signal?: AbortSignal;
  }
): Promise<AiImageInput[]> {
  const res = await fetchLabeledImagesAsBase64(
    urls.map((url, idx) => ({ url, label: `图${idx + 1}` })),
    opts
  );
  return res.images;
}

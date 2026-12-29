import type { AiProtocol } from '../constants/aiProviders';

export interface AiImageInput {
  mimeType: string;
  base64: string;
}

export interface AiChatMessage {
  role: 'user' | 'assistant';
  content: string;
  images?: AiImageInput[];
}

export interface AiRuntimeEndpoint {
  protocol: AiProtocol;
  baseUrl: string;
  apiKey: string;
  model: string;
  keyOptional?: boolean;
}

export interface AiChatRequest extends AiRuntimeEndpoint {
  systemPrompt?: string;
  messages: AiChatMessage[];
  maxTokens?: number;
  timeoutMs?: number;
  signal?: AbortSignal;
  disableThinking?: boolean;
  expectJson?: boolean;
  fetchImpl?: typeof fetch;
}

export interface AiChatResponse {
  text: string;
  latencyMs: number;
  model: string;
}

export interface AiConnectionTestResult {
  ok: true;
  latencyMs: number;
  replyPreview: string;
  model: string;
}

export interface AiThreadFloorInput {
  floor: number;
  floorLabel: string;
  author: string;
  isOp?: boolean;
  text: string;
  imageUrls?: string[];
  page?: number;
}

export interface AiSummaryBullet {
  text: string;
  floors: number[];
}

export interface AiSummaryStance {
  label: string;
  percent: number;
  detail: string;
}

export interface AiSummaryJargon {
  term: string;
  explain: string;
}

export interface AiThreadSummaryData {
  conclusion: string;
  bullets: AiSummaryBullet[];
  stances: AiSummaryStance[];
  jargons: AiSummaryJargon[];
  suggestedQuestions?: string[];
  latencyMs?: number;
  model?: string;
}

export type AiPolishStyle = 'concise' | 'polite' | 'veteran' | 'structured';

export class AiRequestError extends Error {
  status?: number;
  isRateLimit?: boolean;
  isAuthError?: boolean;
  isAborted?: boolean;

  constructor(
    message: string,
    opts?: { status?: number; isRateLimit?: boolean; isAuthError?: boolean; isAborted?: boolean }
  ) {
    super(message);
    this.name = 'AiRequestError';
    this.status = opts?.status;
    this.isRateLimit = opts?.isRateLimit;
    this.isAuthError = opts?.isAuthError;
    this.isAborted = opts?.isAborted;
  }
}

function escapeRegExp(str: string): string {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * Masks API keys, Bearer tokens, query key params, and URL userinfo before
 * any error message or upstream body snippet is surfaced to UI or logs.
 */
export function redactSensitiveText(
  text: string,
  secrets?: Array<string | undefined | null>
): string {
  if (!text) return '';
  let out = text;

  if (secrets && secrets.length > 0) {
    for (const rawSecret of secrets) {
      const secret = typeof rawSecret === 'string' ? rawSecret.trim() : '';
      if (secret.length < 4) continue;
      out = out.replace(new RegExp(escapeRegExp(secret), 'g'), '***REDACTED***');
      try {
        const encoded = encodeURIComponent(secret);
        if (encoded !== secret && encoded.length >= 4) {
          out = out.replace(new RegExp(escapeRegExp(encoded), 'g'), '***REDACTED***');
        }
      } catch {
        // ignore encode errors
      }
    }
  }

  // Authorization Bearer tokens
  out = out.replace(/\b(Bearer\s+)[A-Za-z0-9._~+/=-]{6,}/gi, '$1***REDACTED***');
  // Query parameter keys/tokens (?key=..., &api_key=..., &token=...)
  out = out.replace(
    /([?&](?:api_?key|key|token|access_token|secret)=)([^&\s'"<>]+)/gi,
    '$1***REDACTED***'
  );
  // Common API key formats (OpenAI/Anthropic/DashScope/OpenRouter sk-*, Google AIza*)
  out = out.replace(/\bsk-(?:proj-|ant-|sp-|or-v1-)?[A-Za-z0-9_-]{6,}(?![A-Za-z0-9_-])/g, '***REDACTED***');
  out = out.replace(/\bAIza[0-9A-Za-z_-]{8,}(?![A-Za-z0-9_-])/g, '***REDACTED***');
  // URL embedded userinfo (https://user:pass@host)
  out = out.replace(/(https?:\/\/)([^/\s@]+)@/gi, '$1***REDACTED***@');

  return out;
}

function hasExplicitNonHttpScheme(raw: string): boolean {
  const trimmed = raw.trim();
  if (/^https?:\/\//i.test(trimmed)) return false;
  if (/^[a-zA-Z][a-zA-Z0-9+.-]*:\/\//.test(trimmed)) return true;
  // Detect non-http schemes without // (javascript:..., file:..., data:...) while
  // allowing host:port forms like localhost:11434 or example.com:8443/v1.
  const m = trimmed.match(/^([a-zA-Z][a-zA-Z0-9+.-]*):(.*)$/);
  if (m) {
    const afterColon = m[2];
    if (!/^\d+(?:\/|$)/.test(afterColon)) {
      return true;
    }
  }
  return false;
}

function isLocalOrPrivateAiHost(hostname: string): boolean {
  let host = hostname.trim().toLowerCase().replace(/\.+$/, '');
  if (host.startsWith('[') && host.endsWith(']')) {
    host = host.slice(1, -1);
  }
  const zoneIdx = host.indexOf('%');
  if (zoneIdx >= 0) {
    host = host.slice(0, zoneIdx);
  }
  if (!host) return false;

  if (
    host === 'localhost' ||
    host === 'ip6-localhost' ||
    host === 'ip6-loopback' ||
    host.endsWith('.localhost') ||
    host.endsWith('.local')
  ) {
    return true;
  }

  // IPv6 loopback / private ULA / link-local (ONLY for actual IPv6 literals containing ':')
  if (
    host.includes(':') &&
    (host === '::1' ||
      /^0*(?::0*)*:0*1$/.test(host) ||
      /^f[cd][0-9a-f]{2}:/i.test(host) ||
      /^fe[89ab][0-9a-f]:/i.test(host))
  ) {
    return true;
  }

  // IPv4 loopback & RFC1918 private LAN ranges
  const ipv4Match = host.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (ipv4Match) {
    const [a, b, c, d] = ipv4Match.slice(1).map(Number);
    if (a > 255 || b > 255 || c > 255 || d > 255) return false;
    if (a === 127) return true;
    if (a === 10) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
  }

  return false;
}

function ensureHttpScheme(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return '';
  if (/^https?:\/\//i.test(trimmed)) return trimmed;
  if (/^\[::1\](?::\d+)?(?:\/|$)/i.test(trimmed)) {
    return `http://${trimmed}`;
  }
  if (/^::1(?:\/|$)/i.test(trimmed)) {
    return `http://[::1]${trimmed.slice(3)}`;
  }
  if (
    /^(localhost|127\.|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/i.test(trimmed) ||
    /^[a-z0-9-]+(?:\.[a-z0-9-]+)*\.local(?::\d+)?(?:\/|$)/i.test(trimmed)
  ) {
    return `http://${trimmed}`;
  }
  return `https://${trimmed}`;
}

function stripTrailingSlashes(url: string): string {
  return url.replace(/\/+$/, '');
}

function stripUrlSecretsAndQuery(rawUrl: string): string {
  const withScheme = ensureHttpScheme(rawUrl);
  if (!withScheme) return '';
  try {
    const parsed = new URL(withScheme);
    parsed.username = '';
    parsed.password = '';
    parsed.search = '';
    parsed.hash = '';
    return stripTrailingSlashes(parsed.toString());
  } catch {
    return stripTrailingSlashes(withScheme.split(/[?#]/)[0]);
  }
}

function sanitizeAndValidateBaseUrl(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) {
    throw new AiRequestError('尚未配置 API 接口地址，请先在「AI 助手设置」中填写');
  }
  if (hasExplicitNonHttpScheme(trimmed)) {
    throw new AiRequestError('API 接口地址仅支持 https:// 或本地 http:// 协议');
  }

  let parsed: URL;
  try {
    parsed = new URL(ensureHttpScheme(trimmed));
  } catch {
    throw new AiRequestError('API 接口地址格式无效，请检查域名或 IP:端口是否正确');
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new AiRequestError('API 接口地址仅支持 https:// 或本地 http:// 协议');
  }
  if (!parsed.hostname) {
    throw new AiRequestError('API 接口地址缺少有效的主机名或 IP');
  }

  if (parsed.protocol === 'http:' && !isLocalOrPrivateAiHost(parsed.hostname)) {
    throw new AiRequestError(
      '公网 API 接口地址必须使用 https:// 加密连接（仅本机或局域网私网开发地址允许 http://）'
    );
  }

  // Strip accidentally pasted query (?key=...), hash, and userinfo credentials
  parsed.username = '';
  parsed.password = '';
  parsed.search = '';
  parsed.hash = '';

  return stripTrailingSlashes(parsed.toString());
}

/**
 * Normalizes an OpenAI-compatible base URL while preserving custom paths & ports
 * such as:
 * - https://ark.cn-beijing.volces.com/api/plan/v3
 * - https://open.bigmodel.cn/api/coding/paas/v4
 * - https://dashscope.aliyuncs.com/compatible-mode/v1
 * - http://192.168.1.20:11434 (auto-appends /v1)
 * - http://[::1]:11434 (auto-appends /v1)
 * - http://192.168.1.20:8080/v1/chat/completions (strips /chat/completions)
 */
export function normalizeOpenAiBaseUrl(raw: string): string {
  const cleaned = stripUrlSecretsAndQuery(raw);
  if (!cleaned) return '';

  const withoutSuffix = cleaned
    .replace(/\/chat\/completions$/i, '')
    .replace(/\/models$/i, '');

  try {
    const parsed = new URL(withoutSuffix);
    const pathname = stripTrailingSlashes(parsed.pathname || '');
    if (!pathname) {
      return `${parsed.origin}/v1`;
    }
    return `${parsed.origin}${pathname}`;
  } catch {
    const match = withoutSuffix.match(/^(https?:\/\/[^/]+)(\/.*)?$/i);
    if (!match) return withoutSuffix;
    const origin = match[1];
    const pathname = stripTrailingSlashes(match[2] || '');
    if (!pathname) {
      return `${origin}/v1`;
    }
    return `${origin}${pathname}`;
  }
}

export function buildOpenAiChatUrl(baseUrl: string): string {
  const clean = normalizeOpenAiBaseUrl(baseUrl);
  return clean ? `${clean}/chat/completions` : '';
}

export function buildOpenAiModelsUrl(baseUrl: string): string {
  const clean = normalizeOpenAiBaseUrl(baseUrl);
  return clean ? `${clean}/models` : '';
}

export function normalizeGoogleBaseUrl(raw: string): string {
  const cleaned = stripUrlSecretsAndQuery(raw);
  if (!cleaned) return 'https://generativelanguage.googleapis.com';
  return cleaned.replace(/\/(v1beta|v1)(\/models.*)?$/i, '');
}

export function buildGoogleGenerateUrl(baseUrl: string, model: string): string {
  const cleanBase = normalizeGoogleBaseUrl(baseUrl);
  const cleanModel = model.trim().replace(/^models\//i, '');
  return `${cleanBase}/v1beta/models/${encodeURIComponent(cleanModel)}:generateContent`;
}

export function buildGoogleModelsUrl(baseUrl: string): string {
  const cleanBase = normalizeGoogleBaseUrl(baseUrl);
  return `${cleanBase}/v1beta/models?pageSize=100`;
}

export function normalizeAnthropicBaseUrl(raw: string): string {
  const cleaned = stripUrlSecretsAndQuery(raw);
  if (!cleaned) return 'https://api.anthropic.com/v1';
  const stripped = cleaned
    .replace(/\/v1\/messages$/i, '/v1')
    .replace(/\/messages$/i, '')
    .replace(/\/models$/i, '');
  if (/\/v1$/i.test(stripped)) {
    return stripped;
  }
  return `${stripped}/v1`;
}

export function buildAnthropicMessagesUrl(baseUrl: string): string {
  return `${normalizeAnthropicBaseUrl(baseUrl)}/messages`;
}

export function buildAnthropicModelsUrl(baseUrl: string): string {
  return `${normalizeAnthropicBaseUrl(baseUrl)}/models`;
}

function isOfficialAnthropicEndpoint(url: string): boolean {
  try {
    const host = new URL(url).hostname.toLowerCase();
    return host === 'api.anthropic.com' || host.endsWith('.anthropic.com');
  } catch {
    return false;
  }
}

function isOpenAiReasoningModel(model: string): boolean {
  return /^(?:openai\/)?(?:o1|o3|o4|gpt-5)(?:$|[-_.])/i.test(model.trim());
}

function isThinkingOrReasoningModel(protocol: AiProtocol, model: string): boolean {
  const lower = model.trim().toLowerCase();
  if (!lower) return false;
  if (isOpenAiReasoningModel(lower)) return true;
  if (protocol === 'google' && /gemini-(?:2\.5|3|4)|thinking/i.test(lower)) return true;
  if (
    /(?:^|[-_/.:])(?:reasoner|thinking|qwq|qvq|glm-z1)(?:$|[-_/.:\d])|deepseek-r\d/i.test(lower)
  ) {
    return true;
  }
  return false;
}

function getGeminiMinimalThinkingConfig(model: string): Record<string, unknown> | null {
  const lower = model.trim().toLowerCase();
  if (/gemini-2\.5-pro/.test(lower)) {
    return { thinkingBudget: 128 };
  }
  if (/gemini-2\.5-flash/.test(lower)) {
    return { thinkingBudget: 0 };
  }
  if (/gemini-(?:3|4)/.test(lower)) {
    return { thinkingLevel: 'LOW' };
  }
  return null;
}

export function stripThinkTags(raw: string): string {
  if (!raw) return '';
  // 1. Strip balanced <think>...</think> blocks
  let out = raw.replace(/<think\b[^>]*>[\s\S]*?<\/think>/gi, '');
  // 2. If only an orphan closing </think> exists (e.g. template pre-filled <think>),
  //    strip everything from the beginning through the last </think>
  const orphanCloseMatch = out.match(/^[\s\S]*<\/think\s*>/i);
  if (orphanCloseMatch) {
    out = out.slice(orphanCloseMatch[0].length);
  }
  // 3. Strip any unclosed trailing <think>... block
  out = out.replace(/<think\b[^>]*>[\s\S]*$/gi, '');
  return out.trim();
}

function extractSummaryJsonFromReasoning(reasoning: string): string | null {
  if (!reasoning || !reasoning.includes('"conclusion"')) return null;
  const candidate = tryParseSummaryObject(reasoning);
  if (!candidate || typeof candidate.conclusion !== 'string' || !candidate.conclusion.trim()) {
    return null;
  }
  return JSON.stringify(candidate);
}

function extractApiErrorDetail(
  payload: unknown,
  rawText: string,
  secrets?: Array<string | undefined | null>
): string {
  let detail = '';
  if (payload && typeof payload === 'object') {
    const obj = payload as Record<string, unknown>;
    const err = obj.error;
    if (typeof err === 'string' && err.trim()) {
      detail = err.trim();
    } else if (err && typeof err === 'object') {
      const msg = (err as Record<string, unknown>).message;
      if (typeof msg === 'string' && msg.trim()) {
        detail = msg.trim();
      }
    }
    if (!detail && typeof obj.message === 'string' && obj.message.trim()) {
      detail = obj.message.trim();
    }
  }
  if (!detail) {
    detail = rawText.replace(/\s+/g, ' ').trim();
  }
  return redactSensitiveText(detail, secrets).slice(0, 180);
}

export function formatFriendlyAiHttpError(
  status: number,
  detail: string,
  secrets?: Array<string | undefined | null>
): AiRequestError {
  const safeDetail = redactSensitiveText(detail, secrets);
  const shortDetail = safeDetail ? `（${safeDetail.slice(0, 140)}）` : '';
  if (status === 401) {
    return new AiRequestError(
      `API 密钥无效或未授权 (401)，请核对 Key 是否对应当前服务商/套餐通道${shortDetail}`,
      { status, isAuthError: true }
    );
  }
  if (status === 403) {
    return new AiRequestError(
      `无权访问当前模型或地区受限 (403)，请检查网络节点或套餐权限${shortDetail}`,
      { status, isAuthError: true }
    );
  }
  if (status === 404) {
    return new AiRequestError(
      `接口地址或模型 ID 不存在 (404)，请检查模型名称与端点路径${shortDetail}`,
      { status }
    );
  }
  if (status === 413) {
    return new AiRequestError(
      `所选图片或内容总体积超过接口限制 (413)，建议删减几张图片后再发${shortDetail}`,
      { status }
    );
  }
  if (status === 429) {
    return new AiRequestError(
      `触发频率或免费额度上限 (429)，可稍等片刻或在设置中切换备用模型${shortDetail}`,
      { status, isRateLimit: true }
    );
  }
  if (status >= 500) {
    return new AiRequestError(`AI 服务商暂时不可用 (${status})，请稍后重试${shortDetail}`, {
      status,
    });
  }
  return new AiRequestError(`请求失败 (HTTP ${status})${shortDetail}`, { status });
}

function parseHttpErrorStatusCode(raw: unknown): number | undefined {
  if (typeof raw === 'number') {
    return Number.isInteger(raw) && raw >= 400 && raw <= 599 ? raw : undefined;
  }
  if (typeof raw === 'string') {
    const trimmed = raw.trim();
    if (/^\d{3}$/.test(trimmed)) {
      const n = Number(trimmed);
      if (Number.isInteger(n) && n >= 400 && n <= 599) return n;
    }
  }
  return undefined;
}

function throwIfBusinessErrorPayload(
  parsed: Record<string, unknown> | null,
  rawText: string,
  secrets?: Array<string | undefined | null>
): void {
  if (!parsed || parsed.error === undefined || parsed.error === null || parsed.error === false) {
    return;
  }
  if (typeof parsed.error === 'string' && !parsed.error.trim()) {
    return;
  }

  const detail = extractApiErrorDetail(parsed, rawText, secrets);
  let statusCode: number | undefined;
  if (parsed.error && typeof parsed.error === 'object') {
    const errObj = parsed.error as Record<string, unknown>;
    // Prefer finite numeric HTTP status from code/status so non-numeric strings
    // like Google's status: "RESOURCE_EXHAUSTED" never shadow numeric code: 429
    statusCode =
      parseHttpErrorStatusCode(errObj.code) ??
      parseHttpErrorStatusCode(errObj.status) ??
      parseHttpErrorStatusCode(errObj.http_status);
  }
  if (statusCode === undefined) {
    statusCode =
      parseHttpErrorStatusCode(parsed.code) ?? parseHttpErrorStatusCode(parsed.status);
  }
  if (statusCode !== undefined) {
    throw formatFriendlyAiHttpError(statusCode, detail, secrets);
  }
  throw new AiRequestError(
    detail ? `AI 接口返回业务错误：${detail}` : 'AI 接口返回了业务错误，请检查配置或额度'
  );
}

async function readResponseTextWithSignal(resp: Response, signal: AbortSignal): Promise<string> {
  if (signal.aborted) {
    resp.body?.cancel?.().catch(() => undefined);
    const err = new Error('Aborted');
    err.name = 'AbortError';
    throw err;
  }

  let onAbort: (() => void) | null = null;
  const abortPromise = new Promise<never>((_, reject) => {
    onAbort = () => {
      resp.body?.cancel?.().catch(() => undefined);
      const err = new Error('Aborted');
      err.name = 'AbortError';
      reject(err);
    };
    signal.addEventListener('abort', onAbort, { once: true });
  });

  try {
    return await Promise.race([resp.text(), abortPromise]);
  } finally {
    if (onAbort) {
      signal.removeEventListener('abort', onAbort);
    }
  }
}

async function fetchTextWithTimeout(
  url: string,
  init: RequestInit,
  timeoutMs: number,
  fetchImpl: typeof fetch,
  opts?: { signal?: AbortSignal; secrets?: Array<string | undefined | null> }
): Promise<{ resp: Response; rawText: string }> {
  if (opts?.signal?.aborted) {
    throw new AiRequestError('请求已取消', { isAborted: true });
  }

  const controller = new AbortController();
  let timedOut = false;
  let externallyAborted = false;

  const onExternalAbort = () => {
    externallyAborted = true;
    controller.abort();
  };
  opts?.signal?.addEventListener('abort', onExternalAbort, { once: true });

  const timer = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, timeoutMs);

  try {
    const resp = await fetchImpl(url, { ...init, signal: controller.signal });
    // Keep timeout and external AbortSignal active while reading the full response body
    const rawText = await readResponseTextWithSignal(resp, controller.signal);
    return { resp, rawText };
  } catch (err: unknown) {
    if (externallyAborted || opts?.signal?.aborted) {
      throw new AiRequestError('请求已取消', { isAborted: true });
    }
    if (timedOut || (err instanceof Error && err.name === 'AbortError')) {
      throw new AiRequestError(
        `请求超时（>${Math.round(timeoutMs / 1000)} 秒），请检查网络或切换更快的模型`
      );
    }
    const rawMsg = err instanceof Error ? err.message : String(err);
    const safeMsg = redactSensitiveText(rawMsg, opts?.secrets);
    throw new AiRequestError(`网络连接失败：${safeMsg}（请确认代理、端口或域名可达）`);
  } finally {
    clearTimeout(timer);
    opts?.signal?.removeEventListener('abort', onExternalAbort);
  }
}

function validateEndpoint(req: AiRuntimeEndpoint): { baseUrl: string; apiKey: string; model: string } {
  const baseUrl = sanitizeAndValidateBaseUrl(req.baseUrl);
  const apiKey = req.apiKey.trim();
  const model = req.model.trim();
  if (!apiKey && !req.keyOptional) {
    throw new AiRequestError('尚未填写 API 密钥，请先前往「AI 助手设置」配置 Key', {
      isAuthError: true,
    });
  }
  if (!model) {
    throw new AiRequestError('尚未指定模型 ID，请在「AI 助手设置」中填写或选择模型');
  }
  return { baseUrl, apiKey, model };
}

export async function callAiChat(req: AiChatRequest): Promise<AiChatResponse> {
  const { baseUrl, apiKey, model } = validateEndpoint(req);
  const fetchImpl = req.fetchImpl || fetch;
  const timeoutMs = req.timeoutMs ?? 45000;
  const maxTokens = req.maxTokens ?? 1800;
  const secrets = apiKey ? [apiKey] : undefined;
  const start = Date.now();

  if (req.protocol === 'google') {
    const url = buildGoogleGenerateUrl(baseUrl, model);
    const contents = req.messages.map((m) => {
      const parts: Array<Record<string, unknown>> = [];
      if (m.content) parts.push({ text: m.content });
      if (m.images && m.images.length > 0) {
        for (const img of m.images) {
          parts.push({
            inlineData: {
              mimeType: img.mimeType || 'image/jpeg',
              data: img.base64,
            },
          });
        }
      }
      return {
        role: m.role === 'assistant' ? 'model' : 'user',
        parts,
      };
    });

    const generationConfig: Record<string, unknown> = {
      maxOutputTokens: maxTokens,
    };
    if (req.disableThinking) {
      const thinkingConfig = getGeminiMinimalThinkingConfig(model);
      if (thinkingConfig) {
        generationConfig.thinkingConfig = thinkingConfig;
      }
    }

    const body: Record<string, unknown> = {
      contents,
      generationConfig,
    };
    if (req.systemPrompt?.trim()) {
      body.systemInstruction = {
        parts: [{ text: req.systemPrompt.trim() }],
      };
    }

    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
    };
    if (apiKey) headers['x-goog-api-key'] = apiKey;

    const { resp, rawText } = await fetchTextWithTimeout(
      url,
      { method: 'POST', headers, body: JSON.stringify(body) },
      timeoutMs,
      fetchImpl,
      { signal: req.signal, secrets }
    );
    let parsed: Record<string, unknown> | null = null;
    try {
      parsed = JSON.parse(rawText);
    } catch {
      parsed = null;
    }

    if (!resp.ok) {
      throw formatFriendlyAiHttpError(
        resp.status,
        extractApiErrorDetail(parsed, rawText, secrets),
        secrets
      );
    }
    throwIfBusinessErrorPayload(parsed, rawText, secrets);

    const candidates = Array.isArray(parsed?.candidates) ? parsed.candidates : [];
    const firstCandidate = candidates[0] as Record<string, unknown> | undefined;
    const contentObj = firstCandidate?.content as Record<string, unknown> | undefined;
    const parts = Array.isArray(contentObj?.parts) ? contentObj.parts : [];
    let hadThoughtParts = false;
    let thoughtText = '';
    const rawContentText = parts
      .map((part) => {
        if (!part || typeof part !== 'object') return '';
        const p = part as Record<string, unknown>;
        if (p.thought === true) {
          hadThoughtParts = true;
          if (typeof p.text === 'string') thoughtText += p.text;
          return '';
        }
        return typeof p.text === 'string' ? p.text : '';
      })
      .join('')
      .trim();

    const finishReason = typeof firstCandidate?.finishReason === 'string' ? firstCandidate.finishReason : '';
    const usageMeta = parsed?.usageMetadata as Record<string, unknown> | undefined;
    const thoughtsTokenCount = Number(usageMeta?.thoughtsTokenCount ?? 0);

    const text = stripThinkTags(rawContentText);
    if (!text) {
      if (req.expectJson && thoughtText) {
        const extracted = extractSummaryJsonFromReasoning(thoughtText);
        if (extracted) return { text: extracted, latencyMs: Date.now() - start, model };
      }
      if (
        hadThoughtParts ||
        /<think\b|<\/think\s*>/i.test(rawContentText) ||
        (finishReason === 'MAX_TOKENS' && thoughtsTokenCount > 0)
      ) {
        throw new AiRequestError('模型思考过程耗尽了输出上限，未生成正文回复，请重试或切换模型');
      }
      throw new AiRequestError('模型返回了空内容，可能被安全策略过滤或上下文过长');
    }
    return { text, latencyMs: Date.now() - start, model };
  }

  if (req.protocol === 'anthropic') {
    const url = buildAnthropicMessagesUrl(baseUrl);
    const messages = req.messages.map((m) => {
      if (m.images && m.images.length > 0) {
        const blocks: Array<Record<string, unknown>> = m.images.map((img) => ({
          type: 'image',
          source: {
            type: 'base64',
            media_type: img.mimeType || 'image/jpeg',
            data: img.base64,
          },
        }));
        if (m.content) {
          blocks.push({ type: 'text', text: m.content });
        }
        return { role: m.role, content: blocks };
      }
      return { role: m.role, content: m.content };
    });

    const body: Record<string, unknown> = {
      model,
      max_tokens: maxTokens,
      messages,
    };
    if (req.systemPrompt?.trim()) {
      body.system = req.systemPrompt.trim();
    }

    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
      'anthropic-version': '2023-06-01',
    };
    if (apiKey) {
      headers['x-api-key'] = apiKey;
      // Anthropic official endpoints only accept x-api-key; avoid conflicting Bearer header
      if (!isOfficialAnthropicEndpoint(url)) {
        headers.Authorization = `Bearer ${apiKey}`;
      }
    }

    const { resp, rawText } = await fetchTextWithTimeout(
      url,
      { method: 'POST', headers, body: JSON.stringify(body) },
      timeoutMs,
      fetchImpl,
      { signal: req.signal, secrets }
    );
    let parsed: Record<string, unknown> | null = null;
    try {
      parsed = JSON.parse(rawText);
    } catch {
      parsed = null;
    }

    if (!resp.ok) {
      throw formatFriendlyAiHttpError(
        resp.status,
        extractApiErrorDetail(parsed, rawText, secrets),
        secrets
      );
    }
    throwIfBusinessErrorPayload(parsed, rawText, secrets);

    const contentArr = Array.isArray(parsed?.content) ? parsed.content : [];
    let hadThinkingBlocks = false;
    let thinkingText = '';
    const rawContentText = contentArr
      .map((item) => {
        if (!item || typeof item !== 'object') return '';
        const b = item as Record<string, unknown>;
        if (b.type === 'thinking') {
          hadThinkingBlocks = true;
          if (typeof b.thinking === 'string') thinkingText += b.thinking;
          return '';
        }
        return b.type === 'text' && typeof b.text === 'string' ? b.text : '';
      })
      .join('')
      .trim();

    const text = stripThinkTags(rawContentText);
    if (!text) {
      if (req.expectJson && thinkingText) {
        const extracted = extractSummaryJsonFromReasoning(thinkingText);
        if (extracted) return { text: extracted, latencyMs: Date.now() - start, model };
      }
      if (hadThinkingBlocks || /<think\b|<\/think\s*>/i.test(rawContentText)) {
        throw new AiRequestError('模型思考过程耗尽了输出上限，未生成正文回复，请重试或切换模型');
      }
      throw new AiRequestError('模型返回了空内容，请稍后重试');
    }
    return { text, latencyMs: Date.now() - start, model };
  }

  // OpenAI-compatible Chat Completions protocol
  const url = buildOpenAiChatUrl(baseUrl);
  const messages: Array<Record<string, unknown>> = [];
  if (req.systemPrompt?.trim()) {
    messages.push({ role: 'system', content: req.systemPrompt.trim() });
  }
  for (const m of req.messages) {
    if (m.images && m.images.length > 0) {
      const parts: Array<Record<string, unknown>> = [];
      if (m.content) parts.push({ type: 'text', text: m.content });
      for (const img of m.images) {
        parts.push({
          type: 'image_url',
          image_url: {
            url: `data:${img.mimeType || 'image/jpeg'};base64,${img.base64}`,
          },
        });
      }
      messages.push({ role: m.role, content: parts });
    } else {
      messages.push({ role: m.role, content: m.content });
    }
  }

  const body: Record<string, unknown> = {
    model,
    messages,
    stream: false,
  };
  const isReasoningOai = isOpenAiReasoningModel(model);
  if (isReasoningOai) {
    body.max_completion_tokens = maxTokens;
    if (req.disableThinking) {
      body.reasoning_effort = 'low';
    }
  } else {
    body.max_tokens = maxTokens;
  }

  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
  };
  if (apiKey) {
    headers.Authorization = `Bearer ${apiKey}`;
  }

  const { resp, rawText } = await fetchTextWithTimeout(
    url,
    { method: 'POST', headers, body: JSON.stringify(body) },
    timeoutMs,
    fetchImpl,
    { signal: req.signal, secrets }
  );
  let parsed: Record<string, unknown> | null = null;
  try {
    parsed = JSON.parse(rawText);
  } catch {
    parsed = null;
  }

  if (!resp.ok) {
    throw formatFriendlyAiHttpError(
      resp.status,
      extractApiErrorDetail(parsed, rawText, secrets),
      secrets
    );
  }
  throwIfBusinessErrorPayload(parsed, rawText, secrets);

  const choices = Array.isArray(parsed?.choices) ? parsed.choices : [];
  const firstChoice = choices[0] as Record<string, unknown> | undefined;
  const finishReason =
    typeof firstChoice?.finish_reason === 'string' ? firstChoice.finish_reason : '';
  const usageObj = parsed?.usage as Record<string, unknown> | undefined;
  const completionDetails = usageObj?.completion_tokens_details as
    | Record<string, unknown>
    | undefined;
  const reasoningTokens = Number(completionDetails?.reasoning_tokens ?? 0);
  const msgObj = firstChoice?.message as Record<string, unknown> | undefined;
  let rawContentText = '';
  if (typeof msgObj?.content === 'string') {
    rawContentText = msgObj.content.trim();
  } else if (Array.isArray(msgObj?.content)) {
    rawContentText = msgObj.content
      .map((part) => {
        if (typeof part === 'string') return part;
        if (
          part &&
          typeof part === 'object' &&
          (part as Record<string, unknown>).type !== 'reasoning' &&
          (part as Record<string, unknown>).type !== 'thinking' &&
          typeof (part as Record<string, unknown>).text === 'string'
        ) {
          return (part as Record<string, unknown>).text as string;
        }
        return '';
      })
      .join('')
      .trim();
  }

  const reasoningText =
    typeof msgObj?.reasoning_content === 'string'
      ? msgObj.reasoning_content.trim()
      : typeof msgObj?.reasoning === 'string'
        ? msgObj.reasoning.trim()
        : '';

  const text = stripThinkTags(rawContentText);
  if (!text) {
    // NEVER dump raw reasoning_content as user-facing reply; only rescue structured JSON when requested
    if (req.expectJson) {
      const jsonSource = reasoningText || rawContentText;
      const extracted = extractSummaryJsonFromReasoning(jsonSource);
      if (extracted) {
        return { text: extracted, latencyMs: Date.now() - start, model };
      }
    }
    if (
      reasoningText ||
      /<think\b|<\/think\s*>/i.test(rawContentText) ||
      reasoningTokens > 0 ||
      (finishReason === 'length' && isReasoningOai)
    ) {
      throw new AiRequestError(
        '模型思考过程耗尽了输出上限，未生成正文回复，请重试或切换非思考/更快模型'
      );
    }
    if (finishReason === 'length') {
      throw new AiRequestError(
        '模型输出达到长度上限（finish_reason=length）且未生成有效正文，请重试或切换其他模型'
      );
    }
    throw new AiRequestError('模型返回了空回复，请检查该接口是否兼容 OpenAI Chat Completions 格式');
  }
  return { text, latencyMs: Date.now() - start, model };
}

export async function fetchProviderModels(opts: {
  protocol: AiProtocol;
  baseUrl: string;
  apiKey: string;
  keyOptional?: boolean;
  timeoutMs?: number;
  signal?: AbortSignal;
  fetchImpl?: typeof fetch;
}): Promise<string[]> {
  const baseUrl = sanitizeAndValidateBaseUrl(opts.baseUrl);
  const apiKey = opts.apiKey.trim();
  if (!apiKey && !opts.keyOptional) {
    throw new AiRequestError('拉取模型列表前请先填写 API 密钥', { isAuthError: true });
  }

  const fetchImpl = opts.fetchImpl || fetch;
  const timeoutMs = opts.timeoutMs ?? 20000;
  const secrets = apiKey ? [apiKey] : undefined;

  if (opts.protocol === 'google') {
    const url = buildGoogleModelsUrl(baseUrl);
    const headers: Record<string, string> = {};
    if (apiKey) headers['x-goog-api-key'] = apiKey;
    const { resp, rawText } = await fetchTextWithTimeout(
      url,
      { method: 'GET', headers },
      timeoutMs,
      fetchImpl,
      { signal: opts.signal, secrets }
    );
    let parsed: Record<string, unknown> | null = null;
    try {
      parsed = JSON.parse(rawText);
    } catch {
      parsed = null;
    }
    if (!resp.ok) {
      throw formatFriendlyAiHttpError(
        resp.status,
        extractApiErrorDetail(parsed, rawText, secrets),
        secrets
      );
    }
    throwIfBusinessErrorPayload(parsed, rawText, secrets);
    const models = Array.isArray(parsed?.models) ? parsed.models : [];
    const ids = models
      .filter((m) => {
        if (!m || typeof m !== 'object') return false;
        const methods = (m as Record<string, unknown>).supportedGenerationMethods;
        return !Array.isArray(methods) || methods.includes('generateContent');
      })
      .map((m) => String((m as Record<string, unknown>).name || '').replace(/^models\//i, '').trim())
      .filter(Boolean);
    return Array.from(new Set(ids));
  }

  const url =
    opts.protocol === 'anthropic'
      ? buildAnthropicModelsUrl(baseUrl)
      : buildOpenAiModelsUrl(baseUrl);
  const headers: Record<string, string> = {};
  if (opts.protocol === 'anthropic') {
    headers['anthropic-version'] = '2023-06-01';
    if (apiKey) {
      headers['x-api-key'] = apiKey;
      if (!isOfficialAnthropicEndpoint(url)) {
        headers.Authorization = `Bearer ${apiKey}`;
      }
    }
  } else if (apiKey) {
    headers.Authorization = `Bearer ${apiKey}`;
  }

  const { resp, rawText } = await fetchTextWithTimeout(
    url,
    { method: 'GET', headers },
    timeoutMs,
    fetchImpl,
    { signal: opts.signal, secrets }
  );
  let parsed: Record<string, unknown> | null = null;
  try {
    parsed = JSON.parse(rawText);
  } catch {
    parsed = null;
  }
  if (!resp.ok) {
    throw formatFriendlyAiHttpError(
      resp.status,
      extractApiErrorDetail(parsed, rawText, secrets),
      secrets
    );
  }
  throwIfBusinessErrorPayload(parsed, rawText, secrets);

  const dataArr = Array.isArray(parsed?.data)
    ? parsed.data
    : Array.isArray(parsed?.models)
      ? parsed.models
      : [];
  const ids = dataArr
    .map((item) => {
      if (typeof item === 'string') return item.trim();
      if (item && typeof item === 'object') {
        const obj = item as Record<string, unknown>;
        return String(obj.id || obj.name || '').trim();
      }
      return '';
    })
    .filter(Boolean);

  return Array.from(new Set(ids));
}

export async function testAiConnection(
  endpoint: AiRuntimeEndpoint & { fetchImpl?: typeof fetch; signal?: AbortSignal }
): Promise<AiConnectionTestResult> {
  const isReasoning = isThinkingOrReasoningModel(endpoint.protocol, endpoint.model);
  const testMaxTokens = isReasoning ? 512 : 128;

  const baseReq: AiChatRequest = {
    ...endpoint,
    systemPrompt: 'You are a connection health check responder. Reply briefly with OK.',
    messages: [{ role: 'user', content: 'Hi, reply OK.' }],
    maxTokens: testMaxTokens,
    timeoutMs: 25000,
    disableThinking: true,
    signal: endpoint.signal,
  };

  let res: AiChatResponse;
  try {
    res = await callAiChat(baseReq);
  } catch (err) {
    // Fallback if a specific Gemini model variant rejects thinkingConfig with HTTP 400
    if (
      endpoint.protocol === 'google' &&
      err instanceof AiRequestError &&
      err.status === 400 &&
      /thinking/i.test(err.message)
    ) {
      res = await callAiChat({
        ...baseReq,
        disableThinking: false,
        maxTokens: Math.max(testMaxTokens, 512),
      });
    } else if (
      endpoint.protocol === 'openai' &&
      isOpenAiReasoningModel(endpoint.model) &&
      err instanceof AiRequestError &&
      err.status === 400 &&
      /reasoning_effort/i.test(err.message)
    ) {
      // Fallback if an OpenAI-compatible proxy or specific reasoning variant rejects reasoning_effort
      res = await callAiChat({
        ...baseReq,
        disableThinking: false,
        maxTokens: Math.max(testMaxTokens, 512),
      });
    } else {
      throw err;
    }
  }

  return {
    ok: true,
    latencyMs: res.latencyMs,
    replyPreview: res.text.slice(0, 60),
    model: res.model,
  };
}

export function stripHtmlTags(raw: string): string {
  if (!raw) return '';
  return raw
    .replace(/<br\s*\/?>/gi, ' ')
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/<\/?[a-zA-Z][^>]*>/g, '')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&#x27;|&apos;/gi, "'")
    .replace(/&amp;/gi, '&')
    .replace(/\s+/g, ' ')
    .trim();
}

export function extractMentionedFloorsFromQuestion(question: string): number[] {
  if (!question) return [];
  const found: number[] = [];
  const regex = /#(\d{1,5})\b|第?\s*(\d{1,5})\s*楼/g;
  let m: RegExpExecArray | null;
  while ((m = regex.exec(question)) !== null) {
    const n = Number(m[1] || m[2]);
    if (Number.isFinite(n) && n >= 0 && !found.includes(n)) {
      found.push(n);
    }
  }
  return found.slice(0, 6);
}

export function extractAllFloorRefsFromReply(text: string): number[] {
  if (!text) return [];
  const found: number[] = [];
  const regex = /#(\d{1,5})\b|第?\s*(\d{1,5})\s*楼/g;
  let m: RegExpExecArray | null;
  while ((m = regex.exec(text)) !== null) {
    const n = Number(m[1] || m[2]);
    if (Number.isFinite(n) && n >= 0 && !found.includes(n)) {
      found.push(n);
    }
  }
  return found.slice(0, 16);
}

export function findMentionedAuthorsInQuestion(
  question: string,
  floors: AiThreadFloorInput[]
): string[] {
  const qLower = question.trim().toLowerCase();
  if (!qLower || floors.length === 0) return [];
  const matched: string[] = [];
  const seen = new Set<string>();
  for (const fl of floors) {
    const author = (fl.author || '').trim();
    if (author.length < 2) continue;
    const key = author.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    if (qLower.includes(key)) {
      matched.push(author);
    }
  }
  return matched;
}

export function buildThreadContextText(opts: {
  communityName: string;
  boardName?: string;
  title: string;
  floors: AiThreadFloorInput[];
  maxFloors?: number;
  maxTotalChars?: number;
  priorityAuthors?: string[];
  priorityFloors?: number[];
}): { contextText: string; includedCount: number } {
  const isAll = opts.maxFloors === 0;
  const effectiveMaxFloors = isAll
    ? Math.min(opts.floors.length, 500)
    : Math.max(1, opts.maxFloors ?? 50);
  const defaultChars = isAll ? 56000 : effectiveMaxFloors > 50 ? 22000 : 13500;
  const maxTotalChars = Math.max(2000, opts.maxTotalChars ?? defaultChars);

  const headerLines: string[] = [
    `【社区】${opts.communityName}${opts.boardName ? ` · ${opts.boardName}` : ''}`,
    `【标题】${stripHtmlTags(opts.title || '（无标题）')}`,
    '【楼层内容】',
  ];
  const headerLen = headerLines.join('\n').length;

  const candidates = opts.floors.slice(0, effectiveMaxFloors);
  if (candidates.length === 0) {
    return { contextText: headerLines.join('\n'), includedCount: 0 };
  }

  const formattedEntries = candidates.map((fl, idx) => {
    const cleanText = stripHtmlTags(fl.text);
    const imgHint =
      fl.imageUrls && fl.imageUrls.length > 0 ? ` [含${fl.imageUrls.length}张配图]` : '';
    const body = cleanText ? cleanText.slice(0, 560) : imgHint ? '(纯图回复)' : '(空内容)';
    const opTag = fl.isOp ? '[楼主]' : '';
    const entry = `${fl.floorLabel} ${fl.author}${opTag}：${body}${imgHint}`;
    return { idx, fl, entry };
  });

  const totalNeeded =
    headerLen + formattedEntries.reduce((sum, item) => sum + item.entry.length + 1, 0);

  if (totalNeeded <= maxTotalChars) {
    return {
      contextText: [...headerLines, ...formattedEntries.map((i) => i.entry)].join('\n'),
      includedCount: formattedEntries.length,
    };
  }

  const priorityAuthorSet = new Set(
    (opts.priorityAuthors || []).map((a) => a.trim().toLowerCase()).filter(Boolean)
  );
  const priorityFloorSet = new Set(opts.priorityFloors || []);

  const selectedIndices = new Set<number>();
  let usedChars = headerLen;

  const tryAdd = (index: number): boolean => {
    if (selectedIndices.has(index)) return true;
    const item = formattedEntries[index];
    if (!item) return false;
    if (usedChars + item.entry.length + 1 > maxTotalChars && selectedIndices.size > 0) {
      return false;
    }
    selectedIndices.add(index);
    usedChars += item.entry.length + 1;
    return true;
  };

  // 1. Always preserve OP first
  tryAdd(0);

  // 2. Preserve explicitly mentioned authors & floor numbers 100% first
  if (priorityAuthorSet.size > 0 || priorityFloorSet.size > 0) {
    for (const item of formattedEntries) {
      const authorLower = (item.fl.author || '').trim().toLowerCase();
      if (priorityAuthorSet.has(authorLower) || priorityFloorSet.has(item.fl.floor)) {
        tryAdd(item.idx);
      }
    }
  }

  // 3. Preserve early context (head) + latest replies (tail)
  const headLimit = Math.min(formattedEntries.length, 18);
  for (let i = 1; i < headLimit; i++) {
    tryAdd(i);
  }
  const tailStart = Math.max(headLimit, formattedEntries.length - 16);
  for (let i = formattedEntries.length - 1; i >= tailStart; i--) {
    tryAdd(i);
  }

  // 4. Evenly sample middle floors with remaining character budget
  const middleIndices: number[] = [];
  for (let i = headLimit; i < tailStart; i++) {
    if (!selectedIndices.has(i)) middleIndices.push(i);
  }
  if (middleIndices.length > 0 && usedChars < maxTotalChars) {
    const remainingBudget = maxTotalChars - usedChars;
    const avgLen =
      middleIndices.reduce((s, idx) => s + formattedEntries[idx].entry.length + 1, 0) /
      middleIndices.length;
    const targetCount = Math.max(1, Math.floor(remainingBudget / Math.max(40, avgLen)));
    const stride = Math.max(1, Math.floor(middleIndices.length / targetCount));
    for (let pos = 0; pos < middleIndices.length; pos += stride) {
      if (!tryAdd(middleIndices[pos])) break;
    }
  }

  const orderedEntries = Array.from(selectedIndices)
    .sort((a, b) => a - b)
    .map((idx) => formattedEntries[idx].entry);

  return {
    contextText: [...headerLines, ...orderedEntries].join('\n'),
    includedCount: orderedEntries.length,
  };
}

export interface AiSelectedImageCandidate {
  url: string;
  floor: number;
  floorLabel: string;
  author: string;
}

export function selectThreadImageCandidates(opts: {
  floors: AiThreadFloorInput[];
  question: string;
  focusFloor?: { floorLabel: string; author: string; imageUrls?: string[] } | null;
  maxImages?: number;
}): {
  selected: AiSelectedImageCandidate[];
  omittedFloors: number[];
  totalThreadImages: number;
} {
  const limit = Math.max(1, opts.maxImages ?? 12);
  const selected: AiSelectedImageCandidate[] = [];
  const seenUrls = new Set<string>();
  const allUniqueUrls = new Set<string>();

  for (const fl of opts.floors) {
    for (const rawUrl of fl.imageUrls || []) {
      const u = rawUrl.trim();
      if (/^https?:\/\//i.test(u)) allUniqueUrls.add(u);
    }
  }
  if (opts.focusFloor?.imageUrls) {
    for (const rawUrl of opts.focusFloor.imageUrls) {
      const u = rawUrl.trim();
      if (/^https?:\/\//i.test(u)) allUniqueUrls.add(u);
    }
  }

  const pushFloorImages = (
    urls: string[] | undefined,
    floor: number,
    floorLabel: string,
    author: string
  ) => {
    if (!urls || urls.length === 0 || selected.length >= limit) return;
    for (const rawUrl of urls) {
      if (selected.length >= limit) break;
      const url = rawUrl.trim();
      if (!/^https?:\/\//i.test(url) || seenUrls.has(url)) continue;
      seenUrls.add(url);
      selected.push({ url, floor, floorLabel, author });
    }
  };

  // Priority 1: Explicitly mentioned floor numbers (e.g. 22楼 / #187)
  const mentionedFloors = extractMentionedFloorsFromQuestion(opts.question);
  for (const targetFloor of mentionedFloors) {
    const matched = opts.floors.find((f) => f.floor === targetFloor);
    if (matched) {
      pushFloorImages(matched.imageUrls, matched.floor, matched.floorLabel, matched.author);
    }
  }

  // Priority 2: Explicitly mentioned author IDs (e.g. TIEMPO123)
  const mentionedAuthors = findMentionedAuthorsInQuestion(opts.question, opts.floors);
  if (mentionedAuthors.length > 0) {
    const authorSet = new Set(mentionedAuthors.map((a) => a.toLowerCase()));
    for (const fl of opts.floors) {
      if (selected.length >= limit) break;
      if (authorSet.has((fl.author || '').trim().toLowerCase())) {
        pushFloorImages(fl.imageUrls, fl.floor, fl.floorLabel, fl.author);
      }
    }
  }

  // Priority 3: Explicitly focused floor (if any)
  if (opts.focusFloor?.imageUrls?.length) {
    pushFloorImages(
      opts.focusFloor.imageUrls,
      -1,
      opts.focusFloor.floorLabel,
      opts.focusFloor.author
    );
  }

  // Priority 4: OP floor images
  if (opts.floors[0]) {
    pushFloorImages(
      opts.floors[0].imageUrls,
      opts.floors[0].floor,
      opts.floors[0].floorLabel,
      opts.floors[0].author
    );
  }

  // Priority 5: Remaining thread floors with images (fills up to limit = 12)
  for (const fl of opts.floors) {
    if (selected.length >= limit) break;
    pushFloorImages(fl.imageUrls, fl.floor, fl.floorLabel, fl.author);
  }

  // Collect floor numbers that still had unselected images (for transparent notice)
  const omittedFloors: number[] = [];
  for (const fl of opts.floors) {
    const hasUnselected = (fl.imageUrls || []).some((rawUrl) => {
      const u = rawUrl.trim();
      return /^https?:\/\//i.test(u) && !seenUrls.has(u);
    });
    if (hasUnselected && !omittedFloors.includes(fl.floor)) {
      omittedFloors.push(fl.floor);
    }
  }

  return {
    selected,
    omittedFloors: omittedFloors.slice(0, 8),
    totalThreadImages: allUniqueUrls.size,
  };
}

function extractFloorNumbersFromText(text: string): number[] {
  const found: number[] = [];
  const regex = /#(\d+)|(\d+)楼/g;
  let m: RegExpExecArray | null;
  while ((m = regex.exec(text)) !== null) {
    const n = Number(m[1] || m[2]);
    if (Number.isInteger(n) && n >= 0 && !found.includes(n)) {
      found.push(n);
    }
  }
  return found.slice(0, 4);
}

function parseFloorNumberValue(raw: unknown): number | null {
  if (typeof raw === 'number') {
    return Number.isInteger(raw) && raw >= 0 ? raw : null;
  }
  if (typeof raw === 'string') {
    const trimmed = raw.trim();
    if (!trimmed) return null;
    if (trimmed === '0' || /^#?0$/.test(trimmed)) return 0;
    const m = trimmed.match(/^#?(\d{1,6})(?:楼)?$/);
    if (!m) return null;
    const n = Number(m[1]);
    return Number.isInteger(n) && n >= 0 ? n : null;
  }
  return null;
}

function stripTrailingCommasOutsideStrings(src: string): string {
  let out = '';
  let inString = false;
  let escaped = false;
  for (let i = 0; i < src.length; i++) {
    const ch = src[i];
    if (inString) {
      out += ch;
      if (escaped) {
        escaped = false;
      } else if (ch === '\\') {
        escaped = true;
      } else if (ch === '"') {
        inString = false;
      }
      continue;
    }
    if (ch === '"') {
      inString = true;
      out += ch;
      continue;
    }
    if (ch === ',') {
      let j = i + 1;
      while (j < src.length && /\s/.test(src[j])) {
        j++;
      }
      if (j < src.length && (src[j] === '}' || src[j] === ']')) {
        // Drop trailing comma outside string literals only
        continue;
      }
    }
    out += ch;
  }
  return out;
}

function sanitizeDirtyJson(raw: string): string {
  // Escape unescaped 0x00-0x1F control chars inside JSON strings without mutating string contents
  let out = '';
  let inString = false;
  let escaped = false;
  for (let i = 0; i < raw.length; i++) {
    const ch = raw[i];
    const code = raw.charCodeAt(i);
    if (inString) {
      if (escaped) {
        out += ch;
        escaped = false;
        continue;
      }
      if (ch === '\\') {
        out += ch;
        escaped = true;
        continue;
      }
      if (ch === '"') {
        inString = false;
        out += ch;
        continue;
      }
      if (code < 0x20) {
        if (ch === '\n') out += '\\n';
        else if (ch === '\r') {
          if (raw[i + 1] !== '\n') out += '\\r';
        } else if (ch === '\t') out += '\\t';
        else if (ch === '\b') out += '\\b';
        else if (ch === '\f') out += '\\f';
        else out += `\\u${code.toString(16).padStart(4, '0')}`;
        continue;
      }
      out += ch;
    } else {
      if (ch === '"') inString = true;
      out += ch;
    }
  }
  return stripTrailingCommasOutsideStrings(out);
}

function repairTruncatedJson(sanitized: string): string | null {
  const start = sanitized.indexOf('{');
  if (start < 0) return null;
  const src = sanitized.slice(start).trim();
  if (!src) return null;

  const stack: string[] = [];
  let inString = false;
  let escaped = false;
  let lastValidClosedIdx = -1;

  for (let i = 0; i < src.length; i++) {
    const ch = src[i];
    if (inString) {
      if (escaped) {
        escaped = false;
      } else if (ch === '\\') {
        escaped = true;
      } else if (ch === '"') {
        inString = false;
      }
      continue;
    }
    if (ch === '"') {
      inString = true;
    } else if (ch === '{' || ch === '[') {
      stack.push(ch);
    } else if (ch === '}' || ch === ']') {
      const top = stack[stack.length - 1];
      if ((ch === '}' && top === '{') || (ch === ']' && top === '[')) {
        stack.pop();
        lastValidClosedIdx = i;
      }
    }
  }

  const candidates: string[] = [];

  let c1 = src;
  if (inString) {
    c1 = c1.replace(/\\+$/, '') + '"';
  }
  c1 = c1
    .replace(/,\s*"[^"]*"\s*:\s*$/, '')
    .replace(/,\s*"[^"]*"\s*$/, '')
    .replace(/[:,]\s*$/, '');
  const closeStack1: string[] = [];
  let inStr1 = false;
  let esc1 = false;
  for (let i = 0; i < c1.length; i++) {
    const ch = c1[i];
    if (inStr1) {
      if (esc1) esc1 = false;
      else if (ch === '\\') esc1 = true;
      else if (ch === '"') inStr1 = false;
    } else if (ch === '"') {
      inStr1 = true;
    } else if (ch === '{') {
      closeStack1.push('}');
    } else if (ch === '[') {
      closeStack1.push(']');
    } else if (ch === '}' || ch === ']') {
      closeStack1.pop();
    }
  }
  candidates.push(c1.replace(/,\s*$/, '') + closeStack1.reverse().join(''));

  if (lastValidClosedIdx > 0 && lastValidClosedIdx < src.length - 1) {
    const c2 = src.slice(0, lastValidClosedIdx + 1).replace(/,\s*$/, '');
    const closeStack2: string[] = [];
    let inStr2 = false;
    let esc2 = false;
    for (let i = 0; i < c2.length; i++) {
      const ch = c2[i];
      if (inStr2) {
        if (esc2) esc2 = false;
        else if (ch === '\\') esc2 = true;
        else if (ch === '"') inStr2 = false;
      } else if (ch === '"') {
        inStr2 = true;
      } else if (ch === '{') {
        closeStack2.push('}');
      } else if (ch === '[') {
        closeStack2.push(']');
      } else if (ch === '}' || ch === ']') {
        closeStack2.pop();
      }
    }
    candidates.push(c2 + closeStack2.reverse().join(''));
  }

  for (const cand of candidates) {
    try {
      const cleaned = stripTrailingCommasOutsideStrings(cand);
      JSON.parse(cleaned);
      return cleaned;
    } catch {
      // try next repair strategy
    }
  }
  return null;
}

function tryParseSummaryObject(rawText: string): Record<string, unknown> | null {
  const stripped = stripThinkTags(rawText)
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();

  const firstBrace = stripped.indexOf('{');
  if (firstBrace < 0) return null;
  const lastBrace = stripped.lastIndexOf('}');
  const jsonSlice =
    lastBrace > firstBrace ? stripped.slice(firstBrace, lastBrace + 1) : stripped.slice(firstBrace);

  try {
    const obj = JSON.parse(jsonSlice);
    if (obj && typeof obj === 'object') return obj as Record<string, unknown>;
  } catch {
    // continue
  }

  const sanitizedFull = sanitizeDirtyJson(stripped.slice(firstBrace));
  const sanitizedSlice = sanitizeDirtyJson(jsonSlice);
  try {
    const obj = JSON.parse(sanitizedSlice);
    if (obj && typeof obj === 'object') return obj as Record<string, unknown>;
  } catch {
    // continue
  }

  const repaired = repairTruncatedJson(sanitizedFull);
  if (repaired) {
    try {
      const obj = JSON.parse(repaired);
      if (obj && typeof obj === 'object') return obj as Record<string, unknown>;
    } catch {
      // continue
    }
  }

  const conclusionM = sanitizedFull.match(/"conclusion"\s*:\s*"((?:[^"\\]|\\.)*)"/);
  if (conclusionM) {
    let conclusion = conclusionM[1];
    try {
      conclusion = JSON.parse(`"${conclusionM[1]}"`);
    } catch {
      // keep raw
    }
    const bullets: Array<{ text: string; floors: number[] }> = [];
    const bulletRe = /"text"\s*:\s*"((?:[^"\\]|\\.)*)"\s*,\s*"floors"\s*:\s*\[([^\]]*)\]/g;
    let bm: RegExpExecArray | null;
    while ((bm = bulletRe.exec(sanitizedFull)) !== null) {
      let text = bm[1];
      try {
        text = JSON.parse(`"${bm[1]}"`);
      } catch {
        // keep
      }
      const floors = bm[2]
        .split(',')
        .map((token) => parseFloorNumberValue(token.replace(/^["'\s]+|["'\s]+$/g, '')))
        .filter((n): n is number => n !== null);
      if (text.trim()) bullets.push({ text, floors });
    }
    return { conclusion, bullets, stances: [], jargons: [], suggestedQuestions: [] };
  }

  return null;
}

export function parseThreadSummaryJson(rawText: string): AiThreadSummaryData {
  const stripped = stripThinkTags(rawText)
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();

  const parsed = tryParseSummaryObject(stripped);
  if (parsed) {
    const conclusion =
      typeof parsed.conclusion === 'string' && parsed.conclusion.trim()
        ? stripHtmlTags(parsed.conclusion)
        : '';

    const rawBullets = Array.isArray(parsed.bullets) ? parsed.bullets : [];
    const bullets: AiSummaryBullet[] = rawBullets
      .map((item) => {
        if (typeof item === 'string' && item.trim()) {
          const clean = stripHtmlTags(item);
          return clean ? { text: clean, floors: extractFloorNumbersFromText(clean) } : null;
        }
        if (item && typeof item === 'object') {
          const obj = item as Record<string, unknown>;
          const text = stripHtmlTags(String(obj.text || obj.point || ''));
          if (!text) return null;
          const floors = Array.isArray(obj.floors)
            ? obj.floors
                .map((n) => parseFloorNumberValue(n))
                .filter((n): n is number => n !== null)
            : extractFloorNumbersFromText(text);
          return { text, floors: Array.from(new Set(floors)).slice(0, 4) };
        }
        return null;
      })
      .filter((x): x is AiSummaryBullet => x !== null)
      .slice(0, 6);

    const rawStances = Array.isArray(parsed.stances) ? parsed.stances : [];
    const stances: AiSummaryStance[] = rawStances
      .map((item) => {
        if (!item || typeof item !== 'object') return null;
        const obj = item as Record<string, unknown>;
        const label = stripHtmlTags(String(obj.label || obj.side || ''));
        if (!label) return null;
        const pctNum = Number(obj.percent);
        const percent = Number.isFinite(pctNum)
          ? Math.max(0, Math.min(100, Math.round(pctNum)))
          : 0;
        const detail = stripHtmlTags(String(obj.detail || ''));
        return { label, percent, detail };
      })
      .filter((x): x is AiSummaryStance => x !== null)
      .slice(0, 4);

    const rawJargons = Array.isArray(parsed.jargons) ? parsed.jargons : [];
    const jargons: AiSummaryJargon[] = rawJargons
      .map((item) => {
        if (!item || typeof item !== 'object') return null;
        const obj = item as Record<string, unknown>;
        const term = stripHtmlTags(String(obj.term || obj.word || ''));
        const explain = stripHtmlTags(String(obj.explain || obj.meaning || ''));
        if (!term || !explain) return null;
        return { term, explain };
      })
      .filter((x): x is AiSummaryJargon => x !== null)
      .slice(0, 6);

    const rawSuggested = Array.isArray(parsed.suggestedQuestions)
      ? parsed.suggestedQuestions
      : Array.isArray(parsed.followUpQuestions)
        ? parsed.followUpQuestions
        : [];
    const suggestedQuestions = Array.from(
      new Set(
        rawSuggested
          .map((q) => (typeof q === 'string' ? stripHtmlTags(q) : ''))
          .filter((q) => q.length >= 4 && q.length <= 32)
      )
    ).slice(0, 4);

    if (conclusion || bullets.length > 0) {
      return {
        conclusion: conclusion || bullets[0]?.text || '已完成本帖内容归纳。',
        bullets,
        stances,
        jargons,
        suggestedQuestions,
      };
    }
  }

  const plainLines = stripped
    .split(/\r?\n/)
    .map((l) => stripHtmlTags(l.replace(/^[-*•\d.)\s]+/, '')))
    .filter(Boolean);

  return {
    conclusion: plainLines[0] || stripHtmlTags(stripped).slice(0, 180) || '已完成本帖内容归纳。',
    bullets: plainLines.slice(1, 5).map((line) => ({
      text: line,
      floors: extractFloorNumbersFromText(line),
    })),
    stances: [],
    jargons: [],
    suggestedQuestions: [],
  };
}

/**
 * Normalizes multi-turn chat history before appending the current user question:
 * - Drops empty/invalid turns
 * - Merges consecutive same-role messages (prevents Anthropic/Google HTTP 400)
 * - Ensures the first message is always `user`
 * - Enforces turn count and total character budget to prevent 32K context overflow
 */
export function normalizeChatHistory(
  history: AiChatMessage[],
  opts?: { maxMessages?: number; maxTotalChars?: number }
): AiChatMessage[] {
  const maxMessages = Math.max(0, opts?.maxMessages ?? 8);
  const maxTotalChars = Math.max(500, opts?.maxTotalChars ?? 8000);
  if (maxMessages === 0 || !Array.isArray(history) || history.length === 0) return [];

  const merged: AiChatMessage[] = [];
  for (const raw of history) {
    if (!raw || (raw.role !== 'user' && raw.role !== 'assistant')) continue;
    const content = typeof raw.content === 'string' ? raw.content.trim() : '';
    const images = raw.images && raw.images.length > 0 ? raw.images : undefined;
    if (!content && !images) continue;

    const prev = merged[merged.length - 1];
    if (prev && prev.role === raw.role) {
      const combinedContent = [prev.content, content].filter(Boolean).join('\n\n');
      const combinedImages =
        prev.images || images ? [...(prev.images || []), ...(images || [])] : undefined;
      merged[merged.length - 1] = {
        role: prev.role,
        content: combinedContent,
        images: combinedImages,
      };
    } else {
      merged.push({ role: raw.role, content, images });
    }
  }

  let sliced = merged.slice(-maxMessages);
  while (sliced.length > 0 && sliced[0].role !== 'user') {
    sliced = sliced.slice(1);
  }

  // Keep most recent turns within total character budget
  const kept: AiChatMessage[] = [];
  let usedChars = 0;
  for (let i = sliced.length - 1; i >= 0; i--) {
    const msg = sliced[i];
    const remaining = maxTotalChars - usedChars;
    if (remaining <= 0) break;
    if (msg.content.length <= remaining) {
      kept.unshift(msg);
      usedChars += msg.content.length;
    } else if (kept.length === 0) {
      kept.unshift({
        ...msg,
        content: msg.content.slice(0, remaining),
      });
      usedChars = maxTotalChars;
      break;
    } else {
      break;
    }
  }

  while (kept.length > 0 && kept[0].role !== 'user') {
    kept.shift();
  }

  return kept;
}

export async function summarizeThreadWithAi(opts: {
  endpoint: AiRuntimeEndpoint;
  communityName: string;
  boardName?: string;
  title: string;
  floors: AiThreadFloorInput[];
  maxFloors?: number;
  images?: AiImageInput[];
  imageManifestNote?: string;
  signal?: AbortSignal;
  fetchImpl?: typeof fetch;
}): Promise<{ data: AiThreadSummaryData; includedCount: number }> {
  const { contextText, includedCount } = buildThreadContextText({
    communityName: opts.communityName,
    boardName: opts.boardName,
    title: opts.title,
    floors: opts.floors,
    maxFloors: opts.maxFloors,
  });

  const systemPrompt = [
    `你是${opts.communityName}论坛的高效省流助手。请严格只输出一段合法 JSON（不要 Markdown 代码块，不要多余前后缀），字段结构如下：`,
    '{',
    '  "conclusion": "一句话说清帖子核心问题和楼内主流结论（40~80字）",',
    '  "bullets": [{"text": "干货/关键事实或要点（精炼）", "floors": [0, 14]}],',
    '  "stances": [{"label": "主要观点或阵营简称", "percent": 60, "detail": "一句话说明该观点理由"}],',
    '  "jargons": [{"term": "帖中出现的黑话/缩写/专有名词", "explain": "大白话解释"}],',
    '  "suggestedQuestions": ["紧扣本帖内容、读者最想接着追问的短问题1（≤16字）", "短问题2（≤16字）", "短问题3（≤16字）"]',
    '}',
    '硬性要求：',
    '1. 所有 JSON 字段的文本内容必须严格使用简体中文输出（严禁使用英文总结，原帖专有名词/缩写除外）；',
    '2. bullets 给 3~4 条；stances 给 2~3 条且 percent 总和为 100；jargons 若帖中无黑话或术语可返回空数组 []；',
    '3. suggestedQuestions 给 2~3 条贴合本帖实际话题的中文短问题；floors 填阿拉伯楼层号；',
    '4. 务必确保输出完整且合法的 JSON（字符串内不要直接换行）。',
  ].join('\n');

  const userContent = [
    '请使用简体中文快速省流总结以下帖子内容（严格按 JSON 格式输出）：',
    opts.imageManifestNote ? `\n${opts.imageManifestNote}` : '',
    `\n${contextText}`,
  ]
    .filter(Boolean)
    .join('\n');

  const res = await callAiChat({
    ...opts.endpoint,
    systemPrompt,
    messages: [
      {
        role: 'user',
        content: userContent,
        images: opts.images && opts.images.length > 0 ? opts.images : undefined,
      },
    ],
    maxTokens: 4096,
    expectJson: true,
    signal: opts.signal,
    fetchImpl: opts.fetchImpl,
  });

  const parsed = parseThreadSummaryJson(res.text);
  return {
    data: {
      ...parsed,
      latencyMs: res.latencyMs,
      model: res.model,
    },
    includedCount,
  };
}

export async function askThreadWithAi(opts: {
  endpoint: AiRuntimeEndpoint;
  communityName: string;
  boardName?: string;
  title: string;
  floors: AiThreadFloorInput[];
  maxFloors?: number;
  history: AiChatMessage[];
  question: string;
  images?: AiImageInput[];
  imageManifestNote?: string;
  focusFloorNote?: string;
  signal?: AbortSignal;
  fetchImpl?: typeof fetch;
}): Promise<AiChatResponse> {
  const priorityAuthors = findMentionedAuthorsInQuestion(opts.question, opts.floors);
  const priorityFloors = extractMentionedFloorsFromQuestion(opts.question);
  const { contextText } = buildThreadContextText({
    communityName: opts.communityName,
    boardName: opts.boardName,
    title: opts.title,
    floors: opts.floors,
    maxFloors: opts.maxFloors,
    priorityAuthors,
    priorityFloors,
  });

  const systemPrompt = [
    `你是${opts.communityName}贴内阅读助手，负责结合当前帖子楼层（和附带配图）准确、简洁地回答用户提问。`,
    '回答要求：',
    '1. 必须全程严格使用简体中文清晰分段回答（严禁擅自切换英文，除非用户明确要求）；',
    '2. 优先依据帖内事实与随消息附带的配图内容回答，引用具体楼层时统一标注为 #数字 格式（如 #6、#14、#23），方便客户端生成可跳转楼层标签；',
    '3. 若用户询问某位 ID 在本帖的发言或观点，请把该用户在本帖出现的所有楼层按顺序逐层列出，每一层都务必标出对应 #楼号；若随消息附带了该楼层的配图，请一并结合图片内容描述清楚；',
    '4. 若帖内没提到或当前未抓取到对应楼层/配图，如实说明后再结合常识补充。',
    '',
    '以下是当前帖子上下文：',
    contextText,
    opts.focusFloorNote ? `\n【用户特别关注的楼层】\n${stripHtmlTags(opts.focusFloorNote)}` : '',
    opts.imageManifestNote ? `\n${opts.imageManifestNote}` : '',
  ].join('\n');

  const normalizedHistory = normalizeChatHistory(opts.history, {
    maxMessages: 8,
    maxTotalChars: 8000,
  });
  const currentQuestion = opts.question.trim();
  const currentImages = opts.images && opts.images.length > 0 ? opts.images : undefined;

  const messages: AiChatMessage[] = [...normalizedHistory];
  const lastMsg = messages[messages.length - 1];
  if (lastMsg && lastMsg.role === 'user') {
    // Avoid consecutive `user` turns (e.g. after a failed previous request)
    if (lastMsg.content === currentQuestion) {
      messages[messages.length - 1] = {
        role: 'user',
        content: currentQuestion,
        images: currentImages ?? lastMsg.images,
      };
    } else {
      messages[messages.length - 1] = {
        role: 'user',
        content: [lastMsg.content, currentQuestion].filter(Boolean).join('\n\n'),
        images: currentImages ?? lastMsg.images,
      };
    }
  } else {
    messages.push({
      role: 'user',
      content: currentQuestion,
      images: currentImages,
    });
  }

  return callAiChat({
    ...opts.endpoint,
    systemPrompt,
    messages,
    maxTokens: 4096,
    signal: opts.signal,
    fetchImpl: opts.fetchImpl,
  });
}

export async function polishReplyWithAi(opts: {
  endpoint: AiRuntimeEndpoint;
  community: 'nga' | 'tieba';
  style: AiPolishStyle;
  draft: string;
  threadTitle?: string;
  quotePreview?: string;
  signal?: AbortSignal;
  fetchImpl?: typeof fetch;
}): Promise<AiChatResponse> {
  const cleanDraft = opts.draft.trim();
  if (!cleanDraft) {
    throw new AiRequestError('请先在回复框里输入几句草稿，再点 AI 润色');
  }

  const communityLabel = opts.community === 'nga' ? 'NGA 玩家社区' : '百度贴吧';
  const styleDesc: Record<AiPolishStyle, string> = {
    concise: '大幅精简冗余废话，保留核心意思，直白好读，字数压缩到更短。',
    polite: '语气诚恳友善、礼貌自然，适合求助帖或和平交流，不显得生硬奉承。',
    veteran:
      '改成尖锐接地气的「阴阳怪气」坛友口语反讽风格：1) 先用大白话直接点破对方的小心思、双标或逻辑漏洞，再紧跟一句反问或对比回旋镖拆台；2) 全程真人短平快口语，控制在 1~2 句话内，不长篇大论；3) 严禁 AI 腔和书面客套（绝对不用破折号“——”，不用“不得不说/真有远见/确实/替您规划/格局打开/某种程度上”等书面词）；4) 严禁脏话粗口、人身诅咒及地域/群体歧视攻击，只针对言论逻辑犀利回怼。',
    structured: '把观点、论据或问题整理成清晰的 1/2/3 条理结构，重点突出、逻辑清楚，方便楼主和坛友一眼看懂。',
  };

  const systemPrompt = [
    `你是${communityLabel}的回帖润色助手。请严格遵循要求改写用户的回复草稿：`,
    `- 目标风格：${styleDesc[opts.style]}`,
    '- 必须使用简体中文输出改写正文（保留原文中的英文专有名词/缩写和 BBCode/表情标签）。',
    '- 严禁编造用户没说过的事实。',
    '- 只直接输出改写后的回复正文，不要加引号，不要写“改写如下：”等解释前缀。',
  ].join('\n');

  const contextLines = [
    opts.threadTitle ? `帖子标题：${opts.threadTitle}` : '',
    opts.quotePreview ? `正在回复的引用内容：${opts.quotePreview}` : '',
    `用户原始草稿：\n${cleanDraft}`,
  ].filter(Boolean);

  return callAiChat({
    ...opts.endpoint,
    systemPrompt,
    messages: [{ role: 'user', content: contextLines.join('\n\n') }],
    maxTokens: 2048,
    timeoutMs: 30000,
    signal: opts.signal,
    fetchImpl: opts.fetchImpl,
  });
}

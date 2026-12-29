import assert from 'node:assert/strict';
import Module from 'node:module';
import test from 'node:test';

import {
  AI_PROVIDERS,
  clampAiFloorLimit,
  createProfileSlotKey,
  DEFAULT_AI_PROFILES,
  getActiveRoute,
  getProviderById,
  isModelVisionCapable,
  makeSlotKey,
  resolveProfileSlotKey,
  resolveSlotModelValue,
  stripLegacyBuiltInProfiles,
} from '../src/constants/aiProviders';
import {
  AiRequestError,
  buildAnthropicMessagesUrl,
  buildGoogleGenerateUrl,
  buildOpenAiChatUrl,
  buildOpenAiModelsUrl,
  buildThreadContextText,
  callAiChat,
  extractAllFloorRefsFromReply,
  extractMentionedFloorsFromQuestion,
  fetchProviderModels,
  findMentionedAuthorsInQuestion,
  formatFriendlyAiHttpError,
  normalizeChatHistory,
  normalizeOpenAiBaseUrl,
  parseThreadSummaryJson,
  polishReplyWithAi,
  redactSensitiveText,
  selectThreadImageCandidates,
  stripHtmlTags,
  stripThinkTags,
  summarizeThreadWithAi,
  testAiConnection,
} from '../src/services/aiAssistant';

test('providers include Volcengine subscription-first route and multi-route vendors', () => {
  assert.ok(AI_PROVIDERS.length >= 14);
  const volc = getProviderById('volcengine');
  const defRoute = getActiveRoute(volc);
  assert.equal(defRoute?.id, 'plan');
  assert.equal(defRoute?.baseUrl, 'https://ark.cn-beijing.volces.com/api/plan/v3');

  const kimi = getProviderById('moonshot');
  const kimiCode = getActiveRoute(kimi, 'kimi_code');
  assert.equal(kimiCode?.protocol, 'anthropic');
  assert.equal(kimiCode?.baseUrl, 'https://api.kimi.com/coding/');

  const minimax = getProviderById('minimax');
  assert.equal(getActiveRoute(minimax)?.baseUrl, 'https://api.minimaxi.com/v1');
  assert.equal(makeSlotKey('volcengine', 'plan'), 'volcengine::plan');
  assert.equal(makeSlotKey('google_ai_studio'), 'google_ai_studio');
});

test('URL normalization preserves versioned paths and supports custom LAN ports', () => {
  assert.equal(
    buildOpenAiChatUrl('https://ark.cn-beijing.volces.com/api/plan/v3'),
    'https://ark.cn-beijing.volces.com/api/plan/v3/chat/completions'
  );
  assert.equal(
    buildOpenAiChatUrl('https://open.bigmodel.cn/api/coding/paas/v4/'),
    'https://open.bigmodel.cn/api/coding/paas/v4/chat/completions'
  );
  assert.equal(
    buildOpenAiChatUrl('http://192.168.1.20:11434'),
    'http://192.168.1.20:11434/v1/chat/completions'
  );
  assert.equal(
    normalizeOpenAiBaseUrl('192.168.1.20:8080/v1/chat/completions'),
    'http://192.168.1.20:8080/v1'
  );
  assert.equal(
    buildOpenAiModelsUrl('http://127.0.0.1:11434/v1'),
    'http://127.0.0.1:11434/v1/models'
  );
  assert.equal(
    buildGoogleGenerateUrl('https://generativelanguage.googleapis.com/', 'gemini-4-hydrogen'),
    'https://generativelanguage.googleapis.com/v1beta/models/gemini-4-hydrogen:generateContent'
  );
  assert.equal(
    buildAnthropicMessagesUrl('https://api.kimi.com/coding/'),
    'https://api.kimi.com/coding/v1/messages'
  );
});

test('callAiChat handles Google, Anthropic, and OpenAI (optional key) protocols', async () => {
  // Google native + thought filter
  const googleRes = await callAiChat({
    protocol: 'google',
    baseUrl: 'https://generativelanguage.googleapis.com',
    apiKey: 'AIzaTestKey',
    model: 'gemini-3.6-flash',
    systemPrompt: 'sys',
    messages: [{ role: 'user', content: 'hello' }],
    fetchImpl: (async (url: string | URL | Request, init?: RequestInit) => {
      assert.ok(String(url).includes('/v1beta/models/gemini-3.6-flash:generateContent'));
      const headers = init?.headers as Record<string, string>;
      assert.equal(headers['x-goog-api-key'], 'AIzaTestKey');
      return new Response(
        JSON.stringify({
          candidates: [
            {
              content: {
                parts: [
                  { text: 'internal thought', thought: true },
                  { text: 'Google OK' },
                ],
              },
            },
          ],
        }),
        { status: 200 }
      );
    }) as typeof fetch,
  });
  assert.equal(googleRes.text, 'Google OK');

  // Anthropic native
  const claudeRes = await callAiChat({
    protocol: 'anthropic',
    baseUrl: 'https://api.anthropic.com',
    apiKey: 'sk-ant-test',
    model: 'claude-sonnet-4-5',
    messages: [{ role: 'user', content: 'hi' }],
    fetchImpl: (async (url: string | URL | Request, init?: RequestInit) => {
      assert.equal(String(url), 'https://api.anthropic.com/v1/messages');
      const headers = init?.headers as Record<string, string>;
      assert.equal(headers['x-api-key'], 'sk-ant-test');
      return new Response(
        JSON.stringify({ content: [{ type: 'text', text: 'Claude OK' }] }),
        { status: 200 }
      );
    }) as typeof fetch,
  });
  assert.equal(claudeRes.text, 'Claude OK');

  // OpenAI custom local port with empty optional key
  const localTest = await testAiConnection({
    protocol: 'openai',
    baseUrl: 'http://192.168.1.99:11434',
    apiKey: '',
    keyOptional: true,
    model: 'qwen2.5:14b',
    fetchImpl: (async (url: string | URL | Request, init?: RequestInit) => {
      assert.equal(String(url), 'http://192.168.1.99:11434/v1/chat/completions');
      const headers = init?.headers as Record<string, string>;
      assert.equal(headers.Authorization, undefined);
      return new Response(
        JSON.stringify({ choices: [{ message: { content: 'OK' } }] }),
        { status: 200 }
      );
    }) as typeof fetch,
  });
  assert.equal(localTest.ok, true);
  assert.equal(localTest.replyPreview, 'OK');
});

test('fetchProviderModels parses OpenAI and Google model lists cleanly', async () => {
  const models = await fetchProviderModels({
    protocol: 'google',
    baseUrl: 'https://generativelanguage.googleapis.com',
    apiKey: 'AIzaKey',
    fetchImpl: (async () =>
      new Response(
        JSON.stringify({
          models: [
            { name: 'models/gemini-4-hydrogen', supportedGenerationMethods: ['generateContent'] },
            { name: 'models/embedding-001', supportedGenerationMethods: ['embedContent'] },
          ],
        }),
        { status: 200 }
      )) as typeof fetch,
  });
  assert.deepEqual(models, ['gemini-4-hydrogen']);

  const oaiModels = await fetchProviderModels({
    protocol: 'openai',
    baseUrl: 'http://127.0.0.1:11434/v1',
    apiKey: '',
    keyOptional: true,
    fetchImpl: (async () =>
      new Response(JSON.stringify({ data: [{ id: 'qwen2.5:7b' }, { id: 'deepseek-r1:8b' }] }), {
        status: 200,
      })) as typeof fetch,
  });
  assert.deepEqual(oaiModels, ['qwen2.5:7b', 'deepseek-r1:8b']);
});

test('parseThreadSummaryJson parses fenced JSON and falls back gracefully on plain text', () => {
  const fenced = '```json\n{"conclusion":"双塔风冷完全压得住","bullets":[{"text":"BIOS 负压更凉快","floors":[14,31]}],"stances":[{"label":"风冷党","percent":70,"detail":"省心"}],"jargons":[{"term":"CO","explain":"曲线负压"}]}\n```';
  const parsed = parseThreadSummaryJson(fenced);
  assert.equal(parsed.conclusion, '双塔风冷完全压得住');
  assert.deepEqual(parsed.bullets[0].floors, [14, 31]);
  assert.equal(parsed.stances[0].percent, 70);
  assert.equal(parsed.jargons[0].term, 'CO');

  const fallback = parseThreadSummaryJson('核心结论：可以冲。\n1. 见 #8 实测数据\n2. 见 #19 避坑');
  assert.equal(fallback.conclusion, '核心结论：可以冲。');
  assert.deepEqual(fallback.bullets[0].floors, [8]);
});

test('buildThreadContextText respects floor cap and friendly HTTP error flags work', () => {
  const ctx = buildThreadContextText({
    communityName: 'NGA 玩家社区',
    boardName: '硬件区',
    title: '测试帖子',
    floors: [
      { floor: 0, floorLabel: '#0', author: '楼主', isOp: true, text: '主楼内容' },
      { floor: 1, floorLabel: '#1', author: '路人A', text: '一楼回复' },
      { floor: 2, floorLabel: '#2', author: '路人B', text: '二楼回复' },
    ],
    maxFloors: 2,
  });
  assert.equal(ctx.includedCount, 2);
  assert.ok(ctx.contextText.includes('#0 楼主[楼主]：主楼内容'));
  assert.ok(!ctx.contextText.includes('#2 路人B'));

  const err429 = formatFriendlyAiHttpError(429, 'quota exceeded');
  assert.equal(err429.isRateLimit, true);
  const err401 = formatFriendlyAiHttpError(401, 'invalid key');
  assert.equal(err401.isAuthError, true);
  const err413 = formatFriendlyAiHttpError(413, 'entity too large');
  assert.ok(err413.message.includes('413'));
});

test('config helpers clear demo presets, keep empty model, and support All-floors mode', () => {
  assert.equal(DEFAULT_AI_PROFILES.length, 0);
  const cleaned = stripLegacyBuiltInProfiles([
    { id: 'builtin_google', name: '谷歌官KEY', providerId: 'google_ai_studio', model: 'g', builtIn: true },
    { id: 'custom_1', name: '我的火山', providerId: 'volcengine', routeId: 'plan', model: 'doubao-seed-2.1' },
  ]);
  assert.equal(cleaned.length, 1);
  assert.equal(cleaned[0].id, 'custom_1');

  assert.equal(resolveSlotModelValue('', 'gemini-4-hydrogen'), '');
  assert.equal(resolveSlotModelValue(undefined, 'gemini-4-hydrogen'), 'gemini-4-hydrogen');

  assert.equal(clampAiFloorLimit(0), 0);
  assert.equal(clampAiFloorLimit(50), 50);
  assert.equal(clampAiFloorLimit(200), 120);
});

test('stripHtmlTags, floor/author extraction, priority context, and suggestedQuestions work', async () => {
  assert.equal(
    stripHtmlTags("噢，是BBC中文，<del class='gray'>什么内容不重要</del>&nbsp;直接划走"),
    '噢，是BBC中文，什么内容不重要 直接划走'
  );

  const summary = parseThreadSummaryJson(
    JSON.stringify({
      conclusion: '结论<b>清晰</b>',
      bullets: [{ text: '要点 <del>删掉</del>', floors: [0, 14] }],
      stances: [{ label: '主流', percent: 100, detail: '一致' }],
      jargons: [],
      suggestedQuestions: ['为什么都在反驳？', '14楼在怼什么？'],
    })
  );
  assert.equal(summary.conclusion, '结论清晰');
  assert.deepEqual(summary.suggestedQuestions, ['为什么都在反驳？', '14楼在怼什么？']);

  assert.deepEqual(extractMentionedFloorsFromQuestion('帮我看看 22楼 和 #45 的配图'), [22, 45]);
  assert.deepEqual(extractAllFloorRefsFromReply('他在 #6 和 23楼 都有发言，见 #6 补充'), [6, 23]);

  const manyFloors = Array.from({ length: 120 }, (_, i) => ({
    floor: i,
    floorLabel: i === 0 ? '#0(主楼)' : `#${i}`,
    author: i === 65 ? '欠债还奶' : `路人${i}`,
    isOp: i === 0,
    text: i === 65 ? '关键发言内容在此' : '占位讨论内容'.repeat(25),
  }));
  assert.deepEqual(findMentionedAuthorsInQuestion('总结一下 欠债还奶 说了啥', manyFloors), ['欠债还奶']);

  const ctx = buildThreadContextText({
    communityName: 'NGA 玩家社区',
    title: '高楼测试',
    floors: manyFloors,
    maxFloors: 0,
    maxTotalChars: 4500,
    priorityAuthors: ['欠债还奶'],
  });
  assert.ok(ctx.contextText.includes('#65 欠债还奶：关键发言内容在此'));
  assert.ok(ctx.contextText.includes('#0(主楼) 路人0[楼主]'));
  assert.ok(ctx.contextText.includes('#119 路人119'));

  let capturedSystem = '';
  await polishReplyWithAi({
    endpoint: {
      protocol: 'openai',
      baseUrl: 'https://api.example.com/v1',
      apiKey: 'sk-test',
      model: 'test-model',
    },
    community: 'nga',
    style: 'veteran',
    draft: '这不就是双标吗',
    fetchImpl: (async (_url: string | URL | Request, init?: RequestInit) => {
      const body = JSON.parse(String(init?.body || '{}'));
      capturedSystem = body.messages?.[0]?.content || '';
      return new Response(
        JSON.stringify({ choices: [{ message: { content: '说半天不就想双标嘛' } }] }),
        { status: 200 }
      );
    }) as typeof fetch,
  });
  assert.ok(capturedSystem.includes('阴阳怪气'));
  assert.ok(capturedSystem.includes('严禁 AI 腔'));
});

test('parseThreadSummaryJson repairs truncated reasoning JSON and never leaks raw JSON', () => {
  const truncated =
    '{"conclusion":"碧蓝航线新图标引发争议","bullets":[{"text":"主楼确认图源","floors":[0]},{"text":"质疑手指画崩","floors":[41,54]}],"stances":[{"label":"鉴AI派","percent":50,"detail":"手指\n怪怪的"}],"jargons":[{"term":"黄鸡","explain":"开发商"},';
  const parsed = parseThreadSummaryJson(truncated);
  assert.equal(parsed.conclusion, '碧蓝航线新图标引发争议');
  assert.equal(parsed.bullets.length, 2);
  assert.deepEqual(parsed.bullets[1].floors, [41, 54]);
  assert.equal(parsed.stances[0].label, '鉴AI派');
  assert.equal(parsed.jargons[0].term, '黄鸡');
  assert.ok(!parsed.conclusion.startsWith('{'));
});

test('selectThreadImageCandidates prioritizes mentioned floors and authors up to 12 and prompts lock Chinese', async () => {
  const floors = [
    { floor: 0, floorLabel: '#0(主楼)', author: '楼主', isOp: true, text: '主楼', imageUrls: ['https://a.com/op.jpg'] },
    { floor: 187, floorLabel: '#187', author: 'TIEMPO123', text: '', imageUrls: ['https://a.com/t1.jpg'] },
    { floor: 193, floorLabel: '#193', author: 'TIEMPO123', text: '配图', imageUrls: ['https://a.com/t2.jpg', 'https://a.com/t3.jpg'] },
    ...Array.from({ length: 12 }, (_, idx) => ({
      floor: 200 + idx,
      floorLabel: `#${200 + idx}`,
      author: `路人${idx}`,
      text: '路人图',
      imageUrls: [`https://a.com/other${idx}.jpg`],
    })),
  ];
  const res = selectThreadImageCandidates({
    floors,
    question: 'TIEMPO123 这个人在帖里都说了啥？',
    maxImages: 12,
  });
  assert.equal(res.selected.length, 12);
  assert.equal(res.selected[0].url, 'https://a.com/t1.jpg');
  assert.equal(res.selected[1].url, 'https://a.com/t2.jpg');
  assert.equal(res.selected[2].url, 'https://a.com/t3.jpg');
  assert.equal(res.selected[3].url, 'https://a.com/op.jpg');
  assert.ok(res.omittedFloors.length > 0);
  assert.equal(res.totalThreadImages, 16);

  let capturedBody: Record<string, unknown> = {};
  await summarizeThreadWithAi({
    endpoint: {
      protocol: 'openai',
      baseUrl: 'https://api.example.com/v1',
      apiKey: 'sk-test',
      model: 'glm-5.3-flash',
    },
    communityName: 'NGA 玩家社区',
    title: 'App Store icon test',
    floors: floors.slice(0, 2),
    fetchImpl: (async (_u: string | URL | Request, init?: RequestInit) => {
      capturedBody = JSON.parse(String(init?.body || '{}'));
      return new Response(
        JSON.stringify({
          choices: [{ message: { content: '{"conclusion":"中文结论","bullets":[],"stances":[],"jargons":[]}' } }],
        }),
        { status: 200 }
      );
    }) as typeof fetch,
  });
  assert.equal(capturedBody.max_tokens, 4096);
  const sysMsg = String((capturedBody.messages as Array<{ content: string }>)?.[0]?.content || '');
  assert.ok(sysMsg.includes('严格使用简体中文'));
});

type AiStorageModule = typeof import('../src/services/aiStorage');

async function loadAiStorageModuleInNode(): Promise<AiStorageModule> {
  const modInternals = Module as unknown as {
    _load: (request: string, parent: NodeModule | null, isMain: boolean) => unknown;
  };
  const originalLoad = modInternals._load;
  const memoryStore = new Map<string, string>();
  const asyncStorageStub = {
    getItem: async (k: string) => memoryStore.get(k) ?? null,
    setItem: async (k: string, v: string) => {
      memoryStore.set(k, v);
    },
    removeItem: async (k: string) => {
      memoryStore.delete(k);
    },
  };

  modInternals._load = function patchedLoad(
    request: string,
    parent: NodeModule | null,
    isMain: boolean
  ): unknown {
    if (request === 'expo-modules-core') {
      return { requireOptionalNativeModule: () => null };
    }
    if (request === '@react-native-async-storage/async-storage') {
      return { __esModule: true, default: asyncStorageStub };
    }
    if (request === 'react') {
      return {
        useEffect: () => undefined,
        useState: <T>(initial: T) => [initial, () => undefined] as const,
      };
    }
    return originalLoad.call(this, request, parent, isMain);
  };

  try {
    return await import('../src/services/aiStorage');
  } finally {
    modInternals._load = originalLoad;
  }
}

test('v1.5.0 Google Gemini requests emit Proto3 uppercase thinkingLevel LOW and sensible reasoning budgets', async () => {
  const capturedBodies: Record<string, Record<string, unknown>> = {};

  for (const model of ['gemini-3.6-flash', 'gemini-4-hydrogen', 'gemini-2.5-flash', 'gemini-2.5-pro']) {
    const res = await testAiConnection({
      protocol: 'google',
      baseUrl: 'https://generativelanguage.googleapis.com',
      apiKey: 'AIzaTestKey123456',
      model,
      fetchImpl: (async (_u: string | URL | Request, init?: RequestInit) => {
        capturedBodies[model] = JSON.parse(String(init?.body || '{}')) as Record<string, unknown>;
        return new Response(
          JSON.stringify({
            candidates: [{ content: { parts: [{ text: 'OK' }] } }],
          }),
          { status: 200 }
        );
      }) as typeof fetch,
    });
    assert.equal(res.ok, true);
  }

  const g36Gen = capturedBodies['gemini-3.6-flash'].generationConfig as Record<string, unknown>;
  assert.deepEqual(g36Gen.thinkingConfig, { thinkingLevel: 'LOW' });
  assert.equal(g36Gen.maxOutputTokens, 512);

  const g4Gen = capturedBodies['gemini-4-hydrogen'].generationConfig as Record<string, unknown>;
  assert.deepEqual(g4Gen.thinkingConfig, { thinkingLevel: 'LOW' });
  assert.equal(g4Gen.maxOutputTokens, 512);

  const g25FlashGen = capturedBodies['gemini-2.5-flash'].generationConfig as Record<string, unknown>;
  assert.deepEqual(g25FlashGen.thinkingConfig, { thinkingBudget: 0 });
  assert.equal(g25FlashGen.maxOutputTokens, 512);

  const g25ProGen = capturedBodies['gemini-2.5-pro'].generationConfig as Record<string, unknown>;
  assert.deepEqual(g25ProGen.thinkingConfig, { thinkingBudget: 128 });
  assert.equal(g25ProGen.maxOutputTokens, 512);

  // Fallback when a Gemini model rejects thinkingConfig with HTTP 400
  let geminiAttempts = 0;
  const fallbackRes = await testAiConnection({
    protocol: 'google',
    baseUrl: 'https://generativelanguage.googleapis.com',
    apiKey: 'AIzaTestKey123456',
    model: 'gemini-3.6-flash',
    fetchImpl: (async (_u: string | URL | Request, init?: RequestInit) => {
      geminiAttempts += 1;
      const body = JSON.parse(String(init?.body || '{}')) as {
        generationConfig?: Record<string, unknown>;
      };
      if (geminiAttempts === 1) {
        assert.deepEqual(body.generationConfig?.thinkingConfig, { thinkingLevel: 'LOW' });
        return new Response(
          JSON.stringify({ error: { message: 'thinkingConfig is not supported for this variant' } }),
          { status: 400 }
        );
      }
      assert.equal(body.generationConfig?.thinkingConfig, undefined);
      assert.ok(Number(body.generationConfig?.maxOutputTokens) >= 512);
      return new Response(
        JSON.stringify({ candidates: [{ content: { parts: [{ text: 'OK' }] } }] }),
        { status: 200 }
      );
    }) as typeof fetch,
  });
  assert.equal(geminiAttempts, 2);
  assert.equal(fallbackRes.ok, true);

  // OpenAI reasoning vs non-reasoning connection test budgets
  let reasoningBody: Record<string, unknown> = {};
  await testAiConnection({
    protocol: 'openai',
    baseUrl: 'https://api.openai.com/v1',
    apiKey: 'sk-test123456',
    model: 'o4-mini',
    fetchImpl: (async (_u: string | URL | Request, init?: RequestInit) => {
      reasoningBody = JSON.parse(String(init?.body || '{}')) as Record<string, unknown>;
      return new Response(
        JSON.stringify({ choices: [{ message: { content: 'OK' } }] }),
        { status: 200 }
      );
    }) as typeof fetch,
  });
  assert.equal(reasoningBody.max_completion_tokens, 512);
  assert.equal(reasoningBody.reasoning_effort, 'low');
  assert.equal(reasoningBody.max_tokens, undefined);

  let nonReasoningBody: Record<string, unknown> = {};
  await testAiConnection({
    protocol: 'openai',
    baseUrl: 'https://api.openai.com/v1',
    apiKey: 'sk-test123456',
    model: 'gpt-4o-mini',
    fetchImpl: (async (_u: string | URL | Request, init?: RequestInit) => {
      nonReasoningBody = JSON.parse(String(init?.body || '{}')) as Record<string, unknown>;
      return new Response(
        JSON.stringify({ choices: [{ message: { content: 'OK' } }] }),
        { status: 200 }
      );
    }) as typeof fetch,
  });
  assert.equal(nonReasoningBody.max_tokens, 128);
  assert.equal(nonReasoningBody.max_completion_tokens, undefined);
});

test('v1.5.0 stripThinkTags strips balanced <think>, leading orphan </think>, and unclosed trailing <think> without losing body text', async () => {
  assert.equal(
    stripThinkTags('<think>先分析问题\n列出依据</think>\n最终结论：双塔风冷够用。'),
    '最终结论：双塔风冷够用。'
  );
  assert.equal(
    stripThinkTags('<THINK mode="fast">隐藏1</THINK>前半段<think>隐藏2</think>后半段'),
    '前半段后半段'
  );
  // Pre-filled <think> template produces a leading orphan </think>
  assert.equal(
    stripThinkTags('首先检查楼层数据...\n确认无误。</think>\n\n最终结论：选方案 A 即可。'),
    '最终结论：选方案 A 即可。'
  );
  assert.equal(
    stripThinkTags('阶段1</think>阶段2</think>真正保留的正文'),
    '真正保留的正文'
  );
  // Unclosed trailing <think>
  assert.equal(
    stripThinkTags('已经生成的正文内容<think>半截被截断的思考'),
    '已经生成的正文内容'
  );
  assert.equal(stripThinkTags('没有任何标签的普通正文'), '没有任何标签的普通正文');

  // End-to-end callAiChat strips leading orphan </think> cleanly
  const chatRes = await callAiChat({
    protocol: 'openai',
    baseUrl: 'https://api.example.com/v1',
    apiKey: 'sk-test123456',
    model: 'deepseek-r1',
    messages: [{ role: 'user', content: '总结一下' }],
    fetchImpl: (async () =>
      new Response(
        JSON.stringify({
          choices: [{ message: { content: '内部推理过程...</think>\n核心回复正文' } }],
        }),
        { status: 200 }
      )) as typeof fetch,
  });
  assert.equal(chatRes.text, '核心回复正文');

  // Pure think-only output must throw AiRequestError rather than leaking internal thoughts
  await assert.rejects(
    () =>
      callAiChat({
        protocol: 'openai',
        baseUrl: 'https://api.example.com/v1',
        apiKey: 'sk-test123456',
        model: 'deepseek-r1',
        messages: [{ role: 'user', content: '总结一下' }],
        fetchImpl: (async () =>
          new Response(
            JSON.stringify({
              choices: [{ message: { content: '<think>一直在思考但没写正文</think>' } }],
            }),
            { status: 200 }
          )) as typeof fetch,
      }),
    (err: unknown) => err instanceof AiRequestError && err.message.includes('思考过程')
  );
});

test('v1.5.0 redactSensitiveText masks Cookie, Bearer tokens, API keys, query params, and URL userinfo', async () => {
  const cookieSecret = 'ngaCid+abc/12345=';
  const encodedCookieSecret = encodeURIComponent(cookieSecret);
  const rawLog = [
    `Cookie: ngaPassportUid=61363705; ngaPassportCid=${cookieSecret}; enc=${encodedCookieSecret}`,
    'Authorization: Bearer eyJhbGciOiJIUzI1NiJ9.supersecret.signature',
    'OpenAI: sk-proj-AbCdEf1234567890',
    'Anthropic: sk-ant-api03-SecretToken98765',
    'DashScope: sk-sp-998877665544',
    'OpenRouter: sk-or-v1-aabbccddeeff1122',
    'Google: AIzaSyD1234567890AbCdEfGh',
    'Query: https://api.example.com/v1?key=qSecret1&api_key=qSecret2&token=qSecret3&access_token=qSecret4&secret=qSecret5',
    'Userinfo: https://alice:hunter2@proxy.example.com/v1',
  ].join('\n');

  const redacted = redactSensitiveText(rawLog, [cookieSecret]);
  for (const leak of [
    cookieSecret,
    encodedCookieSecret,
    'eyJhbGciOiJIUzI1NiJ9',
    'sk-proj-AbCdEf1234567890',
    'sk-ant-api03-SecretToken98765',
    'sk-sp-998877665544',
    'sk-or-v1-aabbccddeeff1122',
    'AIzaSyD1234567890AbCdEfGh',
    'qSecret1',
    'qSecret2',
    'qSecret3',
    'qSecret4',
    'qSecret5',
    'alice:hunter2',
  ]) {
    assert.equal(redacted.includes(leak), false, `Expected secret "${leak}" to be redacted`);
  }
  assert.ok(redacted.includes('Bearer ***REDACTED***'));
  assert.ok(redacted.includes('https://***REDACTED***@proxy.example.com/v1'));

  // Upstream HTTP errors echoing secrets must be redacted before surfacing in AiRequestError
  const secretKey = 'sk-proj-RealUserSecretKey999';
  const friendlyErr = formatFriendlyAiHttpError(401, `Invalid Authorization: Bearer ${secretKey}`, [
    secretKey,
  ]);
  assert.equal(friendlyErr.message.includes(secretKey), false);
  assert.ok(friendlyErr.message.includes('***REDACTED***'));

  await assert.rejects(
    () =>
      callAiChat({
        protocol: 'openai',
        baseUrl: 'https://api.example.com/v1',
        apiKey: secretKey,
        model: 'gpt-4o-mini',
        messages: [{ role: 'user', content: 'hi' }],
        fetchImpl: (async () =>
          new Response(
            JSON.stringify({
              error: { message: `Rejected key ${secretKey} on https://u:p@api.example.com?key=abc999` },
            }),
            { status: 401 }
          )) as typeof fetch,
      }),
    (err: unknown) =>
      err instanceof AiRequestError &&
      err.isAuthError === true &&
      !err.message.includes(secretKey) &&
      !err.message.includes('u:p@') &&
      !err.message.includes('abc999')
  );
});

test('v1.5.0 AI host & URL validation handles colon ports, loopback/RFC1918/IPv6 boundaries, and rejects public HTTP or non-HTTP schemes', async () => {
  // 1. Allowed loopback & private LAN HTTP endpoints with colon ports (and scheme-less host:port)
  const allowedLocalEndpoints: Array<{ baseUrl: string; expectedPrefix: string }> = [
    { baseUrl: 'http://localhost:11434', expectedPrefix: 'http://localhost:11434/v1/chat/completions' },
    { baseUrl: 'localhost:11434', expectedPrefix: 'http://localhost:11434/v1/chat/completions' },
    { baseUrl: 'http://127.0.0.1:8080', expectedPrefix: 'http://127.0.0.1:8080/v1/chat/completions' },
    { baseUrl: 'http://[::1]:11434', expectedPrefix: 'http://[::1]:11434/v1/chat/completions' },
    { baseUrl: '[::1]:11434', expectedPrefix: 'http://[::1]:11434/v1/chat/completions' },
    { baseUrl: 'http://10.0.0.5:8000', expectedPrefix: 'http://10.0.0.5:8000/v1/chat/completions' },
    { baseUrl: 'http://172.16.0.1:8080', expectedPrefix: 'http://172.16.0.1:8080/v1/chat/completions' },
    { baseUrl: 'http://172.31.255.254:8080', expectedPrefix: 'http://172.31.255.254:8080/v1/chat/completions' },
    { baseUrl: 'http://192.168.1.50:11434', expectedPrefix: 'http://192.168.1.50:11434/v1/chat/completions' },
    { baseUrl: 'http://mac-studio.local:11434', expectedPrefix: 'http://mac-studio.local:11434/v1/chat/completions' },
    { baseUrl: 'http://[fd12:3456::1]:8080', expectedPrefix: 'http://[fd12:3456::1]:8080/v1/chat/completions' },
    // Scheme-less public host with explicit colon port upgrades to https:// (not misclassified as non-http scheme)
    { baseUrl: 'api.example.com:8443/v1', expectedPrefix: 'https://api.example.com:8443/v1/chat/completions' },
    // Accidentally pasted userinfo/query/hash is stripped before hitting fetchImpl
    {
      baseUrl: 'https://user:pass@api.example.com/v1?key=leak123#frag',
      expectedPrefix: 'https://api.example.com/v1/chat/completions',
    },
  ];

  for (const tc of allowedLocalEndpoints) {
    let seenUrl = '';
    const res = await callAiChat({
      protocol: 'openai',
      baseUrl: tc.baseUrl,
      apiKey: '',
      keyOptional: true,
      model: 'qwen2.5:7b',
      messages: [{ role: 'user', content: 'ping' }],
      fetchImpl: (async (url: string | URL | Request) => {
        seenUrl = String(url);
        return new Response(
          JSON.stringify({ choices: [{ message: { content: 'pong' } }] }),
          { status: 200 }
        );
      }) as typeof fetch,
    });
    assert.equal(seenUrl, tc.expectedPrefix, `Unexpected URL for input "${tc.baseUrl}"`);
    assert.equal(res.text, 'pong');
  }

  // 2. Rejected public HTTP hosts, out-of-range RFC1918 neighbors, fc/fd/fe80 public hostnames, and non-HTTP schemes
  const rejectedUrls = [
    'http://api.example.com/v1',
    'http://172.15.255.255:8080',
    'http://172.32.0.1:8080',
    'http://192.169.1.1:8080',
    'http://8.8.8.8:8080',
    'http://fc-gateway.example.com/v1',
    'http://fd-proxy.example.com/v1',
    'http://fe80-cdn.example.com/v1',
    'javascript:alert(1)',
    'file:///etc/passwd',
    'data:text/plain,hello',
    'ftp://127.0.0.1/v1',
  ];

  for (const badUrl of rejectedUrls) {
    let fetchCalled = false;
    await assert.rejects(
      () =>
        callAiChat({
          protocol: 'openai',
          baseUrl: badUrl,
          apiKey: 'sk-test123456',
          model: 'gpt-4o-mini',
          messages: [{ role: 'user', content: 'ping' }],
          fetchImpl: (async () => {
            fetchCalled = true;
            return new Response('{}', { status: 200 });
          }) as typeof fetch,
        }),
      (err: unknown) => err instanceof AiRequestError,
      `Expected URL "${badUrl}" to be rejected`
    );
    assert.equal(fetchCalled, false, `fetchImpl must NOT be invoked for rejected URL "${badUrl}"`);
  }

  // Also verify normalizeChatHistory merges consecutive same-role messages and starts with user
  const normalizedHist = normalizeChatHistory([
    { role: 'assistant', content: '前导助手消息应被丢弃' },
    { role: 'user', content: '问题1' },
    { role: 'user', content: '补充问题1' },
    { role: 'assistant', content: '回答1' },
  ]);
  assert.equal(normalizedHist.length, 2);
  assert.equal(normalizedHist[0].role, 'user');
  assert.equal(normalizedHist[0].content, '问题1\n\n补充问题1');
  assert.equal(normalizedHist[1].role, 'assistant');
});

test('v1.5.0 applyProfileToConfig & updateActiveSlotInConfig isolate saved profile slots without cross-contamination', async () => {
  const {
    applyProfileToConfig,
    createDefaultAiConfig,
    isSafeRemoteImageUrl,
    mergeHydratedConfig,
    resolveEffectiveAiRuntime,
    updateActiveSlotInConfig,
  } = await loadAiStorageModuleInNode();

  const slotA = createProfileSlotKey('openai_custom', undefined, 'prof_a');
  const slotB = createProfileSlotKey('openai_custom', undefined, 'prof_b');
  assert.notEqual(slotA, slotB);
  assert.equal(
    resolveProfileSlotKey({ id: 'prof_a', providerId: 'openai_custom', keySlotId: slotA }),
    slotA
  );

  let cfg = createDefaultAiConfig();
  cfg = {
    ...cfg,
    activeProviderId: 'openai_custom',
    slots: {
      ...cfg.slots,
      openai_custom: {
        apiKey: 'sk-shared-base-key',
        customUrl: 'https://base.example.com/v1',
        model: 'base-model',
        recentModels: ['base-model'],
        fetchedModels: [],
      },
      [slotA]: {
        apiKey: 'sk-initial-a',
        customUrl: 'https://a.example.com/v1',
        model: 'model-a',
        recentModels: [],
        fetchedModels: [],
      },
      [slotB]: {
        apiKey: 'sk-initial-b',
        customUrl: 'https://b.example.com/v1',
        model: 'model-b',
        recentModels: [],
        fetchedModels: [],
      },
    },
    profiles: [
      {
        id: 'prof_a',
        name: '公司代理 A',
        providerId: 'openai_custom',
        keySlotId: slotA,
        model: 'model-a',
        customUrl: 'https://a.example.com/v1',
      },
      {
        id: 'prof_b',
        name: '本地代理 B',
        providerId: 'openai_custom',
        keySlotId: slotB,
        model: 'model-b',
        customUrl: 'https://b.example.com/v1',
      },
      // Legacy profile without explicit keySlotId must get an isolated slot on activation
      {
        id: 'prof_legacy',
        name: '旧版预设 C',
        providerId: 'openai_custom',
        model: 'model-legacy',
        customUrl: 'https://legacy.example.com/v1',
      },
    ],
  };

  // Switch to Profile A and mutate its key/url/model via updateActiveSlotInConfig
  cfg = applyProfileToConfig(cfg, 'prof_a');
  cfg = updateActiveSlotInConfig(cfg, {
    apiKey: 'sk-updated-a',
    customUrl: 'https://a-new.example.com/v1',
    model: 'model-a-v2',
  });

  // Switch to Profile B and mutate its key/url/model independently
  cfg = applyProfileToConfig(cfg, 'prof_b');
  cfg = updateActiveSlotInConfig(cfg, {
    apiKey: 'sk-updated-b',
    customUrl: 'https://b-new.example.com/v1',
    model: 'model-b-v2',
  });

  const runtimeB = resolveEffectiveAiRuntime(cfg);
  assert.equal(runtimeB.slotKey, slotB);
  assert.equal(runtimeB.apiKey, 'sk-updated-b');
  assert.equal(runtimeB.baseUrl, 'https://b-new.example.com/v1');
  assert.equal(runtimeB.model, 'model-b-v2');

  // Switch back to Profile A -> zero leakage from Profile B
  cfg = applyProfileToConfig(cfg, 'prof_a');
  const runtimeA = resolveEffectiveAiRuntime(cfg);
  assert.equal(runtimeA.slotKey, slotA);
  assert.equal(runtimeA.apiKey, 'sk-updated-a');
  assert.equal(runtimeA.baseUrl, 'https://a-new.example.com/v1');
  assert.equal(runtimeA.model, 'model-a-v2');

  // Provider base slot must remain completely untouched
  assert.equal(cfg.slots.openai_custom.apiKey, 'sk-shared-base-key');
  assert.equal(cfg.slots.openai_custom.customUrl, 'https://base.example.com/v1');
  assert.equal(cfg.slots.openai_custom.model, 'base-model');

  // Activating legacy profile materializes an isolated slot and editing it does NOT overwrite base slot
  cfg = applyProfileToConfig(cfg, 'prof_legacy');
  const legacyRuntimeBefore = resolveEffectiveAiRuntime(cfg);
  assert.ok(legacyRuntimeBefore.slotKey.includes('::profile::prof_legacy'));
  assert.equal(legacyRuntimeBefore.apiKey, 'sk-shared-base-key');
  cfg = updateActiveSlotInConfig(cfg, { apiKey: 'sk-legacy-only', model: 'model-legacy-2' });
  assert.equal(resolveEffectiveAiRuntime(cfg).apiKey, 'sk-legacy-only');
  assert.equal(cfg.slots.openai_custom.apiKey, 'sk-shared-base-key');
  assert.equal(cfg.slots[slotA].apiKey, 'sk-updated-a');
  assert.equal(cfg.slots[slotB].apiKey, 'sk-updated-b');

  // mergeHydratedConfig also assigns distinct isolated keySlotIds to legacy profiles sharing a provider
  const hydrated = mergeHydratedConfig({
    activeProviderId: 'volcengine',
    slots: { 'volcengine::plan': { apiKey: 'sk-volc-base', model: 'doubao-1-5-pro-32k' } },
    profiles: [
      { id: 'v1', name: '火山1', providerId: 'volcengine', routeId: 'plan', model: 'm1' },
      { id: 'v2', name: '火山2', providerId: 'volcengine', routeId: 'plan', model: 'm2' },
    ],
  });
  assert.ok(hydrated.profiles[0].keySlotId && hydrated.profiles[1].keySlotId);
  assert.notEqual(hydrated.profiles[0].keySlotId, hydrated.profiles[1].keySlotId);
  assert.equal(hydrated.slots[hydrated.profiles[0].keySlotId!].apiKey, 'sk-volc-base');
  assert.equal(hydrated.slots[hydrated.profiles[1].keySlotId!].apiKey, 'sk-volc-base');

  // Verify SSRF image guard & model-level vision guard
  assert.equal(isSafeRemoteImageUrl('https://img.nga.cn/attachments/mon_202612/06/a.jpg'), true);
  assert.equal(isSafeRemoteImageUrl('http://127.0.0.1/a.png'), false);
  assert.equal(isSafeRemoteImageUrl('http://169.254.169.254/latest/meta-data'), false);
  assert.equal(isSafeRemoteImageUrl('http://[::ffff:127.0.0.1]/a.png'), false);
  assert.equal(isSafeRemoteImageUrl('http://router/a.png'), false);
  assert.equal(isSafeRemoteImageUrl('https://user:pass@img.nga.cn/a.png'), false);

  assert.equal(isModelVisionCapable('google_ai_studio', 'gemini-3.6-flash'), true);
  assert.equal(isModelVisionCapable('qwen', 'qwen-plus'), false);
  assert.equal(isModelVisionCapable('qwen', 'qwen-vl-max'), true);
  assert.equal(isModelVisionCapable('deepseek', 'deepseek-chat'), false);
});

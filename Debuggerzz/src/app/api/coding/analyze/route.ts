import { NextResponse } from 'next/server';
import { createHash } from 'node:crypto';
import { getCodeArenaActor } from '@/features/code-arena/server';
import { assertActiveBattleAiAllowed } from '@/features/code-arena/lib/battleAiGuard';
import { createAdminClient } from '@/lib/supabase/server';
import { decryptLegacyRecord } from '@/lib/security/encryption';
import { GoogleGenAI } from '@google/genai';

const ANALYSIS_PROMPT_VERSION = 'v3';
const ANALYSIS_CACHE_TTL_MS = 30 * 60 * 1000; // 30 minutes
const ANALYSIS_CACHE_MAX_ENTRIES = 300;
const AI_PROVIDER_TIMEOUT_MS = 12_000;
const MAX_ANALYZE_CODE_CHARS = 100_000;
const UNAVAILABLE_MESSAGE = 'AI analysis temporarily unavailable';

const GROQ_MODELS = ['openai/gpt-oss-120b', 'qwen/qwen3.8-27b', 'openai/gpt-oss-20b'];
const GEMINI_MODELS = ['gemini-3.5-flash', 'gemini-3.8-flash', 'gemini-flash-latest', 'gemini-3.5-flash-lite'];

export interface VerifiedAiAnalysis {
  algorithmicApproach?: string;
  analyzedTime?: string;
  timeExplanation?: string;
  analyzedSpace?: string;
  spaceExplanation?: string;
  optimizationSuggestions?: string[];
  edgeCasesAndBugs?: string[];
  codeQuality?: string[];
  overallRating?: number;
  ratingLabel?: string;
  // Optional compatibility fields populated strictly from verified AI output
  keyLogic?: string[];
  optimizationTip?: string;
  isRealAi: true;
}

interface AnalysisCacheEntry {
  analysis: VerifiedAiAnalysis;
  expiresAt: number;
}

interface AiCredential {
  provider: 'groq' | 'gemini';
  apiKey: string;
}

// Bounded LRU cache + in-flight coalescing keyed by full SHA-256 hash
const gAnalyze = globalThis as unknown as {
  __slAnalysisCacheV3?: Map<string, AnalysisCacheEntry>;
  __slAnalysisInFlightV3?: Map<string, Promise<VerifiedAiAnalysis | null>>;
};
if (!gAnalyze.__slAnalysisCacheV3) gAnalyze.__slAnalysisCacheV3 = new Map();
if (!gAnalyze.__slAnalysisInFlightV3) gAnalyze.__slAnalysisInFlightV3 = new Map();

const analysisCache = gAnalyze.__slAnalysisCacheV3;
const inFlightAnalysis = gAnalyze.__slAnalysisInFlightV3;

function buildAnalysisCacheKey(parts: {
  problemKey: string;
  language: string;
  constraints: string;
  code: string;
}): string {
  return createHash('sha256')
    .update(ANALYSIS_PROMPT_VERSION)
    .update('\0')
    .update(parts.problemKey)
    .update('\0')
    .update(parts.language.toLowerCase())
    .update('\0')
    .update(parts.constraints.trim())
    .update('\0')
    .update(parts.code.trim())
    .digest('hex');
}

function getCachedAnalysis(key: string): AnalysisCacheEntry | null {
  const entry = analysisCache.get(key);
  if (!entry) return null;
  if (Date.now() > entry.expiresAt) {
    analysisCache.delete(key);
    return null;
  }
  analysisCache.delete(key);
  analysisCache.set(key, entry);
  return entry;
}

function setCachedAnalysis(key: string, analysis: VerifiedAiAnalysis): void {
  if (analysisCache.has(key)) {
    analysisCache.delete(key);
  } else if (analysisCache.size >= ANALYSIS_CACHE_MAX_ENTRIES) {
    const oldestKey = analysisCache.keys().next().value;
    if (oldestKey !== undefined) analysisCache.delete(oldestKey);
  }
  analysisCache.set(key, { analysis, expiresAt: Date.now() + ANALYSIS_CACHE_TTL_MS });
}

function withTimeout<T>(promise: Promise<T>, ms: number, label: string): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`${label} timed out after ${ms}ms`)), ms);
    promise.then(
      (v) => { clearTimeout(timer); resolve(v); },
      (e) => { clearTimeout(timer); reject(e); }
    );
  });
}

function cleanString(value: unknown, maxLen = 600): string | undefined {
  if (typeof value !== 'string') return undefined;
  const trimmed = value.trim();
  if (!trimmed) return undefined;
  return trimmed.length > maxLen ? trimmed.slice(0, maxLen) : trimmed;
}

function cleanStringArray(value: unknown, maxItems = 6, maxLen = 360): string[] | undefined {
  if (!Array.isArray(value)) return undefined;
  const items = value
    .map((entry) => cleanString(entry, maxLen))
    .filter((entry): entry is string => Boolean(entry))
    .slice(0, maxItems);
  return items.length > 0 ? items : undefined;
}

function stripJsonCodeFences(raw: string): string {
  const trimmed = raw.trim();
  const fenced = trimmed.match(/^```(?:json)?\s*([\s\S]*?)\s*```$/i);
  return fenced ? fenced[1].trim() : trimmed;
}

function normalizeVerifiedAiAnalysis(raw: unknown): VerifiedAiAnalysis | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const data = raw as Record<string, unknown>;

  const algorithmicApproach = cleanString(data.algorithmicApproach, 500);
  const analyzedTime = cleanString(data.analyzedTime, 60);
  const timeExplanation = cleanString(data.timeExplanation, 400);
  const analyzedSpace = cleanString(data.analyzedSpace, 60);
  const spaceExplanation = cleanString(data.spaceExplanation, 400);
  const optimizationSuggestions = cleanStringArray(data.optimizationSuggestions);
  const edgeCasesAndBugs = cleanStringArray(data.edgeCasesAndBugs);
  const codeQuality = cleanStringArray(data.codeQuality);
  const keyLogic = cleanStringArray(data.keyLogic, 5, 360);
  const optimizationTip = cleanString(data.optimizationTip, 500);
  const ratingLabel = cleanString(data.ratingLabel, 60);

  let overallRating: number | undefined;
  if (typeof data.overallRating === 'number' && Number.isFinite(data.overallRating)) {
    const clamped = Math.max(1, Math.min(10, data.overallRating));
    overallRating = Math.round(clamped * 10) / 10;
  }

  const hasSubstantiveContent = Boolean(
    algorithmicApproach ||
    analyzedTime ||
    analyzedSpace ||
    optimizationSuggestions ||
    edgeCasesAndBugs ||
    codeQuality ||
    keyLogic ||
    optimizationTip
  );

  if (!hasSubstantiveContent) return null;

  const result: VerifiedAiAnalysis = { isRealAi: true };
  if (algorithmicApproach) result.algorithmicApproach = algorithmicApproach;
  if (analyzedTime) result.analyzedTime = analyzedTime;
  if (timeExplanation) result.timeExplanation = timeExplanation;
  if (analyzedSpace) result.analyzedSpace = analyzedSpace;
  if (spaceExplanation) result.spaceExplanation = spaceExplanation;
  if (optimizationSuggestions) result.optimizationSuggestions = optimizationSuggestions;
  if (edgeCasesAndBugs) result.edgeCasesAndBugs = edgeCasesAndBugs;
  if (codeQuality) result.codeQuality = codeQuality;
  if (overallRating !== undefined) result.overallRating = overallRating;
  if (ratingLabel) result.ratingLabel = ratingLabel;

  // Populate compatibility fields strictly from verified AI output only
  if (keyLogic) {
    result.keyLogic = keyLogic;
  } else if (algorithmicApproach) {
    result.keyLogic = [algorithmicApproach];
  }
  if (optimizationTip) {
    result.optimizationTip = optimizationTip;
  } else if (optimizationSuggestions && optimizationSuggestions.length > 0) {
    result.optimizationTip = optimizationSuggestions[0];
  }

  return result;
}

async function getAvailableAiCredentials(userId?: string): Promise<AiCredential[]> {
  const creds: AiCredential[] = [];
  const seen = new Set<string>();

  const pushCred = (provider: 'groq' | 'gemini', apiKey?: string | null) => {
    const trimmed = apiKey?.trim();
    if (!trimmed) return;
    const id = `${provider}:${trimmed}`;
    if (seen.has(id)) return;
    seen.add(id);
    creds.push({ provider, apiKey: trimmed });
  };

  // 1. Authenticated user's own connected BYOK keys (never expose another user's key)
  if (userId) {
    try {
      const admin = await createAdminClient();
      const { data: userKeys } = await admin
        .from('user_ai_providers')
        .select('provider, encrypted_api_key')
        .eq('user_id', userId);

      if (userKeys && userKeys.length > 0) {
        const groqKey = userKeys.find((k) => k.provider === 'groq');
        if (groqKey?.encrypted_api_key) {
          try {
            pushCred('groq', decryptLegacyRecord(groqKey.encrypted_api_key));
          } catch {
            // Skip unreadable user key and fall through to next credential
          }
        }
        const gemKey = userKeys.find((k) => k.provider === 'gemini');
        if (gemKey?.encrypted_api_key) {
          try {
            pushCred('gemini', decryptLegacyRecord(gemKey.encrypted_api_key));
          } catch {
            // Skip unreadable user key and fall through to next credential
          }
        }
      }
    } catch {
      // Proceed to platform env credentials if available
    }
  }

  // 2. Fallback to platform environment keys only
  pushCred('groq', process.env.GROQ_API_KEY);
  pushCred('gemini', process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY);

  return creds;
}

async function callAiProviders(
  credentials: AiCredential[],
  options: {
    systemPrompt: string;
    userPrompt: string;
    jsonMode: boolean;
    temperature: number;
    maxTokens?: number;
  }
): Promise<string | null> {
  for (const cred of credentials) {
    if (cred.provider === 'groq') {
      for (const model of GROQ_MODELS) {
        try {
          const payload: Record<string, unknown> = {
            model,
            messages: [
              { role: 'system', content: options.systemPrompt },
              { role: 'user', content: options.userPrompt },
            ],
            temperature: options.temperature,
          };
          if (options.jsonMode) payload.response_format = { type: 'json_object' };
          if (options.maxTokens) payload.max_tokens = options.maxTokens;

          const res = await fetch('https://api.groq.com/openai/v1/chat/completions', {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Authorization: `Bearer ${cred.apiKey}`,
            },
            body: JSON.stringify(payload),
            signal: AbortSignal.timeout(AI_PROVIDER_TIMEOUT_MS),
          });
          if (!res.ok) continue;
          const data = await res.json();
          const content = data?.choices?.[0]?.message?.content;
          if (typeof content === 'string' && content.trim()) {
            return content.trim();
          }
        } catch {
          // Try next model
        }
      }
    } else if (cred.provider === 'gemini') {
      const client = new GoogleGenAI({ apiKey: cred.apiKey });
      for (const model of GEMINI_MODELS) {
        try {
          const res = await withTimeout(
            client.models.generateContent({
              model,
              contents: [{ role: 'user', parts: [{ text: `${options.systemPrompt}\n\n${options.userPrompt}` }] }],
              ...(options.jsonMode ? { config: { responseMimeType: 'application/json' } } : {}),
            }),
            AI_PROVIDER_TIMEOUT_MS,
            `Gemini(${model})`
          );
          if (typeof res.text === 'string' && res.text.trim()) {
            return res.text.trim();
          }
        } catch {
          // Try next model
        }
      }
    }
  }
  return null;
}

function buildExecutionFactLine(params: {
  runtimeMs: unknown;
  memoryMb: unknown;
  passedTests: unknown;
  totalTests: unknown;
}): string {
  const facts: string[] = [];
  if (typeof params.runtimeMs === 'number' && Number.isFinite(params.runtimeMs) && params.runtimeMs >= 0) {
    facts.push(`runtime ${params.runtimeMs}ms`);
  }
  if (typeof params.memoryMb === 'number' && Number.isFinite(params.memoryMb) && params.memoryMb >= 0) {
    facts.push(`memory ${params.memoryMb}MB`);
  }
  if (
    typeof params.passedTests === 'number' &&
    Number.isFinite(params.passedTests) &&
    typeof params.totalTests === 'number' &&
    Number.isFinite(params.totalTests) &&
    params.totalTests > 0
  ) {
    facts.push(`passed ${params.passedTests}/${params.totalTests} judge test cases`);
  }
  return facts.length > 0 ? facts.join(', ') : 'No execution benchmarks provided.';
}

export async function POST(request: Request) {
  try {
    const { user, supabase } = await getCodeArenaActor();
    if (!user) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const { checkRateLimit } = await import('@/lib/rate-limit');
    const rl = checkRateLimit(`code-analyze:${user.id}`, 20, 60_000);
    if (!rl.success) {
      return NextResponse.json({ error: rl.error }, { status: 429 });
    }

    const body = await request.json();
    const {
      problemId,
      battleId,
      problemTitle = 'Coding Problem',
      language = 'cpp',
      code = '',
      runtimeMs,
      memoryMb,
      passedTests,
      totalTests,
      constraints = '',
      followUpQuestion,
      previousAnalysis,
    } = body;

    const aiGuard = await assertActiveBattleAiAllowed({
      userId: user.id,
      battleId: typeof battleId === 'string' ? battleId : null,
      problemId: typeof problemId === 'string' ? problemId : null,
    });
    if (!aiGuard.allowed) {
      return NextResponse.json(
        { success: false, error: { code: aiGuard.code, message: aiGuard.message } },
        { status: 403 }
      );
    }

    if (!code || typeof code !== 'string' || !code.trim()) {
      return NextResponse.json({ error: 'Code is required' }, { status: 400 });
    }
    if (code.length > MAX_ANALYZE_CODE_CHARS) {
      return NextResponse.json({ error: 'Code exceeds maximum analyzable length.' }, { status: 413 });
    }

    const executionFacts = buildExecutionFactLine({ runtimeMs, memoryMb, passedTests, totalTests });

    // Handle concise follow-up cross-question strictly via real AI (no fabricated fallback)
    if (typeof followUpQuestion === 'string' && followUpQuestion.trim().length > 0) {
      const q = followUpQuestion.trim().slice(0, 800);
      const credentials = await getAvailableAiCredentials(user.id);
      if (credentials.length === 0) {
        return NextResponse.json(
          { success: false, error: UNAVAILABLE_MESSAGE },
          { status: 503 }
        );
      }

      const prevLines: string[] = [];
      if (previousAnalysis && typeof previousAnalysis === 'object') {
        const pa = previousAnalysis as Record<string, unknown>;
        if (cleanString(pa.algorithmicApproach)) prevLines.push(`Approach: ${cleanString(pa.algorithmicApproach)}`);
        if (cleanString(pa.analyzedTime)) prevLines.push(`TC: ${cleanString(pa.analyzedTime)}`);
        if (cleanString(pa.analyzedSpace)) prevLines.push(`SC: ${cleanString(pa.analyzedSpace)}`);
      }

      const qSystem = `You are Debuggerzz AI, a concise competitive programming mentor.
Answer the student's follow-up question strictly based on their actual submitted source code and programming language in 2-4 crisp bullet points (<= 95 words).
Never invent runtime/memory benchmarks or claim untested edge cases were verified.`;

      const qPrompt = `Problem: ${problemTitle}
Language: ${language}
Execution facts: ${executionFacts}
${prevLines.length > 0 ? `Prior AI analysis:\n${prevLines.join('\n')}\n` : ''}
Student Source Code:
\`\`\`${language}
${code.slice(0, 4000)}
\`\`\`
Follow-up Question: ${q}`;

      const followUpAnswer = await callAiProviders(credentials, {
        systemPrompt: qSystem,
        userPrompt: qPrompt,
        jsonMode: false,
        temperature: 0.25,
        maxTokens: 280,
      });

      if (!followUpAnswer) {
        return NextResponse.json(
          { success: false, error: UNAVAILABLE_MESSAGE },
          { status: 503 }
        );
      }

      return NextResponse.json({
        success: true,
        answer: followUpAnswer,
        source: 'real_ai',
      });
    }

    // Full SHA-256 cache key (problem + language + prompt version + constraints + full code)
    const cacheKey = buildAnalysisCacheKey({
      problemKey: String(problemId || problemTitle),
      language,
      constraints: String(constraints || ''),
      code,
    });
    const shortKey = cacheKey.slice(0, 16);

    const cached = getCachedAnalysis(cacheKey);
    if (cached) {
      return NextResponse.json({
        success: true,
        analysis: cached.analysis,
        source: 'cache',
        promptVersion: ANALYSIS_PROMPT_VERSION,
        cacheKey: shortKey,
      });
    }

    // Coalesce concurrent identical AI requests so rapid duplicate calls hit the LLM only once
    const existingFlight = inFlightAnalysis.get(cacheKey);
    if (existingFlight) {
      const shared = await existingFlight;
      if (!shared) {
        return NextResponse.json(
          { success: false, error: UNAVAILABLE_MESSAGE },
          { status: 503 }
        );
      }
      return NextResponse.json({
        success: true,
        analysis: shared,
        source: 'cache',
        promptVersion: ANALYSIS_PROMPT_VERSION,
        cacheKey: shortKey,
      });
    }

    const computePromise = (async (): Promise<VerifiedAiAnalysis | null> => {
      const [probRes, credentials] = await Promise.all([
        problemId
          ? supabase
              .from('coding_problems')
              .select('title, description, constraints')
              .eq('id', problemId)
              .maybeSingle()
          : Promise.resolve({ data: null }),
        getAvailableAiCredentials(user.id),
      ]);

      if (credentials.length === 0) {
        return null;
      }

      const desc = probRes?.data?.description || '';
      const constr = constraints || probRes?.data?.constraints || '';

      const systemInstruction = `You are a senior software engineer and algorithmic code reviewer.
Analyze strictly the student's actual submitted source code and programming language.
Do NOT invent runtime/memory benchmarks, percentiles, or scores you cannot justify.
Do NOT claim any edge case was tested or verified unless explicitly stated in the provided execution facts.
Frame edge cases strictly as potential bugs or edge cases to consider/review based on the code.

Return ONLY valid JSON with these exact keys (omit any detail you cannot honestly derive from the code):
{
  "algorithmicApproach": "Concise name and 1-2 sentence explanation of the exact algorithm/pattern implemented in this code.",
  "analyzedTime": "Big-O e.g. O(N log N)",
  "timeExplanation": "1 concise sentence referencing the actual loops, recursion, or library calls in the code.",
  "analyzedSpace": "Big-O e.g. O(N)",
  "spaceExplanation": "1 concise sentence referencing the actual data structures, allocations, or call stack in the code.",
  "optimizationSuggestions": ["1-3 specific, actionable improvements referencing actual constructs/variables in the code."],
  "edgeCasesAndBugs": ["1-3 potential bugs, overflow risks, or edge cases to check based on this code (never say they were tested)."],
  "codeQuality": ["1-3 concise observations on readability, naming, modularity, or language idioms."],
  "overallRating": 8.5,
  "ratingLabel": "Brief honest rating label"
}`;

      const userPrompt = `Problem Title: ${problemTitle}
${desc ? `Description:\n${desc.slice(0, 1200)}\n` : ''}
${constr ? `Constraints:\n${constr}\n` : ''}
Language: ${language}
Execution facts: ${executionFacts}

Student's Actual Source Code:
\`\`\`${language}
${code}
\`\`\``;

      const aiResultText = await callAiProviders(credentials, {
        systemPrompt: systemInstruction,
        userPrompt,
        jsonMode: true,
        temperature: 0.2,
      });

      if (!aiResultText) {
        return null;
      }

      try {
        const parsed = JSON.parse(stripJsonCodeFences(aiResultText));
        const normalized = normalizeVerifiedAiAnalysis(parsed);
        if (!normalized) {
          return null;
        }
        setCachedAnalysis(cacheKey, normalized);
        return normalized;
      } catch (parseErr) {
        console.error('[AI_ANALYZE_PARSE_ERROR]', parseErr);
        return null;
      }
    })();

    inFlightAnalysis.set(cacheKey, computePromise);
    try {
      const analysis = await computePromise;
      if (!analysis) {
        return NextResponse.json(
          { success: false, error: UNAVAILABLE_MESSAGE },
          { status: 503 }
        );
      }
      return NextResponse.json({
        success: true,
        analysis,
        source: 'real_ai',
        promptVersion: ANALYSIS_PROMPT_VERSION,
        cacheKey: shortKey,
      });
    } finally {
      inFlightAnalysis.delete(cacheKey);
    }
  } catch (err: any) {
    console.error('[AI_ANALYZE_ROUTE_ERROR]', err?.message || err);
    return NextResponse.json(
      { success: false, error: UNAVAILABLE_MESSAGE },
      { status: 503 }
    );
  }
}

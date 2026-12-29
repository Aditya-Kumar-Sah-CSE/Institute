import { NextResponse } from 'next/server';
import { GoogleGenAI } from '@google/genai';
import { getUser } from '@/lib/supabase/server';
import { checkRateLimit } from '@/lib/rate-limit';
import { assertActiveBattleAiAllowed } from '@/features/code-arena/lib/battleAiGuard';
import { getUserAIProvider } from '@/lib/ai/providers/factory';
import { GroqProvider } from '@/lib/ai/providers/GroqProvider';
import {
  formatCompactArenaContext,
  isDetailedExplanationRequested,
  trimConversationHistory,
  type ArenaLiveSnapshot,
} from '@/lib/ai/smart-context';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const MAX_PROMPT_CHARS = 4_000;
const GEMINI_STREAM_MODELS = ['gemini-2.5-flash', 'gemini-3.6-flash', 'gemini-2.0-flash'];

export async function POST(request: Request) {
  try {
    const user = await getUser();
    if (!user) {
      return NextResponse.json({ error: 'Please log in to use Debuggerzz AI.' }, { status: 401 });
    }

    const body = await request.json().catch(() => null);
    if (!body || typeof body.prompt !== 'string' || !body.prompt.trim()) {
      return NextResponse.json({ error: 'Prompt is required.' }, { status: 400 });
    }

    const prompt = body.prompt.trim().slice(0, MAX_PROMPT_CHARS);
    const route = typeof body.route === 'string' ? body.route : '';
    const battleIdMatch = route.match(/\/code-arena\/battles\/([0-9a-f-]{36})/i);
    const arenaSnapshot: ArenaLiveSnapshot | null =
      body.arenaContext && typeof body.arenaContext === 'object' ? body.arenaContext : null;

    const aiGuard = await assertActiveBattleAiAllowed({
      userId: user.id,
      battleId: battleIdMatch?.[1] || null,
      problemId: arenaSnapshot?.problemId || null,
    });
    if (!aiGuard.allowed) {
      return NextResponse.json(
        { error: aiGuard.message || 'Debuggerzz AI is locked during active live battles.', code: aiGuard.code },
        { status: 403 }
      );
    }

    const rl = checkRateLimit(`agent-chat:${user.id}`, 30, 60_000);
    if (!rl.success) {
      return NextResponse.json({ error: rl.error || 'Too many requests. Please wait a moment.' }, { status: 429 });
    }

    const detailed = isDetailedExplanationRequested(prompt);
    const maxTokens = detailed ? 550 : 240;
    const history = trimConversationHistory(body.history, 4, 400);
    const arenaBlock = formatCompactArenaContext(arenaSnapshot);

    const systemInstruction = `You are Debuggerzz AI, a fast, concise coding mentor inside Debuggerzz Practice Arena.
Rules:
- Answer the user's actual question directly right away.
- Default to short, crisp replies (2-5 lines or <= 90 words)${detailed ? ' — the user explicitly asked for detail, so be thorough yet structured.' : '.'}
- When compiler error or editor code is provided below, identify the exact line/cause and give the shortest working fix.
- Never invent errors, test results, runtime benchmarks, or claim untested code passed.
- Do not repeat problem statements or dump boilerplate unless asked.
- Match the user's language (English or Hinglish).${arenaBlock ? `\n\nACTIVE WORKSPACE CONTEXT (priority order):\n${arenaBlock}` : route ? `\n\nActive route: ${route}` : ''}`;

    // Gather Groq first (lowest latency streaming), then Gemini fallback
    let groqInstance: GroqProvider | null = null;
    let geminiApiKey: string | null = process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY || null;

    const userBYOK = await getUserAIProvider(user.id, 'groq').catch(() => null);
    if (userBYOK?.activeProvider === 'groq' && userBYOK.provider instanceof GroqProvider) {
      groqInstance = userBYOK.provider;
    } else if (userBYOK?.activeProvider === 'gemini' && (userBYOK.provider as any)?.apiKey) {
      geminiApiKey = (userBYOK.provider as any).apiKey;
    }

    if (!groqInstance && process.env.GROQ_API_KEY) {
      groqInstance = new GroqProvider(process.env.GROQ_API_KEY);
    }

    // 1. Primary ultra-fast Groq SSE stream
    if (groqInstance) {
      const streamRes = await groqInstance.streamTextResponse({
        systemInstruction,
        history,
        prompt,
        maxTokens,
        temperature: 0.2,
        signal: request.signal,
      });
      if (streamRes.success) {
        return new Response(streamRes.stream, {
          status: 200,
          headers: {
            'Content-Type': 'text/plain; charset=utf-8',
            'Cache-Control': 'no-cache, no-transform',
            'X-AI-Provider': 'groq',
            'X-AI-Model': streamRes.model,
          },
        });
      }
      if (request.signal.aborted) {
        return new Response(null, { status: 499 });
      }
    }

    // 2. Fallback: Gemini streaming (if available)
    if (geminiApiKey) {
      const client = new GoogleGenAI({ apiKey: geminiApiKey });
      const contents = [
        ...history.map((h) => ({
          role: h.role === 'assistant' ? 'model' : 'user',
          parts: [{ text: h.content }],
        })),
        { role: 'user', parts: [{ text: prompt }] },
      ];

      for (const model of GEMINI_STREAM_MODELS) {
        try {
          const responseStream = await client.models.generateContentStream({
            model,
            contents,
            config: {
              systemInstruction,
              temperature: 0.2,
              maxOutputTokens: maxTokens,
            },
          });

          const encoder = new TextEncoder();
          const stream = new ReadableStream<Uint8Array>({
            async start(controller) {
              try {
                for await (const chunk of responseStream) {
                  if (request.signal.aborted) break;
                  const txt = chunk.text;
                  if (txt) controller.enqueue(encoder.encode(txt));
                }
                controller.close();
              } catch (err) {
                controller.error(err);
              }
            },
          });

          return new Response(stream, {
            status: 200,
            headers: {
              'Content-Type': 'text/plain; charset=utf-8',
              'Cache-Control': 'no-cache, no-transform',
              'X-AI-Provider': 'gemini',
              'X-AI-Model': model,
            },
          });
        } catch {
          // Try next Gemini model
        }
      }
    }

    return NextResponse.json(
      { error: 'Debuggerzz AI is temporarily unavailable. Check your API key in Settings > AI Agent.' },
      { status: 503 }
    );
  } catch (err: any) {
    if (err?.name === 'AbortError') {
      return new Response(null, { status: 499 });
    }
    console.error('[AGENT_CHAT_STREAM_ERROR]', err?.message || err);
    return NextResponse.json(
      { error: 'Debuggerzz AI is temporarily unavailable. Please try again.' },
      { status: 503 }
    );
  }
}


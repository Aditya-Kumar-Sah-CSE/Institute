import { AIProvider, AIProviderName, AIProviderResponse, AIProviderToolDeclaration } from './types';
import { AgentChatMessage } from '../agent';

export class GroqProvider implements AIProvider {
  public readonly name: AIProviderName = 'groq';
  public readonly apiKey: string;
  private readonly baseUrl = 'https://api.groq.com/openai/v1';
  private primaryModel = process.env.GROQ_MODEL || 'llama-3.3-70b-versatile';
  private readonly fallbackModels = ['llama-3.1-8b-instant'];

  constructor(apiKey: string) {
    if (!apiKey) throw new Error('Groq API Key is required');
    this.apiKey = apiKey;
  }

  private formatErrorMessage(status: number, errText: string): string {
    let detail = '';
    try {
      const json = JSON.parse(errText);
      detail = json.error?.message || json.error || json.message || '';
    } catch (e) {}

    if (status === 401 || errText.includes('api_key') || errText.includes('Unauthorized') || errText.includes('invalid_api_key')) {
      return 'Invalid Groq API key. Please check your key at https://console.groq.com and try again.';
    }
    if (status === 403 || errText.includes('Forbidden') || errText.includes('access_denied')) {
      return 'Access denied or model forbidden for this Groq API key (403).';
    }
    if (status === 429 || errText.includes('rate_limit') || errText.includes('quota') || errText.includes('Rate limit')) {
      return 'Groq API rate limit or quota exceeded. Please try again in a few moments (429).';
    }
    if (status === 400) {
      return `Groq model or request error (400): ${detail || errText || 'Invalid Request'}`;
    }
    if (status >= 500) {
      return `Groq API service temporary error (${status}). Please try again later.`;
    }
    return `Groq connection failed (${status}): ${detail || errText || 'API Request Failed'}`;
  }

  public async generateResponse(params: {
    systemInstruction: string;
    history?: AgentChatMessage[];
    prompt: string;
    tools?: AIProviderToolDeclaration[];
    maxTokens?: number;
    temperature?: number;
    signal?: AbortSignal;
  }): Promise<AIProviderResponse> {
    try {
      const { systemInstruction, history = [], prompt, tools = [], maxTokens = 300, temperature = 0.2, signal } = params;

      const toolDefs = tools.map(tool => ({
        type: 'function',
        function: {
          name: tool.name,
          description: tool.description,
          parameters: tool.parameters
        }
      }));

      const messages: any[] = [
        { role: 'system', content: systemInstruction },
        ...history.slice(-4).map(h => ({
          role: h.role,
          content: typeof h.content === 'string' && h.content.length > 400 ? `${h.content.slice(0, 400)}...` : h.content
        })),
        { role: 'user', content: prompt }
      ];

      const candidateModels = Array.from(new Set([this.primaryModel, ...this.fallbackModels]));
      let lastErrorStatus = 500;
      let lastErrorText = '';
      let groqResponse: Response | null = null;

      for (const modelName of candidateModels) {
        // Pass 1: Try with tools (if present). Pass 2: Try without tools if tools cause 400 schema error.
        const passes = toolDefs.length > 0 ? [true, false] : [false];

        for (const withTools of passes) {
          const timeoutSignal = AbortSignal.timeout(8000);
          const combinedSignal =
            signal && typeof AbortSignal.any === 'function'
              ? AbortSignal.any([signal, timeoutSignal])
              : signal || timeoutSignal;

          const res = await fetch(`${this.baseUrl}/chat/completions`, {
            method: 'POST',
            headers: {
              'Authorization': `Bearer ${this.apiKey}`,
              'Content-Type': 'application/json'
            },
            body: JSON.stringify({
              model: modelName,
              messages,
              tools: withTools ? toolDefs : undefined,
              tool_choice: withTools ? 'auto' : undefined,
              temperature,
              max_tokens: maxTokens
            }),
            signal: combinedSignal
          });

          if (res.ok) {
            this.primaryModel = modelName;
            groqResponse = res;
            break;
          }

          const errText = await res.text();
          lastErrorStatus = res.status;
          lastErrorText = errText;

          if (res.status === 401 || res.status === 403 || res.status === 429) {
            throw new Error(this.formatErrorMessage(res.status, errText));
          }
        }

        if (groqResponse) break;
      }

      if (!groqResponse) {
        throw new Error(this.formatErrorMessage(lastErrorStatus, lastErrorText));
      }

      const data = await groqResponse.json();
      const choiceMessage = data.choices?.[0]?.message;

      if (choiceMessage?.tool_calls && choiceMessage.tool_calls.length > 0) {
        const toolCalls = choiceMessage.tool_calls.map((tc: any) => {
          let parsedArgs = {};
          try {
            parsedArgs = JSON.parse(tc.function?.arguments || '{}');
          } catch (e) {}
          return {
            name: tc.function?.name || '',
            args: parsedArgs
          };
        });

        return {
          success: true,
          toolCalls
        };
      }

      if (choiceMessage?.content) {
        return {
          success: true,
          text: choiceMessage.content
        };
      }

      return {
        success: false,
        error: 'No text or tool call generated by Groq.'
      };
    } catch (err: any) {
      console.error('[GroqProvider Error]:', err?.message || err);
      return {
        success: false,
        error: err?.message || 'Groq API call failed'
      };
    }
  }

  /**
   * Opens a low-latency SSE text stream directly from Groq chat completions.
   * Returns a UTF-8 ReadableStream of plain assistant text tokens.
   */
  public async streamTextResponse(params: {
    systemInstruction: string;
    history?: AgentChatMessage[];
    prompt: string;
    maxTokens?: number;
    temperature?: number;
    signal?: AbortSignal;
  }): Promise<{ success: true; stream: ReadableStream<Uint8Array>; model: string } | { success: false; error: string }> {
    try {
      const { systemInstruction, history = [], prompt, maxTokens = 260, temperature = 0.2, signal } = params;
      const messages = [
        { role: 'system', content: systemInstruction },
        ...history.slice(-4).map(h => ({
          role: h.role,
          content: typeof h.content === 'string' && h.content.length > 400 ? `${h.content.slice(0, 400)}...` : h.content
        })),
        { role: 'user', content: prompt }
      ];

      const candidateModels = Array.from(new Set([this.primaryModel, ...this.fallbackModels]));
      let lastErrorStatus = 500;
      let lastErrorText = '';
      let activeRes: Response | null = null;
      let usedModel = this.primaryModel;

      for (const modelName of candidateModels) {
        const timeoutSignal = AbortSignal.timeout(10000);
        const combinedSignal =
          signal && typeof AbortSignal.any === 'function'
            ? AbortSignal.any([signal, timeoutSignal])
            : signal || timeoutSignal;

        const res = await fetch(`${this.baseUrl}/chat/completions`, {
          method: 'POST',
          headers: {
            'Authorization': `Bearer ${this.apiKey}`,
            'Content-Type': 'application/json'
          },
          body: JSON.stringify({
            model: modelName,
            messages,
            stream: true,
            temperature,
            max_tokens: maxTokens
          }),
          signal: combinedSignal
        });

        if (res.ok && res.body) {
          this.primaryModel = modelName;
          usedModel = modelName;
          activeRes = res;
          break;
        }

        lastErrorStatus = res.status;
        lastErrorText = await res.text();
        if (res.status === 401 || res.status === 403 || res.status === 429) {
          return { success: false, error: this.formatErrorMessage(res.status, lastErrorText) };
        }
      }

      if (!activeRes || !activeRes.body) {
        return { success: false, error: this.formatErrorMessage(lastErrorStatus, lastErrorText) };
      }

      const upstreamReader = activeRes.body.getReader();
      const decoder = new TextDecoder();
      const encoder = new TextEncoder();

      const stream = new ReadableStream<Uint8Array>({
        async start(controller) {
          let buffer = '';
          try {
            while (true) {
              const { value, done } = await upstreamReader.read();
              if (done) break;
              buffer += decoder.decode(value, { stream: true });
              const lines = buffer.split('\n');
              buffer = lines.pop() || '';
              for (const rawLine of lines) {
                const line = rawLine.trim();
                if (!line.startsWith('data:')) continue;
                const payload = line.slice(5).trim();
                if (!payload || payload === '[DONE]') continue;
                try {
                  const parsed = JSON.parse(payload);
                  const delta = parsed?.choices?.[0]?.delta?.content;
                  if (typeof delta === 'string' && delta.length > 0) {
                    controller.enqueue(encoder.encode(delta));
                  }
                } catch {
                  // Ignore partial/keepalive JSON frames
                }
              }
            }
            controller.close();
          } catch (err) {
            controller.error(err);
          } finally {
            try {
              upstreamReader.releaseLock();
            } catch {
              /* noop */
            }
          }
        },
        cancel() {
          upstreamReader.cancel().catch(() => {});
        }
      });

      return { success: true, stream, model: usedModel };
    } catch (err: any) {
      if (err?.name === 'AbortError') {
        return { success: false, error: 'Request cancelled.' };
      }
      return { success: false, error: err?.message || 'Groq streaming failed.' };
    }
  }

  public async testConnection(): Promise<{ success: boolean; message: string }> {
    try {
      // 1. Fetch available models from Groq API
      const modelsRes = await fetch(`${this.baseUrl}/models`, {
        method: 'GET',
        headers: {
          'Authorization': `Bearer ${this.apiKey}`
        },
        signal: AbortSignal.timeout(5000)
      });

      if (modelsRes.ok) {
        const modelsData = await modelsRes.json().catch(() => null);
        const availableModelIds: string[] = Array.isArray(modelsData?.data)
          ? modelsData.data.map((m: any) => m.id)
          : [];

        if (availableModelIds.length > 0) {
          const envModel = process.env.GROQ_MODEL;
          if (envModel && availableModelIds.includes(envModel)) {
            this.primaryModel = envModel;
          } else {
            const preferred = availableModelIds.find(id =>
              id === 'llama-3.3-70b-versatile' || id === 'llama-3.1-8b-instant' || id.includes('llama-3')
            );
            if (preferred) {
              this.primaryModel = preferred;
            }
          }
        }

        return {
          success: true,
          message: '✓ Groq connection successful! API key is active and ready.'
        };
      }

      // 2. Fallback: Test chat completions with candidate models
      const candidateModels = Array.from(new Set([this.primaryModel, ...this.fallbackModels]));
      let lastStatus = 400;
      let lastErrText = '';

      for (const modelName of candidateModels) {
        const chatRes = await fetch(`${this.baseUrl}/chat/completions`, {
          method: 'POST',
          headers: {
            'Authorization': `Bearer ${this.apiKey}`,
            'Content-Type': 'application/json'
          },
          body: JSON.stringify({
            model: modelName,
            messages: [{ role: 'user', content: 'Ping' }],
            max_tokens: 5
          }),
          signal: AbortSignal.timeout(5000)
        });

        if (chatRes.ok) {
          this.primaryModel = modelName;
          return {
            success: true,
            message: '✓ Groq connection successful! API key is active and ready.'
          };
        }

        lastStatus = chatRes.status;
        lastErrText = await chatRes.text();

        if (chatRes.status === 401 || chatRes.status === 403 || chatRes.status === 429) {
          return {
            success: false,
            message: this.formatErrorMessage(chatRes.status, lastErrText)
          };
        }
      }

      return {
        success: false,
        message: this.formatErrorMessage(lastStatus, lastErrText)
      };
    } catch (err: any) {
      return {
        success: false,
        message: `Groq connection failed: ${err?.message || 'Network error'}`
      };
    }
  }
}

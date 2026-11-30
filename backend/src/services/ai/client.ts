import { badRequest } from '../../lib/errors.js';
import { fetchJson } from '../../lib/http.js';
import { getCredentials } from '../credentials.js';

export interface ChatRequest {
  provider: string;
  model: string;
  system: string;
  user: string;
  json?: boolean;
  maxTokens?: number;
}

/** Provider-agnostic single-turn chat. Keys are read server-side from encrypted storage. */
export async function chat(req: ChatRequest): Promise<string> {
  const creds = await getCredentials(req.provider);
  if (!creds?.apiKey) throw badRequest(`${req.provider} is not connected. Add the API key under Integrations.`);
  const max = req.maxTokens ?? 1500;

  if (req.provider === 'openai') {
    const data = await fetchJson<any>('https://api.openai.com/v1/chat/completions', {
      method: 'POST',
      label: 'OpenAI',
      timeoutMs: 90_000,
      headers: { Authorization: `Bearer ${creds.apiKey}` },
      body: {
        model: req.model,
        messages: [
          { role: 'system', content: req.system },
          { role: 'user', content: req.user },
        ],
        max_completion_tokens: max,
        ...(req.json ? { response_format: { type: 'json_object' } } : {}),
      },
    });
    return data.choices?.[0]?.message?.content ?? '';
  }

  if (req.provider === 'anthropic') {
    const data = await fetchJson<any>('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      label: 'Anthropic',
      timeoutMs: 90_000,
      headers: { 'x-api-key': creds.apiKey, 'anthropic-version': '2023-06-01' },
      body: {
        model: req.model,
        max_tokens: max,
        system: req.system,
        messages: [{ role: 'user', content: req.user }],
      },
    });
    return (data.content ?? []).filter((b: any) => b.type === 'text').map((b: any) => b.text).join('');
  }

  throw badRequest(`Unsupported AI provider "${req.provider}"`);
}

/** Pull the first JSON object out of a model reply (handles ```json fences / prose). */
export function extractJson(s: string): unknown {
  const fenced = s.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const body = fenced ? fenced[1] : s;
  const start = body.indexOf('{');
  const end = body.lastIndexOf('}');
  if (start < 0 || end <= start) throw new Error('Model did not return JSON');
  return JSON.parse(body.slice(start, end + 1));
}

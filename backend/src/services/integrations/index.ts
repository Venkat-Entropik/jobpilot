import crypto from 'node:crypto';
import { badRequest, upstream } from '../../lib/errors.js';
import { fetchJson } from '../../lib/http.js';
import { truncate } from '../../lib/sanitize.js';
import { getCredentials } from '../credentials.js';

// ------------------------------------------------------------------ connection tests
export async function testOpenAI(): Promise<string> {
  const c = await getCredentials('openai');
  if (!c) throw badRequest('OpenAI is not configured');
  const d = await fetchJson<any>('https://api.openai.com/v1/models', { label: 'OpenAI', headers: { Authorization: `Bearer ${c.apiKey}` } });
  return `Connected — ${d.data?.length ?? 0} models available`;
}

export async function testAnthropic(): Promise<string> {
  const c = await getCredentials('anthropic');
  if (!c) throw badRequest('Anthropic is not configured');
  const d = await fetchJson<any>('https://api.anthropic.com/v1/models?limit=5', {
    label: 'Anthropic',
    headers: { 'x-api-key': c.apiKey, 'anthropic-version': '2023-06-01' },
  });
  return `Connected — ${d.data?.length ?? 0}+ models available`;
}

// ------------------------------------------------------------------ Telegram
export async function sendTelegram(text: string): Promise<void> {
  const c = await getCredentials('telegram');
  if (!c) throw badRequest('Telegram is not configured');
  await fetchJson(`https://api.telegram.org/bot${c.botToken}/sendMessage`, {
    method: 'POST',
    label: 'Telegram',
    body: { chat_id: c.chatId, text: truncate(text, 4000), disable_web_page_preview: true },
  });
}

export async function testTelegram(): Promise<string> {
  const c = await getCredentials('telegram');
  if (!c) throw badRequest('Telegram is not configured');
  const me = await fetchJson<any>(`https://api.telegram.org/bot${c.botToken}/getMe`, { label: 'Telegram' });
  await sendTelegram('✅ JobPilot AI connected successfully.');
  return `Connected as @${me.result?.username ?? 'bot'} — test message sent`;
}

// ------------------------------------------------------------------ Google Sheets (service account, no SDK)
interface SaKey { client_email: string; private_key: string }

function parseServiceAccount(json: string): SaKey {
  try {
    const k = JSON.parse(json);
    if (!k.client_email || !k.private_key) throw new Error();
    return k;
  } catch {
    throw badRequest('Service account JSON is invalid (needs client_email and private_key)');
  }
}

async function sheetsToken(sa: SaKey): Promise<string> {
  const now = Math.floor(Date.now() / 1000);
  const b64 = (o: object) => Buffer.from(JSON.stringify(o)).toString('base64url');
  const unsigned = `${b64({ alg: 'RS256', typ: 'JWT' })}.${b64({
    iss: sa.client_email,
    scope: 'https://www.googleapis.com/auth/spreadsheets',
    aud: 'https://oauth2.googleapis.com/token',
    iat: now,
    exp: now + 3000,
  })}`;
  const sig = crypto.createSign('RSA-SHA256').update(unsigned).sign(sa.private_key).toString('base64url');
  const body = new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion: `${unsigned}.${sig}` });
  const res = await fetch('https://oauth2.googleapis.com/token', { method: 'POST', body, headers: { 'Content-Type': 'application/x-www-form-urlencoded' } });
  const j: any = await res.json().catch(() => ({}));
  if (!res.ok) throw upstream(`Google auth failed: ${j.error_description ?? j.error ?? res.status}`);
  return j.access_token;
}

async function sheetsCtx() {
  const c = await getCredentials('google_sheets');
  if (!c) throw badRequest('Google Sheets is not configured');
  const sa = parseServiceAccount(c.serviceAccountJson);
  const token = await sheetsToken(sa);
  return { token, id: c.spreadsheetId, sheet: c.sheetName || 'Jobs', email: sa.client_email };
}

export async function testSheets(): Promise<string> {
  const { token, id, email } = await sheetsCtx();
  const d = await fetchJson<any>(`https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(id)}?fields=properties.title`, {
    label: 'Google Sheets',
    headers: { Authorization: `Bearer ${token}` },
  }).catch((e) => {
    if (/403|404/.test(e.message)) throw upstream(`Cannot open the spreadsheet. Share it with ${email} as Editor and check the ID.`);
    throw e;
  });
  return `Connected to "${d.properties?.title}"`;
}

const SHEET_HEADER = ['Discovered', 'Title', 'Company', 'Location', 'Score', 'Status', 'Salary', 'Link'];

export async function appendJobsToSheet(rows: (string | number)[][]): Promise<void> {
  if (!rows.length) return;
  const { token, id, sheet } = await sheetsCtx();
  const range = encodeURIComponent(`${sheet}!A1`);
  const headers = { Authorization: `Bearer ${token}` };
  const existing = await fetchJson<any>(`https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(id)}/values/${encodeURIComponent(sheet + '!A1:A1')}`, {
    label: 'Google Sheets',
    headers,
  });
  const values = existing.values?.length ? rows : [SHEET_HEADER, ...rows];
  await fetchJson(`https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(id)}/values/${range}:append?valueInputOption=USER_ENTERED&insertDataOption=INSERT_ROWS`, {
    method: 'POST',
    label: 'Google Sheets',
    headers,
    body: { values },
  });
}

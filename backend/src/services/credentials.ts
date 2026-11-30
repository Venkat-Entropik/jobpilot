import { prisma } from '../db.js';
import { decryptJson, encryptJson, maskSecret } from '../lib/crypto.js';
import { badRequest } from '../lib/errors.js';

export interface FieldDef {
  name: string;
  label: string;
  secret: boolean;
  required: boolean;
  placeholder?: string;
  help?: string;
  multiline?: boolean;
}

/** Credential definitions for every credential-backed thing (integrations and sources). */
export const CREDENTIAL_DEFS: Record<string, { label: string; fields: FieldDef[] }> = {
  openai: {
    label: 'OpenAI',
    fields: [{ name: 'apiKey', label: 'API key', secret: true, required: true, placeholder: 'sk-...' }],
  },
  anthropic: {
    label: 'Anthropic',
    fields: [{ name: 'apiKey', label: 'API key', secret: true, required: true, placeholder: 'sk-ant-...' }],
  },
  google_sheets: {
    label: 'Google Sheets',
    fields: [
      {
        name: 'serviceAccountJson',
        label: 'Service account JSON',
        secret: true,
        required: true,
        multiline: true,
        help: 'Paste the full service-account key JSON, then share your spreadsheet with its client_email (Editor).',
      },
      { name: 'spreadsheetId', label: 'Spreadsheet ID', secret: false, required: true, help: 'The long id in the sheet URL.' },
      { name: 'sheetName', label: 'Sheet (tab) name', secret: false, required: false, placeholder: 'Jobs' },
    ],
  },
  telegram: {
    label: 'Telegram',
    fields: [
      { name: 'botToken', label: 'Bot token', secret: true, required: true, placeholder: '123456:ABC...', help: 'Create a bot with @BotFather.' },
      { name: 'chatId', label: 'Chat ID', secret: false, required: true, help: 'Your user or group chat id.' },
    ],
  },
  source_adzuna: {
    label: 'Adzuna',
    fields: [
      { name: 'appId', label: 'App ID', secret: false, required: true },
      { name: 'appKey', label: 'App key', secret: true, required: true },
    ],
  },
  source_jsearch: {
    label: 'JSearch (RapidAPI)',
    fields: [{ name: 'apiKey', label: 'RapidAPI key', secret: true, required: true }],
  },
};

export type CredentialValues = Record<string, string>;

export async function getCredentials(key: string): Promise<CredentialValues | null> {
  const row = await prisma.credential.findUnique({ where: { key } });
  if (!row) return null;
  try {
    return decryptJson<CredentialValues>(row.payload);
  } catch {
    throw badRequest(`Stored credentials for "${key}" cannot be decrypted (was ENCRYPTION_KEY changed?). Reconnect it.`);
  }
}

export async function saveCredentials(key: string, input: CredentialValues) {
  const def = CREDENTIAL_DEFS[key];
  if (!def) throw badRequest(`Unknown credential "${key}"`);
  const existing = (await getCredentials(key)) ?? {};
  const merged: CredentialValues = { ...existing };
  for (const f of def.fields) {
    const v = input[f.name];
    // Blank secret = keep the stored value; blank non-secret = clear it.
    if (typeof v === 'string' && (v.trim() !== '' || !f.secret)) merged[f.name] = v.trim();
  }
  const missing = def.fields.filter((f) => f.required && !merged[f.name]);
  if (missing.length) throw badRequest(`Missing required field(s): ${missing.map((m) => m.label).join(', ')}`);
  for (const k of Object.keys(merged)) if (!def.fields.some((f) => f.name === k)) delete merged[k];

  const hints: Record<string, string> = {};
  for (const f of def.fields) if (f.secret && merged[f.name]) hints[f.name] = maskSecret(merged[f.name]);

  await prisma.credential.upsert({
    where: { key },
    create: { key, payload: encryptJson(merged), hints },
    update: { payload: encryptJson(merged), hints, lastTestOk: null, lastTestMessage: null, lastTestedAt: null },
  });
}

export async function deleteCredentials(key: string) {
  await prisma.credential.deleteMany({ where: { key } });
}

export async function recordTest(key: string, ok: boolean, message: string) {
  await prisma.credential.updateMany({ where: { key }, data: { lastTestedAt: new Date(), lastTestOk: ok, lastTestMessage: message.slice(0, 500) } });
}

/** Safe-for-frontend view: non-secret values + masked hints. Never includes secrets. */
export async function describeCredential(key: string) {
  const def = CREDENTIAL_DEFS[key];
  const row = await prisma.credential.findUnique({ where: { key } });
  let values: Record<string, string> = {};
  if (row) {
    try {
      const all = decryptJson<CredentialValues>(row.payload);
      for (const f of def.fields) if (!f.secret && all[f.name]) values[f.name] = all[f.name];
    } catch {
      values = {};
    }
  }
  return {
    key,
    label: def.label,
    fields: def.fields,
    configured: !!row,
    values,
    secretHints: (row?.hints as Record<string, string>) ?? {},
    lastTestedAt: row?.lastTestedAt ?? null,
    lastTestOk: row?.lastTestOk ?? null,
    lastTestMessage: row?.lastTestMessage ?? null,
    updatedAt: row?.updatedAt ?? null,
  };
}

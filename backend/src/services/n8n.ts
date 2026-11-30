import fs from 'node:fs';
import path from 'node:path';
import { config } from '../config.js';
import { HttpError, upstream } from '../lib/errors.js';
import { fetchJson } from '../lib/http.js';

const WORKFLOW_NAME = 'JobPilot AI – Job Discovery';

export const webhookUrl = () => `${config().N8N_BASE_URL.replace(/\/$/, '')}/webhook/${config().N8N_WEBHOOK_PATH}`;
const apiHeaders = () => ({ 'X-N8N-API-KEY': config().N8N_API_KEY });
const api = (p: string) => `${config().N8N_BASE_URL.replace(/\/$/, '')}/api/v1${p}`;

/** Authenticated webhook call. n8n validates the shared secret header in the workflow's first node. */
export async function triggerWorkflow(runId: string, trigger: string): Promise<{ executionId?: string }> {
  try {
    const res = await fetchJson<any>(webhookUrl(), {
      method: 'POST',
      label: 'n8n webhook',
      timeoutMs: 15_000,
      headers: { 'x-jobpilot-secret': config().N8N_WEBHOOK_SECRET },
      body: { runId, trigger },
    });
    return { executionId: res?.executionId ? String(res.executionId) : undefined };
  } catch (e) {
    if (e instanceof HttpError && /404/.test(e.message)) {
      throw upstream('n8n webhook not found. Make sure the "JobPilot AI" workflow is imported and ACTIVE in n8n (Automation → n8n status → Sync workflow).');
    }
    if (e instanceof HttpError && /401|403/.test(e.message)) {
      throw upstream('n8n rejected the webhook secret. N8N_WEBHOOK_SECRET must be identical for the backend and the n8n container.');
    }
    throw e;
  }
}

export async function getExecutionStatus(id: string): Promise<{ status: string; finished: boolean } | null> {
  if (!config().N8N_API_KEY) return null;
  try {
    const d = await fetchJson<any>(api(`/executions/${encodeURIComponent(id)}`), { label: 'n8n API', headers: apiHeaders(), timeoutMs: 8000 });
    return { status: d.status ?? (d.finished ? 'success' : 'running'), finished: !!d.finished };
  } catch {
    return null;
  }
}

export interface N8nStatus {
  mode: 'n8n' | 'local';
  reachable: boolean;
  apiConfigured: boolean;
  workflowFound: boolean | null;
  workflowActive: boolean | null;
  workflowId?: string;
  webhookUrl: string;
  editorUrl: string;
  message: string;
}

export async function n8nStatus(): Promise<N8nStatus> {
  const c = config();
  const base: N8nStatus = {
    mode: c.N8N_MODE,
    reachable: false,
    apiConfigured: !!c.N8N_API_KEY,
    workflowFound: null,
    workflowActive: null,
    webhookUrl: webhookUrl(),
    editorUrl: c.N8N_PUBLIC_URL,
    message: '',
  };
  if (c.N8N_MODE === 'local') return { ...base, message: 'N8N_MODE=local — jobs run inside the backend process (no n8n needed).' };
  try {
    const res = await fetch(`${c.N8N_BASE_URL.replace(/\/$/, '')}/healthz`, { signal: AbortSignal.timeout(4000) });
    base.reachable = res.ok;
  } catch {
    return { ...base, message: `Cannot reach n8n at ${c.N8N_BASE_URL}. Is the n8n container running?` };
  }
  if (!c.N8N_API_KEY) return { ...base, message: 'n8n is reachable. Set N8N_API_KEY to enable workflow sync and execution status.' };
  try {
    const list = await fetchJson<any>(api('/workflows?limit=250'), { label: 'n8n API', headers: apiHeaders(), timeoutMs: 8000 });
    const wf = (list.data ?? []).find((w: any) => w.name === WORKFLOW_NAME);
    base.workflowFound = !!wf;
    base.workflowActive = !!wf?.active;
    base.workflowId = wf?.id;
    base.message = !wf ? 'Workflow not found in n8n — click "Sync workflow".' : wf.active ? 'n8n workflow is active and ready.' : 'Workflow exists but is inactive — click "Sync workflow".';
  } catch (e: any) {
    base.message = `n8n API error: ${e.message}`;
  }
  return base;
}

/** Import or update the bundled workflow through the n8n public API and activate it. */
export async function syncWorkflow(): Promise<{ id: string; created: boolean }> {
  if (!config().N8N_API_KEY) throw upstream('Set N8N_API_KEY (n8n → Settings → n8n API) to sync the workflow.');
  const file = path.resolve(process.cwd(), config().N8N_WORKFLOW_FILE);
  if (!fs.existsSync(file)) throw upstream(`Workflow file not found at ${file}`);
  const wf = JSON.parse(fs.readFileSync(file, 'utf8'));
  const body = { name: wf.name, nodes: wf.nodes, connections: wf.connections, settings: wf.settings ?? {} };
  const list = await fetchJson<any>(api('/workflows?limit=250'), { label: 'n8n API', headers: apiHeaders() });
  const existing = (list.data ?? []).find((w: any) => w.name === wf.name);
  let id: string;
  if (existing) {
    await fetchJson(api(`/workflows/${existing.id}`), { method: 'PUT', label: 'n8n API', headers: apiHeaders(), body });
    id = existing.id;
  } else {
    id = (await fetchJson<any>(api('/workflows'), { method: 'POST', label: 'n8n API', headers: apiHeaders(), body })).id;
  }
  await fetchJson(api(`/workflows/${id}/activate`), { method: 'POST', label: 'n8n API', headers: apiHeaders(), body: {} });
  return { id, created: !existing };
}

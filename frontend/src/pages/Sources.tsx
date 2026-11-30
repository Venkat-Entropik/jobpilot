import { Alert, AlertDescription, AlertIcon, AlertTitle, Badge, Box, Button, Collapse, FormControl, FormLabel, HStack, Input, Link, SimpleGrid, Stack, Switch, Text, Tooltip, useToast } from '@chakra-ui/react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { CredentialForm } from '../components/CredentialForm';
import { ErrorState, LoadingSkeleton, PageHeader, Panel } from '../components/common';
import { get, patch, post } from '../lib/api';
import { fmtDate, fromNow } from '../lib/format';
import type { SourceInfo } from '../lib/types';

function SourceCard({ s }: { s: SourceInfo }) {
  const toast = useToast();
  const qc = useQueryClient();
  const [settings, setSettings] = useState<Record<string, string>>(s.settings ?? {});
  const [result, setResult] = useState<{ ok: boolean; message: string } | null>(null);
  const inv = () => qc.invalidateQueries({ queryKey: ['sources'] });

  const update = useMutation({
    mutationFn: (body: { enabled?: boolean; settings?: Record<string, string> }) => patch(`/sources/${s.key}`, body),
    onSuccess: (_d, v) => { toast({ status: 'success', title: v.enabled !== undefined ? `${s.label} ${v.enabled ? 'enabled' : 'disabled'}` : `${s.label} settings saved` }); inv(); },
    onError: (e: Error) => toast({ status: 'error', title: 'Could not update source', description: e.message }),
  });
  const test = useMutation({
    mutationFn: () => post<{ message: string }>(`/sources/${s.key}/test`),
    onSuccess: (d) => { setResult({ ok: true, message: d.message }); inv(); },
    onError: (e: Error) => { setResult({ ok: false, message: e.message }); inv(); },
  });
  const needsCreds = s.requiresCredentials && !s.credential?.configured;

  return (
    <Panel>
      <Stack spacing={4}>
        <HStack justify="space-between" align="start">
          <Box>
            <HStack><Text fontWeight="bold" fontSize="lg">{s.label}</Text>{s.requiresCredentials ? <Badge colorScheme={s.credential?.configured ? 'green' : 'orange'}>{s.credential?.configured ? 'Credentials set' : 'Needs credentials'}</Badge> : <Badge>No key needed</Badge>}</HStack>
            <Text fontSize="sm" color="gray.500">{s.description} <Link href={s.homepage} isExternal color="brand.500">API docs</Link></Text>
          </Box>
          <Tooltip label={needsCreds ? 'Add credentials first' : ''}>
            <Box><Switch size="lg" isChecked={s.enabled} isDisabled={needsCreds || update.isPending} onChange={(e) => update.mutate({ enabled: e.target.checked })} aria-label={`Enable ${s.label}`} /></Box>
          </Tooltip>
        </HStack>

        {s.settingFields.length > 0 && (
          <form onSubmit={(e) => { e.preventDefault(); update.mutate({ settings }); }}>
            <HStack align="end" wrap="wrap">
              {s.settingFields.map((f) => (
                <FormControl key={f.name} maxW="260px"><FormLabel fontSize="sm">{f.label}</FormLabel><Input value={settings[f.name] ?? ''} onChange={(e) => setSettings({ ...settings, [f.name]: e.target.value })} placeholder={f.placeholder} maxLength={100} /></FormControl>
              ))}
              <Button type="submit" size="sm" variant="outline" isLoading={update.isPending}>Save</Button>
            </HStack>
          </form>
        )}

        {s.credential && (
          <Box><Text fontSize="sm" fontWeight={600} mb={2}>API credentials</Text><CredentialForm cred={s.credential} invalidate={['sources', 'integrations']} /></Box>
        )}

        <SimpleGrid columns={{ base: 1, sm: 2 }} spacing={2} fontSize="sm">
          <Text><b>Last successful fetch:</b> {s.lastSuccessAt ? `${fromNow(s.lastSuccessAt)} (${fmtDate(s.lastSuccessAt)})` : 'never'}</Text>
          <Text><b>Last result count:</b> {s.lastFetchCount ?? '—'}</Text>
        </SimpleGrid>

        {s.lastError && (
          <Alert status="error" borderRadius="lg" alignItems="start"><AlertIcon /><Box><AlertTitle fontSize="sm">Last error · {fromNow(s.lastErrorAt)}</AlertTitle><AlertDescription fontSize="sm" wordBreak="break-word">{s.lastError}</AlertDescription></Box></Alert>
        )}
        <HStack>
          <Button size="sm" variant="outline" onClick={() => { setResult(null); test.mutate(); }} isLoading={test.isPending} isDisabled={needsCreds}>Test connection</Button>
        </HStack>
        <Collapse in={!!result} animateOpacity>
          {result && <Alert status={result.ok ? 'success' : 'error'} borderRadius="lg"><AlertIcon />{result.message}</Alert>}
        </Collapse>
      </Stack>
    </Panel>
  );
}

export default function Sources() {
  const q = useQuery({ queryKey: ['sources'], queryFn: () => get<SourceInfo[]>('/sources') });
  return (
    <>
      <PageHeader title="Job Sources" description="Enable the boards to search. Credentials are encrypted on the server and never shown again." />
      {q.isLoading ? <LoadingSkeleton rows={3} /> : q.error ? <ErrorState error={q.error} onRetry={() => q.refetch()} /> : (
        <Stack spacing={5}>{q.data!.map((s) => <SourceCard key={s.key + (s.credential?.updatedAt ?? '')} s={s} />)}</Stack>
      )}
    </>
  );
}

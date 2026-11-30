import { Alert, AlertIcon, Badge, Box, Button, HStack, SimpleGrid, Stack, Text, useDisclosure, useToast } from '@chakra-ui/react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { CredentialForm } from '../components/CredentialForm';
import { ConfirmDialog, ErrorState, LoadingSkeleton, PageHeader, Panel } from '../components/common';
import { del, get, post } from '../lib/api';
import { fmtDate } from '../lib/format';
import type { CredentialInfo } from '../lib/types';

const ICONS: Record<string, string> = { openai: '🧠', anthropic: '🅰️', google_sheets: '📗', telegram: '✈️' };

function StatusBadge({ c }: { c: CredentialInfo }) {
  if (!c.configured) return <Badge>Not connected</Badge>;
  if (c.lastTestOk === false) return <Badge colorScheme="red">Test failed</Badge>;
  if (c.lastTestOk) return <Badge colorScheme="green">Tested OK</Badge>;
  return <Badge colorScheme="blue">Connected (untested)</Badge>;
}

function IntegrationCard({ c }: { c: CredentialInfo }) {
  const toast = useToast();
  const qc = useQueryClient();
  const confirm = useDisclosure();
  const [show, setShow] = useState(!c.configured);
  const inv = () => qc.invalidateQueries({ queryKey: ['integrations'] });

  const test = useMutation({
    mutationFn: () => post<{ message: string }>(`/credentials/${c.key}/test`),
    onSuccess: (d) => { toast({ status: 'success', title: `${c.label}: ${d.message}` }); inv(); },
    onError: (e: Error) => { toast({ status: 'error', title: `${c.label} test failed`, description: e.message, duration: 9000, isClosable: true }); inv(); },
  });
  const disconnect = useMutation({
    mutationFn: () => del(`/credentials/${c.key}`),
    onSuccess: () => { toast({ status: 'success', title: `${c.label} disconnected`, description: 'Stored credentials were deleted.' }); confirm.onClose(); setShow(true); inv(); qc.invalidateQueries({ queryKey: ['sources'] }); },
    onError: (e: Error) => toast({ status: 'error', title: 'Could not disconnect', description: e.message }),
  });
  const sync = useMutation({
    mutationFn: () => post<{ synced: number }>('/integrations/google_sheets/sync'),
    onSuccess: (d) => toast({ status: 'success', title: `Synced ${d.synced} job(s) to Google Sheets` }),
    onError: (e: Error) => toast({ status: 'error', title: 'Sheets sync failed', description: e.message, duration: 9000, isClosable: true }),
  });

  return (
    <Panel>
      <Stack spacing={4}>
        <HStack justify="space-between" align="start">
          <HStack align="start"><Text fontSize="2xl" aria-hidden>{ICONS[c.key] ?? '🔌'}</Text><Box><Text fontWeight="bold" fontSize="lg">{c.label}</Text><Text fontSize="sm" color="gray.500">{c.description}</Text></Box></HStack>
          <StatusBadge c={c} />
        </HStack>
        {c.lastTestedAt && <Text fontSize="xs" color={c.lastTestOk ? 'green.500' : 'red.400'}>Last test {fmtDate(c.lastTestedAt)}: {c.lastTestMessage}</Text>}
        {c.configured && !show && (
          <Alert status="info" borderRadius="lg" fontSize="sm"><AlertIcon />Credentials are stored encrypted on the server and cannot be viewed.
            {Object.entries(c.secretHints).map(([k, h]) => <Badge key={k} ml={2}>{h}</Badge>)}
          </Alert>
        )}
        {show && <CredentialForm cred={c} invalidate={['integrations']} onSaved={() => setShow(false)} />}
        <HStack wrap="wrap">
          {c.configured && <Button size="sm" variant="outline" onClick={() => setShow((s) => !s)}>{show ? 'Hide form' : 'Update credentials'}</Button>}
          <Button size="sm" onClick={() => test.mutate()} isLoading={test.isPending} isDisabled={!c.configured}>Test connection</Button>
          {c.key === 'google_sheets' && <Button size="sm" variant="outline" onClick={() => sync.mutate()} isLoading={sync.isPending} isDisabled={!c.configured}>Sync matching jobs to sheet</Button>}
          <Button size="sm" variant="ghost" colorScheme="red" onClick={confirm.onOpen} isDisabled={!c.configured}>Disconnect</Button>
        </HStack>
      </Stack>
      <ConfirmDialog isOpen={confirm.isOpen} onClose={confirm.onClose} onConfirm={() => disconnect.mutate()} isLoading={disconnect.isPending} title={`Disconnect ${c.label}?`} confirmLabel="Disconnect"
        body="The stored credentials will be permanently deleted. Features that depend on this integration stop working until you reconnect." />
    </Panel>
  );
}

export default function Integrations() {
  const q = useQuery({ queryKey: ['integrations'], queryFn: () => get<CredentialInfo[]>('/integrations') });
  return (
    <>
      <PageHeader title="Integrations" description="Secrets are encrypted at rest on the backend (AES-256-GCM). They are write-only: the UI only ever sees a masked hint." />
      {q.isLoading ? <LoadingSkeleton rows={3} /> : q.error ? <ErrorState error={q.error} onRetry={() => q.refetch()} /> : (
        <SimpleGrid columns={{ base: 1, xl: 2 }} spacing={5}>{q.data!.map((c) => <IntegrationCard key={c.key} c={c} />)}</SimpleGrid>
      )}
    </>
  );
}

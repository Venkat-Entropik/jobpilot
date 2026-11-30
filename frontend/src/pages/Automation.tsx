import {
  Alert, AlertDescription, AlertIcon, AlertTitle, Badge, Box, Button, Drawer, DrawerBody, DrawerCloseButton, DrawerContent, DrawerHeader, DrawerOverlay, FormControl, FormErrorMessage, FormHelperText, FormLabel, HStack, Input,
  Link, Select, SimpleGrid, Stack, Switch, Table, TableContainer, Tabs, TabList, Tab, TabPanels, TabPanel, Tbody, Td, Text, Th, Thead, Tr, useToast, Code,
} from '@chakra-ui/react';
import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useMemo, useState } from 'react';
import { Controller, useForm } from 'react-hook-form';
import { EmptyState, ErrorState, FormSkeleton, LoadingSkeleton, PageHeader, Panel, RunBadge } from '../components/common';
import { applyFieldErrors, get, post, put } from '../lib/api';
import { fmtDate, fmtDuration, fromNow } from '../lib/format';
import { automationSchema, type AutomationForm } from '../lib/schemas';
import type { N8nStatus, Run, RunLog } from '../lib/types';

const levelColor = { DEBUG: 'gray', INFO: 'blue', WARN: 'orange', ERROR: 'red' } as const;
const isActive = (r?: Run | null) => !!r && ['QUEUED', 'RUNNING'].includes(r.status);

function LogList({ logs }: { logs: RunLog[] }) {
  if (!logs.length) return <Text fontSize="sm" color="gray.500">No log entries.</Text>;
  return (
    <Stack spacing={1} fontFamily="mono" fontSize="xs">
      {logs.map((l) => (
        <HStack key={l.id} align="start" spacing={2}>
          <Text color="gray.500" flexShrink={0}>{new Date(l.createdAt).toLocaleTimeString()}</Text>
          <Badge colorScheme={levelColor[l.level]} flexShrink={0}>{l.level}</Badge>
          <Text wordBreak="break-word">{l.source ? `[${l.source}] ` : ''}{l.message}</Text>
        </HStack>
      ))}
    </Stack>
  );
}

function RunDrawer({ id, onClose }: { id: string | null; onClose: () => void }) {
  const q = useQuery({ queryKey: ['run', id], queryFn: () => get<Run>(`/runs/${id}`), enabled: !!id, refetchInterval: (qq) => (isActive(qq.state.data) ? 2000 : false) });
  const r = q.data;
  return (
    <Drawer isOpen={!!id} onClose={onClose} size="lg">
      <DrawerOverlay /><DrawerContent><DrawerCloseButton />
        <DrawerHeader>Run details {r && <RunBadge status={r.status} />}</DrawerHeader>
        <DrawerBody pb={8}>
          {q.isLoading && <LoadingSkeleton />}{q.error && <ErrorState error={q.error} onRetry={() => q.refetch()} />}
          {r && (
            <Stack spacing={4}>
              <Text fontSize="sm">Started {fmtDate(r.startedAt)} · {r.trigger.toLowerCase()} · engine {r.engine}{r.n8nExecutionId ? ` · n8n execution ${r.n8nExecutionId}` : ''}</Text>
              {r.error && <Alert status="error" borderRadius="lg"><AlertIcon />{r.error}</Alert>}
              <Text fontSize="sm">Fetched {r.stats.fetched ?? 0} · New {r.stats.new ?? 0} · Filtered {r.stats.filtered ?? 0} · Duplicates {r.stats.duplicates ?? 0} · Scored {r.stats.scored ?? 0} · Matching {r.stats.matched ?? 0} · Errors {r.stats.errors ?? 0}</Text>
              <Box p={3} borderWidth="1px" borderRadius="lg" maxH="60vh" overflowY="auto"><LogList logs={r.logs ?? []} /></Box>
            </Stack>
          )}
        </DrawerBody>
      </DrawerContent>
    </Drawer>
  );
}

export default function Automation() {
  const toast = useToast();
  const qc = useQueryClient();
  const [openRun, setOpenRun] = useState<string | null>(null);
  const [page, setPage] = useState(1);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [startError, setStartError] = useState<string | null>(null);
  const tzs = useMemo(() => { try { return (Intl as any).supportedValuesOf('timeZone') as string[]; } catch { return ['UTC']; } }, []);

  const settings = useQuery({ queryKey: ['automation'], queryFn: () => get<AutomationForm>('/automation') });
  const n8n = useQuery({ queryKey: ['n8n-status'], queryFn: () => get<N8nStatus>('/automation/n8n'), refetchInterval: 30_000 });
  const runs = useQuery({ queryKey: ['runs', page], queryFn: () => get<{ items: Run[]; total: number; pageSize: number }>(`/runs?page=${page}`), refetchInterval: (qq) => (qq.state.data?.items.some(isActive) ? 3000 : false) });
  const logs = useQuery({ queryKey: ['logs'], queryFn: () => get<RunLog[]>('/logs?level=WARN') });
  const activeFromList = runs.data?.items.find(isActive)?.id ?? null;
  const currentId = activeId ?? activeFromList;
  const current = useQuery({ queryKey: ['run', currentId], queryFn: () => get<Run>(`/runs/${currentId}`), enabled: !!currentId, refetchInterval: (qq) => (isActive(qq.state.data) ? 2000 : false) });
  const live = current.data && isActive(current.data) ? current.data : null;

  useEffect(() => {
    if (current.data && !isActive(current.data)) {
      qc.invalidateQueries({ queryKey: ['runs'] }); qc.invalidateQueries({ queryKey: ['logs'] }); qc.invalidateQueries({ queryKey: ['dashboard'] }); qc.invalidateQueries({ queryKey: ['jobs'] });
    }
  }, [current.data?.status]); // eslint-disable-line react-hooks/exhaustive-deps

  const form = useForm<AutomationForm>({ resolver: zodResolver(automationSchema) as any, defaultValues: { enabled: false, dailyTime: '09:00', timezone: 'UTC', maxJobsPerRun: 50, retryAttempts: 2, retryBackoffSeconds: 30 } });
  const { register, control, handleSubmit, reset, setError, formState: { errors, isDirty } } = form;
  useEffect(() => { if (settings.data) reset(settings.data); }, [settings.data, reset]);

  const save = useMutation({
    mutationFn: (v: AutomationForm) => put('/automation', v),
    onSuccess: (d) => { toast({ status: 'success', title: 'Automation settings saved', description: 'The scheduler uses them immediately — no restart or n8n edit needed.' }); qc.setQueryData(['automation'], d); },
    onError: (e) => { if (!applyFieldErrors(e, setError)) toast({ status: 'error', title: 'Could not save', description: (e as Error).message }); },
  });
  const run = useMutation({
    mutationFn: () => post<Run>('/automation/run'),
    onMutate: () => setStartError(null),
    onSuccess: (r) => { setActiveId(r.id); toast({ status: 'info', title: 'Job search started' }); qc.invalidateQueries({ queryKey: ['runs'] }); },
    onError: (e: Error) => { setStartError(e.message); toast({ status: 'error', title: 'Could not start job search', description: e.message, duration: 10000, isClosable: true }); qc.invalidateQueries({ queryKey: ['runs'] }); },
  });
  const sync = useMutation({
    mutationFn: () => post<{ id: string; created: boolean }>('/automation/n8n/sync'),
    onSuccess: (d) => { toast({ status: 'success', title: d.created ? 'Workflow imported and activated in n8n' : 'Workflow updated and activated in n8n' }); qc.invalidateQueries({ queryKey: ['n8n-status'] }); },
    onError: (e: Error) => toast({ status: 'error', title: 'Workflow sync failed', description: e.message, duration: 10000, isClosable: true }),
  });

  const ns = n8n.data;
  const nsStatus = !ns ? 'info' : ns.mode === 'local' ? 'info' : !ns.reachable ? 'error' : ns.workflowFound === false || ns.workflowActive === false ? 'warning' : 'success';
  const totalPages = runs.data ? Math.max(1, Math.ceil(runs.data.total / runs.data.pageSize)) : 1;

  return (
    <>
      <PageHeader title="Automation" description="Schedule and monitor your job search. Settings live in the database and are read fresh by every run."
        actions={<Button onClick={() => run.mutate()} isLoading={run.isPending} isDisabled={!!live}>Run job search now</Button>} />
      {startError && <Alert status="error" borderRadius="xl" mb={4} role="alert"><AlertIcon /><Box><AlertTitle>Run could not start</AlertTitle><AlertDescription>{startError}</AlertDescription></Box></Alert>}

      {live && (
        <Panel title={<HStack as="span"><span>Run in progress</span><RunBadge status={live.status} /></HStack> as any} mb={6} borderColor="brand.400">
          <Text fontSize="sm" mb={3}>New {live.stats.new ?? 0} · Scored {live.stats.scored ?? 0} · Matching {live.stats.matched ?? 0} · Errors {live.stats.errors ?? 0} · started {fromNow(live.startedAt)}</Text>
          <Box p={3} borderWidth="1px" borderRadius="lg" maxH="220px" overflowY="auto"><LogList logs={(live.logs ?? []).slice(-30)} /></Box>
        </Panel>
      )}
      {current.data && !live && activeId && (
        <Alert status={current.data.status === 'FAILED' ? 'error' : current.data.status === 'PARTIAL' ? 'warning' : 'success'} borderRadius="xl" mb={6}><AlertIcon />
          Run {current.data.status.toLowerCase()}: {current.data.stats.new ?? 0} new, {current.data.stats.matched ?? 0} matching, {current.data.stats.errors ?? 0} error(s). {current.data.error}
          <Button size="xs" ml={3} variant="outline" onClick={() => setOpenRun(current.data!.id)}>Details</Button>
        </Alert>
      )}

      <SimpleGrid columns={{ base: 1, xl: 2 }} spacing={6} mb={6}>
        {settings.isLoading ? <FormSkeleton /> : settings.error ? <ErrorState error={settings.error} onRetry={() => settings.refetch()} /> : (
          <Panel title="Schedule & behaviour">
            <form onSubmit={handleSubmit((v) => save.mutate(v))} noValidate>
              <Stack spacing={4}>
                <Controller control={control} name="enabled" render={({ field }) => (
                  <FormControl display="flex" alignItems="center"><Switch id="auto-en" isChecked={field.value} onChange={field.onChange} /><FormLabel htmlFor="auto-en" mb={0} ml={3}>Run automatically every day</FormLabel></FormControl>
                )} />
                <SimpleGrid columns={{ base: 1, sm: 2 }} spacing={4}>
                  <FormControl isInvalid={!!errors.dailyTime}><FormLabel fontSize="sm">Daily execution time</FormLabel><Input type="time" {...register('dailyTime')} /><FormErrorMessage>{errors.dailyTime?.message}</FormErrorMessage></FormControl>
                  <FormControl isInvalid={!!errors.timezone}><FormLabel fontSize="sm">Timezone</FormLabel>
                    <Select {...register('timezone')}>{tzs.includes('UTC') ? null : <option value="UTC">UTC</option>}{tzs.map((t) => <option key={t} value={t}>{t}</option>)}</Select><FormErrorMessage>{errors.timezone?.message}</FormErrorMessage></FormControl>
                  <FormControl isInvalid={!!errors.maxJobsPerRun}><FormLabel fontSize="sm">Max new jobs per run</FormLabel><Input type="number" {...register('maxJobsPerRun', { valueAsNumber: true })} /><FormErrorMessage>{errors.maxJobsPerRun?.message}</FormErrorMessage></FormControl>
                  <FormControl isInvalid={!!errors.retryAttempts}><FormLabel fontSize="sm">Retry attempts</FormLabel><Input type="number" {...register('retryAttempts', { valueAsNumber: true })} /><FormErrorMessage>{errors.retryAttempts?.message}</FormErrorMessage></FormControl>
                  <FormControl isInvalid={!!errors.retryBackoffSeconds}><FormLabel fontSize="sm">Retry backoff (seconds)</FormLabel><Input type="number" {...register('retryBackoffSeconds', { valueAsNumber: true })} /><FormHelperText>Doubles after each failed attempt.</FormHelperText><FormErrorMessage>{errors.retryBackoffSeconds?.message}</FormErrorMessage></FormControl>
                </SimpleGrid>
                <HStack><Button type="submit" isLoading={save.isPending} isDisabled={!isDirty}>Save settings</Button></HStack>
              </Stack>
            </form>
          </Panel>
        )}

        <Panel title="n8n workflow engine" actions={ns && <Badge colorScheme={nsStatus === 'success' ? 'green' : nsStatus === 'error' ? 'red' : nsStatus === 'warning' ? 'orange' : 'blue'}>{ns.mode === 'local' ? 'Local mode' : ns.reachable ? 'Reachable' : 'Unreachable'}</Badge>}>
          {n8n.isLoading ? <LoadingSkeleton rows={2} /> : n8n.error ? <ErrorState error={n8n.error} onRetry={() => n8n.refetch()} /> : ns && (
            <Stack spacing={3} fontSize="sm">
              <Alert status={nsStatus as any} borderRadius="lg"><AlertIcon />{ns.message}</Alert>
              {ns.mode === 'n8n' && (
                <>
                  <Text>Webhook: <Code fontSize="xs" wordBreak="break-all">{ns.webhookUrl}</Code></Text>
                  <Text>Workflow: {ns.workflowFound == null ? 'unknown (no N8N_API_KEY)' : ns.workflowFound ? (ns.workflowActive ? 'imported & active' : 'imported, inactive') : 'not imported'}</Text>
                  <HStack wrap="wrap">
                    <Button size="sm" onClick={() => sync.mutate()} isLoading={sync.isPending} isDisabled={!ns.apiConfigured}>Sync workflow to n8n</Button>
                    <Button as={Link} href={ns.editorUrl} isExternal size="sm" variant="outline" _hover={{ textDecoration: 'none' }}>Open n8n editor</Button>
                    <Button size="sm" variant="ghost" onClick={() => n8n.refetch()}>Re-check</Button>
                  </HStack>
                  {!ns.apiConfigured && <Text fontSize="xs" color="gray.500">Set N8N_API_KEY in the backend environment to enable one-click sync and execution status.</Text>}
                </>
              )}
            </Stack>
          )}
        </Panel>
      </SimpleGrid>

      <Panel>
        <Tabs variant="line" isLazy>
          <TabList><Tab>Execution history</Tab><Tab>Warnings &amp; errors</Tab></TabList>
          <TabPanels>
            <TabPanel px={0}>
              {runs.isLoading ? <LoadingSkeleton /> : runs.error ? <ErrorState error={runs.error} onRetry={() => runs.refetch()} /> : !runs.data?.items.length ? (
                <EmptyState icon="⏱️" title="No runs yet" description="Click “Run job search now” to start your first execution." />
              ) : (
                <>
                  <TableContainer>
                    <Table size="sm">
                      <Thead><Tr><Th>Started</Th><Th>Status</Th><Th>Trigger</Th><Th>Duration</Th><Th isNumeric>New</Th><Th isNumeric>Matching</Th><Th isNumeric>Errors</Th><Th>n8n exec</Th><Th /></Tr></Thead>
                      <Tbody>
                        {runs.data.items.map((r) => (
                          <Tr key={r.id}>
                            <Td>{fmtDate(r.startedAt)}</Td><Td><RunBadge status={r.status} /></Td><Td>{r.trigger.toLowerCase()}</Td><Td>{fmtDuration(r.startedAt, r.finishedAt)}</Td>
                            <Td isNumeric>{r.stats.new ?? 0}</Td><Td isNumeric>{r.stats.matched ?? 0}</Td><Td isNumeric>{r.stats.errors ?? 0}</Td><Td>{r.n8nExecutionId ?? '—'}</Td>
                            <Td><Button size="xs" variant="outline" onClick={() => setOpenRun(r.id)}>Logs</Button></Td>
                          </Tr>
                        ))}
                      </Tbody>
                    </Table>
                  </TableContainer>
                  <HStack mt={3} justify="flex-end"><Button size="sm" variant="outline" isDisabled={page <= 1} onClick={() => setPage(page - 1)}>Previous</Button><Text fontSize="sm">Page {page} of {totalPages}</Text><Button size="sm" variant="outline" isDisabled={page >= totalPages} onClick={() => setPage(page + 1)}>Next</Button></HStack>
                </>
              )}
            </TabPanel>
            <TabPanel px={0}>
              {logs.isLoading ? <LoadingSkeleton rows={3} /> : logs.error ? <ErrorState error={logs.error} onRetry={() => logs.refetch()} /> : !logs.data?.length ? <EmptyState icon="✅" title="No warnings or errors" description="Everything has been running cleanly." /> : (
                <Box maxH="400px" overflowY="auto"><LogList logs={logs.data} /></Box>
              )}
            </TabPanel>
          </TabPanels>
        </Tabs>
      </Panel>
      <RunDrawer id={openRun} onClose={() => setOpenRun(null)} />
    </>
  );
}

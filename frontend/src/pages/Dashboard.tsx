import { Alert, AlertDescription, AlertIcon, Box, Button, HStack, SimpleGrid, Table, TableContainer, Tbody, Td, Text, Th, Thead, Tr, useColorModeValue, useToast, Link as CLink } from '@chakra-ui/react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Area, AreaChart, CartesianGrid, Legend, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { Link as RouterLink } from 'react-router-dom';
import { DemoBadge, EmptyState, ErrorState, LoadingSkeleton, PageHeader, Panel, RunBadge, ScoreBadge, StatCard, StatusBadge } from '../components/common';
import { useDemo } from '../hooks/app';
import { get, post, qs } from '../lib/api';
import { fmtDate, fromNow } from '../lib/format';
import type { Job, Run } from '../lib/types';

interface Dash {
  totals: { discovered: number; matching: number; shortlisted: number; applied: number; interviews: number; averageScore: number | null };
  threshold: number; recentJobs: Job[]; activity: { date: string; discovered: number; matching: number }[]; lastRun: Run | null; demoCount: number;
}

export default function Dashboard() {
  const { showDemo, setShowDemo } = useDemo();
  const qc = useQueryClient();
  const toast = useToast();
  const grid = useColorModeValue('#e2e8f0', '#2d3748');
  const q = useQuery({
    queryKey: ['dashboard', showDemo],
    queryFn: () => get<Dash>(`/dashboard${qs({ includeDemo: showDemo, days: 30 })}`),
    refetchInterval: (query) => (['QUEUED', 'RUNNING'].includes(query.state.data?.lastRun?.status ?? '') ? 3000 : false),
  });
  const run = useMutation({
    mutationFn: () => post('/automation/run'),
    onSuccess: () => { toast({ status: 'success', title: 'Job search started', description: 'Follow live progress on the Automation page.' }); qc.invalidateQueries({ queryKey: ['dashboard'] }); },
    onError: (e: Error) => toast({ status: 'error', title: 'Could not start job search', description: e.message, duration: 9000, isClosable: true }),
  });
  const d = q.data;
  const t = d?.totals;
  const empty = d && d.totals.discovered === 0;
  const runButton = <Button onClick={() => run.mutate()} isLoading={run.isPending}>Run job search now</Button>;

  return (
    <>
      <PageHeader title="Dashboard" description="Real numbers from your database — nothing is simulated." actions={runButton} />
      {q.error && <ErrorState error={q.error} onRetry={() => q.refetch()} />}
      {!showDemo && (d?.demoCount ?? 0) > 0 && (
        <Alert status="info" borderRadius="xl" mb={4}><AlertIcon /><AlertDescription>{d!.demoCount} demo record(s) are hidden. <CLink textDecoration="underline" onClick={() => setShowDemo(true)}>Show them</CLink></AlertDescription></Alert>
      )}
      <SimpleGrid columns={{ base: 2, md: 3, xl: 6 }} spacing={4} mb={6}>
        <StatCard label="Jobs discovered" value={t?.discovered} loading={q.isLoading} />
        <StatCard label="Matching jobs" value={t?.matching} help={d ? `score ≥ ${d.threshold}%` : undefined} loading={q.isLoading} />
        <StatCard label="Shortlisted" value={t?.shortlisted} loading={q.isLoading} />
        <StatCard label="Applications sent" value={t?.applied} loading={q.isLoading} />
        <StatCard label="Interviews" value={t?.interviews} loading={q.isLoading} />
        <StatCard label="Avg match score" value={t?.averageScore == null ? '—' : `${t.averageScore}%`} loading={q.isLoading} />
      </SimpleGrid>

      {q.isLoading ? <LoadingSkeleton /> : empty ? (
        <EmptyState icon="🚀" title="No jobs yet" description="Set up your profile and preferences, enable a job source, then run your first job search."
          action={<HStack flexWrap="wrap" justify="center"><Button as={RouterLink} to="/preferences" variant="outline">Job preferences</Button><Button as={RouterLink} to="/sources" variant="outline">Job sources</Button>{runButton}</HStack>} />
      ) : d && (
        <SimpleGrid columns={{ base: 1, xl: 3 }} spacing={6}>
          <Panel title="Discovery activity" description="Last 30 days" gridColumn={{ xl: 'span 2' }}>
            <Box h="280px" role="img" aria-label="Chart of jobs discovered and matching per day">
              <ResponsiveContainer>
                <AreaChart data={d.activity} margin={{ left: -20, right: 8, top: 8 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke={grid} />
                  <XAxis dataKey="date" tickFormatter={(v: string) => v.slice(5)} fontSize={11} interval="preserveStartEnd" />
                  <YAxis allowDecimals={false} fontSize={11} />
                  <Tooltip />
                  <Legend />
                  <Area type="monotone" dataKey="discovered" name="Discovered" stroke="#6366f1" fill="#6366f1" fillOpacity={0.25} />
                  <Area type="monotone" dataKey="matching" name="Matching" stroke="#10b981" fill="#10b981" fillOpacity={0.3} />
                </AreaChart>
              </ResponsiveContainer>
            </Box>
          </Panel>
          <Panel title="Last run">
            {d.lastRun ? (
              <Box fontSize="sm">
                <HStack mb={2}><RunBadge status={d.lastRun.status} /><Text color="gray.500">{fromNow(d.lastRun.startedAt)}</Text></HStack>
                <Text>New jobs: <b>{d.lastRun.stats.new ?? 0}</b> · Matching: <b>{d.lastRun.stats.matched ?? 0}</b> · Errors: <b>{d.lastRun.stats.errors ?? 0}</b></Text>
                <Text color="gray.500" mt={1}>{fmtDate(d.lastRun.startedAt)}</Text>
                {d.lastRun.error && <Alert status="error" mt={3} borderRadius="lg" fontSize="xs"><AlertIcon />{d.lastRun.error}</Alert>}
                <Button as={RouterLink} to="/automation" size="sm" variant="outline" mt={3}>View execution history</Button>
              </Box>
            ) : <Text fontSize="sm" color="gray.500">No runs yet.</Text>}
          </Panel>
          <Panel title="Recent job listings" gridColumn={{ xl: 'span 3' }} actions={<Button as={RouterLink} to="/jobs" size="sm" variant="ghost">View all</Button>}>
            {d.recentJobs.length === 0 ? <Text color="gray.500" fontSize="sm">Nothing yet.</Text> : (
              <TableContainer>
                <Table size="sm">
                  <Thead><Tr><Th>Job</Th><Th>Location</Th><Th>Source</Th><Th>Score</Th><Th>Status</Th><Th>Found</Th></Tr></Thead>
                  <Tbody>
                    {d.recentJobs.map((j) => (
                      <Tr key={j.id}>
                        <Td><HStack>{j.isDemo && <DemoBadge />}<Box><Text fontWeight={600}>{j.title}</Text><Text fontSize="xs" color="gray.500">{j.company}</Text></Box></HStack></Td>
                        <Td>{j.location ?? '—'}</Td><Td>{j.source}</Td><Td><ScoreBadge score={j.matchScore} threshold={d.threshold} /></Td><Td><StatusBadge status={j.status} /></Td><Td>{fromNow(j.discoveredAt)}</Td>
                      </Tr>
                    ))}
                  </Tbody>
                </Table>
              </TableContainer>
            )}
          </Panel>
        </SimpleGrid>
      )}
    </>
  );
}

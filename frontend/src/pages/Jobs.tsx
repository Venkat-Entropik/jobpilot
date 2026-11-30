import { Box, Button, Flex, HStack, Input, Select, SimpleGrid, Table, TableContainer, Tag, Tbody, Td, Text, Th, Thead, Tr, Wrap, Link as CLink } from '@chakra-ui/react';
import { useQuery } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { Link as RouterLink } from 'react-router-dom';
import { DemoBadge, EmptyState, ErrorState, LoadingSkeleton, PageHeader, ScoreBadge, StatusBadge } from '../components/common';
import { JobDrawer } from '../components/JobDrawer';
import { useDemo, useSettings } from '../hooks/app';
import { get, qs } from '../lib/api';
import { fmtExperience, fmtSalary, fromNow, labelize } from '../lib/format';
import { JOB_STATUSES, type Job } from '../lib/types';

interface JobList { items: Job[]; total: number; page: number; pageSize: number; sources: string[] }

export default function Jobs() {
  const { showDemo } = useDemo();
  const { data: settings } = useSettings();
  const [search, setSearch] = useState('');
  const [debounced, setDebounced] = useState('');
  const [status, setStatus] = useState('');
  const [source, setSource] = useState('');
  const [workMode, setWorkMode] = useState('');
  const [minScore, setMinScore] = useState('');
  const [sort, setSort] = useState('recent');
  const [page, setPage] = useState(1);
  const [open, setOpen] = useState<string | null>(null);

  useEffect(() => { const t = setTimeout(() => { setDebounced(search); setPage(1); }, 300); return () => clearTimeout(t); }, [search]);
  const pageSize = settings?.itemsPerPage ?? 20;
  const params = { search: debounced, status, source, workMode, minScore, sort, page, pageSize, includeDemo: showDemo };
  const q = useQuery({ queryKey: ['jobs', params], queryFn: () => get<JobList>(`/jobs${qs(params)}`), placeholderData: (p) => p });
  const pages = q.data ? Math.max(1, Math.ceil(q.data.total / q.data.pageSize)) : 1;
  const reset = (fn: (v: string) => void) => (e: React.ChangeEvent<HTMLSelectElement | HTMLInputElement>) => { fn(e.target.value); setPage(1); };
  const filtered = !!(debounced || status || source || workMode || minScore);

  return (
    <>
      <PageHeader title="Job Explorer" description="Search, filter and act on every job discovered by your automation." />
      <SimpleGrid columns={{ base: 1, sm: 2, lg: 6 }} spacing={3} mb={5}>
        <Input placeholder="Search title, company, location…" aria-label="Search jobs" value={search} onChange={(e) => setSearch(e.target.value)} gridColumn={{ lg: 'span 2' }} />
        <Select aria-label="Status" placeholder="All statuses" value={status} onChange={reset(setStatus)}>{JOB_STATUSES.map((s) => <option key={s} value={s}>{labelize(s)}</option>)}</Select>
        <Select aria-label="Source" placeholder="All sources" value={source} onChange={reset(setSource)}>{(q.data?.sources ?? []).map((s) => <option key={s} value={s}>{s}</option>)}</Select>
        <Select aria-label="Work mode" placeholder="Any work mode" value={workMode} onChange={reset(setWorkMode)}>{['REMOTE', 'HYBRID', 'ONSITE'].map((s) => <option key={s} value={s}>{labelize(s)}</option>)}</Select>
        <HStack>
          <Select aria-label="Minimum score" placeholder="Any score" value={minScore} onChange={reset(setMinScore)}>{[50, 60, 70, 80, 90].map((s) => <option key={s} value={s}>{s}%+</option>)}</Select>
          <Select aria-label="Sort" value={sort} onChange={reset(setSort)}><option value="recent">Newest</option><option value="score">Best match</option><option value="salary">Salary</option></Select>
        </HStack>
      </SimpleGrid>

      {q.isLoading ? <LoadingSkeleton rows={6} /> : q.error ? <ErrorState error={q.error} onRetry={() => q.refetch()} /> : !q.data?.items.length ? (
        <EmptyState icon="🔎" title={filtered ? 'No jobs match these filters' : 'No jobs discovered yet'}
          description={filtered ? 'Try clearing a filter or searching for something else.' : 'Configure your preferences and a job source, then run a job search from the Automation page.'}
          action={!filtered && <Button as={RouterLink} to="/automation">Go to Automation</Button>} />
      ) : (
        <>
          <Box borderWidth="1px" borderRadius="xl" overflow="hidden" bg="chakra-body-bg">
            <TableContainer>
              <Table size="sm" variant="simple">
                <Thead><Tr><Th>Job</Th><Th>Location</Th><Th>Experience</Th><Th>Salary</Th><Th>Score</Th><Th>Missing skills</Th><Th>Status</Th></Tr></Thead>
                <Tbody>
                  {q.data.items.map((j) => (
                    <Tr key={j.id} _hover={{ bg: 'blackAlpha.50', _dark: { bg: 'whiteAlpha.100' } }} cursor="pointer" onClick={() => setOpen(j.id)} tabIndex={0} onKeyDown={(e) => e.key === 'Enter' && setOpen(j.id)}>
                      <Td maxW="280px" whiteSpace="normal">
                        <HStack>{j.isDemo && <DemoBadge />}<CLink fontWeight={600} onClick={(e) => { e.preventDefault(); setOpen(j.id); }}>{j.title}</CLink></HStack>
                        <Text fontSize="xs" color="gray.500">{j.company} · {j.source} · {fromNow(j.discoveredAt)}</Text>
                      </Td>
                      <Td whiteSpace="normal">{j.location ?? '—'}</Td>
                      <Td>{fmtExperience(j.experienceMin, j.experienceMax)}</Td>
                      <Td>{fmtSalary(j.salaryMin, j.salaryMax, j.salaryCurrency)}</Td>
                      <Td><ScoreBadge score={j.matchScore} /></Td>
                      <Td maxW="220px" whiteSpace="normal"><Wrap>{j.missingSkills.slice(0, 3).map((s) => <Tag key={s} size="sm" colorScheme="red" variant="subtle">{s}</Tag>)}{j.missingSkills.length > 3 && <Text fontSize="xs">+{j.missingSkills.length - 3}</Text>}</Wrap></Td>
                      <Td><StatusBadge status={j.status} /></Td>
                    </Tr>
                  ))}
                </Tbody>
              </Table>
            </TableContainer>
          </Box>
          <Flex mt={4} justify="space-between" align="center" wrap="wrap" gap={2}>
            <Text fontSize="sm" color="gray.500">{q.data.total} job{q.data.total === 1 ? '' : 's'}</Text>
            <HStack>
              <Button size="sm" variant="outline" onClick={() => setPage((p) => p - 1)} isDisabled={page <= 1}>Previous</Button>
              <Text fontSize="sm">Page {page} of {pages}</Text>
              <Button size="sm" variant="outline" onClick={() => setPage((p) => p + 1)} isDisabled={page >= pages}>Next</Button>
            </HStack>
          </Flex>
        </>
      )}
      <JobDrawer jobId={open} onClose={() => setOpen(null)} />
    </>
  );
}

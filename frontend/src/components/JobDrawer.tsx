import {
  Alert, AlertIcon, Badge, Box, Button, ButtonGroup, Divider, Drawer, DrawerBody, DrawerCloseButton, DrawerContent, DrawerHeader, DrawerOverlay, Heading, HStack,
  Link, Progress, Stack, Tag, Text, Textarea, useClipboard, useToast, Wrap, WrapItem, Flex,
} from '@chakra-ui/react';
import { ExternalLinkIcon } from '@chakra-ui/icons';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { get, patch, post } from '../lib/api';
import { fmtDate, fmtExperience, fmtSalary, labelize } from '../lib/format';
import type { Job, JobStatus } from '../lib/types';
import { ConfirmDialog, DemoBadge, ErrorState, LoadingSkeleton, ScoreBadge, StatusBadge } from './common';

function Copyable({ text }: { text: string }) {
  const { onCopy, hasCopied } = useClipboard(text);
  return <Button size="xs" variant="outline" onClick={onCopy}>{hasCopied ? 'Copied' : 'Copy'}</Button>;
}

export function JobDrawer({ jobId, onClose }: { jobId: string | null; onClose: () => void }) {
  const toast = useToast();
  const qc = useQueryClient();
  const [confirmReject, setConfirmReject] = useState(false);
  const [notes, setNotes] = useState('');

  const q = useQuery({ queryKey: ['job', jobId], queryFn: () => get<Job>(`/jobs/${jobId}`), enabled: !!jobId });
  const job = q.data;
  useEffect(() => { setNotes(job?.notes ?? ''); }, [job?.id, job?.notes]);

  const refresh = () => ['job', 'jobs', 'applications', 'dashboard'].forEach((k) => qc.invalidateQueries({ queryKey: [k] }));
  const onError = (title: string) => (e: Error) => toast({ status: 'error', title, description: e.message });

  const setStatus = useMutation({
    mutationFn: (status: JobStatus) => patch(`/jobs/${jobId}/status`, { status }),
    onSuccess: (_d, s) => { toast({ status: 'success', title: `Marked as ${labelize(s)}` }); refresh(); },
    onError: onError('Could not update status'),
  });
  const cover = useMutation({
    mutationFn: () => post(`/jobs/${jobId}/cover-letter`),
    onSuccess: () => { toast({ status: 'success', title: 'New cover letter generated' }); refresh(); },
    onError: onError('Could not generate cover letter'),
  });
  const rescore = useMutation({
    mutationFn: () => post(`/jobs/${jobId}/rescore`),
    onSuccess: () => { toast({ status: 'success', title: 'Job re-scored' }); refresh(); },
    onError: onError('Could not re-score'),
  });
  const saveNotes = useMutation({
    mutationFn: () => patch(`/jobs/${jobId}/notes`, { notes }),
    onSuccess: () => { toast({ status: 'success', title: 'Notes saved' }); refresh(); },
    onError: onError('Could not save notes'),
  });

  return (
    <Drawer isOpen={!!jobId} onClose={onClose} size="lg" placement="right">
      <DrawerOverlay />
      <DrawerContent>
        <DrawerCloseButton />
        <DrawerHeader pr={12}>
          {job ? (
            <Stack spacing={1}>
              <HStack wrap="wrap">{job.isDemo && <DemoBadge />}<StatusBadge status={job.status} /><ScoreBadge score={job.matchScore} /></HStack>
              <Heading size="md">{job.title}</Heading>
              <Text fontSize="sm" fontWeight="normal" color="gray.500">{job.company} · {job.location ?? 'Location n/a'}</Text>
            </Stack>
          ) : 'Job details'}
        </DrawerHeader>
        <DrawerBody pb={8}>
          {q.isLoading && <LoadingSkeleton />}
          {q.error && <ErrorState error={q.error} onRetry={() => q.refetch()} />}
          {job && (
            <Stack spacing={5}>
              {job.isDemo && <Alert status="warning" borderRadius="lg"><AlertIcon />Sample record — demo data, not a real job.</Alert>}
              <ButtonGroup size="sm" isAttached={false} flexWrap="wrap" gap={2}>
                <Button as={Link} href={job.url} isExternal rightIcon={<ExternalLinkIcon />} _hover={{ textDecoration: 'none' }}>Open original listing</Button>
                <Button variant="outline" colorScheme="purple" onClick={() => setStatus.mutate('SHORTLISTED')} isDisabled={job.status === 'SHORTLISTED'} isLoading={setStatus.isPending}>Shortlist</Button>
                <Button variant="outline" colorScheme="blue" onClick={() => setStatus.mutate('APPLIED')} isDisabled={job.status === 'APPLIED'}>Mark applied</Button>
                <Button variant="outline" colorScheme="red" onClick={() => setConfirmReject(true)} isDisabled={job.status === 'REJECTED'}>Reject</Button>
                <Button variant="ghost" onClick={() => rescore.mutate()} isLoading={rescore.isPending}>Re-score</Button>
              </ButtonGroup>

              <Box fontSize="sm">
                <Wrap spacing={4}>
                  <WrapItem><Text><b>Experience:</b> {fmtExperience(job.experienceMin, job.experienceMax)}</Text></WrapItem>
                  <WrapItem><Text><b>Salary:</b> {fmtSalary(job.salaryMin, job.salaryMax, job.salaryCurrency)}</Text></WrapItem>
                  <WrapItem><Text><b>Mode:</b> {job.workMode ? labelize(job.workMode) : '—'}</Text></WrapItem>
                  <WrapItem><Text><b>Source:</b> {job.source}</Text></WrapItem>
                  <WrapItem><Text><b>Found:</b> {fmtDate(job.discoveredAt)}</Text></WrapItem>
                </Wrap>
              </Box>

              <Box>
                <Heading size="sm" mb={2}>AI match {job.scoredBy && <Badge ml={2}>{job.scoredBy}</Badge>}</Heading>
                {job.matchReason && <Text fontSize="sm" mb={3}>{job.matchReason}</Text>}
                {job.scoreBreakdown && (
                  <Stack spacing={2} mb={3}>
                    {Object.entries(job.scoreBreakdown).map(([k, v]) => (
                      <Box key={k}><Flex justify="space-between" fontSize="xs"><Text>{labelize(k)}</Text><Text>{Math.round(v)}</Text></Flex><Progress value={v} size="xs" borderRadius="full" colorScheme={v >= 70 ? 'green' : v >= 50 ? 'yellow' : 'red'} /></Box>
                    ))}
                  </Stack>
                )}
                <Wrap>
                  {job.matchedSkills.map((s) => <Tag key={s} colorScheme="green" size="sm">{s}</Tag>)}
                  {job.missingSkills.map((s) => <Tag key={s} colorScheme="red" size="sm" variant="subtle">Missing: {s}</Tag>)}
                </Wrap>
              </Box>
              <Divider />

              <Box>
                <HStack justify="space-between" mb={2}>
                  <Heading size="sm">Cover letter</Heading>
                  <HStack>{job.coverLetter && <Copyable text={job.coverLetter} />}<Button size="xs" onClick={() => cover.mutate()} isLoading={cover.isPending}>{job.coverLetter ? 'Generate another' : 'Generate'}</Button></HStack>
                </HStack>
                {job.coverLetter ? <Text whiteSpace="pre-wrap" fontSize="sm" p={3} borderWidth="1px" borderRadius="lg">{job.coverLetter}</Text> : <Text fontSize="sm" color="gray.500">No cover letter yet. Generated automatically for jobs above your match threshold.</Text>}
              </Box>

              {job.recruiterMessage && (
                <Box>
                  <HStack justify="space-between" mb={2}><Heading size="sm">Recruiter message</Heading><Copyable text={job.recruiterMessage} /></HStack>
                  <Text whiteSpace="pre-wrap" fontSize="sm" p={3} borderWidth="1px" borderRadius="lg">{job.recruiterMessage}</Text>
                </Box>
              )}

              <Box>
                <Heading size="sm" mb={2}>Job description</Heading>
                <Text whiteSpace="pre-wrap" fontSize="sm" maxH="320px" overflowY="auto" p={3} borderWidth="1px" borderRadius="lg">{job.description || 'No description provided.'}</Text>
              </Box>

              <Box>
                <Heading size="sm" mb={2}>Notes</Heading>
                <Textarea value={notes} onChange={(e) => setNotes(e.target.value)} rows={3} maxLength={5000} aria-label="Notes" />
                <Button mt={2} size="sm" onClick={() => saveNotes.mutate()} isLoading={saveNotes.isPending} isDisabled={notes === (job.notes ?? '')}>Save notes</Button>
              </Box>

              <Box>
                <Heading size="sm" mb={2}>History</Heading>
                <Stack spacing={1} fontSize="sm">
                  {(job.history ?? []).map((h) => (
                    <HStack key={h.id}><Text color="gray.500" minW="150px">{fmtDate(h.createdAt)}</Text><Text>{h.fromStatus ? `${labelize(h.fromStatus)} → ` : ''}<b>{labelize(h.toStatus)}</b>{h.note ? ` — ${h.note}` : ''} <Text as="span" color="gray.500">({h.actor})</Text></Text></HStack>
                  ))}
                </Stack>
              </Box>
            </Stack>
          )}
        </DrawerBody>
      </DrawerContent>
      <ConfirmDialog
        isOpen={confirmReject} onClose={() => setConfirmReject(false)} title="Reject this job?" confirmLabel="Reject"
        body="The job moves to the Rejected column. You can move it back later; its history is kept."
        onConfirm={() => { setConfirmReject(false); setStatus.mutate('REJECTED'); }}
      />
    </Drawer>
  );
}

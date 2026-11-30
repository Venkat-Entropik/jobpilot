import { Badge, Box, Card, Flex, Heading, HStack, IconButton, Menu, MenuButton, MenuItem, MenuList, Stack, Text, useColorModeValue, useToast } from '@chakra-ui/react';
import { ChevronDownIcon } from '@chakra-ui/icons';
import { DragDropContext, Draggable, Droppable, type DropResult } from '@hello-pangea/dnd';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { ConfirmDialog, DemoBadge, ErrorState, LoadingSkeleton, PageHeader, ScoreBadge, statusColor } from '../components/common';
import { JobDrawer } from '../components/JobDrawer';
import { useDemo } from '../hooks/app';
import { get, patch, qs } from '../lib/api';
import { fromNow, labelize } from '../lib/format';
import { JOB_STATUSES, type Job, type JobStatus } from '../lib/types';

type BoardCard = Pick<Job, 'id' | 'title' | 'company' | 'location' | 'matchScore' | 'status' | 'isDemo' | 'url' | 'updatedAt'>;
type Board = Record<JobStatus, BoardCard[]>;

export default function Applications() {
  const { showDemo } = useDemo();
  const qc = useQueryClient();
  const toast = useToast();
  const [open, setOpen] = useState<string | null>(null);
  const [rejecting, setRejecting] = useState<{ id: string } | null>(null);
  const key = ['applications', showDemo];
  const colBg = useColorModeValue('gray.100', 'gray.800');
  const cardBg = useColorModeValue('white', 'gray.700');

  const q = useQuery({ queryKey: key, queryFn: () => get<Board>(`/applications${qs({ includeDemo: showDemo })}`) });

  const move = useMutation({
    mutationFn: ({ id, status }: { id: string; status: JobStatus }) => patch(`/jobs/${id}/status`, { status }),
    onMutate: async ({ id, status }) => {
      await qc.cancelQueries({ queryKey: key });
      const prev = qc.getQueryData<Board>(key);
      if (prev) {
        const next = Object.fromEntries(JOB_STATUSES.map((s) => [s, prev[s].filter((c) => c.id !== id)])) as Board;
        const card = JOB_STATUSES.flatMap((s) => prev[s]).find((c) => c.id === id);
        if (card) next[status] = [{ ...card, status, updatedAt: new Date().toISOString() }, ...next[status]];
        qc.setQueryData(key, next);
      }
      return { prev };
    },
    onError: (e: Error, _v, ctx) => { if (ctx?.prev) qc.setQueryData(key, ctx.prev); toast({ status: 'error', title: 'Move failed — reverted', description: e.message }); },
    onSuccess: (_d, v) => toast({ status: 'success', title: `Moved to ${labelize(v.status)}`, duration: 2000 }),
    onSettled: () => { qc.invalidateQueries({ queryKey: ['applications'] }); qc.invalidateQueries({ queryKey: ['dashboard'] }); qc.invalidateQueries({ queryKey: ['jobs'] }); },
  });

  const request = (id: string, status: JobStatus) => (status === 'REJECTED' ? setRejecting({ id }) : move.mutate({ id, status }));
  const onDragEnd = (r: DropResult) => {
    if (!r.destination || r.destination.droppableId === r.source.droppableId) return;
    request(r.draggableId, r.destination.droppableId as JobStatus);
  };

  return (
    <>
      <PageHeader title="Application Tracker" description="Drag jobs between stages. Every move is recorded in the job's history. Discovered shows only jobs above your match threshold." />
      {q.isLoading ? <LoadingSkeleton rows={4} /> : q.error ? <ErrorState error={q.error} onRetry={() => q.refetch()} /> : q.data && (
        <DragDropContext onDragEnd={onDragEnd}>
          <Flex gap={4} overflowX="auto" pb={4} align="start">
            {JOB_STATUSES.map((s) => (
              <Box key={s} minW="270px" w="270px" flexShrink={0} bg={colBg} borderRadius="xl" p={3}>
                <HStack mb={3} justify="space-between"><Heading size="xs" textTransform="uppercase" letterSpacing="wide">{labelize(s)}</Heading><Badge colorScheme={statusColor(s)}>{q.data[s]?.length ?? 0}</Badge></HStack>
                <Droppable droppableId={s}>
                  {(p, snap) => (
                    <Stack ref={p.innerRef} {...p.droppableProps} spacing={2} minH="80px" borderRadius="lg" bg={snap.isDraggingOver ? 'brand.50' : undefined} _dark={{ bg: snap.isDraggingOver ? 'whiteAlpha.100' : undefined }}>
                      {(q.data[s] ?? []).map((c, i) => (
                        <Draggable key={c.id} draggableId={c.id} index={i}>
                          {(dp) => (
                            <Card ref={dp.innerRef} {...dp.draggableProps} {...dp.dragHandleProps} p={3} bg={cardBg} variant="outline" borderRadius="lg" cursor="grab" onClick={() => setOpen(c.id)}>
                              <HStack justify="space-between" align="start">
                                <Box minW={0}>
                                  <HStack>{c.isDemo && <DemoBadge />}<Text fontWeight={600} fontSize="sm" noOfLines={2}>{c.title}</Text></HStack>
                                  <Text fontSize="xs" color="gray.500" noOfLines={1}>{c.company}</Text>
                                </Box>
                                <Menu>
                                  <MenuButton as={IconButton} size="xs" variant="ghost" icon={<ChevronDownIcon />} aria-label={`Actions for ${c.title}`} onClick={(e) => e.stopPropagation()} />
                                  <MenuList onClick={(e) => e.stopPropagation()}>
                                    {JOB_STATUSES.filter((x) => x !== c.status).map((x) => <MenuItem key={x} onClick={() => request(c.id, x)}>Move to {labelize(x)}</MenuItem>)}
                                    <MenuItem as="a" href={c.url} target="_blank" rel="noopener noreferrer">Open listing</MenuItem>
                                  </MenuList>
                                </Menu>
                              </HStack>
                              <HStack mt={2} justify="space-between"><ScoreBadge score={c.matchScore} /><Text fontSize="xs" color="gray.500">{fromNow(c.updatedAt)}</Text></HStack>
                            </Card>
                          )}
                        </Draggable>
                      ))}
                      {p.placeholder}
                      {!q.data[s]?.length && !snap.isDraggingOver && <Text fontSize="xs" color="gray.500" textAlign="center" py={4}>No jobs here</Text>}
                    </Stack>
                  )}
                </Droppable>
              </Box>
            ))}
          </Flex>
        </DragDropContext>
      )}
      <JobDrawer jobId={open} onClose={() => setOpen(null)} />
      <ConfirmDialog isOpen={!!rejecting} onClose={() => setRejecting(null)} title="Reject this job?" confirmLabel="Reject" body="The job moves to Rejected. You can move it back at any time."
        onConfirm={() => { if (rejecting) move.mutate({ id: rejecting.id, status: 'REJECTED' }); setRejecting(null); }} />
    </>
  );
}

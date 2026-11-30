import {
  AlertDialog, AlertDialogBody, AlertDialogContent, AlertDialogFooter, AlertDialogHeader, AlertDialogOverlay,
  Alert, AlertDescription, AlertIcon, AlertTitle, Badge, Box, Button, Card, CardBody, Flex, Heading, HStack, Input, Skeleton, SkeletonText,
  Stat, StatLabel, StatNumber, StatHelpText, Tag, TagCloseButton, TagLabel, Text, Stack, useColorModeValue, Wrap, WrapItem, type BadgeProps,
} from '@chakra-ui/react';
import { useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { labelize } from '../lib/format';
import type { JobStatus, RunStatus } from '../lib/types';

export function PageHeader({ title, description, actions }: { title: string; description?: string; actions?: ReactNode }) {
  return (
    <Flex mb={6} gap={3} align={{ base: 'start', md: 'center' }} direction={{ base: 'column', md: 'row' }} justify="space-between">
      <Box>
        <Heading size="lg">{title}</Heading>
        {description && <Text color="gray.500" mt={1} maxW="3xl">{description}</Text>}
      </Box>
      {actions && <HStack flexWrap="wrap">{actions}</HStack>}
    </Flex>
  );
}

export function Panel({ title, description, children, actions, ...rest }: { title?: string; description?: string; children: ReactNode; actions?: ReactNode } & Record<string, any>) {
  return (
    <Card variant="outline" borderRadius="xl" shadow="sm" {...rest}>
      <CardBody>
        {(title || actions) && (
          <Flex justify="space-between" align="start" mb={4} gap={3} wrap="wrap">
            <Box>
              {title && <Heading size="md">{title}</Heading>}
              {description && <Text fontSize="sm" color="gray.500" mt={1}>{description}</Text>}
            </Box>
            {actions}
          </Flex>
        )}
        {children}
      </CardBody>
    </Card>
  );
}

export function StatCard({ label, value, help, loading }: { label: string; value: ReactNode; help?: string; loading?: boolean }) {
  return (
    <Card variant="outline" borderRadius="xl" shadow="sm">
      <CardBody>
        <Stat>
          <StatLabel color="gray.500">{label}</StatLabel>
          {loading ? <Skeleton h="32px" mt={1} w="60%" /> : <StatNumber>{value}</StatNumber>}
          {help && <StatHelpText mb={0}>{help}</StatHelpText>}
        </Stat>
      </CardBody>
    </Card>
  );
}

export function EmptyState({ title, description, action, icon }: { title: string; description?: string; action?: ReactNode; icon?: string }) {
  return (
    <Flex direction="column" align="center" textAlign="center" py={12} px={4} borderWidth="1px" borderStyle="dashed" borderRadius="xl" borderColor={useColorModeValue('gray.300', 'gray.600')}>
      <Text fontSize="3xl" mb={2} aria-hidden>{icon ?? '📭'}</Text>
      <Heading size="sm" mb={1}>{title}</Heading>
      {description && <Text color="gray.500" fontSize="sm" maxW="md" mb={action ? 4 : 0}>{description}</Text>}
      {action}
    </Flex>
  );
}

export function ErrorState({ error, onRetry }: { error: unknown; onRetry?: () => void }) {
  return (
    <Alert status="error" borderRadius="xl" alignItems="start" role="alert">
      <AlertIcon />
      <Box flex="1">
        <AlertTitle>Something went wrong</AlertTitle>
        <AlertDescription>{error instanceof Error ? error.message : 'Unexpected error'}</AlertDescription>
      </Box>
      {onRetry && <Button size="sm" colorScheme="red" variant="outline" onClick={onRetry}>Retry</Button>}
    </Alert>
  );
}

export function LoadingSkeleton({ rows = 4 }: { rows?: number }) {
  return (
    <Stack spacing={4} aria-busy="true" aria-label="Loading">
      {Array.from({ length: rows }).map((_, i) => <Skeleton key={i} h="56px" borderRadius="lg" />)}
    </Stack>
  );
}
export const FormSkeleton = () => <Panel><SkeletonText noOfLines={8} spacing="4" /></Panel>;

export function ConfirmDialog({
  isOpen, onClose, onConfirm, title, body, confirmLabel = 'Confirm', danger = true, isLoading, confirmDisabled,
}: { confirmDisabled?: boolean; isOpen: boolean; onClose: () => void; onConfirm: () => void; title: string; body: ReactNode; confirmLabel?: string; danger?: boolean; isLoading?: boolean }) {
  const cancelRef = useRef<HTMLButtonElement>(null);
  return (
    <AlertDialog isOpen={isOpen} leastDestructiveRef={cancelRef} onClose={onClose} isCentered>
      <AlertDialogOverlay>
        <AlertDialogContent mx={4}>
          <AlertDialogHeader>{title}</AlertDialogHeader>
          <AlertDialogBody>{body}</AlertDialogBody>
          <AlertDialogFooter gap={2}>
            <Button ref={cancelRef} variant="ghost" onClick={onClose}>Cancel</Button>
            <Button colorScheme={danger ? 'red' : 'brand'} onClick={onConfirm} isLoading={isLoading} isDisabled={confirmDisabled}>{confirmLabel}</Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialogOverlay>
    </AlertDialog>
  );
}

export function TagInput({ value, onChange, placeholder, id, max = 100, 'aria-label': ariaLabel }: { value: string[]; onChange: (v: string[]) => void; placeholder?: string; id?: string; max?: number; 'aria-label'?: string }) {
  const [draft, setDraft] = useState('');
  const add = (raw: string) => {
    const items = raw.split(',').map((s) => s.trim()).filter(Boolean);
    if (!items.length) return;
    onChange([...new Set([...value, ...items])].slice(0, max));
    setDraft('');
  };
  const onKey = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter' || e.key === ',') { e.preventDefault(); add(draft); }
    else if (e.key === 'Backspace' && !draft && value.length) onChange(value.slice(0, -1));
  };
  return (
    <Box>
      <Input id={id} aria-label={ariaLabel} value={draft} onChange={(e) => setDraft(e.target.value)} onKeyDown={onKey} onBlur={() => add(draft)} placeholder={placeholder ?? 'Type and press Enter'} />
      {value.length > 0 && (
        <Wrap mt={2}>
          {value.map((t) => (
            <WrapItem key={t}>
              <Tag colorScheme="brand" borderRadius="full"><TagLabel>{t}</TagLabel><TagCloseButton aria-label={`Remove ${t}`} onClick={() => onChange(value.filter((x) => x !== t))} /></Tag>
            </WrapItem>
          ))}
        </Wrap>
      )}
    </Box>
  );
}

export function ScoreBadge({ score, threshold }: { score: number | null | undefined; threshold?: number }) {
  if (score == null) return <Badge>Unscored</Badge>;
  const scheme = score >= (threshold ?? 70) ? 'green' : score >= 50 ? 'yellow' : 'red';
  return <Badge colorScheme={scheme} fontSize="sm" px={2} borderRadius="md">{score}%</Badge>;
}

const STATUS_COLORS: Record<JobStatus, string> = { DISCOVERED: 'gray', SHORTLISTED: 'purple', APPLIED: 'blue', INTERVIEW: 'orange', OFFER: 'green', REJECTED: 'red' };
export function StatusBadge({ status, ...rest }: { status: JobStatus } & BadgeProps) {
  return <Badge colorScheme={STATUS_COLORS[status]} {...rest}>{labelize(status)}</Badge>;
}
export const statusColor = (s: JobStatus) => STATUS_COLORS[s];

const RUN_COLORS: Record<RunStatus, string> = { QUEUED: 'gray', RUNNING: 'blue', SUCCEEDED: 'green', PARTIAL: 'yellow', FAILED: 'red' };
export const RunBadge = ({ status }: { status: RunStatus }) => <Badge colorScheme={RUN_COLORS[status]}>{labelize(status)}</Badge>;

export const DemoBadge = () => <Badge colorScheme="yellow" variant="solid" fontSize="2xs">DEMO</Badge>;

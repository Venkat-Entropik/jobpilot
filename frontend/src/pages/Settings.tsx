import { Alert, AlertIcon, Box, Button, Checkbox, Code, FormControl, FormErrorMessage, FormLabel, HStack, Input, Select, Stack, Switch, Text, useClipboard, useColorMode, useDisclosure, useToast } from '@chakra-ui/react';
import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { Controller, useForm } from 'react-hook-form';
import { useNavigate } from 'react-router-dom';
import { ConfirmDialog, ErrorState, FormSkeleton, PageHeader, Panel } from '../components/common';
import { useSaveSettings, useSettings } from '../hooks/app';
import { del, post } from '../lib/api';
import { download } from '../lib/format';
import { settingsSchema, type SettingsForm } from '../lib/schemas';

function Snippet({ title, cmd }: { title: string; cmd: string }) {
  const { onCopy, hasCopied } = useClipboard(cmd);
  return (
    <Box><Text fontSize="sm" fontWeight={600} mb={1}>{title}</Text>
      <HStack align="start"><Code p={2} borderRadius="md" flex="1" whiteSpace="pre-wrap" wordBreak="break-all" fontSize="xs">{cmd}</Code><Button size="xs" onClick={onCopy}>{hasCopied ? 'Copied' : 'Copy'}</Button></HStack></Box>
  );
}

export default function Settings() {
  const toast = useToast();
  const qc = useQueryClient();
  const nav = useNavigate();
  const { setColorMode } = useColorMode();
  const q = useSettings();
  const save = useSaveSettings();
  const confirm = useDisclosure();
  const [typed, setTyped] = useState('');
  const [alsoCreds, setAlsoCreds] = useState(false);
  const { register, control, handleSubmit, reset, formState: { errors, isDirty } } = useForm<SettingsForm>({ resolver: zodResolver(settingsSchema) as any, defaultValues: { theme: 'system', itemsPerPage: 20, compactMode: false } });
  useEffect(() => { if (q.data) reset({ theme: q.data.theme, itemsPerPage: q.data.itemsPerPage, compactMode: q.data.compactMode }); }, [q.data, reset]);

  const exp = useMutation({
    mutationFn: async () => { const r = await fetch('/api/settings/export', { credentials: 'include' }); if (!r.ok) throw new Error((await r.json().catch(() => null))?.error?.message ?? 'Export failed'); return r.blob(); },
    onSuccess: (b) => { download(`jobpilot-export-${new Date().toISOString().slice(0, 10)}.json`, b); toast({ status: 'success', title: 'Export downloaded', description: 'Credentials are never included.' }); },
    onError: (e: Error) => toast({ status: 'error', title: 'Export failed', description: e.message }),
  });
  const demoLoad = useMutation({ mutationFn: () => post<{ created: number }>('/settings/demo-data'), onSuccess: (d) => { toast({ status: 'success', title: d.created ? `Loaded ${d.created} demo jobs` : 'Demo data already loaded', description: 'Turn on “Show demo data” in the top bar to see them.' }); qc.invalidateQueries(); }, onError: (e: Error) => toast({ status: 'error', title: 'Could not load demo data', description: e.message }) });
  const demoClear = useMutation({ mutationFn: () => del<{ deleted: number }>('/settings/demo-data'), onSuccess: (d) => { toast({ status: 'success', title: `Removed ${d.deleted} demo jobs` }); qc.invalidateQueries(); }, onError: (e: Error) => toast({ status: 'error', title: 'Could not clear demo data', description: e.message }) });
  const wipe = useMutation({
    mutationFn: () => post('/settings/delete-all', { confirm: 'DELETE', includeCredentials: alsoCreds }),
    onSuccess: () => { toast({ status: 'success', title: 'All application data deleted' }); confirm.onClose(); setTyped(''); qc.invalidateQueries(); nav('/'); },
    onError: (e: Error) => toast({ status: 'error', title: 'Delete failed', description: e.message }),
  });

  if (q.isLoading) return <FormSkeleton />;
  if (q.error) return <ErrorState error={q.error} onRetry={() => q.refetch()} />;
  const s = q.data!;

  return (
    <>
      <PageHeader title="Settings" />
      <Stack spacing={6}>
        <Panel title="General & theme">
          <form onSubmit={handleSubmit((v) => save.mutate(v, { onSuccess: () => { setColorMode(v.theme); toast({ status: 'success', title: 'Settings saved' }); } }))} noValidate>
            <Stack spacing={4} maxW="420px">
              <FormControl><FormLabel fontSize="sm">Theme</FormLabel><Select {...register('theme')}><option value="system">Match system</option><option value="light">Light</option><option value="dark">Dark</option></Select></FormControl>
              <FormControl isInvalid={!!errors.itemsPerPage}><FormLabel fontSize="sm">Items per page (Job Explorer)</FormLabel><Input type="number" {...register('itemsPerPage', { valueAsNumber: true })} /><FormErrorMessage>{errors.itemsPerPage?.message}</FormErrorMessage></FormControl>
              <Controller control={control} name="compactMode" render={({ field }) => <FormControl display="flex" alignItems="center"><Switch id="compact" isChecked={field.value} onChange={field.onChange} /><FormLabel htmlFor="compact" mb={0} ml={3}>Compact mode</FormLabel></FormControl>} />
              <Box><Button type="submit" isLoading={save.isPending} isDisabled={!isDirty}>Save</Button></Box>
            </Stack>
          </form>
        </Panel>

        <Panel title="Data export" description="Download profile, preferences, jobs, history and run logs as JSON. Saved credentials are never exported.">
          <Button onClick={() => exp.mutate()} isLoading={exp.isPending}>Export my data</Button>
        </Panel>

        <Panel title="Database backup" description="PostgreSQL is the source of truth. Back it up with standard tools (run from the project root).">
          <Stack spacing={4}>
            <Snippet title="Create a backup" cmd="docker compose exec postgres pg_dump -U jobpilot jobpilot > backup.sql" />
            <Snippet title="Restore a backup" cmd="docker compose exec -T postgres psql -U jobpilot jobpilot < backup.sql" />
            <Text fontSize="xs" color="gray.500">Credentials are encrypted with ENCRYPTION_KEY — keep that key safe; a restored database cannot decrypt them without it.</Text>
          </Stack>
        </Panel>

        {s.demoDataAllowed && (
          <Panel title="Demo data" description="Sample jobs clearly labelled DEMO, useful for previewing the UI. They are never mixed into real statistics unless you switch “Show demo data” on.">
            <HStack wrap="wrap">
              <Button variant="outline" onClick={() => demoLoad.mutate()} isLoading={demoLoad.isPending}>Load demo data</Button>
              <Button variant="ghost" colorScheme="red" onClick={() => demoClear.mutate()} isLoading={demoClear.isPending} isDisabled={s.demoJobCount === 0}>Remove demo data ({s.demoJobCount})</Button>
            </HStack>
          </Panel>
        )}

        <Panel title="Danger zone" borderColor="red.300">
          <Text fontSize="sm" mb={3}>Permanently delete your profile, resumes, preferences, jobs, history and run logs. This cannot be undone.</Text>
          <Button colorScheme="red" variant="outline" onClick={confirm.onOpen}>Delete all application data…</Button>
        </Panel>
      </Stack>

      <ConfirmDialog isOpen={confirm.isOpen} onClose={() => { confirm.onClose(); setTyped(''); }} onConfirm={() => wipe.mutate()} isLoading={wipe.isPending} confirmLabel="Delete everything" confirmDisabled={typed !== 'DELETE'}
        title="Delete all application data?"
        body={
          <Stack spacing={3}>
            <Alert status="error" borderRadius="md"><AlertIcon />This is permanent and cannot be undone.</Alert>
            <Checkbox isChecked={alsoCreds} onChange={(e) => setAlsoCreds(e.target.checked)}>Also delete saved credentials (API keys, tokens)</Checkbox>
            <FormControl><FormLabel fontSize="sm">Type <b>DELETE</b> to confirm</FormLabel><Input value={typed} onChange={(e) => setTyped(e.target.value)} aria-label="Type DELETE to confirm" autoComplete="off" /></FormControl>
            {typed !== 'DELETE' && <Text fontSize="xs" color="gray.500">The delete button stays disabled until you type DELETE.</Text>}
          </Stack>
        }
      />
    </>
  );
}

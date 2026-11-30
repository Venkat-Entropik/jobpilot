import {
  Badge, Box, Button, Checkbox, Divider, FormControl, FormErrorMessage, FormLabel, HStack, IconButton, Input, SimpleGrid, Stack, Text, Textarea, useDisclosure, useToast, Tabs, TabList, Tab, TabPanels, TabPanel, Flex,
} from '@chakra-ui/react';
import { DeleteIcon } from '@chakra-ui/icons';
import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useRef, useState } from 'react';
import { Controller, useFieldArray, useForm } from 'react-hook-form';
import { ConfirmDialog, EmptyState, ErrorState, FormSkeleton, PageHeader, Panel, TagInput } from '../components/common';
import { ApiError, applyFieldErrors, del, get, patch, post, put } from '../lib/api';
import { download, fmtDate } from '../lib/format';
import { profileSchema, type ProfileForm } from '../lib/schemas';
import type { Resume } from '../lib/types';

const toForm = (p: any): ProfileForm => ({
  fullName: p.fullName ?? '', email: p.email ?? '', phone: p.phone ?? '', summary: p.summary ?? '', yearsExperience: p.yearsExperience ?? null,
  currentDesignation: p.currentDesignation ?? '', skills: p.skills ?? [],
  education: (p.education ?? []).map((e: any) => ({ field: '', startYear: '', endYear: '', ...e })),
  workExperience: (p.workExperience ?? []).map((e: any) => ({ startDate: '', endDate: '', current: false, description: '', ...e })),
  projects: (p.projects ?? []).map((e: any) => ({ url: '', description: '', technologies: [], ...e })),
});

function Field({ label, error, children, id }: { label: string; error?: string; children: React.ReactNode; id?: string }) {
  return <FormControl isInvalid={!!error}><FormLabel htmlFor={id} fontSize="sm">{label}</FormLabel>{children}<FormErrorMessage>{error}</FormErrorMessage></FormControl>;
}

function ProfileTab() {
  const toast = useToast();
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ['profile'], queryFn: () => get('/profile') });
  const form = useForm<ProfileForm>({ resolver: zodResolver(profileSchema) as any, defaultValues: toForm({}) });
  const { register, control, handleSubmit, reset, setError, formState: { errors, isDirty } } = form;
  const edu = useFieldArray({ control, name: 'education' });
  const work = useFieldArray({ control, name: 'workExperience' });
  const proj = useFieldArray({ control, name: 'projects' });
  useEffect(() => { if (q.data) reset(toForm(q.data)); }, [q.data, reset]);

  const save = useMutation({
    mutationFn: (v: ProfileForm) => put('/profile', v),
    onSuccess: (d) => { toast({ status: 'success', title: 'Profile saved' }); qc.setQueryData(['profile'], d); reset(toForm(d)); },
    onError: (e) => { if (!applyFieldErrors(e, setError)) toast({ status: 'error', title: 'Could not save profile', description: (e as Error).message }); },
  });
  if (q.isLoading) return <FormSkeleton />;
  if (q.error) return <ErrorState error={q.error} onRetry={() => q.refetch()} />;

  return (
    <form onSubmit={handleSubmit((v) => save.mutate(v))} noValidate>
      <Stack spacing={6}>
        <Panel title="Basics">
          <SimpleGrid columns={{ base: 1, md: 2 }} spacing={4}>
            <Field id="fullName" label="Full name" error={errors.fullName?.message}><Input id="fullName" {...register('fullName')} /></Field>
            <Field id="email" label="Email" error={errors.email?.message}><Input id="email" type="email" {...register('email')} /></Field>
            <Field id="phone" label="Phone" error={errors.phone?.message}><Input id="phone" type="tel" {...register('phone')} /></Field>
            <Field id="designation" label="Current designation" error={errors.currentDesignation?.message}><Input id="designation" {...register('currentDesignation')} /></Field>
            <Field id="years" label="Years of experience" error={errors.yearsExperience?.message}><Input id="years" type="number" step="0.5" min={0} {...register('yearsExperience')} /></Field>
          </SimpleGrid>
          <Box mt={4}><Field id="summary" label="Professional summary" error={errors.summary?.message}><Textarea id="summary" rows={5} {...register('summary')} /></Field></Box>
          <Box mt={4}>
            <Field label="Technical skills" error={errors.skills?.message as string}>
              <Controller control={control} name="skills" render={({ field }) => <TagInput value={field.value} onChange={field.onChange} aria-label="Technical skills" placeholder="e.g. TypeScript — press Enter" />} />
            </Field>
          </Box>
        </Panel>

        <Panel title="Education" actions={<Button size="sm" variant="outline" onClick={() => edu.append({ institution: '', degree: '', field: '', startYear: '', endYear: '' })}>Add education</Button>}>
          {!edu.fields.length && <Text fontSize="sm" color="gray.500">No education added.</Text>}
          <Stack divider={<Divider />} spacing={4}>
            {edu.fields.map((f, i) => (
              <SimpleGrid key={f.id} columns={{ base: 1, md: 5 }} spacing={3} alignItems="end">
                <Field label="Institution" error={errors.education?.[i]?.institution?.message}><Input {...register(`education.${i}.institution`)} /></Field>
                <Field label="Degree" error={errors.education?.[i]?.degree?.message}><Input {...register(`education.${i}.degree`)} /></Field>
                <Field label="Field"><Input {...register(`education.${i}.field`)} /></Field>
                <HStack><Field label="From"><Input placeholder="2016" {...register(`education.${i}.startYear`)} /></Field><Field label="To"><Input placeholder="2020" {...register(`education.${i}.endYear`)} /></Field></HStack>
                <IconButton aria-label="Remove education" icon={<DeleteIcon />} variant="ghost" colorScheme="red" onClick={() => edu.remove(i)} />
              </SimpleGrid>
            ))}
          </Stack>
        </Panel>

        <Panel title="Work experience" actions={<Button size="sm" variant="outline" onClick={() => work.append({ company: '', title: '', startDate: '', endDate: '', current: false, description: '' })}>Add experience</Button>}>
          {!work.fields.length && <Text fontSize="sm" color="gray.500">No work experience added.</Text>}
          <Stack divider={<Divider />} spacing={5}>
            {work.fields.map((f, i) => (
              <Stack key={f.id} spacing={3}>
                <SimpleGrid columns={{ base: 1, md: 4 }} spacing={3}>
                  <Field label="Company" error={errors.workExperience?.[i]?.company?.message}><Input {...register(`workExperience.${i}.company`)} /></Field>
                  <Field label="Title" error={errors.workExperience?.[i]?.title?.message}><Input {...register(`workExperience.${i}.title`)} /></Field>
                  <Field label="Start"><Input placeholder="2021-03" {...register(`workExperience.${i}.startDate`)} /></Field>
                  <Field label="End"><Input placeholder="2024-01" {...register(`workExperience.${i}.endDate`)} /></Field>
                </SimpleGrid>
                <Field label="Description"><Textarea rows={3} {...register(`workExperience.${i}.description`)} /></Field>
                <Flex justify="space-between"><Checkbox {...register(`workExperience.${i}.current`)}>Currently work here</Checkbox><Button size="xs" variant="ghost" colorScheme="red" onClick={() => work.remove(i)}>Remove</Button></Flex>
              </Stack>
            ))}
          </Stack>
        </Panel>

        <Panel title="Projects" actions={<Button size="sm" variant="outline" onClick={() => proj.append({ name: '', url: '', description: '', technologies: [] })}>Add project</Button>}>
          {!proj.fields.length && <Text fontSize="sm" color="gray.500">No projects added.</Text>}
          <Stack divider={<Divider />} spacing={5}>
            {proj.fields.map((f, i) => (
              <Stack key={f.id} spacing={3}>
                <SimpleGrid columns={{ base: 1, md: 2 }} spacing={3}>
                  <Field label="Name" error={errors.projects?.[i]?.name?.message}><Input {...register(`projects.${i}.name`)} /></Field>
                  <Field label="URL" error={errors.projects?.[i]?.url?.message}><Input placeholder="https://" {...register(`projects.${i}.url`)} /></Field>
                </SimpleGrid>
                <Field label="Description"><Textarea rows={2} {...register(`projects.${i}.description`)} /></Field>
                <Field label="Technologies"><Controller control={control} name={`projects.${i}.technologies`} render={({ field }) => <TagInput value={field.value} onChange={field.onChange} aria-label="Technologies" />} /></Field>
                <Box><Button size="xs" variant="ghost" colorScheme="red" onClick={() => proj.remove(i)}>Remove project</Button></Box>
              </Stack>
            ))}
          </Stack>
        </Panel>

        <HStack position="sticky" bottom={4} justify="flex-end">
          <Button type="submit" isLoading={save.isPending} isDisabled={!isDirty} shadow="lg">Save profile</Button>
        </HStack>
      </Stack>
    </form>
  );
}

// ------------------------------------------------------------------ resumes
function ResumeRow({ r }: { r: Resume }) {
  const toast = useToast();
  const qc = useQueryClient();
  const [name, setName] = useState(r.name);
  const [text, setText] = useState(r.text);
  const confirm = useDisclosure();
  useEffect(() => { setName(r.name); setText(r.text); }, [r.name, r.text, r.updatedAt]);
  const inv = () => qc.invalidateQueries({ queryKey: ['resumes'] });
  const err = (t: string) => (e: Error) => toast({ status: 'error', title: t, description: e.message });
  const save = useMutation({ mutationFn: () => patch(`/resumes/${r.id}`, { name, text }), onSuccess: () => { toast({ status: 'success', title: 'Resume saved' }); inv(); }, onError: err('Could not save resume') });
  const activate = useMutation({ mutationFn: () => patch(`/resumes/${r.id}`, { isActive: true }), onSuccess: () => { toast({ status: 'success', title: `"${r.name}" is now the active resume` }); inv(); }, onError: err('Could not activate') });
  const remove = useMutation({ mutationFn: () => del(`/resumes/${r.id}`), onSuccess: () => { toast({ status: 'success', title: 'Resume deleted' }); confirm.onClose(); inv(); }, onError: err('Could not delete') });
  const dl = async () => {
    try {
      const res = await fetch(`/api/resumes/${r.id}/download`, { credentials: 'include' });
      if (!res.ok) throw new Error((await res.json().catch(() => null))?.error?.message ?? 'Download failed');
      download(r.fileName ?? 'resume', await res.blob());
    } catch (e) { toast({ status: 'error', title: 'Download failed', description: (e as Error).message }); }
  };
  const dirty = name !== r.name || text !== r.text;
  return (
    <Panel>
      <Stack spacing={3}>
        <Flex gap={3} wrap="wrap" align="center">
          <Input maxW="320px" value={name} onChange={(e) => setName(e.target.value)} aria-label="Resume name" />
          {r.isActive ? <Badge colorScheme="green">Active</Badge> : <Button size="xs" variant="outline" onClick={() => activate.mutate()} isLoading={activate.isPending}>Set active</Button>}
          <Text fontSize="xs" color="gray.500">{r.fileName ? `${r.fileName} · ` : 'Text only · '}updated {fmtDate(r.updatedAt)}</Text>
        </Flex>
        <Textarea value={text} onChange={(e) => setText(e.target.value)} rows={10} fontFamily="mono" fontSize="sm" aria-label={`Resume text for ${r.name}`} />
        <Text fontSize="xs" color="gray.500">This text is what the AI reads for scoring and cover letters. Fix any parsing mistakes here.</Text>
        <HStack wrap="wrap">
          <Button size="sm" onClick={() => save.mutate()} isLoading={save.isPending} isDisabled={!dirty || !name.trim()}>Save changes</Button>
          {r.fileName && <Button size="sm" variant="outline" onClick={dl}>Download original</Button>}
          <Button size="sm" variant="ghost" colorScheme="red" onClick={confirm.onOpen}>Delete</Button>
        </HStack>
      </Stack>
      <ConfirmDialog isOpen={confirm.isOpen} onClose={confirm.onClose} onConfirm={() => remove.mutate()} isLoading={remove.isPending} title="Delete resume?" confirmLabel="Delete" body={`"${r.name}" and its stored file will be permanently deleted.`} />
    </Panel>
  );
}

function ResumesTab() {
  const toast = useToast();
  const qc = useQueryClient();
  const fileRef = useRef<HTMLInputElement>(null);
  const [newName, setNewName] = useState('');
  const [newText, setNewText] = useState('');
  const q = useQuery({ queryKey: ['resumes'], queryFn: () => get<Resume[]>('/resumes') });
  const inv = () => qc.invalidateQueries({ queryKey: ['resumes'] });

  const upload = useMutation({
    mutationFn: (file: File) => { const fd = new FormData(); fd.append('file', file); if (newName.trim()) fd.append('name', newName.trim()); return post('/resumes', fd); },
    onSuccess: (d: any) => { toast({ status: 'success', title: 'Resume uploaded', description: `Extracted ${d.extractedChars ?? 0} characters of text.` }); setNewName(''); inv(); },
    onError: (e: Error) => toast({ status: 'error', title: 'Upload failed', description: e.message }),
  });
  const create = useMutation({
    mutationFn: () => post('/resumes/text', { name: newName.trim(), text: newText }),
    onSuccess: () => { toast({ status: 'success', title: 'Resume created' }); setNewName(''); setNewText(''); inv(); },
    onError: (e: Error) => toast({ status: 'error', title: 'Could not create resume', description: e instanceof ApiError && e.fields.length ? e.fields.map((f) => f.message).join(', ') : e.message }),
  });
  const onFile = (f?: File) => {
    if (!f) return;
    if (!/\.(pdf|docx)$/i.test(f.name)) return toast({ status: 'error', title: 'Only PDF or DOCX files are supported' });
    if (f.size > 5 * 1024 * 1024) return toast({ status: 'error', title: 'File is larger than 5 MB' });
    upload.mutate(f);
    if (fileRef.current) fileRef.current.value = '';
  };

  return (
    <Stack spacing={6}>
      <Panel title="Add a resume version" description="Upload a PDF/DOCX (text is extracted automatically) or paste text. Keep several versions and mark one active.">
        <Stack spacing={3}>
          <Input placeholder="Version name (e.g. Backend focus)" aria-label="New resume name" value={newName} onChange={(e) => setNewName(e.target.value)} maxW="420px" />
          <HStack wrap="wrap">
            <input ref={fileRef} type="file" accept=".pdf,.docx,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document" hidden onChange={(e) => onFile(e.target.files?.[0])} aria-label="Resume file" />
            <Button onClick={() => fileRef.current?.click()} isLoading={upload.isPending}>Upload PDF / DOCX</Button>
            <Text fontSize="xs" color="gray.500">Max 5 MB</Text>
          </HStack>
          <Divider />
          <Textarea placeholder="…or paste resume text here" rows={6} value={newText} onChange={(e) => setNewText(e.target.value)} aria-label="Resume text" />
          <Box><Button variant="outline" onClick={() => create.mutate()} isLoading={create.isPending} isDisabled={!newName.trim() || !newText.trim()}>Create from text</Button></Box>
        </Stack>
      </Panel>
      {q.isLoading ? <FormSkeleton /> : q.error ? <ErrorState error={q.error} onRetry={() => q.refetch()} /> : !q.data?.length ? (
        <EmptyState icon="📄" title="No resumes yet" description="Add a resume so the AI can score jobs against your real experience." />
      ) : q.data.map((r) => <ResumeRow key={r.id} r={r} />)}
    </Stack>
  );
}

export default function Profile() {
  return (
    <>
      <PageHeader title="Candidate Profile" description="Used by the AI to score jobs and write cover letters. Stored in your database." />
      <Tabs variant="soft-rounded" isLazy>
        <TabList mb={4} flexWrap="wrap"><Tab>Profile</Tab><Tab>Resumes</Tab></TabList>
        <TabPanels><TabPanel p={0}><ProfileTab /></TabPanel><TabPanel p={0}><ResumesTab /></TabPanel></TabPanels>
      </Tabs>
    </>
  );
}

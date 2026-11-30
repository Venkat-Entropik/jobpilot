import { Alert, AlertIcon, Button, FormControl, FormErrorMessage, FormHelperText, FormLabel, HStack, IconButton, Input, Select, SimpleGrid, Stack, Switch, Text, Textarea, useToast, Slider, SliderFilledTrack, SliderThumb, SliderTrack, Box, Badge } from '@chakra-ui/react';
import { DeleteIcon } from '@chakra-ui/icons';
import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect } from 'react';
import { Controller, useFieldArray, useForm } from 'react-hook-form';
import { Link as RouterLink } from 'react-router-dom';
import { ErrorState, FormSkeleton, PageHeader, Panel } from '../components/common';
import { applyFieldErrors, get, put } from '../lib/api';
import { aiSchema, type AiForm } from '../lib/schemas';

const MODELS: Record<string, string[]> = {
  openai: ['gpt-4o-mini', 'gpt-4o', 'gpt-4.1-mini', 'gpt-4.1'],
  anthropic: ['claude-haiku-5-5', 'claude-sonnet-5-5', 'claude-opus-5-5'],
};

interface AiResponse extends AiForm { defaults: { prompts: { scoring: string; coverLetter: string; recruiter: string }; criteria: AiForm['scoringCriteria'] } }

export default function AiSettings() {
  const toast = useToast();
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ['ai-settings'], queryFn: () => get<AiResponse>('/ai-settings') });
  const { register, control, handleSubmit, reset, setError, setValue, watch, formState: { errors, isDirty } } = useForm<AiForm>({ resolver: zodResolver(aiSchema) as any });
  const criteria = useFieldArray({ control, name: 'scoringCriteria' });
  useEffect(() => { if (q.data) { const { defaults: _d, ...rest } = q.data as any; delete rest.updatedAt; reset(rest); } }, [q.data, reset]);

  const save = useMutation({
    mutationFn: (v: AiForm) => put('/ai-settings', v),
    onSuccess: () => { toast({ status: 'success', title: 'AI settings saved', description: 'New scoring and writing rules apply to the next run.' }); qc.invalidateQueries({ queryKey: ['ai-settings'] }); qc.invalidateQueries({ queryKey: ['preferences'] }); },
    onError: (e) => { if (!applyFieldErrors(e, setError)) toast({ status: 'error', title: 'Could not save AI settings', description: (e as Error).message }); },
  });

  if (q.isLoading || !q.data) return q.error ? <ErrorState error={q.error} onRetry={() => q.refetch()} /> : <FormSkeleton />;
  const provider = watch('provider');
  const weights = watch('scoringCriteria') ?? [];
  const total = weights.reduce((s, c) => s + (Number(c.weight) || 0), 0);
  const d = q.data.defaults;
  const promptField = (name: 'scoringSystemPrompt' | 'coverLetterSystemPrompt' | 'recruiterSystemPrompt', label: string, def: string) => (
    <FormControl isInvalid={!!errors[name]}>
      <HStack justify="space-between"><FormLabel fontSize="sm">{label}</FormLabel><Button size="xs" variant="ghost" onClick={() => setValue(name, '', { shouldDirty: true })}>Use built-in default</Button></HStack>
      <Textarea rows={4} placeholder={def} {...register(name)} fontSize="sm" />
      <FormHelperText>Leave empty to use the built-in prompt shown as placeholder.</FormHelperText>
      <FormErrorMessage>{errors[name]?.message}</FormErrorMessage>
    </FormControl>
  );

  return (
    <>
      <PageHeader title="AI Settings" description="Control how jobs are scored and how cover letters and recruiter messages are written." />
      <Alert status="info" borderRadius="xl" mb={5}><AlertIcon />API keys are managed on the <Button as={RouterLink} to="/integrations" variant="link" mx={1}>Integrations</Button> page and are never displayed here.</Alert>
      <form onSubmit={handleSubmit((v) => save.mutate(v))} noValidate>
        <Stack spacing={6}>
          <Panel title="Model">
            <SimpleGrid columns={{ base: 1, md: 2 }} spacing={4}>
              <FormControl><FormLabel fontSize="sm">Provider</FormLabel>
                <Select {...register('provider', { onChange: (e) => setValue('model', MODELS[e.target.value][0], { shouldDirty: true }) })}><option value="openai">OpenAI</option><option value="anthropic">Anthropic (Claude)</option></Select></FormControl>
              <FormControl isInvalid={!!errors.model}><FormLabel fontSize="sm">Model</FormLabel><Input list="model-options" {...register('model')} /><datalist id="model-options">{(MODELS[provider] ?? []).map((m) => <option key={m} value={m} />)}</datalist><FormErrorMessage>{errors.model?.message}</FormErrorMessage></FormControl>
            </SimpleGrid>
            <Box mt={5}>
              <FormLabel fontSize="sm">Match score threshold</FormLabel>
              <HStack spacing={6}>
                <Controller control={control} name="matchScoreThreshold" render={({ field }) => (
                  <Slider min={0} max={100} step={5} value={field.value} onChange={field.onChange} aria-label="Match score threshold" colorScheme="brand"><SliderTrack><SliderFilledTrack /></SliderTrack><SliderThumb boxSize={6} /></Slider>
                )} />
                <Text fontWeight="bold" w="56px">{watch('matchScoreThreshold')}%</Text>
              </HStack>
              <Text fontSize="xs" color="gray.500">Same value as “Minimum AI match score” in Job Preferences.</Text>
            </Box>
          </Panel>

          <Panel title="Scoring criteria" description="The AI rates each criterion 0–100; the final score is the weighted average using these weights."
            actions={<HStack><Button size="sm" variant="ghost" onClick={() => criteria.replace(d.criteria)}>Reset to defaults</Button><Button size="sm" variant="outline" onClick={() => criteria.append({ key: `criterion_${criteria.fields.length + 1}`, label: '', weight: 10, description: '' })} isDisabled={criteria.fields.length >= 12}>Add criterion</Button></HStack>}>
            <Stack spacing={4}>
              {criteria.fields.map((f, i) => {
                const w = Number(weights[i]?.weight) || 0;
                const e = errors.scoringCriteria?.[i];
                return (
                  <SimpleGrid key={f.id} columns={{ base: 1, md: 12 }} spacing={3} alignItems="start">
                    <FormControl gridColumn={{ md: 'span 3' }} isInvalid={!!e?.label}><FormLabel fontSize="xs">Label</FormLabel><Input size="sm" {...register(`scoringCriteria.${i}.label`)} /><FormErrorMessage>{e?.label?.message}</FormErrorMessage></FormControl>
                    <FormControl gridColumn={{ md: 'span 2' }} isInvalid={!!e?.key}><FormLabel fontSize="xs">Key</FormLabel><Input size="sm" fontFamily="mono" {...register(`scoringCriteria.${i}.key`)} /><FormErrorMessage>{e?.key?.message}</FormErrorMessage></FormControl>
                    <FormControl gridColumn={{ md: 'span 2' }} isInvalid={!!e?.weight}><FormLabel fontSize="xs">Weight</FormLabel><Input size="sm" type="number" min={0} max={100} {...register(`scoringCriteria.${i}.weight`, { valueAsNumber: true })} /><FormHelperText><Badge>{total > 0 ? Math.round((w / total) * 100) : 0}% of total</Badge></FormHelperText></FormControl>
                    <FormControl gridColumn={{ md: 'span 4' }}><FormLabel fontSize="xs">What the AI should judge</FormLabel><Input size="sm" {...register(`scoringCriteria.${i}.description`)} /></FormControl>
                    <IconButton mt={{ md: 6 }} aria-label="Remove criterion" icon={<DeleteIcon />} size="sm" variant="ghost" colorScheme="red" onClick={() => criteria.remove(i)} isDisabled={criteria.fields.length <= 1} />
                  </SimpleGrid>
                );
              })}
              {errors.scoringCriteria?.message && <Text color="red.500" fontSize="sm">{errors.scoringCriteria.message}</Text>}
              {(errors.scoringCriteria as any)?.root?.message && <Text color="red.500" fontSize="sm">{(errors.scoringCriteria as any).root.message}</Text>}
            </Stack>
          </Panel>

          <Panel title="Cover letters">
            <Stack spacing={4}>
              <FormControl maxW="240px" isInvalid={!!errors.coverLetterWordLimit}><FormLabel fontSize="sm">Word limit</FormLabel><Input type="number" {...register('coverLetterWordLimit', { valueAsNumber: true })} /><FormErrorMessage>{errors.coverLetterWordLimit?.message}</FormErrorMessage></FormControl>
              <FormControl><FormLabel fontSize="sm">Custom instructions</FormLabel><Textarea rows={3} placeholder="e.g. Friendly but professional tone. Mention my open-source work." {...register('coverLetterInstructions')} /></FormControl>
            </Stack>
          </Panel>

          <Panel title="Recruiter messages">
            <Stack spacing={4}>
              <Controller control={control} name="recruiterMessageEnabled" render={({ field }) => (
                <FormControl display="flex" alignItems="center"><Switch id="rm" isChecked={field.value} onChange={field.onChange} /><FormLabel htmlFor="rm" mb={0} ml={3}>Generate a recruiter outreach message for matching jobs</FormLabel></FormControl>
              )} />
              <FormControl><FormLabel fontSize="sm">Custom instructions</FormLabel><Textarea rows={3} {...register('recruiterMessageInstructions')} /></FormControl>
            </Stack>
          </Panel>

          <Panel title="System prompts (advanced)">
            <Stack spacing={5}>
              {promptField('scoringSystemPrompt', 'Scoring prompt', d.prompts.scoring)}
              {promptField('coverLetterSystemPrompt', 'Cover letter prompt', d.prompts.coverLetter)}
              {promptField('recruiterSystemPrompt', 'Recruiter message prompt', d.prompts.recruiter)}
            </Stack>
          </Panel>
          <HStack justify="flex-end" position="sticky" bottom={4}><Button type="submit" isLoading={save.isPending} isDisabled={!isDirty} shadow="lg">Save AI settings</Button></HStack>
        </Stack>
      </form>
    </>
  );
}

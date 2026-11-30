import { Button, Checkbox, CheckboxGroup, FormControl, FormErrorMessage, FormHelperText, FormLabel, HStack, Input, SimpleGrid, Slider, SliderFilledTrack, SliderThumb, SliderTrack, Stack, Switch, Text, useToast, Wrap } from '@chakra-ui/react';
import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect } from 'react';
import { Controller, useForm } from 'react-hook-form';
import { ErrorState, FormSkeleton, PageHeader, Panel, TagInput } from '../components/common';
import { applyFieldErrors, get, put } from '../lib/api';
import { labelize } from '../lib/format';
import { preferencesSchema, type PreferencesForm } from '../lib/schemas';

const MODES = ['REMOTE', 'HYBRID', 'ONSITE'] as const;
const TYPES = ['FULL_TIME', 'PART_TIME', 'CONTRACT', 'INTERNSHIP', 'FREELANCE'] as const;

function Field({ label, error, help, children, id }: { label: string; error?: string; help?: string; children: React.ReactNode; id?: string }) {
  return <FormControl isInvalid={!!error}><FormLabel htmlFor={id} fontSize="sm">{label}</FormLabel>{children}{help && !error && <FormHelperText>{help}</FormHelperText>}<FormErrorMessage>{error}</FormErrorMessage></FormControl>;
}

export default function Preferences() {
  const toast = useToast();
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ['preferences'], queryFn: () => get('/preferences') });
  const { register, control, handleSubmit, reset, setError, watch, formState: { errors, isDirty } } = useForm<PreferencesForm>({
    resolver: zodResolver(preferencesSchema) as any,
    defaultValues: { titles: [], skills: [], keywords: [], locations: [], workModes: [], employmentTypes: [], minExperience: null, maxExperience: null, minSalary: null, maxSalary: null, salaryCurrency: 'USD', includeCompanies: [], excludeCompanies: [], restrictToIncludedCompanies: false, postedWithinDays: 14, minMatchScore: 70 },
  });
  useEffect(() => { if (q.data) { const { id: _i, updatedAt: _u, ...rest } = q.data; reset(rest); } }, [q.data, reset]);

  const save = useMutation({
    mutationFn: (v: PreferencesForm) => put('/preferences', v),
    onSuccess: () => { toast({ status: 'success', title: 'Preferences saved', description: 'The next automation run will use them.' }); qc.invalidateQueries({ queryKey: ['preferences'] }); qc.invalidateQueries({ queryKey: ['ai-settings'] }); qc.invalidateQueries({ queryKey: ['dashboard'] }); },
    onError: (e) => { if (!applyFieldErrors(e, setError)) toast({ status: 'error', title: 'Could not save preferences', description: (e as Error).message }); },
  });

  if (q.isLoading) return <FormSkeleton />;
  if (q.error) return <ErrorState error={q.error} onRetry={() => q.refetch()} />;
  const score = watch('minMatchScore');
  const tags = (name: 'titles' | 'skills' | 'keywords' | 'locations' | 'includeCompanies' | 'excludeCompanies', label: string, help: string, ph: string) => (
    <Field label={label} help={help} error={errors[name]?.message as string}>
      <Controller control={control} name={name} render={({ field }) => <TagInput value={field.value} onChange={field.onChange} aria-label={label} placeholder={ph} />} />
    </Field>
  );

  return (
    <>
      <PageHeader title="Job Preferences" description="What to search for and how strictly to filter. Saved to the database; every run reads the latest values." />
      <form onSubmit={handleSubmit((v) => save.mutate(v))} noValidate>
        <Stack spacing={6}>
          <Panel title="What you're looking for">
            <Stack spacing={5}>
              {tags('titles', 'Job titles', 'Each title becomes a search query on every source.', 'e.g. Senior Backend Engineer')}
              {tags('skills', 'Skills', 'Used to score jobs and to build search queries.', 'e.g. Node.js')}
              {tags('keywords', 'Extra keywords', 'Optional additional search terms.', 'e.g. fintech')}
              {tags('locations', 'Preferred locations', 'Cities or countries.', 'e.g. Berlin')}
            </Stack>
          </Panel>
          <Panel title="Work style">
            <Stack spacing={5}>
              <Field label="Work mode" help="Leave empty for any. Jobs with an unknown mode are never filtered out.">
                <Controller control={control} name="workModes" render={({ field }) => (
                  <CheckboxGroup value={field.value} onChange={field.onChange}><Wrap spacing={5}>{MODES.map((m) => <Checkbox key={m} value={m}>{labelize(m)}</Checkbox>)}</Wrap></CheckboxGroup>
                )} />
              </Field>
              <Field label="Employment type">
                <Controller control={control} name="employmentTypes" render={({ field }) => (
                  <CheckboxGroup value={field.value} onChange={field.onChange}><Wrap spacing={5}>{TYPES.map((m) => <Checkbox key={m} value={m}>{labelize(m)}</Checkbox>)}</Wrap></CheckboxGroup>
                )} />
              </Field>
            </Stack>
          </Panel>
          <Panel title="Experience & salary">
            <SimpleGrid columns={{ base: 1, md: 2, lg: 4 }} spacing={4}>
              <Field id="minExp" label="Min experience (yrs)" error={errors.minExperience?.message}><Input id="minExp" type="number" min={0} {...register('minExperience')} /></Field>
              <Field id="maxExp" label="Max experience (yrs)" error={errors.maxExperience?.message}><Input id="maxExp" type="number" min={0} {...register('maxExperience')} /></Field>
              <Field id="minSal" label="Min salary (yearly)" error={errors.minSalary?.message}><Input id="minSal" type="number" min={0} step={1000} {...register('minSalary')} /></Field>
              <Field id="maxSal" label="Max salary (yearly)" error={errors.maxSalary?.message}><Input id="maxSal" type="number" min={0} step={1000} {...register('maxSalary')} /></Field>
              <Field id="cur" label="Currency" error={errors.salaryCurrency?.message}><Input id="cur" maxLength={3} textTransform="uppercase" {...register('salaryCurrency', { setValueAs: (v) => String(v).toUpperCase() })} /></Field>
              <Field id="age" label="Posted within (days)" error={errors.postedWithinDays?.message}><Input id="age" type="number" min={1} max={365} {...register('postedWithinDays', { valueAsNumber: true })} /></Field>
            </SimpleGrid>
          </Panel>
          <Panel title="Companies">
            <Stack spacing={5}>
              {tags('includeCompanies', 'Companies to include', 'Target companies.', 'e.g. Stripe')}
              <Controller control={control} name="restrictToIncludedCompanies" render={({ field }) => (
                <FormControl display="flex" alignItems="center"><Switch id="restrict" isChecked={field.value} onChange={field.onChange} /><FormLabel htmlFor="restrict" mb={0} ml={3}>Only show jobs from included companies</FormLabel></FormControl>
              )} />
              {tags('excludeCompanies', 'Companies to exclude', 'These companies are always skipped.', 'e.g. Spammy Staffing Ltd')}
            </Stack>
          </Panel>
          <Panel title="Minimum AI match score" description="Jobs at or above this score count as matching, get cover letters and appear in notifications. Also editable on the AI Settings page.">
            <HStack spacing={6}>
              <Controller control={control} name="minMatchScore" render={({ field }) => (
                <Slider aria-label="Minimum match score" min={0} max={100} step={5} value={field.value} onChange={field.onChange} colorScheme="brand">
                  <SliderTrack><SliderFilledTrack /></SliderTrack><SliderThumb boxSize={6} />
                </Slider>
              )} />
              <Text fontWeight="bold" w="56px">{score}%</Text>
            </HStack>
          </Panel>
          <HStack justify="flex-end" position="sticky" bottom={4}><Button type="submit" isLoading={save.isPending} isDisabled={!isDirty} shadow="lg">Save preferences</Button></HStack>
        </Stack>
      </form>
    </>
  );
}

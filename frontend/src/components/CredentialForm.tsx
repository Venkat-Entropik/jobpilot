import { Button, FormControl, FormHelperText, FormLabel, HStack, Input, Stack, Textarea, useToast } from '@chakra-ui/react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { put } from '../lib/api';
import type { CredentialInfo } from '../lib/types';

/** Renders inputs from the backend field definitions. Blank secret = keep stored value. Secrets are never read back. */
export function CredentialForm({ cred, invalidate, onSaved }: { cred: CredentialInfo; invalidate: string[]; onSaved?: () => void }) {
  const toast = useToast();
  const qc = useQueryClient();
  const [vals, setVals] = useState<Record<string, string>>(() => ({ ...cred.values }));

  const save = useMutation({
    mutationFn: () => put(`/credentials/${cred.key}`, { values: vals }),
    onSuccess: () => {
      toast({ status: 'success', title: `${cred.label} credentials saved securely` });
      setVals((v) => Object.fromEntries(Object.entries(v).filter(([k]) => !cred.fields.find((f) => f.name === k)?.secret)));
      invalidate.forEach((k) => qc.invalidateQueries({ queryKey: [k] }));
      onSaved?.();
    },
    onError: (e: Error) => toast({ status: 'error', title: 'Could not save credentials', description: e.message }),
  });

  const missing = cred.fields.some((f) => f.required && !vals[f.name]?.trim() && !(f.secret && cred.secretHints[f.name]));

  return (
    <form onSubmit={(e) => { e.preventDefault(); save.mutate(); }}>
      <Stack spacing={3}>
        {cred.fields.map((f) => {
          const hint = f.secret ? cred.secretHints[f.name] : undefined;
          const common = {
            id: `${cred.key}-${f.name}`,
            value: vals[f.name] ?? '',
            onChange: (e: any) => setVals((v) => ({ ...v, [f.name]: e.target.value })),
            placeholder: hint ? `${hint} (saved — leave blank to keep)` : f.placeholder,
            autoComplete: 'off',
          };
          return (
            <FormControl key={f.name} isRequired={f.required && !hint}>
              <FormLabel fontSize="sm">{f.label}</FormLabel>
              {f.multiline ? <Textarea {...common} rows={5} fontFamily="mono" fontSize="xs" /> : <Input {...common} type={f.secret ? 'password' : 'text'} />}
              {f.help && <FormHelperText>{f.help}</FormHelperText>}
            </FormControl>
          );
        })}
        <HStack><Button type="submit" size="sm" isLoading={save.isPending} isDisabled={missing}>{cred.configured ? 'Update credentials' : 'Save credentials'}</Button></HStack>
      </Stack>
    </form>
  );
}

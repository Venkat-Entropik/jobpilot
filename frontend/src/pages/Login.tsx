import { Alert, AlertIcon, Box, Button, Center, FormControl, FormErrorMessage, FormLabel, Heading, Input, Stack, Text, useColorModeValue } from '@chakra-ui/react';
import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useForm } from 'react-hook-form';
import { Navigate, useNavigate } from 'react-router-dom';
import type { z } from 'zod';
import { useMe } from '../hooks/app';
import { post } from '../lib/api';
import { loginSchema } from '../lib/schemas';

type F = z.infer<typeof loginSchema>;

export default function Login() {
  const qc = useQueryClient();
  const nav = useNavigate();
  const { data: me } = useMe();
  const { register, handleSubmit, formState: { errors } } = useForm<F>({ resolver: zodResolver(loginSchema), defaultValues: { email: '', password: '' } });
  const login = useMutation({
    mutationFn: (v: F) => post('/auth/login', v),
    onSuccess: async () => { await qc.invalidateQueries({ queryKey: ['me'] }); nav('/'); },
  });
  const bg = useColorModeValue('white', 'gray.800');
  if (me) return <Navigate to="/" replace />;
  return (
    <Center minH="100vh" p={4}>
      <Box as="form" onSubmit={handleSubmit((v) => login.mutate(v))} w="full" maxW="400px" bg={bg} p={8} borderRadius="2xl" shadow="lg" borderWidth="1px">
        <Stack spacing={5}>
          <Box textAlign="center">
            <Heading size="lg">JobPilot AI</Heading>
            <Text color="gray.500" mt={1}>Sign in to your dashboard</Text>
          </Box>
          {login.error && <Alert status="error" borderRadius="lg" role="alert"><AlertIcon />{(login.error as Error).message}</Alert>}
          <FormControl isInvalid={!!errors.email}><FormLabel>Email</FormLabel><Input type="email" autoComplete="username" {...register('email')} /><FormErrorMessage>{errors.email?.message}</FormErrorMessage></FormControl>
          <FormControl isInvalid={!!errors.password}><FormLabel>Password</FormLabel><Input type="password" autoComplete="current-password" {...register('password')} /><FormErrorMessage>{errors.password?.message}</FormErrorMessage></FormControl>
          <Button type="submit" isLoading={login.isPending}>Sign in</Button>
          <Text fontSize="xs" color="gray.500" textAlign="center">Use the ADMIN_EMAIL / ADMIN_PASSWORD from your backend .env.</Text>
        </Stack>
      </Box>
    </Center>
  );
}

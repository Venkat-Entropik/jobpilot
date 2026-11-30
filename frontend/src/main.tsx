import { ChakraProvider, ColorModeScript } from '@chakra-ui/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import React from 'react';
import ReactDOM from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import App from './App';
import { DemoProvider } from './hooks/app';
import { ApiError, setUnauthorizedHandler } from './lib/api';
import { theme } from './theme';

const queryClient = new QueryClient({
  defaultOptions: {
    queries: { staleTime: 15_000, refetchOnWindowFocus: false, retry: (n, e) => !(e instanceof ApiError && e.status > 0 && e.status < 500) && n < 2 },
  },
});
// Any 401 → clear the session so the route guard redirects to /login.
setUnauthorizedHandler(() => queryClient.setQueryData(['me'], null));

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <ColorModeScript initialColorMode={theme.config.initialColorMode} />
    <ChakraProvider theme={theme}>
      <QueryClientProvider client={queryClient}>
        <DemoProvider>
          <BrowserRouter><App /></BrowserRouter>
        </DemoProvider>
      </QueryClientProvider>
    </ChakraProvider>
  </React.StrictMode>,
);

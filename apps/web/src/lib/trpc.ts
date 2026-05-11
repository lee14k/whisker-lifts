import { createTRPCClient, httpLink, type TRPCClient } from '@trpc/client';
import { QueryClient } from '@tanstack/react-query';
import { createTRPCOptionsProxy, type TRPCOptionsProxy } from '@trpc/tanstack-react-query';
import type { AppRouter } from '@stronglifts/api';

export const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 30_000,
      retry: (failureCount, error) => {
        // Don't retry on auth failures.
        const message = error instanceof Error ? error.message : '';
        if (message.includes('UNAUTHORIZED')) return false;
        return failureCount < 2;
      },
    },
  },
});

export const trpcClient: TRPCClient<AppRouter> = createTRPCClient<AppRouter>({
  links: [
    httpLink({
      url: '/trpc',
      // Send cookies on same-origin requests (Vite dev proxy handles this).
      fetch: (url, init) => fetch(url, { ...(init as RequestInit), credentials: 'include' }),
    }),
  ],
});

export const trpc: TRPCOptionsProxy<AppRouter> = createTRPCOptionsProxy<AppRouter>({
  client: trpcClient,
  queryClient,
});

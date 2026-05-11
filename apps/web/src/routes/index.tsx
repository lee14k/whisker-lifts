import { createFileRoute, redirect } from '@tanstack/react-router';
import { trpcClient } from '../lib/trpc';

export const Route = createFileRoute('/')({
  beforeLoad: async () => {
    const me = await trpcClient.auth.me.query();
    if (me.authenticated) throw redirect({ to: '/home' });
    throw redirect({ to: '/login' });
  },
});

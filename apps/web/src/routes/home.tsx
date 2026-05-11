import { createFileRoute, redirect, useNavigate } from '@tanstack/react-router';
import { useQuery } from '@tanstack/react-query';
import { trpc, trpcClient } from '../lib/trpc';

export const Route = createFileRoute('/home')({
  beforeLoad: async () => {
    const me = await trpcClient.auth.me.query();
    if (!me.authenticated) throw redirect({ to: '/login' });
  },
  component: HomePage,
});

function HomePage() {
  const navigate = useNavigate();
  const ping = useQuery(trpc.hello.ping.queryOptions());

  async function onLogout() {
    await trpcClient.auth.logout.mutate();
    await navigate({ to: '/login' });
  }

  return (
    <div style={{ padding: 24, maxWidth: 600, margin: '0 auto' }}>
      <header
        style={{
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          marginBottom: 24,
        }}
      >
        <h1 style={{ fontSize: 24, margin: 0 }}>Home</h1>
        <button onClick={onLogout}>Sign out</button>
      </header>
      <section
        style={{
          padding: 16,
          background: 'var(--surface)',
          border: '1px solid var(--border)',
          borderRadius: 12,
        }}
      >
        <h2 style={{ marginTop: 0, fontSize: 16, color: 'var(--muted)' }}>tRPC ping</h2>
        {ping.isLoading && <p>Loading…</p>}
        {ping.error && <p style={{ color: '#ff6b6b' }}>Error: {ping.error.message}</p>}
        {ping.data && (
          <p>
            <strong>{ping.data.message}</strong>
            <br />
            <small style={{ color: 'var(--muted)' }}>at {ping.data.at}</small>
          </p>
        )}
      </section>
    </div>
  );
}

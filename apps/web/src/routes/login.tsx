import { createFileRoute, redirect, useNavigate } from '@tanstack/react-router';
import { useState } from 'react';
import { trpcClient } from '../lib/trpc';

export const Route = createFileRoute('/login')({
  beforeLoad: async () => {
    const me = await trpcClient.auth.me.query();
    if (me.authenticated) throw redirect({ to: '/home' });
  },
  component: LoginPage,
});

function LoginPage() {
  const navigate = useNavigate();
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      await trpcClient.auth.login.mutate({ password });
      const { hydrateFromServer } = await import('../lib/bootstrap');
      await hydrateFromServer();
      await navigate({ to: '/home' });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Login failed';
      setError(
        message.includes('TOO_MANY_REQUESTS') ? 'Too many attempts. Try later.' : 'Wrong password.',
      );
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div style={{ maxWidth: 360, margin: '15vh auto', padding: 24 }}>
      <h1 style={{ fontSize: 28, marginBottom: 24 }}>Sign in</h1>
      <form onSubmit={onSubmit}>
        <label
          htmlFor="password"
          style={{ display: 'block', marginBottom: 8, color: 'var(--muted)' }}
        >
          Password
        </label>
        <input
          id="password"
          type="password"
          autoComplete="current-password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          required
          autoFocus
        />
        {error && (
          <p style={{ color: '#ff6b6b', marginTop: 12, fontSize: 14 }} role="alert">
            {error}
          </p>
        )}
        <button
          type="submit"
          className="primary"
          style={{ width: '100%', marginTop: 16 }}
          disabled={submitting}
        >
          {submitting ? 'Signing in…' : 'Sign in'}
        </button>
      </form>
    </div>
  );
}

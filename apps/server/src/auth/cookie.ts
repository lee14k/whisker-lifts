import type { FastifyReply } from 'fastify';

export const SESSION_COOKIE = 'session';

export function setSessionCookie(reply: FastifyReply, token: string, secure: boolean): void {
  reply.setCookie(SESSION_COOKIE, token, {
    httpOnly: true,
    secure,
    // 'lax': cookie is sent on top-level GET navigations (so bookmarks/email links work)
    // but NOT on cross-site POSTs, which gives CSRF protection for state-changing tRPC calls.
    sameSite: 'lax',
    path: '/',
    // No expiry — stays until logout or JWT_VERSION bump.
  });
}

export function clearSessionCookie(reply: FastifyReply, secure: boolean): void {
  reply.clearCookie(SESSION_COOKIE, {
    httpOnly: true,
    secure,
    sameSite: 'lax',
    path: '/',
  });
}

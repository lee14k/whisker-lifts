import { z } from 'zod';
import { TRPCError } from '@trpc/server';
import { router, publicProcedure, protectedProcedure } from '../trpc.js';
import { verifyPassword } from '../../auth/password.js';
import { signToken } from '../../auth/jwt.js';
import { setSessionCookie, clearSessionCookie } from '../../auth/cookie.js';

const LoginInput = z.object({
  password: z.string().min(1).max(200),
});

export const authRouter = router({
  login: publicProcedure.input(LoginInput).mutation(async ({ ctx, input }) => {
    const ip = ctx.req.ip ?? 'unknown';
    if (!ctx.loginRateLimiter.consume(ip)) {
      throw new TRPCError({ code: 'TOO_MANY_REQUESTS', message: 'Try again later.' });
    }
    const ok = await verifyPassword(input.password, ctx.env.APP_PASSWORD_HASH);
    if (!ok) throw new TRPCError({ code: 'UNAUTHORIZED', message: 'Invalid password.' });

    const token = await signToken({ secret: ctx.env.JWT_SECRET, version: ctx.env.JWT_VERSION });
    setSessionCookie(ctx.reply, token, ctx.env.COOKIE_SECURE);
    return { ok: true as const };
  }),

  logout: protectedProcedure.mutation(({ ctx }) => {
    clearSessionCookie(ctx.reply, ctx.env.COOKIE_SECURE);
    return { ok: true as const };
  }),

  me: publicProcedure.query(({ ctx }) => ({ authenticated: ctx.userAuthenticated })),
});

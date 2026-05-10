import type { FastifyRequest, FastifyReply } from 'fastify';
import type { Env } from '../env.js';
import type { Db } from '../db.js';
import type { RateLimiter } from '../auth/ratelimit.js';
import { SESSION_COOKIE } from '../auth/cookie.js';
import { verifyToken } from '../auth/jwt.js';

export interface AppContext {
  env: Env;
  db: Db;
  req: FastifyRequest;
  reply: FastifyReply;
  userAuthenticated: boolean;
  loginRateLimiter: RateLimiter;
}

export function makeContextFactory(args: { env: Env; db: Db; loginRateLimiter: RateLimiter }) {
  return async function createContext({
    req,
    res,
  }: {
    req: FastifyRequest;
    res: FastifyReply;
  }): Promise<AppContext> {
    const token = req.cookies[SESSION_COOKIE];
    let authed = false;
    if (token) {
      const result = await verifyToken({
        token,
        secret: args.env.JWT_SECRET,
        expectedVersion: args.env.JWT_VERSION,
      });
      authed = result.ok;
    }
    return {
      env: args.env,
      db: args.db,
      req,
      reply: res,
      userAuthenticated: authed,
      loginRateLimiter: args.loginRateLimiter,
    };
  };
}

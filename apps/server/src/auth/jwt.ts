import { SignJWT, jwtVerify, errors } from 'jose';

const ALG = 'HS256';

function keyFromSecret(secret: string): Uint8Array {
  return new TextEncoder().encode(secret);
}

export async function signToken(args: { secret: string; version: number }): Promise<string> {
  return await new SignJWT({ v: args.version })
    .setProtectedHeader({ alg: ALG })
    .setIssuedAt()
    .sign(keyFromSecret(args.secret));
}

export type VerifyResult =
  | { ok: true; version: number }
  | { ok: false; reason: 'invalid' | 'wrong-version' };

export async function verifyToken(args: {
  token: string;
  secret: string;
  expectedVersion: number;
}): Promise<VerifyResult> {
  try {
    const { payload } = await jwtVerify(args.token, keyFromSecret(args.secret), {
      algorithms: [ALG],
    });
    const v = typeof payload.v === 'number' ? payload.v : -1;
    if (v !== args.expectedVersion) return { ok: false, reason: 'wrong-version' };
    return { ok: true, version: v };
  } catch (err) {
    if (err instanceof errors.JOSEError) return { ok: false, reason: 'invalid' };
    throw err;
  }
}

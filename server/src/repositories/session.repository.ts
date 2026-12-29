import { BaseRepository } from "./base.repository.js";

export interface SessionRow {
  subject: string;
  name: string | null;
  email: string | null;
  groups: string[];
  expiresAt: Date;
}

/** A stored session, with when it began. */
export interface LiveSessionRow extends SessionRow {
  createdAt: Date;
}

export interface SignInRequestRow {
  codeVerifier: string;
  nonce: string;
  returnTo: string;
}

/** Portal sessions, keyed by the SHA-256 of the cookie's token, and sign-ins on their way through the provider. */
export class SessionRepository extends BaseRepository {
  async create(tokenHash: string, session: SessionRow): Promise<void> {
    await this.client.session.create({ data: { tokenHash, ...session } });
  }

  /** The session, if it exists and has not expired. */
  async findLive(tokenHash: string, now: Date): Promise<LiveSessionRow | undefined> {
    const row = await this.client.session.findUnique({
      where: { tokenHash },
      select: { subject: true, name: true, email: true, groups: true, createdAt: true, expiresAt: true },
    });
    return row && row.expiresAt > now ? row : undefined;
  }

  async delete(tokenHash: string): Promise<void> {
    await this.client.session.deleteMany({ where: { tokenHash } });
  }

  async saveSignInRequest(state: string, request: SignInRequestRow, expiresAt: Date): Promise<void> {
    await this.client.signInRequest.create({ data: { state, ...request, expiresAt } });
  }

  /** Takes the sign-in request for this state: it can be used once, and only before it expires. */
  async takeSignInRequest(state: string, now: Date): Promise<SignInRequestRow | undefined> {
    // One statement, so two callbacks with the same state cannot both use it.
    const rows = await this.client.$queryRaw<(SignInRequestRow & { expiresAt: Date })[]>`
      DELETE FROM sign_in_requests WHERE state = ${state}
      RETURNING code_verifier AS "codeVerifier", nonce, return_to AS "returnTo", expires_at AS "expiresAt"`;
    const row = rows[0];
    return row && row.expiresAt > now ? { codeVerifier: row.codeVerifier, nonce: row.nonce, returnTo: row.returnTo } : undefined;
  }

  /** Removes expired sessions and sign-in requests; returns how many went. */
  async pruneExpired(now: Date): Promise<number> {
    const [sessions, requests] = await Promise.all([
      this.client.session.deleteMany({ where: { expiresAt: { lte: now } } }),
      this.client.signInRequest.deleteMany({ where: { expiresAt: { lte: now } } }),
    ]);
    return sessions.count + requests.count;
  }
}

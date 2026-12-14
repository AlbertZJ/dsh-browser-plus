/**
 * Test-only Session store support for the 0.3.0 host split: dsh-session is a
 * types/validators library and dsh-session-store provides ctx.sessions over a
 * ctx.sessionData provider.
 */
import type { Context } from '@deepseek-ai/cordis'
import {
  buildSessionHeader,
  checkSessionLog,
  type Session,
  type SessionEvent,
  type SessionHeader,
  type SessionHeaderMeta,
  type SessionId,
} from '@deepseek-ai/dsh-session'
import {
  appendInheritedSeedMarker,
  ArraySessionData,
  SessionDataService,
  type ReadonlySessionData,
  type SessionData,
  type SessionDataCreateOptions,
  type SessionDataReadOptions,
  type SessionDataWriteOptions,
} from '@deepseek-ai/dsh-session-data'
import { SessionPersistenceNotFoundError } from '@deepseek-ai/dsh-session-persistence'

/** Non-durable in-memory session data provider (mirrors the host testkit). */
export class MemorySessionDataService extends SessionDataService {
  protected override createData(header: SessionHeader, options: SessionDataCreateOptions): Promise<SessionData> {
    return Promise.resolve().then(() => {
      const log = checkSessionLog(header.id, header, options.seed, options.inheritedEventCount, 'snapshot')
      if (options.parentSource !== undefined) appendInheritedSeedMarker(log)
      return new ArraySessionData(log, this)
    })
  }

  open(id: SessionId, options: SessionDataReadOptions): Promise<ReadonlySessionData>
  open(id: SessionId, options: SessionDataWriteOptions): Promise<SessionData>
  open(id: SessionId, _options: SessionDataWriteOptions | SessionDataReadOptions): Promise<ReadonlySessionData> {
    return Promise.reject(new SessionPersistenceNotFoundError(id))
  }
}

/** Create and publish a live Session through the 0.3.0 data/store lifecycle. */
export async function createLiveSession(
  ctx: Context,
  id: string,
  options: { seed?: readonly SessionEvent[]; meta?: SessionHeaderMeta } = {},
): Promise<Session> {
  const data = await ctx.sessionData.create(
    buildSessionHeader(id as SessionId, options.meta),
    options.seed === undefined ? {} : { seed: options.seed },
  )
  const session = ctx.sessions.prepare(data, { mode: 'create' })
  await data.flush()
  const detach = ctx.sessions.enter(session)
  try {
    ctx.sessions.announce(session)
  } catch (error) {
    detach()
    await data.close()
    throw error
  }
  ctx.effect(() => async () => {
    await data.close().catch(() => {})
    detach()
  }, 'test: live session')
  return session
}

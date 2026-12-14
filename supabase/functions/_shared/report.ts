// Crash reports from the functions: an error a function did not catch goes to Sentry,
// scrubbed by the same rule as the apps' (packages/core/src/report.ts: no line's words, no
// account, nothing of the request but that it failed). Only when the project has the
// SENTRY_DSN secret; without it `watched` only answers 500 as the platform would.
//
//   Deno.serve(watched('capture', async (req) => { ... }))
import * as Sentry from 'npm:@sentry/deno@10'
import { eventIsNoise, scrubEvent } from '../../../packages/core/src/report.ts'

const dsn = Deno.env.get('SENTRY_DSN')
if (dsn) {
  Sentry.init({
    dsn,
    // Nothing that reads a request, the console or the environment by itself.
    defaultIntegrations: false,
    sendDefaultPii: false,
    sendClientReports: false,
    maxBreadcrumbs: 0,
    tracesSampleRate: 0,
    environment: Deno.env.get('SUPABASE_URL')?.includes('127.0.0.1') || Deno.env.get('SUPABASE_URL')?.includes('kong') ? 'development' : 'production',
    beforeBreadcrumb: () => null,
    // deno-lint-ignore no-explicit-any
    beforeSend: (event: any) => (eventIsNoise(event) ? null : scrubEvent(event)),
  })
}

// An error caught by a function that still wants it heard of (it answered the caller itself).
export async function report(error: unknown, fn: string, where?: string): Promise<void> {
  if (!dsn) return
  try {
    Sentry.withScope((scope) => {
      scope.setTag('surface', 'function')
      scope.setTag('function', fn)
      if (where) scope.setTag('where', where)
      Sentry.captureException(error)
    })
    // The worker may be put away as soon as it has answered.
    await Sentry.flush(2000)
  } catch { /* a report that cannot be sent is not worth a second error */ }
}

export function watched(fn: string, handler: (req: Request) => Response | Promise<Response>): (req: Request) => Promise<Response> {
  return async (req) => {
    try {
      return await handler(req)
    } catch (error) {
      console.error(error)
      await report(error, fn)
      return new Response(JSON.stringify({ error: 'Something broke on our side' }), { status: 500, headers: { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' } })
    }
  }
}

#!/usr/bin/env node
// Setting up the Telegram bot (supabase/functions/telegram). Three steps, each run once
// and again whenever its part changes. Node 24 reads the function's .ts files as they are.
//
//   node scripts/telegram.mjs agent     create or update the agent on Claude's side
//       needs ANTHROPIC_API_KEY; with TELEGRAM_AGENT_ID (and TELEGRAM_ENVIRONMENT_ID)
//       set it updates that agent, otherwise it makes a new one
//   node scripts/telegram.mjs demo      make the demo account and write its pad
//       needs SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY
//   node scripts/telegram.mjs webhook   point the bot at the function
//       needs TELEGRAM_BOT_TOKEN, TELEGRAM_WEBHOOK_SECRET and SUPABASE_URL
//   node scripts/telegram.mjs eval [n]  ask the agent the eval's questions (eval.ts) about
//       the demo pad, held in memory, and grade the answers; n asks only the first n
//       needs ANTHROPIC_API_KEY, TELEGRAM_AGENT_ID and TELEGRAM_ENVIRONMENT_ID
//
// Each prints the `supabase secrets set` line for what the function has to know.
import { AGENT, ENVIRONMENT } from '../supabase/functions/telegram/agent.ts'
import { demoRows } from '../supabase/functions/telegram/demo.ts'
import { ranksBetween } from '../packages/core/src/rank.ts'
import { EVAL, grade } from '../supabase/functions/telegram/eval.ts'
import { runTool, table } from '../supabase/functions/telegram/lines.ts'
import { nowLine } from '../supabase/functions/telegram/shape.ts'

const DEMO_EMAIL = 'telegram-demo@hissypad.marcelo.ph'
const need = (...keys) => {
  const missing = keys.filter((k) => !process.env[k])
  if (missing.length) {
    console.error(`Set ${missing.join(', ')} first.`)
    process.exit(1)
  }
  return keys.map((k) => process.env[k])
}

async function agent() {
  need('ANTHROPIC_API_KEY')
  const { default: Anthropic } = await import('@anthropic-ai/sdk')
  const client = new Anthropic()
  let envId = process.env.TELEGRAM_ENVIRONMENT_ID
  if (!envId) envId = (await client.beta.environments.create(ENVIRONMENT)).id
  const id = process.env.TELEGRAM_AGENT_ID
  const made = id ? await client.beta.agents.update(id, AGENT) : await client.beta.agents.create(AGENT)
  console.log(`${id ? 'Updated' : 'Created'} agent ${made.id}, version ${made.version}, on ${AGENT.model}.`)
  console.log(`supabase secrets set TELEGRAM_AGENT_ID=${made.id} TELEGRAM_ENVIRONMENT_ID=${envId}`)
}

async function demo() {
  const [url, key] = need('SUPABASE_URL', 'SUPABASE_SERVICE_ROLE_KEY')
  const { createClient } = await import('@supabase/supabase-js')
  const admin = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } })
  // The account has no password and its address takes no mail: nobody signs in to it.
  let user
  const made = await admin.auth.admin.createUser({ email: DEMO_EMAIL, email_confirm: true })
  if (made.data?.user) user = made.data.user.id
  else {
    for (let page = 1; !user; page++) {
      const { data, error } = await admin.auth.admin.listUsers({ page, perPage: 200 })
      if (error) throw error
      user = data.users.find((u) => u.email === DEMO_EMAIL)?.id
      if (data.users.length < 200) break
    }
    if (!user) throw made.error
  }
  const now = new Date()
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: process.env.TELEGRAM_TZ || 'Asia/Manila', year: 'numeric', month: '2-digit', day: '2-digit' }).format(now)
  const rows = await demoRows(user, today, now, ranksBetween)
  const { error } = await admin.from('nodes').upsert(rows)
  if (error) throw error
  console.log(`Demo account ${user}: ${rows.length} lines written for ${today}.`)
  console.log(`supabase secrets set TELEGRAM_DEMO_USER=${user}`)
}

async function webhook() {
  const [token, secret, url] = need('TELEGRAM_BOT_TOKEN', 'TELEGRAM_WEBHOOK_SECRET', 'SUPABASE_URL')
  const res = await fetch(`https://api.telegram.org/bot${token}/setWebhook`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ url: `${url}/functions/v1/telegram`, secret_token: secret, allowed_updates: ['message'], drop_pending_updates: true }),
  })
  console.log(await res.text())
}

// One question on a fresh session, its tool calls answered from `t`, as index.ts does.
async function askOnce(client, t, question, tz) {
  const session = await client.beta.sessions.create({
    agent: process.env.TELEGRAM_AGENT_ID, environment_id: process.env.TELEGRAM_ENVIRONMENT_ID, title: 'Telegram: eval',
  })
  const stream = await client.beta.sessions.events.stream(session.id)
  await client.beta.sessions.events.send(session.id, { events: [{ type: 'user.message', content: [{ type: 'text', text: question }] }] })
  let answer = ''
  let calls = 0
  for await (const event of stream) {
    if (event.type === 'agent.message') {
      const said = event.content.map((b) => (b.type === 'text' ? b.text : '')).join('').trim()
      if (said) answer = said
    } else if (event.type === 'agent.custom_tool_use') {
      calls++
      const result = runTool(t, event.name, event.input, tz, 0)
      await client.beta.sessions.events.send(session.id, {
        events: [{ type: 'user.custom_tool_result', custom_tool_use_id: event.id, content: [{ type: 'text', text: JSON.stringify(result) }] }],
      })
    } else if (event.type === 'session.status_terminated') throw new Error('session terminated')
    else if (event.type === 'session.status_idle') {
      if (event.stop_reason.type === 'requires_action') continue
      break
    }
  }
  return { answer, calls, session: session.id }
}

async function evaluate() {
  need('ANTHROPIC_API_KEY', 'TELEGRAM_AGENT_ID', 'TELEGRAM_ENVIRONMENT_ID')
  const { default: Anthropic } = await import('@anthropic-ai/sdk')
  const client = new Anthropic()
  const tz = process.env.TELEGRAM_TZ || 'Asia/Manila'
  const now = new Date()
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit' }).format(now)
  const user = '00000000-0000-0000-0000-00000000e7a1'
  const t = table(await demoRows(user, today, now, ranksBetween))
  const cases = EVAL.slice(0, Number(process.argv[3]) || EVAL.length)
  let passed = 0
  for (const c of cases) {
    try {
      const { answer, calls, session } = await askOnce(client, t, `${nowLine(now, tz)}\n${c.q}`, tz)
      const g = grade(answer, c)
      if (g.pass) passed++
      console.log(`${g.pass ? 'PASS' : 'FAIL'}  ${c.q}  (${calls} tool calls, ${session})`)
      if (!g.pass) {
        if (g.missing.length) console.log(`      missing: ${g.missing.join(', ')}`)
        if (g.wrong.length) console.log(`      should not say: ${g.wrong.join(', ')}`)
        console.log(answer.split('\n').map((l) => `      | ${l}`).join('\n'))
      }
    } catch (e) {
      console.log(`ERROR ${c.q}: ${e.message}`)
    }
  }
  console.log(`\n${passed}/${cases.length} passed on ${AGENT.model}.`)
  if (passed < cases.length) process.exitCode = 1
}

const steps = { agent, demo, webhook, eval: evaluate }
const step = steps[process.argv[2]]
if (!step) {
  console.error('Usage: node scripts/telegram.mjs agent | demo | webhook | eval [n]')
  process.exit(1)
}
await step()

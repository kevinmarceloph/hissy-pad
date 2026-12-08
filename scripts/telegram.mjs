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
//
// Each prints the `supabase secrets set` line for what the function has to know.
import { AGENT, ENVIRONMENT } from '../supabase/functions/telegram/agent.ts'
import { DEMO_CATEGORIES, demoRows } from '../supabase/functions/telegram/demo.ts'
import { ranksBetween } from '../packages/core/src/rank.ts'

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
  const cats = DEMO_CATEGORIES.map((c, i) => ({ ...c, user_id: user, position: i, archived: false, updated_at: now.getTime() }))
  const { error: e2 } = await admin.from('hour_categories').upsert(cats)
  if (e2) throw e2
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

const steps = { agent, demo, webhook }
const step = steps[process.argv[2]]
if (!step) {
  console.error('Usage: node scripts/telegram.mjs agent | demo | webhook')
  process.exit(1)
}
await step()

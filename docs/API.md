# The HissyPad API

A site or a script can read the pads a person picks for it, add a line to their Inbox, and cross out, reopen, archive or move a line. It cannot change a line's words or delete it through this API; the same token, used as an MCP connector, can also cancel a line, put it under another line and change its words, which is why the connect page says so.

JSON in, JSON out, over HTTPS. Any origin may call it. There are no cookies.

## Getting a connection

Every request carries a connect token: `Authorization: Bearer hp_...`. A token names the pads it can use, or all of them. A pad it does not name does not exist for it.

**A site** sends the person to the connect page:

```
https://hissypad.com/connect.html?redirect_uri=<your page, encoded>&state=<a random string>
```

`redirect_uri` is an https page, or http on `localhost` or `127.0.0.1`. The person sees your host name, picks the pads and comes back to that page with one of these after the `#`:

```
#token=hp_...&api=<the API's address>&state=<yours>
#error=access_denied&state=<yours>
```

1. Make `state` at random for each try and keep it (`sessionStorage`).
2. When the person is back, compare it with the one you kept. If they differ, use nothing of what came.
3. Take the fragment out of the address: `history.replaceState(null, '', location.pathname)`.
4. Keep `token` and `api`. The token is as good as a password for those pads.

**A script** can use a connection made by hand in Settings > Connect an AI. The token is the part of the connector's address after the last slash. The API's address is `https://<project>.supabase.co/functions/v1/api`.

The person can end a connection at any time in Settings > Connect an AI, where a site is listed under its host name. An account can have 20.

## Requests

| Request | Answer |
|---|---|
| `GET /v1/connection` | `{ name, pads, today, time_zone }`. `pads` is `"all"` or `"picked"` |
| `DELETE /v1/connection` | ends the connection that asks: `{ ended: true }` |
| `GET /v1/pads` | `{ pads: [{ id, name }], today, time_zone }` |
| `GET /v1/pads/{id}/lines` | `{ lines, total, next_cursor }` |
| `GET /v1/lines?ids=a,b,c` | `{ lines }`, 50 ids at most, in any state. An id that is gone is left out |
| `GET /v1/lines?q=words` | `{ lines, more }`, the best 40. Each also has `pad` and `under`, where it is in words |
| `GET /v1/lines/{id}` | `{ line }` |
| `POST /v1/lines` | adds a line at the top of the Inbox: `{ text, url, note }`, text or url or both. `{ id, text, duplicate }` |
| `PATCH /v1/lines/{id}` | one of `{ "state": "done" }`, `{ "state": "open" }`, `{ "archived": true }`, `{ "pad_id": "..." }`. `{ line }` as it is now |

- The Inbox is a pad with the id `00000000-0000-0000-0000-000000000000`.
- `today` is the person's day. It starts at their day start, so 1am can still be the day before.
- A pad's lines come flat, at every depth, in the pad's order: a line, then what is under it. 1000 a page. Pass `next_cursor` back as `?cursor=` until it is null.
- `?state=` is `open`, `done` or `any`. A pad's lines start at `open`, a search at `any`.
- An open line under a done one is sent while its parent is not.
- Archived lines are only in `?ids=`, `/v1/lines/{id}`, and a search with `&archived=true`.
- Archiving a line takes what is under it along. Nothing here brings it back: the person does that in the app.
- `pad_id` moves the line, with what is under it, to the top of that pad, under its pinned lines. Add `parent_id` to put it at the top of what is under that line of that pad instead. It keeps its state, its day and its reminder. Both pads have to be ones the token names. An archived line, a recurring item and what is under one do not move.
- Asking for what is so already is a yes, so a retry is safe.

## A line

```json
{
  "id": "6c875522-d190-441f-a89e-f15bb0459421",
  "pad_id": "bffe6c6c-05f3-47b2-888b-ff495566d848",
  "parent_id": null,
  "text": "A title https://youtu.be/...",
  "state": "open",
  "kind": "line",
  "pinned": false,
  "recurring": false,
  "scheduled": "2026-12-24 14:00-16:00",
  "later_until": null,
  "done_at": null,
  "archived": false
}
```

- `parent_id` is null at the top level of the pad.
- `state` is `open`, `doing`, `done` or `cancelled`. `kind` is `line`, `header` or `divider`.
- `scheduled` is a day, a day with hours, or a day and `night`. `later_until` is the day of its reminder.
- `recurring` marks the template of a recurring item. It cannot be changed from here; the lines it makes can.

The words are the person's own, and some were captured from web pages. Draw them as text, never as HTML.

## When it says no

A failure is `{ "error": "a sentence" }`.

| Status | Why |
|---|---|
| 400 | The request is not one of the above |
| 401 | No token, or its connection has ended: connect again |
| 402 | Sync is paused: the account can be read and not changed |
| 404 | No such pad or line for this token, or no such `parent_id` in that pad |
| 409 | The line cannot be changed from here, or a device changed it just now. `error` says which |

## Try it

```sh
curl -H "Authorization: Bearer hp_..." https://<project>.supabase.co/functions/v1/api/v1/pads
```

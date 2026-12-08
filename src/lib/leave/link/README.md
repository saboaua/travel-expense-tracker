# Leave link access (backend)

## Additions and clarifications to the contract (read this first, UI agent)

- Link URL is `/l/<64 hex>` (the mockup's `/t/` is wrong). Tokens are 64 hex chars; any 32 to 64 hex is accepted by the shape check.
- Employee endpoints: `GET /state`, `GET /data`, `GET /manifest`, `POST /setup/start`, `POST /setup/verify`, `POST /code`, `POST /requests`, `POST /sick`, all under `/api/leave/l/<token>/`.
- All answers carry `Cache-Control: no-store`, `X-Robots-Tag: noindex, nofollow`, `Referrer-Policy: no-referrer`.
- `GET /state` -> `{ step: "setup"|"code"|"locked"|"ready"|"gone", org?: { name, logo } }`. A bad, replaced or removed link answers `200 { step: "gone" }` (no org). Too many tries answers `429 { code: "rate_limited" }`.
- Other employee endpoints answer a bad link with `404 { error, code: "gone" }`.
- Errors are `{ error: "<plain sentence>", code }`. Codes: `gone` (404), `rate_limited` (429), `no_session` (401, show the code prompt), `wrong_code` (400, with `attemptsLeft` on `/code`; none on `/setup/verify`), `locked` (423, `attemptsLeft: 0`), `bad_input` (400), `already_set_up` (409, from setup/start and setup/verify: go to the code step), `setup` (409 on `/code` when the code is not set up yet), plus the usual leave codes from the database (`not_enough`, `overlap`, `no_days`, `bad_dates`, `past_date`, `future_sick`, `not_pending`) with the existing plain messages.
- `POST /setup/start` -> `{ secret, otpauthUri, qrDataUrl }` (same secret until confirmed). `POST /setup/verify {code}` -> `{ backupCodes: string[8] }` like `K7QD-M2XF`, sets the cookie. `POST /code {code}` or `{backup}` -> `{ ok: true }`, sets the cookie. Backup codes may be typed with any case, spaces or no dash.
- Cookie: `ll_<16 hex>` (one per link), httpOnly, secure, SameSite=Strict, path `/`, 14 days idle (slides forward on use). The browser sends it by itself; the UI never reads it.
- `GET /data` (needs the cookie, else `401 no_session`) ->
  `{ today, year, me: { first_name, last_name, role, days_per_year }, org: { name, logo }, balance: { given, carried, bonus, extra, taken, closed, adjust, giveback, pending, left, available }, requests: RequestRow[], sick: SickRow[], holidays: { holiday_date, name }[], closures: { closed_date, part, name }[], help: { slug, title, summary, body }[] }`.
  Request rows are snake_case like `RequestRow` (`id, from_date, from_part, to_date, to_part, days, status, note, decision_note, created_at`) plus `decided_by_name` (name of who answered, or null); `decided_by` is not sent. Sick rows: `id, from_date, from_part, to_date, to_part, days, status, note, created_at`. `help` holds only the `leave-link-*` topics of the "Vacation & sick leave" category. `today` is the business's today.
- `POST /requests {action:"submit", from, fromPart, to, toPart, note?}` -> `{ ok, id, status }` (a link person's request always starts `pending`). `{action:"edit", requestId, from, fromPart, to, toPart, note?}` -> `{ ok }` (only while the request is still `pending`; the days are counted again with the same rules). `{action:"cancel", requestId}` -> `{ ok }` (cancels a waiting request, or retracts an approved one whose first day is today or later: the days go back on the balance and the approvers are told).
- `POST /sick {action:"report", from, fromPart, to, toPart, note?}` -> `{ ok, id, status:"reported" }`. `{action:"cancel", sickId}` -> `{ ok }`.
- `GET /manifest` -> web app manifest (name = company, icon = company logo or app icon, `start_url`/`scope` = `/l/<token>`). Page should use `<link rel="manifest" href="/api/leave/l/<token>/manifest">`.
- Owner/HR: `POST /api/leave/invite` with `access:"link"` (role defaults to `employee`; `employee` or `view` only; `email` required) -> `{ ok, id, memberId, link, emailed:false, personError? }`. No invite email is sent.
- Owner/HR: `POST /api/leave/link {action:"send"|"replace"|"reset", orgId, memberId, email?:boolean}` -> `send`/`replace`: `{ ok, link, emailed }`; `reset`: `{ ok }`. Errors use the normal `{ error, code }` shape (`link_key` 409 if the saved link cannot be read: use Replace link).
- Removing a person uses the existing remove flow; a database trigger ends their link and sessions.
- `leave_members` has two new columns the People list can select: `access` (`'account'|'link'`) and `link_state` (`'unopened'|'active'|'locked'|null`). Link people are `status = 'joined'` with `user_id = null`. Add `access, link_state` to `MEMBER_COLS` in `use-leave.ts` (UI side).
- History lines for link events use table `leave_link` (SEND, REPLACE, RESET, CODE_SET, LOCKED, BACKUP_USED), described in `audit.ts`.
- Approved/declined emails to a link person are sent regardless of the business's notice switches (they have no other channel). `notifyLeave` takes an optional 6th argument `requestId`.

## Files

`base32.ts`, `crypto.ts` (token, hash, AES-256-GCM, HKDF from `LEAVE_LINK_SECRET` or `SUPABASE_SERVICE_ROLE_KEY`), `totp.ts` (RFC 6238), `backup.ts`, `session.ts`, `state.ts` (state machine and lockout), `errors.ts`, `email.ts`, `manage.ts` (owner side), `server.ts` (service client, rate limits, sessions). Tests: `tests/leave-link.test.ts`.

## Security notes

Tokens, sessions and backup codes are stored as SHA-256 hashes; the link text and TOTP secret are AES-256-GCM encrypted (separate HKDF keys). Changing `LEAVE_LINK_SECRET` (or the service key when it is the fallback) makes saved links unreadable: use Replace link. Code checks, failure counting, lockout at 5, replay protection (last used 30-second step) and backup-code use are atomic SQL functions callable by the service role only. Secret tables have RLS on and no policies.

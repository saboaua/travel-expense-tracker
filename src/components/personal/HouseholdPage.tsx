"use client";

import { useState } from "react";
import Link from "next/link";
import { Crown, Mail, Receipt, UserMinus, Users, X } from "lucide-react";
import { PageShell } from "@/components/layout/PageShell";
import { BackLink, PageHeader } from "@/components/ui/page-header";
import { IconTile } from "@/components/ui/icon-tile";
import { SetupCard } from "@/components/ui/setup-card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { HouseholdList } from "@/components/personal/HouseholdList";
import { createClient } from "@/lib/supabase/client";
import { householdError, useHousehold } from "@/lib/use-household";
import { useLimits } from "@/lib/use-limits";
import { HOUSEHOLD_MAX, roomLeft } from "@/lib/personal/household";

/** Household: the people, the invite, the one shared shopping list and a link to the household's spending. */
export function HouseholdPage() {
  const hhQ = useHousehold();
  const lim = useLimits();
  const [email, setEmail] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [leaving, setLeaving] = useState(false);
  const st = hhQ.data;
  const uid = lim?.uid ?? st?.me ?? null;

  async function run(fn: string, args?: Record<string, unknown>, done?: string) {
    setBusy(true); setError(null); setNote(null);
    const { error: e } = await createClient().rpc(fn, args);
    setBusy(false);
    if (e) return setError(householdError(e.message));
    if (done) setNote(done);
    await hhQ.reload();
  }
  async function invite(e: React.FormEvent) {
    e.preventDefault();
    const mail = email.trim().toLowerCase();
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(mail)) return setError("Enter a valid email address.");
    await run("household_invite", { p_email: mail }, `Invite saved for ${mail}. They see it under Household when they sign in with that email.`);
    setEmail("");
  }

  return (
    <PageShell size="wide" className="space-y-4">
      <BackLink href="/personal">Personal</BackLink>
      <PageHeader plain icon={<IconTile tone="sharing" className="h-11 w-11"><Users className="h-[22px] w-[22px]" /></IconTile>} title="Household" description="One shopping list for you and your partner, and the spending you share." />
      {error && <p className="rounded-xl border border-red-300 bg-red-50 p-3 text-sm text-red-900 dark:border-red-800 dark:bg-red-950 dark:text-red-100" role="alert" data-testid="household-error">{error}</p>}
      {note && <p className="rounded-xl border p-3 text-sm" role="status" data-testid="household-note">{note}</p>}

      {!st ? <p className="py-6 text-center text-sm text-muted-foreground">Loading…</p> : (
        <>
          {st.myInvites.map((i) => (
            <SetupCard key={i.id} icon={Mail} title="Invitation" help="Someone asked you to join" bodyClassName="p-4" data-testid="household-invite-card">
              <p className="font-semibold">{i.from} invited you to their household</p>
              <p className="mt-1 text-sm text-muted-foreground">You share one shopping list and see the household&apos;s grocery spending. Everything else stays private.</p>
              <div className="mt-3 flex gap-2">
                <Button className="h-11 flex-1" disabled={busy || !!st.household} onClick={() => run("household_accept", { p_invite: i.id }, "You joined the household.")} data-testid="household-accept">Join</Button>
                <Button variant="outline" className="h-11 flex-1" disabled={busy} onClick={() => run("household_decline", { p_invite: i.id })} data-testid="household-decline">Decline</Button>
              </div>
              {st.household && <p className="mt-2 text-xs text-muted-foreground">You are already in a household. Leave it first to join this one.</p>}
            </SetupCard>
          ))}

          {!st.household ? (
            <div className="space-y-4 lg:grid lg:grid-cols-[minmax(0,420px)_minmax(0,1fr)] lg:items-start lg:gap-6 lg:space-y-0">
<div className="space-y-4">
              {st.canHost ? (
                <SetupCard icon={Users} title="Start a household" help="Share a list with a partner" bodyClassName="p-4" data-testid="household-start">
                  <p className="mt-1 text-sm text-muted-foreground">Invite your partner by email. They join free. Your Pro covers the household, up to {HOUSEHOLD_MAX} people.</p>
                  <Button className="mt-3 h-11 w-full" disabled={busy} onClick={() => run("household_create", { p_currency: "AWG" })} data-testid="household-create">Start a household</Button>
                </SetupCard>
              ) : (
                <SetupCard icon={Users} title="Share with a partner" help="A Pro feature" bodyClassName="p-4" data-testid="household-pro">
                  <p className="mt-1 text-sm text-muted-foreground">Sharing is a Pro feature. Your partner joins free.</p>
                  <Link href="/personal/pro" className="mt-3 flex min-h-11 items-center justify-center gap-2 rounded-xl bg-primary px-4 text-sm font-bold text-primary-foreground" data-testid="household-get-pro"><Crown className="h-4 w-4" aria-hidden="true" />Get Pro</Link>
                </SetupCard>
              )}
              <Link href="/personal/household/shared" className="flex min-h-14 items-center gap-3 rounded-2xl border p-4 hover:bg-accent" data-testid="household-shared-link">
                <Receipt className="h-5 w-5 shrink-0 text-muted-foreground" aria-hidden="true" />
                <span className="min-w-0 flex-1"><b className="block text-sm">Shared costs</b><span className="block text-xs text-muted-foreground">Payments received, open months and reminders for your share</span></span>
              </Link>

              </div>
              <div className="space-y-4">{uid && <HouseholdList state={st} uid={uid} />}</div>
            </div>
          ) : (
            <div className="space-y-4 lg:grid lg:grid-cols-[minmax(0,420px)_minmax(0,1fr)] lg:items-start lg:gap-6 lg:space-y-0">
<div className="space-y-4">
              <SetupCard icon={Users} title="People" help="Who shares the list" bodyClassName="p-4" data-testid="household-people">
                <ul>
                  {st.members.map((m) => (
                    <li key={m.user_id} className="flex min-h-14 items-center gap-3 border-b last:border-b-0" data-testid="household-member">
                      <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-primary/10 text-sm font-semibold text-primary">{m.name.slice(0, 2).toUpperCase()}</span>
                      <span className="min-w-0 flex-1"><b className="block truncate text-sm">{m.user_id === st.me ? "You" : m.name}</b><span className="block text-xs text-muted-foreground">{m.role === "owner" ? "Owner" : "Member"}</span></span>
                      {st.household?.owner_id === st.me && m.user_id !== st.me && (
                        <Button variant="ghost" type="button" onClick={() => run("household_remove", { p_user: m.user_id })} aria-label={`Remove ${m.name}`} data-testid="household-remove" className="justify-start whitespace-normal font-normal p-0 flex h-11 w-11 items-center justify-center rounded-xl text-muted-foreground hover:bg-accent"><UserMinus className="h-4 w-4" aria-hidden="true" /></Button>
                      )}
                    </li>
                  ))}
                  {st.invites.map((i) => (
                    <li key={i.id} className="flex min-h-14 items-center gap-3 border-b last:border-b-0" data-testid="household-pending">
                      <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-muted text-muted-foreground"><Mail className="h-4 w-4" aria-hidden="true" /></span>
                      <span className="min-w-0 flex-1"><b className="block truncate text-sm">{i.email}</b><span className="block text-xs text-muted-foreground">Invited</span></span>
                      <Button variant="ghost" type="button" onClick={() => run("household_decline", { p_invite: i.id })} aria-label={`Cancel the invite for ${i.email}`} className="justify-start whitespace-normal font-normal p-0 flex h-11 w-11 items-center justify-center rounded-xl text-muted-foreground hover:bg-accent"><X className="h-4 w-4" aria-hidden="true" /></Button>
                    </li>
                  ))}
                </ul>
                {st.household.owner_id === st.me && st.household.active && roomLeft(st) > 0 && (
                  <form onSubmit={invite} className="mt-3 flex gap-2">
                    <Input type="email" inputMode="email" autoComplete="off" aria-label="Partner's email" placeholder="name@example.com" value={email} onChange={(e) => setEmail(e.target.value)} className="h-11 flex-1" data-testid="household-email" />
                    <Button type="submit" className="h-11" disabled={busy} data-testid="household-invite">Invite</Button>
                  </form>
                )}
                <p className="mt-3 text-xs text-muted-foreground">Only the shopping list and the receipts you mark Household are shared. Everything else stays private.</p>
              </SetupCard>

              <Link href="/personal/household/spending" className="flex min-h-14 items-center gap-3 rounded-2xl border p-4 hover:bg-accent" data-testid="household-spending-link">
                <Receipt className="h-5 w-5 shrink-0 text-muted-foreground" aria-hidden="true" />
                <span className="min-w-0 flex-1"><b className="block text-sm">Household spending</b><span className="block text-xs text-muted-foreground">What each of you paid this month{st.household.split_on ? ", and the balance" : ""}</span></span>
              </Link>

              </div>
              <div className="space-y-4">
              {uid && <HouseholdList state={st} uid={uid} />}

              {leaving ? (
                <SetupCard icon={UserMinus} title="Leave the household?" bodyClassName="p-4" data-testid="household-leave-confirm">
                  <p className="text-sm">{st.household.owner_id === st.me ? "You are the owner. Leaving closes the household for everyone. Shared items stay with whoever added them." : "You leave the household. Your receipts and private items stay yours."}</p>
                  <div className="mt-3 flex gap-2"><Button variant="outline" className="h-11 flex-1" onClick={() => setLeaving(false)}>Stay</Button><Button className="h-11 flex-1 bg-red-700 text-white hover:bg-red-800" disabled={busy} onClick={async () => { await run("household_leave"); setLeaving(false); }} data-testid="household-leave-yes">Leave</Button></div>
                </SetupCard>
              ) : <Button variant="ghost" className="h-11 w-full text-red-700 dark:text-red-300" onClick={() => setLeaving(true)} data-testid="household-leave">Leave household</Button>}
              </div>
            </div>
          )}
        </>
      )}
    </PageShell>
  );
}

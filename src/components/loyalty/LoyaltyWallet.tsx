"use client";

import { PageHeader } from "@/components/ui/page-header";
import { HeaderChip, SetupCard, StatusChip } from "@/components/ui/setup-card";
import { IconTile } from "@/components/ui/icon-tile";
import { EmptyState } from "@/components/ui/empty-state";
import { useCallback, useEffect, useMemo, useState } from "react";
import { CloudOff, CreditCard, Loader2, MoreVertical, Pencil, Plus, ScanBarcode, Search, Trash2 } from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { Button } from "@/components/ui/button";
import { useConfirm } from "@/components/ui/confirm";
import { filterCards, type LoyaltyCard } from "@/lib/loyalty";
import { applyLoyaltyOutbox, deleteCard, isLoyaltyDelete, isLoyaltySave, makeLoyaltyApi } from "@/lib/loyalty-outbox";
import { browserOutbox } from "@/lib/outbox";
import { SYNCED_EVENT } from "@/lib/outbox";
import { useOutbox } from "@/lib/use-outbox";
import { fetchLoyaltyCards, loyaltyKey } from "@/lib/offline-data";
import { browserKv, loadWithCache } from "@/lib/offline-store";
import { OfflineNotice } from "@/components/OfflineNotice";
import { CardFace } from "./CardFace";
import { CardDetail } from "./CardDetail";
import { CardForm } from "./CardForm";
import { SharedCards } from "@/components/sharing/SharedCards";

const sortCards = (cards: LoyaltyCard[]) => [...cards].sort((a, b) => a.store_name.localeCompare(b.store_name, undefined, { sensitivity: "base" }));

export function LoyaltyWallet() {
  const confirm = useConfirm();
  const [userId, setUserId] = useState<string | null>(null);
  const [cards, setCards] = useState<LoyaltyCard[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState<LoyaltyCard | null>(null);
  const [editing, setEditing] = useState<LoyaltyCard | "new" | null>(null);
  const [menu, setMenu] = useState<string | null>(null);
  const [savedAt, setSavedAt] = useState<number | null>(null);

  const load = useCallback(async () => {
    const supabase = createClient();
    // The session is read from the phone, so this works with no connection too
    const { data: { session } } = await supabase.auth.getSession();
    const user = session?.user;
    if (!user) return;
    setUserId(user.id);
    const res = await loadWithCache(browserKv, loyaltyKey(user.id), () => fetchLoyaltyCards(supabase, user.id));
    if (!res.ok) {
      const message = (res.error as { message?: string } | null)?.message || "Could not load your cards.";
      setError(/relation|does not exist|schema cache/i.test(message) ? "The loyalty cards table is not set up yet. Run supabase/migration_loyalty.sql in the Supabase SQL Editor." : message);
      return setCards((c) => c ?? []);
    }
    setError(null);
    setSavedAt(res.fromCache ? res.savedAt : null);
    setCards(sortCards(res.data));
  }, []);

  useEffect(() => { load(); }, [load]);

  // When waiting changes have just been sent, load the list again so it matches the server
  useEffect(() => {
    window.addEventListener(SYNCED_EVENT, load);
    return () => window.removeEventListener(SYNCED_EVENT, load);
  }, [load]);

  const { items: waiting } = useOutbox(userId);
  const visible = useMemo(() => applyLoyaltyOutbox(cards || [], waiting), [cards, waiting]);
  const waitingIds = useMemo(() => new Set(waiting.filter((i) => isLoyaltySave(i) || isLoyaltyDelete(i)).map((i) => i.id)), [waiting]);

  /** Keeps the copy used offline in step with what was just changed here. */
  const remember = (list: LoyaltyCard[]) => { if (userId) browserKv.set(loyaltyKey(userId), list).catch(() => {}); };

  const shown = useMemo(() => filterCards(visible, query), [visible, query]);

  async function remove(card: LoyaltyCard) {
    setMenu(null);
    if (!userId) return;
    if (!(await confirm({ title: "Delete this card?", message: `${card.store_name} will be removed from your wallet, including its photos.`, confirmLabel: "Delete", destructive: true }))) return;
    try {
      await deleteCard({ api: makeLoyaltyApi(createClient()), store: browserOutbox, userId, card, waiting: waiting.find((i) => i.id === card.id) });
      const rest = (cards || []).filter((c) => c.id !== card.id);
      setCards(rest);
      remember(rest);
      setOpen((o) => (o?.id === card.id ? null : o));
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not delete the card.");
    }
  }

  function saved(card: LoyaltyCard) {
    const list = sortCards([...(cards || []).filter((c) => c.id !== card.id), card]);
    setCards(list);
    remember(list);
    setOpen((o) => (o && o.id === card.id ? card : o));
    setEditing(null);
  }

  const addButton = (
    <Button type="button" className="h-11 w-full sm:h-10 sm:w-auto" onClick={() => setEditing("new")} disabled={!userId}>
      <Plus className="h-4 w-4" /> Add card
    </Button>
  );

  return (
    <div className="space-y-5">
      <PageHeader plain icon={<IconTile tone="loyalty" className="h-11 w-11"><CreditCard className="h-[22px] w-[22px]" /></IconTile>} title="Loyalty cards" description="Every store card in one place. Open a card at the till and scan it from your screen." actions={cards && visible.length > 0 ? <><StatusChip soft>{visible.length} card{visible.length === 1 ? "" : "s"}</StatusChip>{addButton}</> : undefined} />

      <OfflineNotice savedAt={savedAt} writable />

      {error && <p className="rounded-lg border border-destructive/30 bg-destructive/10 p-3 text-sm text-destructive" role="alert">{error}</p>}

      {cards === null ? (
        <p className="flex items-center gap-2 py-10 text-sm text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin" /> Loading your cards…</p>
      ) : visible.length === 0 ? (
        <EmptyState icon={CreditCard} tone="loyalty" title="No loyalty cards yet" action={<Button type="button" className="h-11 px-5" onClick={() => setEditing("new")} disabled={!userId}><Plus className="h-4 w-4" /> Add your first card</Button>}>
          Add your first card and keep it on your phone, ready to scan.
        </EmptyState>
      ) : (
        <SetupCard icon={CreditCard} title="Your cards" help="Tap a card to scan it" end={<HeaderChip>{shown.length} card{shown.length === 1 ? "" : "s"}</HeaderChip>}>
          <div className="flex flex-wrap items-center gap-3">
            <label className="flex h-11 min-w-0 flex-1 items-center gap-2 rounded-lg border bg-background px-3 text-sm text-muted-foreground focus-within:ring-2 focus-within:ring-ring sm:h-10 sm:max-w-sm">
              <Search className="h-4 w-4 shrink-0" aria-hidden="true" />
              <input type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search by store name" aria-label="Search cards" className="min-w-0 flex-1 bg-transparent text-foreground outline-none placeholder:text-muted-foreground" />
            </label>
          </div>

          {shown.length === 0 ? (
            <p className="py-8 text-center text-sm text-muted-foreground">No card matches “{query}”.</p>
          ) : (
            <ul className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-3 xl:grid-cols-4">
              {shown.map((c) => (
                <li key={c.id} data-testid="loyalty-tile" className="relative">
                  <Button type="button" variant="ghost" onClick={() => setOpen(c)} aria-label={`Open ${c.store_name}`} className="block h-auto w-full rounded-xl p-0 text-left font-normal shadow-sm transition-transform hover:bg-transparent active:scale-[0.98] md:h-auto">
                    <CardFace card={c} className="h-28 rounded-xl border border-black/10 sm:h-36">
                      <span className="absolute bottom-2 left-2 flex h-7 w-7 items-center justify-center rounded-md bg-black/30 backdrop-blur-sm" aria-hidden="true"><ScanBarcode className="h-4 w-4" /></span>
                      {waitingIds.has(c.id) && <span className="absolute bottom-2 right-2 flex h-7 items-center gap-1 rounded-md bg-amber-500/90 px-1.5 text-[11px] font-semibold text-black" title="Waiting to sync"><CloudOff className="h-3.5 w-3.5" aria-hidden="true" /><span className="sr-only sm:not-sr-only">Waiting to sync</span></span>}
                    </CardFace>
                  </Button>
                  <Button type="button" variant="ghost" size="icon" onClick={() => setMenu(menu === c.id ? null : c.id)} aria-label={`More actions for ${c.store_name}`} aria-expanded={menu === c.id} className="absolute right-0 top-0 text-white drop-shadow hover:bg-white/15 hover:text-white"><MoreVertical className="h-[18px] w-[18px]" /></Button>
                  {menu === c.id && (
                    <>
                      <Button type="button" variant="ghost" className="fixed inset-0 z-10 h-auto cursor-default rounded-none hover:bg-transparent md:h-auto" aria-label="Close menu" onClick={() => setMenu(null)} />
                      <div className="absolute right-1 top-10 z-20 w-36 rounded-lg border bg-card p-1 text-sm text-card-foreground shadow-lg">
                        <Button type="button" variant="ghost" className="w-full justify-start px-3" onClick={() => { setMenu(null); setEditing(c); }}><Pencil className="h-4 w-4" /> Edit</Button>
                        <Button type="button" variant="ghost" className="w-full justify-start px-3 text-red-600 hover:text-red-600" onClick={() => remove(c)}><Trash2 className="h-4 w-4" /> Delete</Button>
                      </div>
                    </>
                  )}
                </li>
              ))}
            </ul>
          )}
        </SetupCard>
      )}

      <SharedCards />

      {open && !editing && <CardDetail card={open} onClose={() => setOpen(null)} onEdit={() => setEditing(open)} canShare={!waitingIds.has(open.id)} />}
      {editing && userId && <CardForm key={editing === "new" ? "new" : editing.id} userId={userId} card={editing === "new" ? null : editing} waiting={editing === "new" ? null : waiting.find((i) => i.id === editing.id)} onSaved={saved} onClose={() => setEditing(null)} />}
    </div>
  );
}

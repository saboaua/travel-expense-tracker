"use client";

import { BackLink } from "@/components/ui/page-header";
import { Select } from "@/components/ui/select";
import { useConfirm } from "@/components/ui/confirm";
import { Alert } from "@/components/ui/alert";
import { useEffect, useRef, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { PageTitle } from "@/components/layout/PageTitle";
import { SetupCard } from "@/components/ui/setup-card";
import { Camera, Loader2, Receipt, ScanText, Trash2, Upload, X } from "lucide-react";
import { CategoryButtons } from "@/components/ui/category-buttons";
import { useExpenseCategories } from "@/lib/use-categories";
import { toUsd } from "@/lib/currencies";
import { useCurrencies } from "@/lib/use-currencies";
import { formatCurrency } from "@/lib/utils";
import { compressReceiptImage } from "@/lib/compress-image";
import { extractReceipt, howRead } from "@/lib/receipt-extract";
import { EXPENSE_COLS } from "@/lib/columns";
import { browserBlobs, browserKv, loadWithCache } from "@/lib/offline-store";
import { browserOutbox } from "@/lib/outbox";
import { deleteExpenseChange, isExpenseUpdate, makeExpenseChangeApi, RECEIPT_BUCKET, saveExpenseChange, type ExpenseFields } from "@/lib/expense-outbox";
import { expenseKey } from "@/lib/offline-data";
import { OfflineNotice } from "@/components/OfflineNotice";
import { PAGE_WIDTH } from "@/components/layout/PageShell";


export default function EditExpensePage() {
  const currencies = useCurrencies();
  const params = useParams();
  const tripId = params.id as string;
  const expenseId = params.expenseId as string;
  const router = useRouter();
  const supabase = createClient();
  const fileInputRef = useRef<HTMLInputElement>(null);

  const [loaded, setLoaded] = useState(false);
  const [merchant, setMerchant] = useState("");
  const [amount, setAmount] = useState("");
  const [currency, setCurrency] = useState("USD");
  const [rate, setRate] = useState("1");
  const [category, setCategory] = useState("Other");
  const categories = useExpenseCategories();
  const [expenseDate, setExpenseDate] = useState("");
  const [notes, setNotes] = useState("");
  const [receiptPath, setReceiptPath] = useState<string | null>(null);
  const [receiptUrl, setReceiptUrl] = useState<string | null>(null);
  const [newFile, setNewFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [reading, setReading] = useState(false);
  const [readNote, setReadNote] = useState<string | null>(null);

  const [savedAt, setSavedAt] = useState<number | null>(null);

  useEffect(() => {
    (async () => {
      // The session is read from the phone, so this also works with no connection
      const { data: { session } } = await supabase.auth.getSession();
      const uid = session?.user.id;
      if (!uid) { setError("Sign in again to open this expense."); setLoaded(true); return; }
      type Row = ExpenseFields & { receipt_path: string | null };
      const res = await loadWithCache<Row>(browserKv, expenseKey(uid, expenseId), () => supabase.from("expenses").select(EXPENSE_COLS).eq("id", expenseId).eq("trip_id", tripId).single() as unknown as PromiseLike<{ data: Row | null; error: unknown }>);
      if (!res.ok) {
        setError((res.error as { message?: string } | null)?.message || "Expense not found");
        setLoaded(true);
        return;
      }
      setSavedAt(res.fromCache ? res.savedAt : null);
      // A change waiting to be sent shows as if it were already saved
      const waiting = (await browserOutbox.list().catch(() => [])).find((i) => i.id === expenseId && i.userId === uid);
      const data: Row = { ...res.data };
      if (waiting && isExpenseUpdate(waiting)) {
        Object.assign(data, waiting.fields);
        if (waiting.path !== undefined) data.receipt_path = waiting.path;
      }
      setMerchant(data.merchant || "");
      setAmount(String(data.amount ?? ""));
      setCurrency(data.currency || "USD");
      setRate(data.exchange_rate != null ? String(data.exchange_rate) : "1");
      setCategory(data.category || "Other");
      setExpenseDate(data.expense_date || "");
      setNotes(data.notes || "");
      setReceiptPath(data.receipt_path || null);
      if (data.receipt_path) {
        const kept = await browserBlobs.get(`${RECEIPT_BUCKET}/${data.receipt_path}`).catch(() => null);
        if (kept) setReceiptUrl(URL.createObjectURL(kept));
        else if (!res.fromCache) {
          const { data: signed } = await supabase.storage.from(RECEIPT_BUCKET).createSignedUrl(data.receipt_path, 60 * 30);
          if (signed?.signedUrl) setReceiptUrl(signed.signedUrl);
        }
      }
      setLoaded(true);
    })();
  }, [supabase, expenseId, tripId]);

  const usd = amount && !Number.isNaN(Number(amount)) && !Number.isNaN(Number(rate)) ? toUsd(Number(amount), Number(rate)) : null;

  const pickFile = async (file: File) => {
    let processed = file;
    try {
      processed = await compressReceiptImage(file);
    } catch {
      // keep original
    }
    setNewFile(processed);
    const reader = new FileReader();
    reader.onload = () => setPreview(reader.result as string);
    reader.readAsDataURL(processed);
  };

  /** Reads the receipt again (AI first, on-device OCR as the fallback) and puts what it finds into the form. Nothing is saved until Save. */
  const readAgain = async () => {
    setReading(true);
    setReadNote(null);
    try {
      let file = newFile;
      if (!file && receiptUrl) {
        const res = await fetch(receiptUrl);
        if (!res.ok) throw new Error("Could not open the receipt");
        const blob = await res.blob();
        file = new File([blob], "receipt.jpg", { type: blob.type || "image/jpeg" });
      }
      if (!file) throw new Error("No receipt to read");
      if (!file.type.startsWith("image/")) {
        setReadNote("Only photos can be read again. Enter the details by hand.");
        return;
      }
      const result = await extractReceipt(file, { currency, categories: categories.map((c) => c.name) });
      const found: string[] = [];
      if (result.merchant) { setMerchant(result.merchant); found.push("merchant"); }
      if (result.amount != null) { setAmount(result.amount.toFixed(2)); found.push("amount"); }
      if (result.date) { setExpenseDate(result.date); found.push("date"); }
      if (result.currency && result.currency !== currency && currencies.some((c) => c.code === result.currency)) {
        setCurrency(result.currency);
        found.push(`currency (${result.currency})`);
        // The rate belongs to the currency, so fetch the current one
        if (result.currency === "USD") setRate("1");
        else {
          try {
            const r = await fetch(`/api/fx?from=${result.currency}`);
            const d = await r.json();
            if (r.ok && typeof d.rate === "number") setRate(String(d.rate));
          } catch {
            // keep the old rate; it can be edited below
          }
        }
      }
      const cat = result.category ? categories.find((c) => c.name.toLowerCase() === result.category!.toLowerCase()) : null;
      if (cat) { setCategory(cat.name); found.push("category"); }
      const how = howRead(result);
      setReadNote(found.length ? `Read again (${how}): ${found.join(", ")}. Check the details, then save.` : "Could not read anything from this receipt. Enter the details by hand.");
    } catch (e) {
      setReadNote(e instanceof Error ? e.message : "Reading failed. Enter the details by hand.");
    } finally {
      setReading(false);
    }
  };

  const clearNew = () => {
    setNewFile(null);
    setPreview(null);
    if (fileInputRef.current) fileInputRef.current.value = "";
  };

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setError(null);
    try {
      const { data: { session } } = await supabase.auth.getSession();
      const uid = session?.user.id;
      if (!uid) throw new Error("Sign in again to save this expense.");
      const rateNum = Number(rate) || (currency === "USD" ? 1 : 0);
      const amountNum = parseFloat(amount);
      await saveExpenseChange({
        api: makeExpenseChangeApi(supabase), store: browserOutbox, userId: uid, expenseId, tripId,
        fields: { merchant: merchant || null, amount: amountNum, currency, exchange_rate: rateNum, amount_usd: toUsd(amountNum, rateNum), category, expense_date: expenseDate, notes: notes || null },
        file: newFile, currentPath: receiptPath,
        waiting: (await browserOutbox.list().catch(() => [])).find((i) => i.id === expenseId) ?? null,
        keep: (path, blob) => browserBlobs.put(`${RECEIPT_BUCKET}/${path}`, blob),
      });
      router.push(`/trips/${tripId}`);
      router.refresh();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Something went wrong");
      setSaving(false);
    }
  };

  const confirm = useConfirm();
  const remove = async () => {
    if (!(await confirm({ title: "Delete expense?", message: "Delete this expense? This cannot be undone.", destructive: true }))) return;
    setSaving(true);
    try {
      const { data: { session } } = await supabase.auth.getSession();
      if (!session) throw new Error("Sign in again to delete this expense.");
      await deleteExpenseChange({
        api: makeExpenseChangeApi(supabase), store: browserOutbox, userId: session.user.id, tripId,
        expense: { id: expenseId, merchant: merchant || null, receipt_path: receiptPath },
        waiting: (await browserOutbox.list().catch(() => [])).find((i) => i.id === expenseId) ?? null,
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not delete.");
      setSaving(false);
      return;
    }
    router.push(`/trips/${tripId}`);
    router.refresh();
  };

  const shownImage = preview || receiptUrl;

  const lab = "text-sm font-bold";
  return (
    <div className={`${PAGE_WIDTH.formColumn} space-y-4 p-4 md:p-8 pb-28`}>
      <BackLink href={`/trips/${tripId}`}>Trip</BackLink>
      <PageTitle title="Edit Expense" sub="Change the details, replace the receipt, or delete this entry" icon={Receipt} tone="travel" />
      <OfflineNotice savedAt={savedAt} writable />
      {!loaded ? (
        <p className="text-sm text-muted-foreground">Loading…</p>
      ) : (
        <form onSubmit={save} className="space-y-4">
          <SetupCard icon={Camera} title="Receipt" help="New photos are resized automatically">
              <div className="space-y-2">
                {shownImage ? (
                  <div className="relative">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={shownImage} alt="Receipt" decoding="async" className="w-full rounded-lg border max-h-80 object-contain bg-muted" />
                    {preview && <Button type="button" variant="secondary" size="icon" onClick={clearNew} className="absolute right-2 top-2 h-9 w-9 rounded-full bg-black/60 text-white hover:bg-black/70 md:h-9 md:w-9" aria-label="Cancel new receipt"><X className="h-4 w-4" /></Button>}
                    {preview && <p className="absolute bottom-2 left-2 text-xs bg-black/60 text-white px-2 py-1 rounded">New receipt — save to keep it</p>}
                  </div>
                ) : <p className="text-sm text-muted-foreground">No receipt uploaded yet.</p>}
                <div className="grid grid-cols-2 gap-2">
                  <Button type="button" variant="outline" onClick={() => { fileInputRef.current?.setAttribute("capture", "environment"); fileInputRef.current?.click(); }} className="gap-2"><Camera className="h-4 w-4" /> Take photo</Button>
                  <Button type="button" variant="outline" onClick={() => { fileInputRef.current?.removeAttribute("capture"); fileInputRef.current?.click(); }} className="gap-2"><Upload className="h-4 w-4" /> Upload new</Button>
                </div>
                {shownImage && (
                  <Button type="button" variant="tint" block onClick={readAgain} disabled={reading || saving}>
                    {reading ? <Loader2 className="h-4 w-4 animate-spin" /> : <ScanText className="h-4 w-4" />}
                    {reading ? "Reading the receipt…" : "Read receipt again"}
                  </Button>
                )}
                {readNote && <p className="text-xs text-muted-foreground flex items-start gap-1.5"><ScanText className="h-3.5 w-3.5 mt-0.5 shrink-0" />{readNote}</p>}
                <input ref={fileInputRef} type="file" accept="image/*,application/pdf" className="hidden" onChange={(e) => { const file = e.target.files?.[0]; if (file) pickFile(file); }} />
              </div>
          </SetupCard>

          <SetupCard icon={Receipt} title="Details" help="Check them before you save">
              <div className="space-y-2">
                <label className={lab}>Merchant</label>
                <Input value={merchant} onChange={(e) => setMerchant(e.target.value)} />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-2 min-w-0">
                  <label className={lab}>Amount *</label>
                  <Input type="number" step="0.01" min="0" value={amount} onChange={(e) => setAmount(e.target.value)} required className="w-full min-w-0" />
                </div>
                <div className="space-y-2 min-w-0">
                  <label className={lab}>Currency</label>
                  <Select value={currency} onChange={(e) => setCurrency(e.target.value)}>
                    {currencies.map((c) => <option key={c.code} value={c.code}>{c.code}</option>)}
                  </Select>
                </div>
              </div>

              <div className="space-y-2">
                <label className={lab}>Rate to USD</label>
                <Input type="number" step="0.000001" min="0" value={rate} onChange={(e) => setRate(e.target.value)} />
                <p className="text-xs text-muted-foreground">1 {currency} = {rate || "0"} USD{usd != null && ` \u00b7 ${formatCurrency(usd, "USD")}`}</p>
              </div>

              <div className="space-y-2">
                <label className={lab}>Date *</label>
                <Input type="date" value={expenseDate} onChange={(e) => setExpenseDate(e.target.value)} required className="w-full min-w-0" />
              </div>

              <div className="space-y-2">
                <label className={lab}>Category</label>
                <CategoryButtons options={categories} value={category} onChange={setCategory} />
              </div>

              <div className="space-y-2">
                <label className={lab}>Notes</label>
                <Input value={notes} onChange={(e) => setNotes(e.target.value)} />
              </div>

              {error && <Alert>{error}</Alert>}
          </SetupCard>
          <SetupCard icon={Trash2} title="Danger zone" help="Deleting removes this expense and its receipt photo.">
            <Button type="button" variant="dangerOutline" className="gap-2" disabled={saving} onClick={remove}>
              <Trash2 className="h-4 w-4" /> Delete expense
            </Button>
          </SetupCard>
          <div className="flex justify-end border-t pt-4 max-sm:sticky max-sm:bottom-20 max-sm:bg-background max-sm:pb-2">
            <Button type="submit" size="xl" className="w-full sm:w-auto sm:px-10" disabled={saving}>{saving ? "Saving\u2026" : "Save changes"}</Button>
          </div>
        </form>
      )}
    </div>
  );
}

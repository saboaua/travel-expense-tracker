"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Pencil, Trash2 } from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { SetupCard } from "@/components/ui/setup-card";
import { deleteReceiptType } from "@/lib/receipt-types-data";
import { NewTypeForm } from "@/components/receipt-types/NewTypeForm";
import type { ReceiptType } from "@/lib/receipt-types";
import { Button } from "@/components/ui/button";

/** On a type's own page: change its name, icon, colour, dashboard switch and limit, or delete it (its receipts go back to Groceries). */
export function TypeActions({ type, all, onChanged }: { type: ReceiptType; all: ReceiptType[]; onChanged: () => void }) {
  const router = useRouter();
  const [editing, setEditing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const remove = async () => {
    if (!window.confirm(`Delete "${type.name}"? Its receipts are kept and move back to Groceries.`)) return;
    const e = await deleteReceiptType(createClient(), type.id);
    if (e) return setError(e);
    onChanged();
    router.push("/personal/types");
  };
  if (editing) {
    return <SetupCard icon={Pencil} title={`Edit ${type.name}`} help="Name, icon, colour and dashboard"><NewTypeForm existing={all} editing={type} onCancel={() => setEditing(false)} onSaved={() => { setEditing(false); onChanged(); }} /></SetupCard>;
  }
  return (
    <div className="flex gap-2" data-testid="type-actions">
      <Button type="button" variant="outline" onClick={() => setEditing(true)}><Pencil className="h-4 w-4" aria-hidden="true" />Edit type</Button>
      <Button type="button" variant="dangerOutline" onClick={remove}><Trash2 className="h-4 w-4" aria-hidden="true" />Delete type</Button>
      {error && <p role="alert" className="self-center text-sm text-destructive">{error}</p>}
    </div>
  );
}

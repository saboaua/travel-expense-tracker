"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { INVOICE_COLS, MATERIAL_COLS, type Invoice, type InvoiceLine, type Material } from "@/lib/jobs/invoice";

/** The invoices of a business, newest first (managers only). Without the migration `setup` is true. */
export function useInvoices(orgId: string, enabled: boolean) {
  const [state, setState] = useState<{ loading: boolean; setup: boolean; invoices: Invoice[] }>({ loading: enabled, setup: false, invoices: [] });
  const alive = useRef(true);
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);
  const reload = useCallback(async () => {
    if (!enabled) return setState({ loading: false, setup: false, invoices: [] });
    try {
      const r = await createClient().from("invoices").select(INVOICE_COLS).eq("org_id", orgId).order("number", { ascending: false }).limit(500);
      if (!alive.current) return;
      if (r.error) return setState({ loading: false, setup: /invoices|schema cache|does not exist/i.test(r.error.message), invoices: [] });
      setState({ loading: false, setup: false, invoices: ((r.data ?? []) as unknown as Invoice[]).map((i) => ({ ...i, total: Number(i.total), tax_pct: Number(i.tax_pct), discount: Number(i.discount) })) });
    } catch { if (alive.current) setState((x) => ({ ...x, loading: false })); }
  }, [orgId, enabled]);
  useEffect(() => { void reload(); }, [reload]);
  return { ...state, reload };
}

export async function loadLines(invoiceId: string): Promise<InvoiceLine[]> {
  const r = await createClient().from("invoice_lines").select("id, kind, description, qty, unit_price").eq("invoice_id", invoiceId).order("sort");
  return ((r.data ?? []) as unknown as InvoiceLine[]).map((l) => ({ ...l, qty: Number(l.qty), unit_price: Number(l.unit_price) }));
}

/** The materials list (managers only). */
export function useMaterials(orgId: string, enabled: boolean) {
  const [state, setState] = useState<{ loading: boolean; materials: Material[] }>({ loading: enabled, materials: [] });
  const alive = useRef(true);
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);
  const reload = useCallback(async () => {
    if (!enabled) return setState({ loading: false, materials: [] });
    try {
      const r = await createClient().from("job_materials").select(MATERIAL_COLS).eq("org_id", orgId).order("name").limit(2000);
      if (!alive.current) return;
      setState({ loading: false, materials: ((r.data ?? []) as unknown as Material[]).map((m) => ({ ...m, price: Number(m.price) })) });
    } catch { if (alive.current) setState((x) => ({ ...x, loading: false })); }
  }, [orgId, enabled]);
  useEffect(() => { void reload(); }, [reload]);
  return { ...state, reload };
}

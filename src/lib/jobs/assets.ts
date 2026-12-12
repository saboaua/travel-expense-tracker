/** What a business services for its clients: a pool, an AC unit, a septic tank, a home. The details asked for depend on the kind of work. */
export type SpecType = "text" | "number" | "choice";
export type Spec = { key: string; label: string; type: SpecType; options?: readonly string[] };
export type AssetKind = { noun: string; plural: string; specs: readonly Spec[] };

const PLACE: AssetKind = { noun: "Place", plural: "Places", specs: [] };
export const ASSET_KINDS: Record<string, AssetKind> = {
  ac: { noun: "AC unit", plural: "AC units", specs: [{ key: "where", label: "Room or location", type: "text" }, { key: "model", label: "Brand and model", type: "text" }, { key: "serial", label: "Serial number", type: "text" }, { key: "installed", label: "Installed (year)", type: "number" }, { key: "gas", label: "Refrigerant", type: "text" }] },
  pool: { noun: "Pool", plural: "Pools", specs: [{ key: "kind", label: "Type", type: "choice", options: ["Chlorine", "Salt water", "Other"] }, { key: "gallons", label: "Volume (gallons)", type: "number" }, { key: "surface", label: "Surface", type: "text" }, { key: "equipment", label: "Pump and filter", type: "text" }] },
  septic: { noun: "Tank", plural: "Tanks", specs: [{ key: "gallons", label: "Tank size (gallons)", type: "number" }, { key: "kind", label: "System type", type: "text" }, { key: "lid", label: "Where the lid is", type: "text" }, { key: "last", label: "Last pumped (year)", type: "number" }] },
  plumbing: { noun: "Equipment", plural: "Equipment", specs: [{ key: "what", label: "What it is", type: "text" }, { key: "model", label: "Brand and model", type: "text" }, { key: "installed", label: "Installed (year)", type: "number" }] },
  cleaning: { noun: "Home", plural: "Homes", specs: [{ key: "size", label: "Size (m²)", type: "number" }, { key: "bedrooms", label: "Bedrooms", type: "number" }, { key: "bathrooms", label: "Bathrooms", type: "number" }] },
  garden: { noun: "Property", plural: "Properties", specs: [{ key: "size", label: "Garden size (m²)", type: "number" }, { key: "areas", label: "Areas (lawn, hedges, beds)", type: "text" }] },
  painting: { noun: "Property", plural: "Properties", specs: [{ key: "rooms", label: "Rooms or surfaces", type: "text" }, { key: "colors", label: "Colours and finish", type: "text" }] },
  handyman: PLACE,
  other: PLACE,
};
export const assetKindOf = (trade: string | null | undefined): AssetKind => ASSET_KINDS[trade ?? ""] ?? PLACE;

export type JobAsset = { id: string; org_id: string; client_id: string; label: string; specs: Record<string, string>; access: string | null; address: string | null; archived: boolean };
export const ASSET_COLS = "id, org_id, client_id, label, specs, access, address, archived";
export type AssetInput = { label: string; specs: Record<string, string>; access: string; address: string };
export const blankAsset = (): AssetInput => ({ label: "", specs: {}, access: "", address: "" });

export function validateAsset(v: AssetInput, trade: string | null | undefined): string | null {
  if (!v.label.trim()) return `Give the ${assetKindOf(trade).noun.toLowerCase()} a name, like "Main pool" or "Bedroom".`;
  for (const s of assetKindOf(trade).specs) {
    const x = (v.specs[s.key] ?? "").trim();
    if (x && s.type === "number" && !Number.isFinite(Number(x.replace(",", ".")))) return `${s.label} must be a number.`;
  }
  return null;
}
/** The row to save: only the details this kind of work asks for, empty ones left out. */
export function assetRow(v: AssetInput, trade: string | null | undefined) {
  const specs: Record<string, string> = {};
  for (const s of assetKindOf(trade).specs) { const x = (v.specs[s.key] ?? "").trim(); if (x) specs[s.key] = x.slice(0, 120); }
  return { label: v.label.trim().slice(0, 80), specs, access: v.access.trim() || null, address: v.address.trim() || null };
}
/** One line: "Pool, 15000 gallons, salt water". */
export function specLine(a: Pick<JobAsset, "specs">, trade: string | null | undefined): string {
  return assetKindOf(trade).specs.map((s) => (a.specs?.[s.key] ? `${s.label.split(" (")[0]} ${a.specs[s.key]}` : "")).filter(Boolean).join(", ");
}

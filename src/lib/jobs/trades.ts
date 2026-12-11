/** The kinds of work a business can do, and the job types each one starts with. The owner picks one; it decides what the Jobs tab offers. */
export type TradeId = "ac" | "plumbing" | "pool" | "cleaning" | "painting" | "handyman" | "septic" | "garden" | "other";
export type JobTone = "blue" | "orange" | "violet" | "red" | "green";
export type JobType = { id: string; label: string; tone: JobTone; minutes: number };
export type Trade = { id: TradeId; label: string; hint: string; types: readonly JobType[] };

export const TRADES: readonly Trade[] = [
  { id: "ac", label: "Air conditioning", hint: "Installs, repairs and cleaning", types: [
    { id: "install", label: "Install", tone: "blue", minutes: 240 }, { id: "repair", label: "Repair", tone: "red", minutes: 120 }, { id: "service", label: "AC cleaning", tone: "orange", minutes: 90 }] },
  { id: "plumbing", label: "Plumbing", hint: "Leaks, drains and fittings", types: [
    { id: "repair", label: "Repair", tone: "red", minutes: 120 }, { id: "install", label: "Install", tone: "blue", minutes: 180 }, { id: "drain", label: "Drain clearing", tone: "orange", minutes: 60 }] },
  { id: "pool", label: "Pool service", hint: "Weekly stops and repairs", types: [
    { id: "service", label: "Pool service", tone: "blue", minutes: 45 }, { id: "repair", label: "Repair", tone: "red", minutes: 120 }, { id: "equipment", label: "Equipment install", tone: "violet", minutes: 180 }] },
  { id: "cleaning", label: "Cleaning", hint: "Homes, offices and move-outs", types: [
    { id: "regular", label: "Regular clean", tone: "blue", minutes: 120 }, { id: "deep", label: "Deep clean", tone: "orange", minutes: 240 }, { id: "moveout", label: "Move-out clean", tone: "violet", minutes: 240 }] },
  { id: "painting", label: "Painting", hint: "Inside, outside and quotes", types: [
    { id: "quote", label: "Quote visit", tone: "violet", minutes: 60 }, { id: "interior", label: "Interior", tone: "blue", minutes: 480 }, { id: "exterior", label: "Exterior", tone: "orange", minutes: 480 }] },
  { id: "handyman", label: "Handyman", hint: "Small repairs and assembly", types: [
    { id: "repair", label: "Repair", tone: "red", minutes: 120 }, { id: "install", label: "Install or assemble", tone: "blue", minutes: 120 }, { id: "visit", label: "Visit or quote", tone: "violet", minutes: 60 }] },
  { id: "septic", label: "Septic service", hint: "Pump-outs and inspections", types: [
    { id: "pumpout", label: "Pump-out", tone: "blue", minutes: 90 }, { id: "inspection", label: "Inspection", tone: "orange", minutes: 60 }, { id: "repair", label: "Repair", tone: "red", minutes: 180 }] },
  { id: "garden", label: "Gardening", hint: "Lawns, trimming and clean-up", types: [
    { id: "mowing", label: "Mowing", tone: "green", minutes: 60 }, { id: "trimming", label: "Trimming", tone: "orange", minutes: 120 }, { id: "cleanup", label: "Clean-up", tone: "violet", minutes: 180 }] },
  { id: "other", label: "Something else", hint: "A visit, a job or a quote", types: [
    { id: "job", label: "Job", tone: "blue", minutes: 120 }, { id: "visit", label: "Visit", tone: "orange", minutes: 60 }, { id: "quote", label: "Quote", tone: "violet", minutes: 60 }] },
];

export const tradeOf = (id: string | null | undefined): Trade | null => TRADES.find((t) => t.id === id) ?? null;
/** A job type by id; a type the trade no longer has (the owner changed trade) still reads as its own id. */
export const typeOf = (trade: string | null | undefined, kind: string): JobType =>
  tradeOf(trade)?.types.find((t) => t.id === kind) ?? { id: kind, label: kind.charAt(0).toUpperCase() + kind.slice(1), tone: "blue", minutes: 120 };

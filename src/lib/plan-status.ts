import type { PlanRules } from "@/lib/limits";

export type PlanStatusInput = {
  admin: boolean;
  today: string;
  /** The person's own Pro row, when it runs today. */
  pro: { period: string; ends_on: string | null } | null;
  business: { name: string | null; ends_on: string | null; running: boolean };
  spouse: boolean;
  /** This person keeps the business features after the split. */
  keeps: boolean;
  rules: Pick<PlanRules, "split_from" | "grandfather" | "grandfather_until">;
  /** What Pro costs, as text such as "$11 a month". */
  proPrice: string | null;
};

export type PlanStatus = { title: string; lines: string[]; change: string | null };

const days = (to: string, from: string) => Math.max(0, Math.round((Date.parse(to) - Date.parse(from)) / 86400000));
const left = (end: string, today: string) => { const n = days(end, today); return `${n} ${n === 1 ? "day" : "days"} left`; };

/** The top of the Plans page: what you have, what it costs you, and what changes for you. Plain words, no jargon. */
export function planStatus(i: PlanStatusInput): PlanStatus {
  if (i.admin) return { title: "Admin", lines: ["Everything is on for you. You pay nothing."], change: null };
  const started = !!i.rules.split_from && i.rules.split_from <= i.today;

  if (i.business.running) {
    const end = i.business.ends_on;
    return { title: `Business, ${i.business.name ?? "plan"}`, lines: [end ? `Until ${end}, ${left(end, i.today)}.` : "No end date.", "It includes Pro for you. To keep it, pay for it again before it ends."], change: null };
  }

  if (i.pro) {
    const end = i.pro.ends_on;
    const kind = i.pro.period === "trial" ? "Pro, free month" : i.pro.period === "gift" ? "Pro, gift" : i.pro.period === "yearly" ? "Pro, yearly" : "Pro, monthly";
    const lines: string[] = [];
    if (!end) lines.push("No end date.");
    else lines.push(`Until ${end}, ${left(end, i.today)}.`);
    if (i.pro.period === "trial") lines.push(i.proPrice ? `After that Pro costs ${i.proPrice}. You choose whether to continue.` : "After that you are back on Free unless you get Pro.");
    else if (i.pro.period === "gift") lines.push("You pay nothing.");
    else lines.push("It does not renew by itself. Pay again before it ends to keep it.");

    let change: string | null = null;
    const keepEnd = i.rules.grandfather === "fixed_date" ? i.rules.grandfather_until : end;
    const keepText = keepEnd ? `until ${keepEnd}` : "for as long as your Pro runs";
    if (i.rules.split_from && !started) change = `From ${i.rules.split_from}, project and trip reports, accounting export and more than 2 projects need the Business plan. You keep them ${keepText}. Your personal features stay in Pro.`;
    else if (started && i.keeps) change = `Project and trip reports, accounting export and more than 2 projects now need the Business plan. You keep them ${keepText}. Your personal features stay in Pro.`;
    else if (started) change = "Project and trip reports, accounting export and more than 2 projects need the Business plan. Your personal features stay in Pro.";
    return { title: kind, lines, change };
  }

  if (i.spouse) return { title: "Pro, through your household", lines: ["You have Pro because your spouse has it. You pay nothing.", "It ends if you leave the household or their Pro ends."], change: null };
  return { title: "Free", lines: ["You pay nothing.", "You can get Pro or Business whenever you need more."], change: null };
}

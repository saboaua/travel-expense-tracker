/** Short, safe messages for what the database or a route can refuse with. */
const MESSAGES: Record<string, string> = {
  not_allowed: "Only the owner or HR can do that.",
  places_full: "Your plan has no free places left. A business plan adds more.",
  already_member: "That email is already in this business.",
  bad_email: "Enter a valid email address.",
  bad_role: "Pick a role from the list.",
  bad_role_name: "Give the role a name of up to 40 characters.",
  builtin_role: "The built-in roles can be renamed but not deleted.",
  role_exists: "You already have a role with that name.",
  bad_approver: "Pick an approver from the people in this business.",
  bad_trade: "Choose one of the kinds of work in the list.",
  bad_name: "Enter a name for the business (up to 80 characters).",
  too_many: "The free plan has one business. Get a Business Pro plan to start more.",
  plan_ended: "This business is read only because your Business Pro plan ended. Renew the plan to change people again.",
  not_found: "That person is no longer in this business.",
  feature_off: "Self-approve and mixed modes are part of a business plan.",
  not_enough: "That is more days than are left. Ask for fewer, or ask HR.",
  overlap: "You already have time off on one of those days.",
  bad_dates: "Check the dates. The last day cannot be before the first, and a single day needs one part of the day.",
  no_days: "Those days are weekends, holidays or company closed days, so nothing would come off.",
  not_pending: "That request was already answered or cancelled.",
  past_date: "Pick a date from today on. HR can enter earlier days.",
  not_approved: "Only approved time off can be moved. Change a waiting request with Edit.",
  move_past: "That time off has already started, so it cannot be moved.",
  move_open: "That time off already has a move waiting. Cancel it first.",
  future_sick: "Sick leave can only be reported for today or earlier. Ask for vacation for a day ahead.",
  export_off: "Export is part of a business plan. Ask the admin to switch it on for this business.",
  bad_logo: "That picture cannot be used as a logo. Choose a PNG, JPG or WebP picture.",
  number_taken: "Someone in this business already has that company number.",
  bad_person: "Names can be up to 80 characters and the company number up to 40.",
  bad_days: "Use whole or half days, from 0 up.",
  bad_year: "Pick a year from 2000 up to this year. Extra days can start in any year.",
  bad_date: "Pick the date the person joined, not later than today.",
  bad_rows: "A sheet can have up to 500 rows.",
  link_key: "The saved link cannot be read. Use Replace link to make a new one.",
  not_signed_in: "Sign in again to continue.",
  no_email: "Your account has no email address.",
  setup: "Vacation and sick leave is not set up yet. Run the latest supabase/migration_leave SQL files in the Supabase SQL Editor, then reload this page.",
};

/** The code inside a Postgres error message ("places_full"), or null. */
export function leaveCode(message: string | null | undefined): string | null {
  const m = message ?? "";
  if (/does not exist|schema cache|relation .* does not exist|could not find the function/i.test(m)) return "setup";
  const hit = Object.keys(MESSAGES).find((k) => k !== "setup" && m.includes(k));
  return hit ?? null;
}
export const leaveMessage = (code: string | null | undefined) => MESSAGES[code ?? ""] ?? "That did not work. Try again.";

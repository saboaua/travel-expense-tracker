/** Short, safe messages for what the database or a route can refuse with. */
const MESSAGES: Record<string, string> = {
  not_allowed: "Only the owner or HR can do that.",
  places_full: "Your plan has no free places left. A business plan adds more.",
  already_member: "That email is already in this business.",
  bad_email: "Enter a valid email address.",
  bad_role: "Pick a role from the list.",
  bad_approver: "Pick an approver from the people in this business.",
  bad_name: "Enter a name for the business (up to 80 characters).",
  too_many: "You can own up to three businesses.",
  not_found: "That person is no longer in this business.",
  feature_off: "Self-approve and mixed modes are part of a business plan.",
  not_signed_in: "Sign in again to continue.",
  no_email: "Your account has no email address.",
  setup: "Vacation and sick leave is not set up yet. Run supabase/migration_leave_1.sql in the Supabase SQL Editor, then reload this page.",
};

/** The code inside a Postgres error message ("places_full"), or null. */
export function leaveCode(message: string | null | undefined): string | null {
  const m = message ?? "";
  if (/does not exist|schema cache|relation .* does not exist|could not find the function/i.test(m)) return "setup";
  const hit = Object.keys(MESSAGES).find((k) => k !== "setup" && m.includes(k));
  return hit ?? null;
}
export const leaveMessage = (code: string | null | undefined) => MESSAGES[code ?? ""] ?? "That did not work. Try again.";

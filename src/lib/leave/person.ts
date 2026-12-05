/** What a person is called on screen: first and last name when set, otherwise their email address. */
export type Nameable = { email: string; first_name?: string | null; last_name?: string | null; profile_first?: string | null; profile_last?: string | null };

const clean = (x: string | null | undefined) => (x ?? "").trim();
/** Their own profile name comes first; the name HR typed fills in only what the profile leaves empty. */
export const firstOf = (m: Pick<Nameable, "first_name" | "profile_first">) => clean(m.profile_first) || clean(m.first_name);
export const lastOf = (m: Pick<Nameable, "last_name" | "profile_last">) => clean(m.profile_last) || clean(m.last_name);
export const fullName = (m: Pick<Nameable, "first_name" | "last_name" | "profile_first" | "profile_last">): string => [firstOf(m), lastOf(m)].filter(Boolean).join(" ");
export const personName = (m: Nameable): string => fullName(m) || m.email;
/** The line under the name: company number and email, as far as they differ from the name */
export const personDetail = (m: Nameable & { company_number?: string | null }): string => [m.company_number ? `No. ${m.company_number}` : "", fullName(m) ? m.email : ""].filter(Boolean).join(" · ");

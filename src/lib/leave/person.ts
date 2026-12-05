/** What a person is called on screen: first and last name when set, otherwise their email address. */
export type Nameable = { email: string; first_name?: string | null; last_name?: string | null };

export const fullName = (m: Pick<Nameable, "first_name" | "last_name">): string => [m.first_name, m.last_name].map((x) => (x ?? "").trim()).filter(Boolean).join(" ");
export const personName = (m: Nameable): string => fullName(m) || m.email;
/** The line under the name: company number and email, as far as they differ from the name */
export const personDetail = (m: Nameable & { company_number?: string | null }): string => [m.company_number ? `No. ${m.company_number}` : "", fullName(m) ? m.email : ""].filter(Boolean).join(" · ");

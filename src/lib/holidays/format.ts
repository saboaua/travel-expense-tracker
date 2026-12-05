const DAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const at = (date: string) => new Date(`${date}T00:00:00Z`);

/** "Friday 25 December" */
export const longDate = (date: string) => `${DAYS[at(date).getUTCDay()]} ${at(date).getUTCDate()} ${MONTHS[at(date).getUTCMonth()]}`;
/** "Fri 25 Dec" */
export const shortDate = (date: string) => `${DAYS[at(date).getUTCDay()].slice(0, 3)} ${at(date).getUTCDate()} ${MONTHS[at(date).getUTCMonth()].slice(0, 3)}`;
/** "25 Dec" */
export const dayMonth = (date: string) => `${at(date).getUTCDate()} ${MONTHS[at(date).getUTCMonth()].slice(0, 3)}`;
/** Whole days from one date to another. */
export const daysUntil = (from: string, to: string) => Math.round((at(to).getTime() - at(from).getTime()) / 86400000);
export const inDays = (n: number) => (n <= 0 ? "today" : n === 1 ? "tomorrow" : `in ${n} days`);

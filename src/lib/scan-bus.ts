/** Lets the + button start a scan or an upload when the page has the Scan buttons (the home page). Elsewhere it sends the person there. */
type Handlers = { scan: () => void; upload: () => void; long: () => void };
let current: Handlers | null = null;
const subs = new Set<() => void>();
const tell = () => subs.forEach((f) => f());

export function registerScan(h: Handlers): () => void {
  current = h; tell();
  return () => { if (current === h) { current = null; tell(); } };
}
export const scanHandlers = (): Handlers | null => current;
export const subscribeScan = (f: () => void): (() => void) => { subs.add(f); return () => { subs.delete(f); }; };

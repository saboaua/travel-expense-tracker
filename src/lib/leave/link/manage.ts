import type { SupabaseClient } from "@supabase/supabase-js";
import { decryptToken, encryptToken, hashToken, newToken } from "./crypto";

export const linkUrl = (origin: string, token: string) => `${origin}/l/${token}`;

/** The person's private link token, made on first use. Null when the stored copy cannot be read (the secret changed): the owner then uses Replace link. */
export async function ensureToken(db: SupabaseClient, memberId: string): Promise<string | null> {
  const read = async () => (await db.from("leave_link_access").select("token_enc").eq("member_id", memberId).maybeSingle()).data as { token_enc: string } | null;
  let row = await read();
  if (!row) {
    const t = newToken();
    await db.from("leave_link_access").upsert({ member_id: memberId, token_hash: hashToken(t), token_enc: encryptToken(t) }, { onConflict: "member_id", ignoreDuplicates: true });
    row = await read();
  }
  return row ? decryptToken(row.token_enc) : null;
}

/** A new token for the person: the old link stops working at once and signed-in phones are signed out. The code stays. */
export async function replaceToken(db: SupabaseClient, memberId: string): Promise<string | null> {
  if ((await ensureToken(db, memberId)) === null) {
    // the old copy is unreadable: replacing is exactly the way out
    await db.from("leave_link_access").delete().eq("member_id", memberId);
    await ensureToken(db, memberId);
    await db.rpc("leave_link_reset", { p_member: memberId }); // the code went with the key: the person sets up a new one
  }
  const t = newToken();
  const r = await db.rpc("leave_link_replace", { p_member: memberId, p_hash: hashToken(t), p_enc: encryptToken(t) });
  return r.error ? null : t;
}

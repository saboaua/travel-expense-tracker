/**
 * What the bot does with each message and button press. The webhook route only checks the secret and hands updates here.
 * Uses the service role, so every query is limited to the linked person's own id.
 */
import { isLocked } from "@/lib/limits-server";
import type { SupabaseClient } from "@supabase/supabase-js";
import { answerCallback, getBotConfig, sendMessage } from "@/lib/telegram";
import { PERSONAL_PROJECT_COLS, TELEGRAM_PENDING_COLS, TELEGRAM_PENDING_COLS_V2, isMissingColumn } from "@/lib/columns";
import { loadPermissions } from "@/lib/access-server";
import { buildScanOptions, type ScanOption } from "@/lib/scan-destination";
import { requestNewUser, requestRoleChange, resolveAdminAction } from "@/lib/telegram-admin";
import { gatherHealth, gatherUserSummary, healthText, summaryIsEmpty, userSummaryText } from "@/lib/telegram-summary";
import { applyNotifyCommand, captionTarget, parseCommand } from "@/lib/telegram-commands";
import { escapeHtml, loadPrefs, savePrefs } from "@/lib/telegram-notify";
import { removeSaved, detectIdentityDocument, saveBusiness, saveDocument, saveGrocery, savePersonalExpense, type Saved, type TgFile } from "@/lib/telegram-save";
import { decideUpload, destCallback, formatSavedRef, parseDestCallback, parseSavedRef } from "@/lib/telegram-upload";
import type { DocumentFields } from "@/lib/mrz";
import { DOC_BUCKET } from "@/lib/document-upload";
import { todayISO } from "@/lib/utils";
import { IDEAS_PER_DAY, IDEA_MAX, parseAsk, parseProductCallback, type Ask } from "@/lib/telegram-ask";
import { askWithAi, askAiConfigured } from "@/lib/telegram-ask-ai";
import { addProductReply, addReply, addToList, billsReply, budgetReply, checkQuestion, chosenProductReply, claimQuestion, itemFromAsk, listReply, priceReply, type Reply } from "@/lib/telegram-ask-run";
import { notifySupportRequest } from "@/lib/telegram-alerts";
import { sendPush } from "@/lib/push";

type Db = SupabaseClient;
type Profile = { id: string; email?: string | null; full_name: string | null; telegram_id: number; telegram_default_trip_id: string | null; role: string | null };

/** The parts of a Telegram update this bot reads. */
export type TgMessage = {
  chat: { id: number; type?: string };
  from?: { id: number };
  text?: string;
  caption?: string;
  photo?: { file_id: string }[];
  document?: { file_id: string; mime_type?: string; file_name?: string };
};
export type TgCallback = { id: string; data?: string; from: { id: number }; message: { chat: { id: number; type?: string }; text?: string } };

const HELP = [
  "Send a photo or PDF and I will file it for you:",
  "• a business trip, groceries, a project, personal travel, or your documents",
  "• add a word to the caption to choose, for example \"groceries\" or \"passport\"",
  "",
  "/trips — pick a default trip",
  "/recent — last expenses",
  "/summary — your trips and spending",
  "",
  "Ask me (Pro):",
  "/price corona extra — where it costs least",
  "/budget — what is left this month",
  "/bills — what is due soon",
  "/list — your shopping list, /add milk to add",
  "You can also write it as a sentence, for example \"where is Corona Extra cheapest?\".",
  "Nothing you ask is stored or shown to anyone.",
  "",
  "/idea your idea — tell the team what to build next (free)",
  "/notify — messages from the app",
  "/help — this message",
].join("\n");

/** What the bot says to a Free person who asks for a Pro feature. Trip reminders still work. */
const PRO_TEXT = (what: string) => `${what} a Pro feature. Your trip reminders still work.\n\nGet Pro: ${process.env.NEXT_PUBLIC_SITE_URL || "https://vifolio-woad.vercel.app"}/personal/pro`;

const ADMIN_HELP = ["", "Admins:", "/health — app health summary", "/newuser email [role:name] First Last — create an account", "/role email rolename — change a role"].join("\n");

export async function handleMessage(supabase: Db, message: TgMessage) {
  const chatId = message.chat.id;
  const fromId = message.from?.id;
  if (!fromId) return;
  const text = (message.text || "").trim();
  const cmd = parseCommand(text);

  if (cmd?.name === "start") {
    const code = cmd.args[0];
    if (!code) return void (await sendMessage(chatId, "Welcome. Link your account from Settings in the web app, then send the code, or send a receipt photo once linked."));
    return linkAccount(supabase, chatId, fromId, code);
  }

  const profile = await getProfile(supabase, fromId);
  if (!profile) return void (await sendMessage(chatId, "This Telegram account is not linked yet.\n\nOpen the web app → Settings → Enable Telegram, then open the link."));

  if (cmd?.name === "help") return void (await sendMessage(chatId, profile.role === "admin" ? HELP + ADMIN_HELP : HELP));
  if (cmd?.name === "trips") return listTrips(supabase, chatId, profile);
  if (cmd?.name === "recent") return listRecent(supabase, chatId, profile.id);
  if (cmd?.name === "newuser" || cmd?.name === "role") {
    if (profile.role !== "admin") return void (await sendMessage(chatId, "That command is for admins."));
    const priv = message.chat.type === "private";
    return cmd.name === "newuser" ? requestNewUser(supabase, chatId, priv, profile, cmd.args) : requestRoleChange(supabase, chatId, priv, profile, cmd.args);
  }
  if (cmd?.name === "summary") {
    if (await isLocked(supabase, profile.id, "telegram_summary").catch(() => false)) return void (await sendMessage(chatId, PRO_TEXT("Summaries are")));
    const summary = await gatherUserSummary(supabase, todayISO(), profile.id);
    return void (await sendMessage(chatId, summaryIsEmpty(summary) ? "Nothing to report yet: no trips planned and no spending this month." : userSummaryText(summary)));
  }
  if (cmd?.name === "health" || cmd?.name === "digest") {
    if (profile.role !== "admin") return void (await sendMessage(chatId, "That command is for admins."));
    const bot = await getBotConfig();
    return void (await sendMessage(chatId, healthText(await gatherHealth(supabase, todayISO(), { bot: { configured: !!bot, enabled: !!bot?.enabled } }))));
  }
  if (cmd?.name === "notify") {
    const prefs = await loadPrefs(supabase, profile.id);
    const { patch, reply } = applyNotifyCommand(prefs, cmd.args);
    if (Object.keys(patch).length && !(await savePrefs(supabase, profile.id, patch))) return void (await sendMessage(chatId, "Could not save that. Please try again in a moment."));
    return void (await sendMessage(chatId, reply));
  }

  if (cmd?.name === "idea") return handleIdea(supabase, chatId, profile, text.replace(/^\/\S+\s*/, ""));
  if (!message.photo && !message.document && text) {
    const handled = await handleQuestion(supabase, chatId, profile, text, message.chat.type === "private", !!cmd);
    if (handled) return;
  }

  const photo = message.photo?.[message.photo.length - 1];
  const doc = message.document;
  const fileId = photo?.file_id || doc?.file_id;
  if (fileId) {
    if (await isLocked(supabase, profile.id, "telegram_save").catch(() => false)) return void (await sendMessage(chatId, PRO_TEXT("Saving by chat is")));
    const mime = doc?.mime_type || "image/jpeg";
    return handleUpload(supabase, chatId, profile, { file_id: fileId, mime, file_name: doc?.file_name || "receipt.jpg" }, message.caption ?? null);
  }
  await sendMessage(chatId, "Send a photo or PDF, or use /help.");
}

export async function handleCallback(supabase: Db, cq: TgCallback) {
  const chatId = cq.message.chat.id;
  const data = String(cq.data || "");
  await answerCallback(cq.id).catch(() => {});

  const profile = await getProfile(supabase, cq.from.id);
  if (!profile) return;

  // Default trip from /trips (and a held receipt waiting for a trip, as before)
  if (data.startsWith("trip:")) {
    const tripId = data.slice(5);
    const { data: own } = await supabase.from("trips").select("id").eq("id", tripId).eq("user_id", profile.id).maybeSingle();
    if (!own) return void (await sendMessage(chatId, "I cannot find that trip. Send /trips to pick again."));
    const { error } = await supabase.from("profiles").update({ telegram_default_trip_id: tripId }).eq("id", profile.id).select("id");
    if (error) {
      console.error("[telegram] default trip", error.message);
      return void (await sendMessage(chatId, "Could not save your trip choice. Please try again."));
    }
    const pending = await getPending(supabase, profile.telegram_id);
    if (pending && !pending.saved_ref) return saveHeld(supabase, chatId, { ...profile, telegram_default_trip_id: tripId }, `trip:${tripId}`, pending, "Your default trip");
    return void (await sendMessage(chatId, "Default trip updated. Send a receipt whenever you are ready."));
  }

  const chosen = parseProductCallback(data);
  if (chosen !== null || data.startsWith("al:") || data.startsWith("ad:")) {
    if (await isLocked(supabase, profile.id, "telegram_ask").catch(() => false)) return void (await sendMessage(chatId, PRO_TEXT("Asking about prices and your budget is")));
    const reply = chosen !== null ? await chosenProductReply(supabase, profile.id, chosen)
      : data.startsWith("al:") ? await addProductReply(supabase, profile.id, data.slice(3))
      : await addFromAsk(supabase, profile.id, itemFromAsk(cq.message.text), data === "ad:s");
    return sendReply(chatId, reply);
  }

  if (data.startsWith("act:")) return resolveAdminAction(supabase, chatId, cq.message.chat.type === "private", profile, data);

  const key = parseDestCallback(data);
  if (key) {
    const pending = await getPending(supabase, profile.telegram_id);
    if (!pending) return void (await sendMessage(chatId, "That receipt expired. Please send it again."));
    if (pending.saved_ref) return void (await sendMessage(chatId, "Already saved. Tap Change on the saved message to move it."));
    return saveHeld(supabase, chatId, profile, key, pending, null);
  }

  if (data === "chg") {
    const pending = await getPending(supabase, profile.telegram_id);
    const ref = parseSavedRef(pending?.saved_ref);
    if (!pending || !ref) return void (await sendMessage(chatId, "Too late to change that one here. Edit it in the web app, or send the receipt again."));
    const bucket = ref.table === "travel_documents" ? DOC_BUCKET : "receipts";
    if (!(await removeSaved(supabase, profile.id, ref, pending.saved_path ?? null, bucket))) return void (await sendMessage(chatId, "Could not undo that. Please try again."));
    await holdPending(supabase, { telegram_id: profile.telegram_id, file_id: pending.file_id, file_name: pending.file_name, mime: pending.mime, saved_ref: null, saved_path: null });
    return askWhere(supabase, chatId, profile, pending, "Pick the right place:");
  }
}

/* ---------------- uploads ---------------- */

async function loadOptions(supabase: Db, profile: Profile): Promise<ScanOption[]> {
  const perms = await loadPermissions(supabase, profile.role || "user");
  let personalOn = false;
  if (perms.has("personal")) {
    const { data: flag } = await supabase.from("app_settings").select("personal_enabled").eq("id", 1).maybeSingle();
    personalOn = !(flag && flag.personal_enabled === false);
  }
  const [trips, projects] = await Promise.all([
    perms.has("trips") ? supabase.from("trips").select("id, name, destination, start_date, end_date").eq("user_id", profile.id).eq("status", "active").order("start_date", { ascending: false }) : Promise.resolve({ data: [] }),
    personalOn ? supabase.from("personal_projects").select(PERSONAL_PROJECT_COLS).eq("user_id", profile.id).eq("status", "active").order("created_at", { ascending: false }) : Promise.resolve({ data: [] }),
  ]);
  return buildScanOptions({
    trips: (trips.data || []) as never,
    projects: (projects.data || []) as never,
    canTrips: perms.has("trips"),
    canPersonal: personalOn,
    canDocuments: perms.has("documents"),
  });
}

async function handleUpload(supabase: Db, chatId: number, profile: Profile, file: TgFile, caption: string | null) {
  const options = await loadOptions(supabase, profile);
  if (!options.length) return void (await sendMessage(chatId, "There is nowhere to save this yet. Create a trip in the web app first, or ask your admin for access."));

  const prefs = await loadPrefs(supabase, profile.id);
  const isPdf = file.mime === "application/pdf" || /\.pdf$/i.test(file.file_name || "");
  const decision = decideUpload({
    options, caption, isPdf, today: todayISO(),
    defaultKey: profile.telegram_default_trip_id ? `trip:${profile.telegram_default_trip_id}` : null,
    last: prefs.last_choice,
  });

  const held = { telegram_id: profile.telegram_id, file_id: file.file_id, file_name: file.file_name ?? null, mime: file.mime ?? null, saved_ref: null, saved_path: null };

  // A passport, ID card, driver's license or visa photo goes to Documents without being asked (unless the caption named a place)
  const docOption = options.find((o) => o.kind === "document");
  if (docOption && !isPdf && !captionTarget(caption, options)) {
    const idDoc = await detectIdentityDocument(file);
    if (idDoc) {
      await holdPending(supabase, held);
      return saveHeld(supabase, chatId, profile, docOption.key, { ...held }, "Looks like an identity document", options, idDoc);
    }
  }
  if (decision.pick && decision.confident) {
    await holdPending(supabase, held);
    return saveHeld(supabase, chatId, profile, decision.pick.key, { ...held }, decision.reason, options);
  }
  if (!(await holdPending(supabase, held))) return void (await sendMessage(chatId, "Could not hold this while you choose. Please send it again."));
  return askWhere(supabase, chatId, profile, held, "Where does this go?", decision.reason, decision.choices);
}

async function askWhere(supabase: Db, chatId: number, profile: Profile, pending: Pending, title: string, reason?: string | null, choices?: ScanOption[]) {
  const options = choices ?? (await loadOptions(supabase, profile));
  if (!options.length) return void (await sendMessage(chatId, "There is nowhere to save this. Create a trip in the web app first."));
  const isPdf = pending.mime === "application/pdf";
  const shown = isPdf ? [...options].sort((a) => (a.kind === "document" ? -1 : 0)) : options;
  await sendMessage(chatId, `<b>${title}</b>${reason ? `\n${escapeHtml(reason)}` : ""}`, {
    reply_markup: { inline_keyboard: shown.slice(0, 8).map((o, i) => [{ text: `${i === 0 ? "✓ " : ""}${o.label} · ${o.sub.split(" · ")[0]}`.slice(0, 60), callback_data: destCallback(o.key) }]) },
  });
}

/** Saves the held file to the chosen place, remembers the choice, and offers Change. */
async function saveHeld(supabase: Db, chatId: number, profile: Profile, key: string, pending: Pending, reason: string | null, known?: ScanOption[], docFields?: DocumentFields | null) {
  const options = known ?? (await loadOptions(supabase, profile));
  const opt = options.find((o) => o.key === key);
  if (!opt) return void (await sendMessage(chatId, "I cannot save to that place. Pick another one."));

  const file: TgFile = { file_id: pending.file_id, file_name: pending.file_name, mime: pending.mime };
  await sendMessage(chatId, opt.kind === "document" ? "Saving…" : "Reading receipt…");
  try {
    let saved: Saved;
    if (opt.kind === "trip") saved = await saveBusiness(supabase, profile.id, opt.id!, file);
    else if (opt.kind === "project" || opt.kind === "ptrip") saved = await savePersonalExpense(supabase, profile.id, opt.id!, file);
    else if (opt.kind === "grocery") saved = await saveGrocery(supabase, profile.id, file);
    else saved = await saveDocument(supabase, profile.id, file, docFields);

    await holdPending(supabase, { telegram_id: profile.telegram_id, file_id: pending.file_id, file_name: pending.file_name, mime: pending.mime, saved_ref: formatSavedRef(saved.ref), saved_path: saved.path });
    await savePrefs(supabase, profile.id, { last_choice: opt.key });
    const text = [`Saved to <b>${escapeHtml(saved.where)}</b>`, ...(reason ? [escapeHtml(reason)] : []), "", ...saved.lines, "", "Open the web app to correct anything."].join("\n");
    await sendMessage(chatId, text, {
      reply_markup: { inline_keyboard: [[{ text: "Change", callback_data: "chg" }]] },
    });
  } catch (err) {
    console.error("[telegram] save", err);
    await sendMessage(chatId, "Could not save that. Please try again or upload it in the web app.").catch(() => {});
  }
}

/* ---------------- held file (one per person) ---------------- */

type Pending = { telegram_id?: number; file_id: string; file_name: string | null; mime: string | null; saved_ref?: string | null; saved_path?: string | null };

async function getPending(supabase: Db, telegramId: number): Promise<Pending | null> {
  let res = await supabase.from("telegram_pending").select(TELEGRAM_PENDING_COLS_V2).eq("telegram_id", telegramId).maybeSingle();
  if (isMissingColumn(res.error)) res = await supabase.from("telegram_pending").select(TELEGRAM_PENDING_COLS).eq("telegram_id", telegramId).maybeSingle();
  return (res.data as unknown as Pending | null) ?? null;
}

async function holdPending(supabase: Db, row: Pending & { telegram_id: number }): Promise<boolean> {
  const base = { telegram_id: row.telegram_id, file_id: row.file_id, file_name: row.file_name, mime: row.mime, created_at: new Date().toISOString() };
  let { error } = await supabase.from("telegram_pending").upsert({ ...base, saved_ref: row.saved_ref ?? null, saved_path: row.saved_path ?? null });
  // Migration for Change not run yet: hold the file without it
  if (isMissingColumn(error)) ({ error } = await supabase.from("telegram_pending").upsert(base));
  if (error) console.error("[telegram] hold", error.message);
  return !error;
}

/* ---------------- account and lists ---------------- */

async function linkAccount(supabase: Db, chatId: number, telegramId: number, code: string) {
  const { data: profile } = await supabase.from("profiles").select("id, full_name, telegram_link_expires").eq("telegram_link_code", code.toUpperCase()).maybeSingle();
  if (!profile) return void (await sendMessage(chatId, "That code is invalid. Generate a new one in Settings."));
  if (profile.telegram_link_expires && new Date(profile.telegram_link_expires) < new Date()) return void (await sendMessage(chatId, "That code expired. Generate a new one in Settings."));

  const { error } = await supabase.from("profiles").update({ telegram_id: telegramId, telegram_link_code: null, telegram_link_expires: null }).eq("id", profile.id);
  if (error) {
    console.error("[telegram] link", error.message);
    return void (await sendMessage(chatId, "Could not link your account right now. Please try again in a moment."));
  }
  await sendMessage(chatId, `Linked${profile.full_name ? ` as ${escapeHtml(profile.full_name)}` : ""}.\n\n${HELP}`);
}

const ASK_EXAMPLES = "Try /price corona extra, /budget, /bills or /list.";

async function addFromAsk(db: Db, uid: string, item: string | null, shared: boolean): Promise<Reply> {
  return item ? addToList(db, uid, item, shared) : { text: "I could not read that item any more. Send /add again." };
}

async function sendReply(chatId: number, r: Reply) {
  const markup = r.buttons?.length ? { reply_markup: { inline_keyboard: r.buttons.map((row) => row.map((b) => (b.url ? { text: b.text, url: b.url } : { text: b.text, callback_data: b.data ?? "" }))) } } : undefined;
  await sendMessage(chatId, r.text, markup);
}

/** A question for the bot: a command or a sentence. Returns false when the message is not a question, so the usual reply is used. Nothing asked is stored or logged. */
async function handleQuestion(db: Db, chatId: number, profile: Profile, text: string, priv: boolean, isCommand: boolean): Promise<boolean> {
  let ask: Ask | null = parseAsk(text);
  if (!ask && isCommand) return false;
  if (!priv && (ask || !isCommand)) { if (ask) await sendMessage(chatId, "I only answer questions in a private chat with me."); return !!ask; }
  const today = todayISO();
  if (!ask) {
    // a sentence the rules could not read: only for people who can ask, and only when the AI is set up
    if (!askAiConfigured() || (await isLocked(db, profile.id, "telegram_ask", today).catch(() => true))) return false;
    const may = await checkQuestion(db, profile.id, today);
    if (!may.allowed) { await sendMessage(chatId, `You used your ${may.limit ?? 30} questions for today. They reset at midnight.`); return true; }
    ask = await askWithAi(text);
    // a sentence nobody could read is free; one that was understood counts
    if (!ask) { await sendMessage(chatId, `I did not get that. ${ASK_EXAMPLES}`); return true; }
    const counted = await claimQuestion(db, profile.id, today);
    if (!counted.allowed) { await sendMessage(chatId, `You used your ${counted.limit ?? 30} questions for today. They reset at midnight.`); return true; }
  } else {
    const a = await claimQuestion(db, profile.id, today);
    if (!a.allowed) {
      await sendMessage(chatId, a.reason === "pro" ? PRO_TEXT("Asking about prices and your budget is") : `You used your ${a.limit ?? 30} questions for today. They reset at midnight.`);
      return true;
    }
  }
  try {
    const reply = ask.kind === "price" ? await priceReply(db, profile.id, ask.q)
      : ask.kind === "budget" ? await budgetReply(db, profile.id, today)
      : ask.kind === "bills" ? await billsReply(db, profile.id, today)
      : ask.kind === "list" ? await listReply(db, profile.id)
      : ask.kind === "add" ? await addReply(db, profile.id, ask.item)
      : { text: ASK_EXAMPLES };
    await sendReply(chatId, reply);
  } catch (e) {
    console.error("[telegram] ask failed", e instanceof Error ? e.message : e); // never the question itself
    await sendMessage(chatId, "I could not answer that right now. Try again in a moment.");
  }
  return true;
}

/** /idea: free for everyone. The text goes to the admins as a support request, with the person's name. Only this text is shared. */
async function handleIdea(db: Db, chatId: number, profile: Profile, raw: string) {
  const text = raw.trim().slice(0, IDEA_MAX);
  if (!text) return void (await sendMessage(chatId, "Write your idea after the command, for example:\n/idea a dark mode for the receipts page"));
  const email = profile.email || `telegram-${profile.telegram_id}@users.invalid`;
  const since = new Date(); since.setUTCHours(since.getUTCHours() - 24);
  const sent = await db.from("support_requests").select("id", { count: "exact", head: true }).eq("email", email).eq("subject", "Idea (Telegram)").gte("created_at", since.toISOString());
  if ((sent.count ?? 0) >= IDEAS_PER_DAY) return void (await sendMessage(chatId, `You sent ${IDEAS_PER_DAY} ideas today. Try again tomorrow.`));
  const name = (profile.full_name || email.split("@")[0]).slice(0, 80);
  const { data: created, error } = await db.from("support_requests").insert({ name, email, subject: "Idea (Telegram)", message: text }).select("id").single();
  if (error) { console.error("[telegram] idea", error.message); return void (await sendMessage(chatId, "Could not save your idea. Please try again in a moment.")); }
  await sendMessage(chatId, "Saved, thanks. The Lifolio team reads every idea.\n\nOnly this text is shared with them, with your name.");
  try {
    if (created?.id) await notifySupportRequest(db, name, "Idea (Telegram)", String(created.id), null);
    const { data: admins } = await db.from("profiles").select("id").eq("role", "admin");
    await Promise.allSettled((admins ?? []).map((a) => sendPush(a.id as string, "support", "support", { by: name.split(/\s+/)[0], subject: "Idea (Telegram)" })));
  } catch (e) { console.error("[telegram] idea alert", e instanceof Error ? e.message : e); }
}

async function getProfile(supabase: Db, telegramId: number): Promise<Profile | null> {
  const { data } = await supabase.from("profiles").select("id, email, full_name, telegram_id, telegram_default_trip_id, role").eq("telegram_id", telegramId).maybeSingle();
  return (data as Profile | null) ?? null;
}

async function listTrips(supabase: Db, chatId: number, profile: Profile) {
  const { data: trips } = await supabase.from("trips").select("id, name").eq("user_id", profile.id).eq("status", "active").order("start_date", { ascending: false }).limit(8);
  if (!trips?.length) return void (await sendMessage(chatId, "You have no active trips. Create one in the web app first."));
  await sendMessage(chatId, "Choose a default trip for new receipts:", {
    reply_markup: { inline_keyboard: trips.map((t) => [{ text: `${t.id === profile.telegram_default_trip_id ? "✓ " : ""}${t.name}`, callback_data: `trip:${t.id}` }]) },
  });
}

async function listRecent(supabase: Db, chatId: number, userId: string) {
  const { data } = await supabase.from("expenses").select("merchant, amount, currency, expense_date, category").eq("user_id", userId).order("created_at", { ascending: false }).limit(5);
  if (!data?.length) return void (await sendMessage(chatId, "No expenses yet."));
  await sendMessage(chatId, data.map((e) => `• ${e.expense_date} — ${escapeHtml(e.merchant || "Receipt")} — ${e.amount} ${e.currency || ""} (${escapeHtml(e.category || "Other")})`).join("\n"));
}

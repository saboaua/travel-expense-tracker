import { randomInt } from "node:crypto";
import { sha256Hex } from "./crypto";

export const BACKUP_COUNT = 8;
const CHARS = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"; // no 0/O/1/I

/** Eight single-use codes like "K7QD-M2XF". Shown once; only their hashes are kept. */
export function newBackupCodes(n = BACKUP_COUNT): string[] {
  return Array.from({ length: n }, () => {
    const c = Array.from({ length: 8 }, () => CHARS[randomInt(CHARS.length)]).join("");
    return `${c.slice(0, 4)}-${c.slice(4)}`;
  });
}
/** Typing is forgiving: case, spaces and the dash do not matter. */
export const normalizeBackup = (text: string): string => text.toUpperCase().replace(/[^A-Z0-9]/g, "");
export const looksLikeBackup = (text: string): boolean => /^[A-Z0-9]{8}$/.test(normalizeBackup(text));
export const hashBackup = (text: string): string => sha256Hex(`backup:${normalizeBackup(text)}`);

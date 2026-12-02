import { AFTER_CHOICES, hashPin, isAfter, isPin, lockoutSeconds, makeLock, pinMatches, shouldLock } from "../src/lib/app-lock";

let failed = 0;
const eq = (got: unknown, want: unknown, msg: string) => {
  const ok = JSON.stringify(got) === JSON.stringify(want);
  console.log(ok ? "PASS" : "FAIL", msg, ok ? "" : `got ${JSON.stringify(got)} want ${JSON.stringify(want)}`);
  if (!ok) failed++;
};

eq([isPin("1234", 4), isPin("123", 4), isPin("12345", 4), isPin("12a4", 4), isPin("123456", 6), isPin(1234, 4)], [true, false, false, false, true, false], "pin shape");
eq([shouldLock(null, 1), shouldLock(59_000, 1), shouldLock(60_000, 1), shouldLock(4 * 60_000, 5), shouldLock(5 * 60_000, 5)], [false, false, true, false, true], "lock after being away");
eq([shouldLock(0, 0), shouldLock(1, 0), shouldLock(null, 0)], [true, true, false], "right away locks whenever the app was left");
eq([0, 4, 5, 6, 7, 8, 9, 20].map(lockoutSeconds), [0, 0, 30, 60, 120, 240, 480, 480], "waits after wrong tries");
eq([isAfter(0), isAfter(5), isAfter(3), isAfter("5")], [true, true, false, false], "after choices");
eq(AFTER_CHOICES.map((a) => a.id), [0, 1, 5, 15], "four choices");

(async () => {
  const s = await makeLock("1234", 4, 1);
  eq(s.hash.includes("1234") || JSON.stringify(s).includes("1234"), false, "the digits are not stored");
  eq([await pinMatches(s, "1234"), await pinMatches(s, "4321"), await pinMatches(s, "123"), await pinMatches(s, "12345")], [true, false, false, false], "right and wrong pins");
  eq((await hashPin("1234", "a")) === (await hashPin("1234", "b")), false, "the salt changes the hash");
  const s2 = await makeLock("1234", 4, 1);
  eq(s.salt === s2.salt, false, "each lock gets its own salt");
  const six = await makeLock("123456", 6, 5);
  eq([await pinMatches(six, "123456"), await pinMatches(six, "1234")], [true, false], "six digits");
  if (failed) { console.log(`${failed} failed`); process.exit(1); }
})();

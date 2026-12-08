import { NextResponse } from "next/server";

const H = { "Cache-Control": "no-store", "X-Robots-Tag": "noindex, nofollow", "Referrer-Policy": "no-referrer" };
export const linkHeaders = H;

/** Every employee-side answer is private, never cached and never indexed. */
export const linkJson = (body: unknown, init: { status?: number } = {}) => NextResponse.json(body, { status: init.status ?? 200, headers: H });

/** Same answer for a bad, replaced or removed link: nothing about companies or people. */
export const gone = () => linkJson({ error: "This link is not available.", code: "gone" }, { status: 404 });
export const tooMany = () => linkJson({ error: "Too many tries. Please wait a few minutes.", code: "rate_limited" }, { status: 429 });
export const needSession = () => linkJson({ error: "Enter your code to continue.", code: "no_session" }, { status: 401 });
export const wrongCode = (left?: number) => linkJson({ error: "That code is not right.", code: "wrong_code", ...(left === undefined ? {} : { attemptsLeft: left }) }, { status: 400 });
export const lockedOut = () => linkJson({ error: "This page is locked. Ask HR or the owner to reset your code.", code: "locked", attemptsLeft: 0 }, { status: 423 });
export const badInput = (message = "That did not work. Check what you entered.") => linkJson({ error: message, code: "bad_input" }, { status: 400 });
export const serverError = () => linkJson({ error: "That did not work. Try again.", code: "error" }, { status: 500 });

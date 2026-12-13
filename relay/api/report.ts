export const TEXT_MAX_CHARS = 4000;
const FIELD_MAX_CHARS = 64;
const ISSUE_TAG = /<(\s*\/?\s*issue\b[^<>]*)>/gi;
const HIDDEN_FORMAT = /\p{Cf}/gu;
const CONTROL_RUN = /\p{Cc}+/gu;
const SEMVER = /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/;
const RESEND_EMAILS_URL = "https://api.resend.com/emails";
const SUBJECT = "桃吧 問題回報";
const BAD_REQUEST = 400;
const METHOD_NOT_ALLOWED = 405;
const NOT_CONFIGURED = 500;
const BAD_GATEWAY = 502;

export type Report = { text: string; version: string; screen: string };
export type Email = { from: string; to: string; subject: string; text: string };

function charCount(s: string): number {
  return [...s].length;
}

function isShortText(value: unknown): value is string {
  return (
    typeof value === "string" &&
    value.trim() !== "" &&
    charCount(value) <= FIELD_MAX_CHARS
  );
}

export function parseReport(body: unknown): Report | null {
  if (typeof body !== "object" || body === null) return null;
  if (!("text" in body) || !("version" in body) || !("screen" in body)) {
    return null;
  }
  const { text, version, screen } = body;
  if (typeof text !== "string" || text.trim() === "") return null;
  if (charCount(text) > TEXT_MAX_CHARS) return null;
  if (!isShortText(version) || !SEMVER.test(version)) return null;
  if (!isShortText(screen)) return null;
  return { text, version, screen };
}

function withoutIssueTags(text: string): string {
  return text.replace(HIDDEN_FORMAT, "").replace(ISSUE_TAG, "＜$1＞");
}

function plainLine(text: string): string {
  return text
    .replace(HIDDEN_FORMAT, "")
    .replace(CONTROL_RUN, " ")
    .replace(/</g, "＜")
    .replace(/>/g, "＞");
}

export function reportEmail({
  report,
  domain,
  to,
}: {
  report: Report;
  domain: string;
  to: string;
}): Email {
  const { text, version, screen } = report;
  return {
    from: `桃吧回報 <report@${domain}>`,
    to,
    subject: SUBJECT,
    text: `<issue>\n${withoutIssueTags(text)}\n</issue>\n\n桃吧 ${version} · 從「${plainLine(screen)}」回報`,
  };
}

async function readReport(request: Request): Promise<Report | null> {
  try {
    return parseReport(await request.json());
  } catch {
    return null;
  }
}

function status(code: number): Response {
  return new Response(null, { status: code });
}

async function send(email: Email, key: string): Promise<Response> {
  const sent = await fetch(RESEND_EMAILS_URL, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${key}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(email),
  });
  return sent.ok ? new Response(null) : status(BAD_GATEWAY);
}

async function handle(request: Request): Promise<Response> {
  if (request.method !== "POST") return status(METHOD_NOT_ALLOWED);
  const report = await readReport(request);
  if (!report) return status(BAD_REQUEST);
  const {
    RESEND_API_KEY: key,
    REPORT_DOMAIN: domain,
    REPORT_TO: to,
  } = process.env;
  if (!key || !domain || !to) return status(NOT_CONFIGURED);
  try {
    return await send(reportEmail({ report, domain, to }), key);
  } catch {
    return status(BAD_GATEWAY);
  }
}

export default { fetch: handle };

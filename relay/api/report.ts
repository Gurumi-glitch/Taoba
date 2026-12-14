export const TEXT_MAX_CHARS = 4000;
const FIELD_MAX_CHARS = 64;
const ISSUE_TAG = /<(\s*\/?\s*issue\b[^<>]*)>/gi;
const HIDDEN_FORMAT = /\p{Cf}/gu;
const CONTROL_RUN = /\p{Cc}+/gu;
const SEMVER = /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/;
const RESEND_EMAILS_URL = "https://api.resend.com/emails";
const KIND_NAMES = { problem: "問題回報", suggestion: "功能建議" } as const;
const BAD_REQUEST = 400;
const METHOD_NOT_ALLOWED = 405;
const NOT_CONFIGURED = 500;
const BAD_GATEWAY = 502;

export type Kind = keyof typeof KIND_NAMES;
export type Report = {
  text: string;
  version: string;
  screen: string;
  kind: Kind;
  model: string | null;
};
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

function isKind(value: unknown): value is Kind {
  return typeof value === "string" && Object.hasOwn(KIND_NAMES, value);
}

function kindOf(body: object): Kind | null {
  if (!("kind" in body)) return "problem";
  return isKind(body.kind) ? body.kind : null;
}

function isModel(value: unknown): value is string {
  return (
    typeof value === "string" && (value.trim() === "" || isShortText(value))
  );
}

function plainLine(text: string): string {
  return text
    .replace(HIDDEN_FORMAT, "")
    .replace(CONTROL_RUN, " ")
    .replace(/</g, "＜")
    .replace(/>/g, "＞");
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
  const kind = kindOf(body);
  const model = "model" in body ? body.model : "";
  if (kind === null || !isModel(model)) return null;
  const typed = plainLine(model).trim() === "" ? null : model;
  return { text, version, screen, kind, model: typed };
}

function withoutIssueTags(text: string): string {
  return text.replace(HIDDEN_FORMAT, "").replace(ISSUE_TAG, "＜$1＞");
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
  const { text, version, screen, kind, model } = report;
  const phone = model === null ? "" : ` · 手機型號「${plainLine(model)}」`;
  return {
    from: `桃吧回報 <report@${domain}>`,
    to,
    subject: `桃吧 ${KIND_NAMES[kind]}`,
    text: `<issue>\n${withoutIssueTags(text)}\n</issue>\n\n桃吧 ${version} · ${KIND_NAMES[kind]}${phone} · 從「${plainLine(screen)}」回報`,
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

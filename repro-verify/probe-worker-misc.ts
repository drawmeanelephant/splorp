import { handleCommentsRequest, serveRawAsset, normalizeTarget, validateCommentBody, maskIp } from "../src/worker.ts";
const db = { prepare(q: string) { return { bind(...v: unknown[]) { return {
  async all<T>() { return { results: [] as T[] }; },
  async first<T>() { return { id: 1, maskedIp: "1.2.3.x", body: String(v[3]), createdAt: "t" } as T; },
}; } }; } };
const assets = { async fetch() { return new Response(JSON.stringify(["a.png", "dir/.index"]), { status: 200 }); } };
const req = (opts: { method?: string; url?: string; headers?: Record<string, string>; body?: string }) => new Request(opts.url ?? "https://x/api/comments", opts);
const cases: Array<[string, Request]> = [
  ["POST target number", req({ method: "POST", body: JSON.stringify({ target: 42, body: "hi" }) })],
  ["POST target array", req({ method: "POST", body: JSON.stringify({ target: ["a.png"], body: "hi" }) })],
  ["POST body object", req({ method: "POST", body: JSON.stringify({ target: "a.png", body: { toString: "x" } }) })],
  ["POST body null", req({ method: "POST", body: JSON.stringify({ target: "a.png", body: null }) })],
  ["POST duplicate keys", req({ method: "POST", body: '{"target":"a.png","body":"first","body":"second"}' })],
  ["POST JSON array", req({ method: "POST", body: '["a.png","hi"]' })],
  ["POST JSON string", req({ method: "POST", body: '"hello"' })],
  ["POST empty body", req({ method: "POST", body: '' })],
  ["POST whitespace body", req({ method: "POST", body: '   ' })],
  ["POST invalid utf8 json", req({ method: "POST", body: new TextDecoder().decode(new Uint8Array([0x7b,0x22,0x74,0x61,0x72,0x67,0x65,0x74,0x22,0x3a,0x22,0x61,0x2e,0x70,0x6e,0x67,0x22,0x2c,0x22,0x62,0x6f,0x64,0x79,0x22,0x3a,0x22,0xff,0x22,0x7d])) })],
  ["PUT", req({ method: "PUT", body: JSON.stringify({ target: "a.png", body: "hi" }) })],
  ["DELETE", req({ method: "DELETE" })],
  ["GET missing target", req({ url: "https://x/api/comments" })],
  ["GET duplicate target params", req({ url: "https://x/api/comments?target=a.png&target=dir/.index" })],
  ["POST huge content-length", req({ method: "POST", headers: { "content-length": "999999999999999999999999" }, body: JSON.stringify({ target: "a.png", body: "hi" }) })],
  ["POST negative content-length", req({ method: "POST", headers: { "content-length": "-1" }, body: JSON.stringify({ target: "a.png", body: "hi" }) })],
  ["POST nonnumeric content-length", req({ method: "POST", headers: { "content-length": "abc" }, body: JSON.stringify({ target: "a.png", body: "hi" }) })],
];
for (const [label, request] of cases) {
  try {
    const res = await handleCommentsRequest(request, { COMMENTS_DB: db as any, ASSETS: assets });
    console.log(label, "=>", res.status, JSON.stringify(await res.json()).slice(0, 130));
  } catch (e) { console.log(label, "THREW", (e as Error).message); }
}
for (const ip of ["", " ", "1.2.3.4", "1.2.3", "::1", "2001:db8::1", "[2001:db8::1]:443", "not-an-ip", "999.999.999.999"]) console.log("mask", JSON.stringify(ip), "=>", maskIp(ip));
for (const b of ["\n\n\n", "a\tb\nc", "a\u0000b", "x".repeat(400), "x".repeat(401), "  a  ", "\u00a0", "e\u0301", "é"]) console.log("body", JSON.stringify(b.slice(0, 20)), "len", b.length, "=>", JSON.stringify(validateCommentBody(b)));
for (const t of [".", "..", "...", "a/./b", "a//b", "/", "//", " /a.png ", "a%2Fb", "a?b", "a#b", "a b", ".index", "a/", "a/..hidden"]) console.log("target", JSON.stringify(t), "=>", JSON.stringify(normalizeTarget(t)));

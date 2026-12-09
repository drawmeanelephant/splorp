import assert from "node:assert/strict";
import { mkdtemp, mkdir, open, readFile, rm, stat, symlink, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { describe, it } from "node:test";
import sharp from "sharp";
import { buildSite } from "./build.ts";
import { parseRangeHeader } from "./range.ts";
import {
  handleCommentsRequest,
  maskIp,
  normalizeTarget,
  serveRawAsset,
  validateCommentBody,
  type AssetsLike,
  type CommentsDbLike,
} from "./worker.ts";

async function makePng(destPath: string, width: number, height: number, r: number, g: number, b: number): Promise<void> {
  await mkdir(path.dirname(destPath), { recursive: true });
  await sharp({
    create: { width, height, channels: 3, background: { r, g, b } },
  })
    .png()
    .toFile(destPath);
}

function fakeAssetsWithManifest(targets: string[] | null): AssetsLike {
  return {
    async fetch() {
      if (targets === null) {
        return new Response("not found", { status: 404 });
      }
      return new Response(JSON.stringify(targets), {
        status: 200,
        headers: { "content-type": "application/json" },
      });
    },
  };
}

describe("buildSite", () => {
  it("builds directories, thumbnails, dotfile metadata, escaping, manifest, and symlink containment", async () => {
    const tmp = await mkdtemp(path.join(os.tmpdir(), "blorp-test-"));
    const outsideFile = path.join(tmp, "secret.txt");
    const projectDir = path.join(tmp, "site");
    const contentDir = path.join(projectDir, "content");

    try {
      await mkdir(path.join(contentDir, "album"), { recursive: true });
      await writeFile(outsideFile, "TOP_SECRET_VALUE", "utf8");
      await symlink(outsideFile, path.join(contentDir, "escaped.txt"));

      await writeFile(
        path.join(contentDir, ".index.txt"),
        "Root <script>alert(1)</script>\nWelcome line with & < >",
        "utf8",
      );
      await writeFile(path.join(contentDir, "readme.txt"), "Hello <b>raw html</b> & friends\n", "utf8");
      await writeFile(path.join(contentDir, "hello.ts"), "export const x = 1 < 2;\n", "utf8");
      await writeFile(path.join(contentDir, "archive.tar.gz"), "fake-archive-bytes", "utf8");
      await writeFile(path.join(contentDir, "clip.mp3"), "fake-mp3", "utf8");

      await makePng(path.join(contentDir, "album", ".dir.png"), 400, 300, 80, 10, 120);
      await makePng(path.join(contentDir, "album", "01.png"), 640, 480, 0, 223, 32);
      await makePng(path.join(contentDir, "album", "02.png"), 300, 200, 48, 0, 64);
      await writeFile(
        path.join(contentDir, "album", ".01.png.txt"),
        "First <Photo>\nLine two\nLine three",
        "utf8",
      );
      await writeFile(path.join(contentDir, "album", ".nodircomments"), "", "utf8");

      const firstRun = await buildSite(projectDir, { quiet: true });
      assert.equal(firstRun.directories, 2);
      assert.equal(firstRun.images, 2);
      assert.equal(firstRun.thumbnailsGenerated, 3);
      assert.equal(firstRun.thumbnailsCached, 0);

      const secondRun = await buildSite(projectDir, { quiet: true });
      assert.equal(secondRun.thumbnailsGenerated, 0);
      assert.equal(secondRun.thumbnailsCached, 3);

      const rootHtml = await readFile(path.join(projectDir, "dist", "index.html"), "utf8");
      assert.ok(rootHtml.includes("Root &lt;script&gt;alert(1)&lt;/script&gt;"));
      assert.ok(!rootHtml.includes("<script>alert(1)</script>"));
      assert.ok(rootHtml.includes("/album/"));
      assert.ok(rootHtml.includes("/_thumbs/album/_dir.webp"));
      assert.ok(rootHtml.includes('data-comments-target=".index"'));
      assert.ok(rootHtml.includes("archive.tar.gz"));
      assert.ok(rootHtml.includes("<audio controls"));
      assert.ok(!rootHtml.includes("escaped.txt"));

      const targets = JSON.parse(await readFile(path.join(projectDir, "dist", "_assets", "targets.json"), "utf8"));
      assert.deepEqual(targets, [".index", "album/01.png", "album/02.png", "hello.ts", "readme.txt"]);

      const textHtml = await readFile(path.join(projectDir, "dist", "_view", "readme.txt.html"), "utf8");
      assert.ok(textHtml.includes("Hello &lt;b&gt;raw html&lt;/b&gt; &amp; friends"));
      assert.ok(!textHtml.includes("<b>raw html</b>"));

      const albumHtml = await readFile(path.join(projectDir, "dist", "album", "index.html"), "utf8");
      assert.ok(!albumHtml.includes("data-comments-target"));
      assert.ok(albumHtml.includes("First &lt;Photo&gt;"));

      const img1Html = await readFile(path.join(projectDir, "dist", "_view", "album", "01.png.html"), "utf8");
      assert.ok(img1Html.includes("First &lt;Photo&gt;"));
      assert.ok(img1Html.includes("Line two<br>Line three"));
      assert.ok(img1Html.includes("(1/2)"));
      assert.ok(img1Html.includes("/_view/album/02.png.html"));

      const thumbStat = await stat(path.join(projectDir, "dist", "_thumbs", "album", "01.png.webp"));
      assert.ok(thumbStat.size > 0);

      await assert.rejects(stat(path.join(projectDir, "dist", "_raw", ".index.txt")));
      await assert.rejects(stat(path.join(projectDir, "dist", "_raw", "escaped.txt")));
    } finally {
      await rm(tmp, { recursive: true, force: true });
    }
  });

  it("fails the build with a clear error when a file exceeds the 25 MiB asset limit", async () => {
    const tmp = await mkdtemp(path.join(os.tmpdir(), "blorp-big-"));
    const projectDir = path.join(tmp, "site");
    const contentDir = path.join(projectDir, "content");

    try {
      await mkdir(contentDir, { recursive: true });
      const bigPath = path.join(contentDir, "huge-video.mp4");
      const fh = await open(bigPath, "w");
      await fh.truncate(26 * 1024 * 1024);
      await fh.close();

      await assert.rejects(buildSite(projectDir, { quiet: true }), /25 MiB/);
    } finally {
      await rm(tmp, { recursive: true, force: true });
    }
  });
});

describe("parseRangeHeader", () => {
  it("parses standard ranges", () => {
    assert.deepEqual(parseRangeHeader("bytes=0-99", 1000), { kind: "range", start: 0, end: 99 });
    assert.deepEqual(parseRangeHeader("bytes=500-", 1000), { kind: "range", start: 500, end: 999 });
    assert.deepEqual(parseRangeHeader("bytes=-100", 1000), { kind: "range", start: 900, end: 999 });
  });

  it("clamps overlong ranges", () => {
    assert.deepEqual(parseRangeHeader("bytes=-2000", 1000), { kind: "range", start: 0, end: 999 });
    assert.deepEqual(parseRangeHeader("bytes=950-2000", 1000), { kind: "range", start: 950, end: 999 });
    assert.deepEqual(parseRangeHeader("bytes=0-999", 1000), { kind: "range", start: 0, end: 999 });
  });

  it("rejects unsatisfiable ranges", () => {
    assert.deepEqual(parseRangeHeader("bytes=1000-", 1000), { kind: "unsatisfiable" });
    assert.deepEqual(parseRangeHeader("bytes=500-400", 1000), { kind: "unsatisfiable" });
    assert.deepEqual(parseRangeHeader("bytes=-100", 0), { kind: "unsatisfiable" });
  });

  it("rejects invalid headers", () => {
    assert.deepEqual(parseRangeHeader("bytes=-0", 1000), { kind: "invalid" });
    assert.deepEqual(parseRangeHeader("bytes=-", 1000), { kind: "invalid" });
    assert.deepEqual(parseRangeHeader("bytes=0-1,5-6", 1000), { kind: "invalid" });
    assert.deepEqual(parseRangeHeader("garbage", 1000), { kind: "invalid" });
    assert.deepEqual(parseRangeHeader("bytes=abc-def", 1000), { kind: "invalid" });
  });
});

describe("serveRawAsset", () => {
  function rawAssets(body: string, status = 200): AssetsLike {
    return {
      async fetch() {
        return new Response(body, { status, headers: { "content-type": "video/mp4" } });
      },
    };
  }

  const req = (range?: string) =>
    new Request("https://example.com/_raw/clip.mp4", {
      headers: range ? { range } : {},
    });

  it("passes through full responses with accept-ranges when no range requested", async () => {
    const res = await serveRawAsset(req(), rawAssets("0123456789"));
    assert.equal(res.status, 200);
    assert.equal(res.headers.get("accept-ranges"), "bytes");
    assert.equal(await res.text(), "0123456789");
  });

  it("serves 206 partial content for valid ranges", async () => {
    const res = await serveRawAsset(req("bytes=2-5"), rawAssets("0123456789"));
    assert.equal(res.status, 206);
    assert.equal(res.headers.get("content-range"), "bytes 2-5/10");
    assert.equal(res.headers.get("content-length"), "4");
    assert.equal(await res.text(), "2345");
  });

  it("serves suffix ranges", async () => {
    const res = await serveRawAsset(req("bytes=-3"), rawAssets("0123456789"));
    assert.equal(res.status, 206);
    assert.equal(res.headers.get("content-range"), "bytes 7-9/10");
    assert.equal(await res.text(), "789");
  });

  it("returns 416 for unsatisfiable ranges", async () => {
    const res = await serveRawAsset(req("bytes=100-"), rawAssets("0123456789"));
    assert.equal(res.status, 416);
    assert.equal(res.headers.get("content-range"), "bytes */10");
  });

  it("ignores invalid range headers and serves the full body", async () => {
    const res = await serveRawAsset(req("bytes=0-1,4-5"), rawAssets("0123456789"));
    assert.equal(res.status, 200);
    assert.equal(await res.text(), "0123456789");
  });

  it("passes through non-200 asset responses untouched", async () => {
    const res = await serveRawAsset(req("bytes=0-1"), rawAssets("nope", 404));
    assert.equal(res.status, 404);
  });
});

describe("worker comments API", () => {
  function createMockDb(): CommentsDbLike {
    const rows: Array<{
      id: number;
      target: string;
      author_ip_hash: string;
      masked_ip: string;
      body: string;
      created_at: string;
    }> = [];
    let seq = 1;

    return {
      prepare(query: string) {
        return {
          bind(...values: unknown[]) {
            return {
              async all<T>() {
                if (query.includes("ORDER BY id ASC")) {
                  const target = String(values[0]);
                  const results = rows
                    .filter((r) => r.target === target)
                    .map((r) => ({ id: r.id, maskedIp: r.masked_ip, body: r.body, createdAt: r.created_at }));
                  return { results: results as T[] };
                }
                if (query.includes("ORDER BY id DESC")) {
                  const target = String(values[0]);
                  const limit = Number(values[1]);
                  const results = rows
                    .filter((r) => r.target === target)
                    .slice(-limit)
                    .reverse()
                    .map((r) => ({ ipHash: r.author_ip_hash, body: r.body }));
                  return { results: results as T[] };
                }
                throw new Error(`Unexpected query: ${query}`);
              },
              async first<T>() {
                if (query.startsWith("INSERT INTO comments")) {
                  const row = {
                    id: seq++,
                    target: String(values[0]),
                    author_ip_hash: String(values[1]),
                    masked_ip: String(values[2]),
                    body: String(values[3]),
                    created_at: "2026-12-09T00:00:00Z",
                  };
                  rows.push(row);
                  return {
                    id: row.id,
                    maskedIp: row.masked_ip,
                    body: row.body,
                    createdAt: row.created_at,
                  } as T;
                }
                throw new Error(`Unexpected query: ${query}`);
              },
            };
          },
        };
      },
    };
  }

  it("masks IPv4 and IPv6 addresses and validates targets/bodies", () => {
    assert.equal(maskIp("203.0.113.42"), "203.0.113.x");
    assert.equal(maskIp("2001:db8:85a3::8a2e:370:7334"), "2001:db8:85a3::x");
    assert.equal(normalizeTarget("../etc/passwd"), null);
    assert.equal(normalizeTarget("album/01.png"), "album/01.png");
    assert.equal(validateCommentBody("hello\nworld"), "hello world");
    assert.equal(validateCommentBody("   "), null);
    assert.equal(validateCommentBody("a".repeat(401)), null);
  });

  it("returns disabled cleanly when COMMENTS_DB is not bound", async () => {
    const res = await handleCommentsRequest(new Request("https://example.com/api/comments?target=.index"), {});
    assert.equal(res.status, 200);
    assert.deepEqual(await res.json(), { enabled: false, comments: [] });
  });

  it("posts, lists, deduplicates, and rate-limits comments", async () => {
    const db = createMockDb();
    const assets = fakeAssetsWithManifest(["album/01.png"]);
    const post = (body: string, ip = "198.51.100.7", target = "album/01.png") =>
      handleCommentsRequest(
        new Request("https://example.com/api/comments", {
          method: "POST",
          headers: { "content-type": "application/json", "cf-connecting-ip": ip },
          body: JSON.stringify({ target, body }),
        }),
        { COMMENTS_DB: db, ASSETS: assets },
      );

    const r1 = await post("Nice shot!");
    assert.equal(r1.status, 201);
    const d1 = (await r1.json()) as { comment: { maskedIp: string; body: string } };
    assert.equal(d1.comment.maskedIp, "198.51.100.x");
    assert.equal(d1.comment.body, "Nice shot!");

    assert.equal((await post("Nice shot!")).status, 409);
    assert.equal((await post("Second comment")).status, 201);
    assert.equal((await post("Third comment")).status, 201);
    assert.equal((await post("Fourth consecutive should block")).status, 429);

    assert.equal((await post("From another IP", "203.0.113.9")).status, 201);

    const listRes = await handleCommentsRequest(
      new Request("https://example.com/api/comments?target=album/01.png"),
      { COMMENTS_DB: db },
    );
    assert.equal(listRes.status, 200);
    const listData = (await listRes.json()) as { enabled: boolean; comments: Array<{ body: string }> };
    assert.equal(listData.enabled, true);
    assert.equal(listData.comments.length, 4);
  });

  it("rejects comments to targets not in the build manifest", async () => {
    const db = createMockDb();
    const assets = fakeAssetsWithManifest(["album/01.png"]);
    const res = await handleCommentsRequest(
      new Request("https://example.com/api/comments", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ target: "forged/nonexistent.png", body: "spam" }),
      }),
      { COMMENTS_DB: db, ASSETS: assets },
    );
    assert.equal(res.status, 400);
    const data = (await res.json()) as { error: string };
    assert.equal(data.error, "Unknown comment target.");
  });

  it("throws when the targets manifest is unavailable (worker catches it as a 500)", async () => {
    const db = createMockDb();
    const assets = fakeAssetsWithManifest(null);
    const request = new Request("https://example.com/api/comments", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ target: "album/01.png", body: "hi" }),
    });

    const env = { COMMENTS_DB: db, ASSETS: assets };
    let thrown: unknown = null;
    try {
      await handleCommentsRequest(request, env);
    } catch (err) {
      thrown = err;
    }
    assert.ok(thrown instanceof Error && String(thrown).includes("targets manifest unavailable"));
  });
});

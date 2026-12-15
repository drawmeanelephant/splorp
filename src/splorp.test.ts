import assert from "node:assert/strict";
import { mkdtemp, mkdir, open, readFile, readdir, rm, stat, symlink, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { Database, type SQLQueryBindings } from "bun:sqlite";
import { afterEach, describe, it } from "bun:test";
import sharp from "sharp";
import { buildSite } from "./build.ts";
import { DIR_ART_HEIGHT, DIR_ART_WIDTH, renderDirectoryArt } from "./dirart.ts";
import { identityUrl, renderBrandMark, renderIcon, renderSignal } from "./identity.ts";
import { parseRangeHeader } from "./range.ts";
import {
  handleCommentsRequest,
  ipKey,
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
  it("publishes original PDFs and fonts only in explicitly marked release folders", async () => {
    const root = await mkdtemp(path.join(os.tmpdir(), "splorp-release-"));
    const content = path.join(root, "content");
    const output = path.join(root, "dist");
    const bytes = Buffer.from([0, 255, 128, 65]);
    try {
      await mkdir(path.join(content, "drafts"), { recursive: true });
      for (const name of ["A & B.PDF", "Set.otf", "Set.ttf", "Set.woff2", ".private.pdf", "drafts/test.pdf"]) {
        await writeFile(path.join(content, name), bytes);
      }
      await buildSite(root, { quiet: true });
      const sizes = async () => JSON.parse(await readFile(path.join(output, "_assets/sizes.json"), "utf8"));
      assert.deepEqual(await sizes(), {});
      await writeFile(path.join(content, ".release"), "");
      await buildSite(root, { quiet: true });
      assert.deepEqual(await sizes(), { "A & B.PDF": 4, "Set.otf": 4, "Set.ttf": 4, "Set.woff2": 4 });
      const html = await readFile(path.join(output, "index.html"), "utf8");
      assert.ok(html.includes('href="/_raw/A%20%26%20B.PDF">A &amp; B.PDF</a>'));
      assert.ok(html.includes('href="/_raw/A%20%26%20B.PDF" download'));
      for (const ext of ["otf", "ttf", "woff2"]) {
        assert.ok(html.includes(`href="/_raw/Set.${ext}" download`));
        assert.deepEqual(await readFile(path.join(output, "_raw", `Set.${ext}`)), bytes);
      }
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });

  it("builds directories, thumbnails, dotfile metadata, escaping, manifest, and symlink containment", async () => {
    const tmp = await mkdtemp(path.join(os.tmpdir(), "splorp-test-"));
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
      await writeFile(path.join(contentDir, "album", ".index.txt"), "Tape <A>");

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
      assert.equal(firstRun.directoryArtGenerated, 0, "custom .dir.png wins over generated art");
      assert.equal(firstRun.directoryArtCached, 0);

      const secondRun = await buildSite(projectDir, { quiet: true });
      assert.equal(secondRun.thumbnailsGenerated, 0);
      assert.equal(secondRun.thumbnailsCached, 3);
      assert.equal(secondRun.directoryArtGenerated, 0);
      assert.equal(secondRun.directoryArtCached, 0);

      const rootHtml = await readFile(path.join(projectDir, "dist", "index.html"), "utf8");
      assert.ok(rootHtml.includes("Root &lt;script&gt;alert(1)&lt;/script&gt;"));
      assert.ok(!rootHtml.includes("<script>alert(1)</script>"));
      assert.ok(rootHtml.includes("/album/"));
      assert.ok(rootHtml.includes("/_thumbs/album/_dir.webp"));
      assert.ok(rootHtml.includes("Tape &lt;A&gt;"));
      assert.ok(!rootHtml.includes('href="#images"'));
      for (const group of ["folders", "audio", "files"]) {
        assert.ok(rootHtml.includes(`href="#${group}"`));
        assert.ok(rootHtml.includes(`id="${group}"`));
      }
      assert.ok(rootHtml.includes('data-comments-target=".index"'));
      assert.ok(rootHtml.includes("archive.tar.gz"));
      assert.ok(rootHtml.includes("<audio controls"));
      assert.ok(!rootHtml.includes("escaped.txt"));
      assert.ok(rootHtml.includes('href="/_assets/identity/marks/favicon.svg"'));
      assert.ok(rootHtml.includes("site-brand-mark"));
      assert.ok(rootHtml.includes("splorp-stamp"));
      assert.ok(rootHtml.includes("tag-icon"));

      const notFoundHtml = await readFile(path.join(projectDir, "dist", "404.html"), "utf8");
      assert.ok(notFoundHtml.includes("/_assets/identity/motion/ident.svg"));
      assert.ok(notFoundHtml.includes("not-found-ident"));

      assert.ok(
        await readFile(path.join(projectDir, "dist", "index.html"), "utf8").then((h) => h.includes("Files in. Internet out.")),
      );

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
      assert.match(img1Html, />1\s*\/\s*2</);
      assert.ok(img1Html.includes('href="/_raw/album/01.png" download'));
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
    const tmp = await mkdtemp(path.join(os.tmpdir(), "splorp-big-"));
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
      async fetch(req) {
        if (new URL(req.url).pathname === "/_assets/sizes.json") {
          // mirror real asset responses inside the worker: streamed, no content-length
          return new Response(JSON.stringify({ "clip.mp4": body.length }), {
            headers: { "content-type": "application/json" },
          });
        }
        const p = new URL(req.url).pathname.toLowerCase();
        const type = p.endsWith(".html")
          ? "text/html; charset=utf-8"
          : p.endsWith(".svg")
            ? "image/svg+xml"
            : p.endsWith(".xml")
              ? "text/xml"
              : "video/mp4";
        return new Response(body, {
          status,
          headers: { "content-type": type },
        });
      },
    };
  }

  const req = (range?: string, path = "/_raw/clip.mp4") =>
    new Request(`https://example.com${path}`, {
      headers: range ? { range } : {},
    });

  function withManifest(size: number, asset: Response): AssetsLike {
    return {
      async fetch(request) {
        return new URL(request.url).pathname === "/_assets/sizes.json"
          ? Response.json({ "clip.mp4": size })
          : asset;
      },
    };
  }

  function chunked(...chunks: string[]): Response {
    return new Response(new ReadableStream<Uint8Array>({
      start(controller) {
        for (const chunk of chunks) controller.enqueue(new TextEncoder().encode(chunk));
        controller.close();
      },
    }));
  }

  it("serves active file types as plain text even at /_raw/", async () => {
    for (const path of ["/_raw/evil.html", "/_raw/evil.svg", "/_raw/evil.xml"]) {
      const res = await serveRawAsset(req(undefined, path), rawAssets("<script>alert(1)</script>"));
      assert.equal(res.headers.get("content-type"), "text/plain; charset=utf-8", path);
    }
    const safe = await serveRawAsset(req(undefined, "/_raw/photo.png"), rawAssets("x"));
    assert.equal(safe.headers.get("content-type"), "video/mp4");
  });

  it("forces octet-stream when the asset server declares no content type", async () => {
    const untyped: AssetsLike = {
      async fetch() {
        return chunked("binary-ish");
      },
    };
    const res = await serveRawAsset(req(undefined, "/_raw/blob.bin"), untyped);
    assert.equal(res.headers.get("content-type"), "application/octet-stream");
  });

  it("passes through full responses with accept-ranges when no range requested", async () => {
    const res = await serveRawAsset(req(), rawAssets("0123456789"));
    assert.equal(res.status, 200);
    assert.equal(res.headers.get("accept-ranges"), "bytes");
    assert.equal(res.headers.get("x-content-type-options"), "nosniff");
    assert.equal(res.headers.get("x-frame-options"), "DENY");
    assert.equal(res.headers.get("referrer-policy"), "same-origin");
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
    assert.equal(res.headers.get("content-length"), "3");
    assert.equal(await res.text(), "789");
  });

  it("fails a range body if the source ends before the requested end", async () => {
    const res = await serveRawAsset(req("bytes=8-11"), withManifest(12, chunked("01234567", "89")));
    assert.equal(res.status, 206);
    assert.equal(res.headers.get("content-range"), "bytes 8-11/12");
    assert.equal(res.headers.get("content-length"), "4");
    await assert.rejects(res.text());
  });

  it("fails a bounded range even if the source ends before the requested start", async () => {
    const res = await serveRawAsset(req("bytes=7-8"), withManifest(10, chunked("0123")));
    assert.equal(res.status, 206);
    assert.equal(res.headers.get("content-range"), "bytes 7-8/10");
    assert.equal(res.headers.get("content-length"), "2");
    await assert.rejects(res.text());
  });

  it("rejects a shifted suffix when a chunk exceeds the manifest size", async () => {
    const res = await serveRawAsset(req("bytes=-3"), withManifest(8, chunked("0123456789")));
    assert.equal(res.status, 206);
    assert.equal(res.headers.get("content-range"), "bytes 5-7/8");
    assert.equal(res.headers.get("content-length"), "3");
    await assert.rejects(res.text());
  });

  it("checks for another chunk before delivering the complete suffix", async () => {
    const res = await serveRawAsset(req("bytes=-3"), withManifest(8, chunked("012345", "67", "89")));
    assert.equal(res.status, 206);
    assert.equal(res.headers.get("content-range"), "bytes 5-7/8");
    assert.equal(res.headers.get("content-length"), "3");
    const reader = res.body!.getReader();
    let received = 0;
    await assert.rejects(async () => {
      while (true) {
        const { done, value } = await reader.read();
        if (done) return;
        received += value.byteLength;
      }
    });
    assert.ok(received < 3);
  });

  it("uses the asset content-length over a stale manifest for a multi-chunk suffix", async () => {
    const asset = chunked("01234567", "89", "");
    asset.headers.set("content-length", "10");
    const res = await serveRawAsset(req("bytes=-3"), withManifest(8, asset));
    assert.equal(res.status, 206);
    assert.equal(res.headers.get("content-range"), "bytes 7-9/10");
    assert.equal(res.headers.get("content-length"), "3");
    assert.equal(await res.text(), "789");
  });

  it("finishes a bounded range without waiting for the rest of the asset", { timeout: 1000 }, async () => {
    const asset = new Response(new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(new TextEncoder().encode("012345"));
      },
    }));
    const res = await serveRawAsset(req("bytes=2-5"), withManifest(10, asset));
    assert.equal(res.status, 206);
    assert.equal(res.headers.get("content-range"), "bytes 2-5/10");
    assert.equal(res.headers.get("content-length"), "4");
    assert.equal(await res.text(), "2345");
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
  const cleanup: Array<() => void> = [];
  afterEach(() => {
    for (const fn of cleanup.splice(0)) fn();
  });

  async function setupComments(
    targets = ["album/01.png"],
    assets: AssetsLike = fakeAssetsWithManifest(targets),
  ) {
    const sqlite = new Database(":memory:");
    cleanup.push(() => sqlite.close());
    const migrations = new URL("../migrations/", import.meta.url);
    for (const file of (await readdir(migrations)).sort()) {
      if (file.endsWith(".sql")) sqlite.exec(await readFile(new URL(file, migrations), "utf8"));
    }

    const db: CommentsDbLike = {
      prepare(query: string) {
        const statement = sqlite.prepare(query);
        return {
          bind(...values: SQLQueryBindings[]) {
            return {
              async all<T>() {
                return { results: statement.all(...values) as T[] };
              },
              async first<T>() {
                return (statement.get(...values) ?? null) as T | null;
              },
            };
          },
        };
      },
    };
    const post = (body: string, ip = "198.51.100.7", target = targets[0]) =>
      handleCommentsRequest(
        new Request("https://example.com/api/comments", {
          method: "POST",
          headers: { "content-type": "application/json", "cf-connecting-ip": ip },
          body: JSON.stringify({ target, body }),
        }),
        { COMMENTS_DB: db, ASSETS: assets },
      );
    return { db, sqlite, post };
  }

  it("masks IPv4 and IPv6 addresses and validates targets/bodies", () => {
    assert.equal(maskIp("203.0.113.42"), "203.0.113.x");
    assert.equal(maskIp("2001:db8:85a3::8a2e:370:7334"), "2001:db8:85a3::x");
    // compressed forms never leak host bits beyond the /48 prefix
    assert.equal(maskIp("2001:db8::dead:beef"), "2001:db8:0::x");
    assert.equal(maskIp("2606:4700::6810:84e5"), "2606:4700:0::x");
    // v4-mapped v6 is masked exactly like the plain IPv4
    assert.equal(maskIp("::ffff:198.51.100.23"), "198.51.100.x");
    assert.equal(maskIp("garbage"), "unknown");
    assert.equal(maskIp(""), "unknown");

    // ipKey: rotation inside a /48 (and a fortiori a /64) shares one identity
    assert.equal(ipKey("2001:db8:dead:beef::1"), ipKey("2001:db8:dead:cafe::99"));
    assert.notEqual(ipKey("2001:db8:dead::1"), ipKey("2001:db8:beaf::1"));
    assert.equal(ipKey("::ffff:198.51.100.23"), ipKey("198.51.100.7"));
    assert.equal(ipKey("198.51.100.7"), ipKey("198.51.100.200"));
    assert.notEqual(ipKey("198.51.100.7"), ipKey("198.51.101.7"));

    assert.equal(normalizeTarget("../etc/passwd"), "../etc/passwd"); // harmless: targets never touch the fs
    assert.equal(normalizeTarget("album/01.png"), "album/01.png");
    assert.equal(normalizeTarget(" leading space.png"), " leading space.png"); // exact round-trip, no aliasing
    assert.equal(normalizeTarget("x".repeat(1025)), null);
    assert.equal(normalizeTarget(""), null);
    assert.equal(validateCommentBody("hello\nworld"), "hello world");
    assert.equal(validateCommentBody("   "), null);
    assert.equal(validateCommentBody("a".repeat(401)), null);
  });

  it("returns disabled cleanly when COMMENTS_DB is not bound", async () => {
    const res = await handleCommentsRequest(new Request("https://example.com/api/comments?target=.index"), {});
    assert.equal(res.status, 200);
    assert.deepEqual(await res.json(), { enabled: false, comments: [] });
    assert.equal(res.headers.get("x-content-type-options"), "nosniff");
    assert.equal(res.headers.get("x-frame-options"), "DENY");
    assert.equal(res.headers.get("referrer-policy"), "same-origin");
  });

  it("advertises allowed methods on 405", async () => {
    const res = await handleCommentsRequest(new Request("https://example.com/api/comments", { method: "DELETE" }), {});
    assert.equal(res.status, 405);
    assert.equal(res.headers.get("allow"), "GET, POST");
  });

  it("posts, lists, deduplicates, and rate-limits comments", async () => {
    const { db, post } = await setupComments();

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

  it("allows 12 accepted comments per network across the gallery in a rolling hour", async () => {
    const files = ["a.png", "b.png", "c.png", "d.png"];
    const { post, sqlite } = await setupComments([".index", ...files]);
    const ip = "198.51.100.7";
    for (const target of files) {
      assert.equal((await post("one", ip, target)).status, 201);
      assert.equal((await post("one", ip, target)).status, 409);
      assert.equal((await post("two", ip, target)).status, 201);
      assert.equal((await post("three", ip, target)).status, 201);
      assert.equal((await post("four", ip, target)).status, 429);
    }

    sqlite.exec("UPDATE comments SET created_at = strftime('%Y-%m-%dT%H:%M:%SZ', 'now', '-59 minutes') WHERE id = 1");
    assert.equal((await post("another", "198.51.100.99", ".index")).status, 429);
    assert.equal((await post("three", ip, "d.png")).status, 409);
    assert.equal((await post("another", "203.0.113.9", ".index")).status, 201);

    sqlite.exec("UPDATE comments SET created_at = strftime('%Y-%m-%dT%H:%M:%SZ', 'now', '-1 hour') WHERE id = 1");
    assert.equal((await post("another", ip, ".index")).status, 201);
    assert.equal((await post("one more", ip, ".index")).status, 429);
  });

  it("rate-limits IPv6 rotation within a /48 as one identity", async () => {
    const { post: postV6 } = await setupComments();

    // three distinct posts from rotating addresses inside one /64 all share the budget
    assert.equal((await postV6("one", "2001:db8:dead:beef::1")).status, 201);
    assert.equal((await postV6("two", "2001:db8:dead:beef::2")).status, 201);
    assert.equal((await postV6("three", "2001:db8:dead:beef::3")).status, 201);
    assert.equal((await postV6("four", "2001:db8:dead:beef::4")).status, 429);
    // a different /48 is a different identity
    assert.equal((await postV6("five", "2001:db8:beaf::1")).status, 201);
  });

  it("rejects non-JSON content types and oversized bodies", async () => {
    const { db } = await setupComments();
    const assets = fakeAssetsWithManifest(["album/01.png"]);
    const formPost = await handleCommentsRequest(
      new Request("https://example.com/api/comments", {
        method: "POST",
        headers: { "content-type": "text/plain" },
        body: '{"target":"album/01.png","body":"hi"}',
      }),
      { COMMENTS_DB: db, ASSETS: assets },
    );
    assert.equal(formPost.status, 415);

    const bigPost = await handleCommentsRequest(
      new Request("https://example.com/api/comments", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ target: "album/01.png", body: "x".repeat(5000) }),
      }),
      { COMMENTS_DB: db, ASSETS: assets },
    );
    assert.equal(bigPost.status, 413);
  });

  it("rejects comments to targets not in the build manifest", async () => {
    const { db } = await setupComments();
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
    const { db } = await setupComments();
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

  it("caches target manifest lookups per asset binding", async () => {
    const fetches = new Map<string, number>();
    const assets: AssetsLike = {
      async fetch(request) {
        const pathname = new URL(request.url).pathname;
        fetches.set(pathname, (fetches.get(pathname) ?? 0) + 1);
        const payload = pathname === "/_assets/targets.json" ? ["album/01.png"] : { enabled: true };
        return new Response(JSON.stringify(payload), {
          status: 200,
          headers: { "content-type": "application/json" },
        });
      },
    };
    const { post } = await setupComments(["album/01.png"], assets);
    assert.equal((await post("one", "198.51.100.1")).status, 201);
    assert.equal((await post("two", "198.51.101.1")).status, 201);
    assert.equal((await post("three", "198.51.102.1")).status, 201);
    assert.equal(fetches.get("/_assets/targets.json"), 1);
    assert.equal(fetches.get("/_assets/comments.json"), 1);
  });

  it("fails closed when Turnstile verification times out", async () => {
    const originalFetch = globalThis.fetch;
    cleanup.push(() => {
      globalThis.fetch = originalFetch;
    });
    globalThis.fetch = Object.assign(
      async () => {
        throw new DOMException("timed out", "TimeoutError");
      },
      { preconnect: originalFetch.preconnect },
    );

    const { db } = await setupComments();
    const res = await handleCommentsRequest(
      new Request("https://example.com/api/comments", {
        method: "POST",
        headers: { "content-type": "application/json", "cf-connecting-ip": "198.51.100.7" },
        body: JSON.stringify({ target: "album/01.png", body: "hi", turnstileToken: "token" }),
      }),
      { COMMENTS_DB: db, ASSETS: fakeAssetsWithManifest(["album/01.png"]), TURNSTILE_SECRET_KEY: "secret" },
    );
    assert.equal(res.status, 403);
    assert.deepEqual(await res.json(), { error: "Verification failed. Please retry." });
  });
});

describe("buildSite symlink hardening", () => {
  it("ignores dotfile symlinks escaping content/ and terminates on directory symlink loops", async () => {
    const tmp = await mkdtemp(path.join(os.tmpdir(), "splorp-symtest-"));
    const outsideFile = path.join(tmp, "outside-secret.txt");
    const projectDir = path.join(tmp, "site");
    const contentDir = path.join(projectDir, "content");

    try {
      await mkdir(path.join(contentDir, "album"), { recursive: true });
      await writeFile(outsideFile, "SECRET_TITLE\nSECRET_BODY", "utf8");

      // dotfile symlinks resolving outside content/ must be ignored, not followed
      await symlink(outsideFile, path.join(contentDir, ".index.txt"));
      await makePng(path.join(contentDir, "album", "01.png"), 320, 240, 10, 20, 30);
      await symlink(outsideFile, path.join(contentDir, "album", ".01.png.txt"));
      await symlink(outsideFile, path.join(contentDir, "album", ".nodircomments"));

      // a symlink loop back to the content root must not recurse
      await symlink(contentDir, path.join(contentDir, "album", "loop"));

      const result = await buildSite(projectDir, { quiet: true });
      assert.equal(result.images, 1);
      assert.equal(result.directories, 2);

      const rootHtml = await readFile(path.join(projectDir, "dist", "index.html"), "utf8");
      assert.ok(!rootHtml.includes("SECRET_TITLE"), "dotfile symlink escape into .index.txt");
      assert.ok(!rootHtml.includes("SECRET_BODY"));

      const imgHtml = await readFile(path.join(projectDir, "dist", "_view", "album", "01.png.html"), "utf8");
      assert.ok(!imgHtml.includes("SECRET_TITLE"), "dotfile symlink escape into image caption");

      // .nodircomments symlinked outside must NOT count: comments stay enabled
      const albumHtml = await readFile(path.join(projectDir, "dist", "album", "index.html"), "utf8");
      assert.ok(albumHtml.includes("data-comments-target"), ".nodircomments escape should be ignored");

      // the loop directory must not be published as a gallery directory
      await assert.rejects(stat(path.join(projectDir, "dist", "album", "loop", "index.html")));
    } finally {
      await rm(tmp, { recursive: true, force: true });
    }
  });
});

describe("comments enabled/disabled enforcement", () => {
  function assetsWithCommentsFlag(enabled: boolean, targets: string[]): AssetsLike {
    return {
      async fetch(req) {
        const p = new URL(req.url).pathname;
        if (p === "/_assets/comments.json") {
          return new Response(JSON.stringify({ enabled }), {
            headers: { "content-type": "application/json" },
          });
        }
        if (p === "/_assets/targets.json") {
          return new Response(JSON.stringify(targets), {
            headers: { "content-type": "application/json" },
          });
        }
        return new Response("not found", { status: 404 });
      },
    };
  }

  it("rejects posts and reports disabled when the build turned comments off", async () => {
    const rows: unknown[] = [];
    const db: CommentsDbLike = {
      prepare() {
        return {
          bind() {
            return {
              async all<T>() {
                return { results: [] as T[] };
              },
              async first<T>() {
                rows.push(1);
                return null;
              },
            };
          },
        };
      },
    };
    const assets = assetsWithCommentsFlag(false, ["album/01.png"]);
    const env = { COMMENTS_DB: db, ASSETS: assets };

    const post = await handleCommentsRequest(
      new Request("https://example.com/api/comments", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ target: "album/01.png", body: "hi" }),
      }),
      env,
    );
    assert.equal(post.status, 403);
    assert.equal(rows.length, 0);

    const get = await handleCommentsRequest(
      new Request("https://example.com/api/comments?target=album/01.png"),
      env,
    );
    assert.deepEqual(await get.json(), { enabled: false, comments: [] });
  });
});

describe("identity assets", () => {
  it("gives each directory a repeatable signal, including paths with emoji", () => {
    const piano = renderSignal("sessions/\u{1f3b9}");
    assert.equal(piano, renderSignal("sessions/\u{1f3b9}"));
    assert.notEqual(piano, renderSignal("sessions/\u{1f3b8}"));
  });

  it("drops the factory assets and attribution when the publisher switches branding off", async () => {
    const tmp = await mkdtemp(path.join(os.tmpdir(), "splorp-identity-"));
    try {
      const projectDir = path.join(tmp, "site");
      await mkdir(path.join(projectDir, "content"), { recursive: true });
      await mkdir(path.join(projectDir, "assets", "identity", "marks"), { recursive: true });
      await writeFile(
        path.join(projectDir, "assets", "identity", "marks", "favicon.svg"),
        '<svg xmlns="http://www.w3.org/2000/svg"><title>Splorp favicon</title></svg>',
        "utf8",
      );

      await buildSite(projectDir, { quiet: true });
      const copied = await readFile(
        path.join(projectDir, "dist", "_assets", "identity", "marks", "favicon.svg"),
        "utf8",
      );
      assert.ok(copied.includes("Splorp favicon"));
      const notFound = await readFile(path.join(projectDir, "dist", "404.html"), "utf8");
      assert.ok(notFound.includes("/_assets/identity/motion/ident.svg"));
      await writeFile(path.join(projectDir, "splorp.config.json"), JSON.stringify({
        siteName: "Radio & Tape",
        branding: false,
      }));
      await buildSite(projectDir, { quiet: true });
      const output = path.join(projectDir, "dist");
      for (const file of ["index.html", "404.html", "_assets/style.css"]) {
        const page = await readFile(path.join(output, file), "utf8");
        assert.doesNotMatch(page, /_assets\/identity\/|splorp\.filed\.fyi|Files in\. Internet out\.|Splorptype|class="(?:site-brand-mark|signal)"/);
        if (file.endsWith(".html")) assert.ok(page.includes("Radio &amp; Tape"));
      }
      await assert.rejects(readFile(path.join(output, "_assets/identity/marks/favicon.svg")), { code: "ENOENT" });
    } finally {
      await rm(tmp, { recursive: true, force: true });
    }
  });
});

describe("round-2 correctness regressions", () => {
  it("keeps real directories owning their realpath when symlink aliases are added", async () => {
    const tmp = await mkdtemp(path.join(os.tmpdir(), "splorp-alias-"));
    try {
      const projectDir = path.join(tmp, "site");
      const contentDir = path.join(projectDir, "content");
      await mkdir(path.join(contentDir, "Photos"), { recursive: true });
      await makePng(path.join(contentDir, "Photos", "01.png"), 100, 100, 1, 2, 3);
      await symlink(path.join(contentDir, "Photos"), path.join(contentDir, "A-Link"));

      const result = await buildSite(projectDir, { quiet: true });
      assert.equal(result.images, 1, "image published exactly once");
      const targets = JSON.parse(await readFile(path.join(projectDir, "dist", "_assets", "targets.json"), "utf8"));
      assert.ok(targets.includes("Photos/01.png"), "real directory keeps ownership despite alphabetically-earlier alias");
      assert.ok(!targets.includes("A-Link/01.png"));
    } finally {
      await rm(tmp, { recursive: true, force: true });
    }
  });

  it("rejects generated thumbnail directory names at any depth", async () => {
    for (const dirName of ["_dir.svg", path.join("album", "_DIR.WEBP")]) {
      const tmp = await mkdtemp(path.join(os.tmpdir(), "splorp-resv-art-"));
      try {
        const projectDir = path.join(tmp, "site");
        await mkdir(path.join(projectDir, "content", dirName), { recursive: true });
        await assert.rejects(buildSite(projectDir, { quiet: true }), /reserved output name/, dirName);
      } finally {
        await rm(tmp, { recursive: true, force: true });
      }
    }
  });

  it("rejects reserved directory names case-insensitively at any depth", async () => {
    for (const dirName of ["INDEX.html", path.join("album", "index.html"), "_RAW"]) {
      const tmp = await mkdtemp(path.join(os.tmpdir(), "splorp-resv-"));
      try {
        const projectDir = path.join(tmp, "site");
        await mkdir(path.join(projectDir, "content", dirName), { recursive: true });
        await assert.rejects(buildSite(projectDir, { quiet: true }), /reserved output name/, dirName);
      } finally {
        await rm(tmp, { recursive: true, force: true });
      }
    }
  });

  it("generates deterministic directory art for folders without a .dir image", async () => {
    const tmp = await mkdtemp(path.join(os.tmpdir(), "splorp-dirart-"));
    try {
      const projectDir = path.join(tmp, "site");
      await mkdir(path.join(projectDir, "content", "sessions", "2026-12-14"), { recursive: true });
      await mkdir(path.join(projectDir, "content", "radio"), { recursive: true });

      const first = await buildSite(projectDir, { quiet: true });
      assert.equal(first.directoryArtGenerated, 3);
      assert.equal(first.directoryArtCached, 0);

      const second = await buildSite(projectDir, { quiet: true });
      assert.equal(second.directoryArtGenerated, 0);
      assert.equal(second.directoryArtCached, 3);

      const rootHtml = await readFile(path.join(projectDir, "dist", "index.html"), "utf8");
      assert.ok(rootHtml.includes("/_thumbs/radio/_dir.svg"));
      assert.ok(rootHtml.includes("/_thumbs/sessions/_dir.svg"));

      const svg = await readFile(path.join(projectDir, "dist", "_thumbs", "radio", "_dir.svg"), "utf8");
      assert.ok(svg.startsWith("<svg"));
      assert.ok(svg.includes(">radio</text>"));
      assert.ok(svg.includes("#00df20"), "art uses the configured theme accent");

      const theme = {
        bg: "#08000f",
        surface: "#1c0829",
        surfaceHover: "#2b0d3d",
        border: "#3f1459",
        text: "#efefef",
        muted: "#b49ac6",
        accent: "#00df20",
        accentHover: "#3dff58",
      };
      const a = renderDirectoryArt("radio", theme);
      const b = renderDirectoryArt("radio", theme);
      const c = renderDirectoryArt("sessions", theme);
      assert.equal(a.svg, b.svg, "same path is deterministic");
      assert.notEqual(a.svg, c.svg, "different paths differ");
      assert.equal(a.width, DIR_ART_WIDTH);
      assert.equal(a.height, DIR_ART_HEIGHT);
    } finally {
      await rm(tmp, { recursive: true, force: true });
    }
  });

  it("escapes identity asset paths and generated SVG labels", () => {
    assert.throws(() => identityUrl("../secrets.txt"), /escapes its root/);
    assert.equal(identityUrl("marks/favicon.svg"), "/_assets/identity/marks/favicon.svg");
    assert.ok(renderIcon("folder").includes("currentColor"));
    assert.ok(renderBrandMark().includes("Splorp"));

    const theme = {
      bg: "#08000f",
      surface: "#1c0829",
      surfaceHover: "#2b0d3d",
      border: "#3f1459",
      text: "#efefef",
      muted: "#b49ac6",
      accent: "#00df20",
      accentHover: "#3dff58",
    };
    const art = renderDirectoryArt('evil"><script>alert(1)</script>', theme);
    assert.ok(!art.svg.includes("<script>"));
    assert.ok(art.svg.includes("&lt;script&gt;"));
  });

  it("excludes carriage-return targets from comment support", async () => {
    const tmp = await mkdtemp(path.join(os.tmpdir(), "splorp-cr-"));
    try {
      const projectDir = path.join(tmp, "site");
      const contentDir = path.join(projectDir, "content");
      await mkdir(contentDir, { recursive: true });
      await makePng(path.join(contentDir, "carriage\rreturn.png"), 100, 100, 1, 2, 3);
      await makePng(path.join(contentDir, "normal.png"), 100, 100, 4, 5, 6);

      await buildSite(projectDir, { quiet: true });
      const targets = JSON.parse(await readFile(path.join(projectDir, "dist", "_assets", "targets.json"), "utf8"));
      assert.ok(targets.includes("normal.png"));
      assert.ok(!targets.some((t: string) => t.includes("\r")), "CR target excluded from manifest");
      const imgHtml = await readFile(path.join(projectDir, "dist", "_view", "carriage\rreturn.png.html"), "utf8");
      assert.ok(!imgHtml.includes("data-comments-target"), "no comment section rendered for CR target");
    } finally {
      await rm(tmp, { recursive: true, force: true });
    }
  });
});

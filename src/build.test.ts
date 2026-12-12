import assert from "node:assert/strict";
import { mkdir, mkdtemp, readFile, readdir, rm, symlink, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { it } from "node:test";
import sharp from "sharp";
import { buildSite } from "./build.ts";

async function gallery(run: (root: string, build: () => ReturnType<typeof buildSite>) => Promise<void>) {
  const root = await mkdtemp(path.join(os.tmpdir(), "splorp-build-"));
  try {
    await mkdir(path.join(root, "content"));
    await run(root, () => buildSite(root, { quiet: true }));
  } finally {
    await rm(root, { recursive: true, force: true });
  }
}

it("refuses output overrides, aliases and unrelated dist directories", () =>
  gallery(async (root, build) => {
    const config = path.join(root, "splorp.config.json");
    const original = path.join(root, "content/photo.txt");
    await writeFile(original, "original");
    await symlink(root, path.join(root, "alias"));
    for (const outDir of ["alias/content", "CONTENT", "public"]) {
      await writeFile(config, JSON.stringify({ outDir }));
      await assert.rejects(build(), /outDir/);
      assert.equal(await readFile(original, "utf8"), "original");
    }
    await rm(config);
    const dist = path.join(root, "dist");
    await symlink("content", dist);
    await assert.rejects(build(), /dist/);
    await rm(dist);
    await mkdir(dist);
    await writeFile(path.join(dist, "mine"), "keep");
    await assert.rejects(build(), /dist/);
    assert.equal(await readFile(path.join(dist, "mine"), "utf8"), "keep");
  }));

it("keeps the previous build on missing input and output collisions, then recovers", () =>
  gallery(async (root, build) => {
    const item = path.join(root, "content/a.txt");
    const output = path.join(root, "dist/_raw/a.txt");
    await writeFile(item, "first");
    await build();
    await writeFile(item, "second");
    for (const name of ["_RAW", "folder/index.html", "a.txt.html"]) {
      const dir = path.join(root, "content", name);
      await mkdir(dir, { recursive: true });
      await writeFile(path.join(dir, "b.txt"), "collision");
      await assert.rejects(build(), /reserved|collid/i);
      assert.equal(await readFile(output, "utf8"), "first");
      await rm(dir, { recursive: true });
    }
    await build();
    assert.equal(await readFile(output, "utf8"), "second");
    await rm(path.join(root, "content"), { recursive: true });
    await assert.rejects(build(), /content/);
    assert.equal(await readFile(output, "utf8"), "second");
  }));

it("skips internal links including hidden files and sidecars, and isolates raw code", () =>
  gallery(async (root, build) => {
    const dir = path.join(root, "content");
    await mkdir(path.join(dir, ".hidden"));
    await writeFile(path.join(dir, ".hidden/token.txt"), "private");
    await symlink(".hidden", path.join(dir, "public"));
    await symlink(".hidden/token.txt", path.join(dir, ".index.txt"));
    await writeFile(path.join(dir, "index.html"), "<b>hello</b>");
    await build();
    const html = await readFile(path.join(root, "dist/index.html"), "utf8");
    assert.doesNotMatch(html, /private|public/);
    assert.deepEqual(await readdir(path.join(root, "dist/_raw")), ["index.html.txt"]);
    assert.match(await readFile(path.join(root, "dist/_view/index.html.html"), "utf8"), /_raw\/index.html.txt/);
  }));

it("regenerates a corrupt cached thumbnail and revalidates mutable assets", () =>
  gallery(async (root, build) => {
    await sharp({ create: { width: 10, height: 8, channels: 3, background: "red" } })
      .png().toFile(path.join(root, "content/a.png"));
    await build();
    const cache = path.join(root, ".splorp-cache");
    const key = (await readdir(cache)).find((file) => file.endsWith(".webp"))!;
    await writeFile(path.join(cache, key), "");
    assert.equal((await build()).thumbnailsGenerated, 1);
    assert.equal((await sharp(path.join(root, "dist/_thumbs/a.png.webp")).metadata()).width, 10);
    assert.doesNotMatch(await readFile(path.join(root, "dist/_headers"), "utf8"), /max-age=[1-9]/);
  }));

it("does not follow a linked content root or cache, or accept a bogus output marker", () =>
  gallery(async (root, build) => {
    const dir = path.join(root, "content");
    const hidden = path.join(root, ".private");
    await mkdir(hidden);
    await writeFile(path.join(hidden, "secret.json"), "{}");
    await rm(dir, { recursive: true });
    await symlink(hidden, dir);
    await assert.rejects(build(), /content/);
    await rm(dir);
    await mkdir(dir);
    const cache = path.join(root, ".splorp-cache");
    await symlink(hidden, cache);
    await assert.rejects(build(), /cache/);
    await rm(cache);
    await mkdir(path.join(root, "dist"));
    await writeFile(path.join(root, "dist/.splorp-output"), "unrelated");
    await assert.rejects(build(), /dist/);
  }));

it("reports collisions between code downloads and ordinary text by source name", () =>
  gallery(async (root, build) => {
    await writeFile(path.join(root, "content/page.js"), "hello");
    await writeFile(path.join(root, "content/page.js.txt"), "description");
    await assert.rejects(build(), /"page.js".*"page.js.txt"/);
  }));

it("keeps mixed listings and nested breadcrumbs usable without thumbnails or scripts", () =>
  gallery(async (root, build) => {
    const album = path.join(root, "content/one & two");
    await mkdir(album);
    await writeFile(path.join(root, "splorp.config.json"), JSON.stringify({
      thumbnails: { enabled: false },
      theme: { bg: "#123456" },
      lightTheme: { bg: "#ffeedd", text: "red; display:none" },
    }));
    await writeFile(path.join(album, "lake.webp"), "");
    await writeFile(path.join(album, ".lake.webp.txt"), "Lake <view>");
    await writeFile(path.join(album, "notes.txt"), "<b>literal</b>");
    await writeFile(path.join(album, "code.js"), "if (a < b) {}");
    await build();
    const output = (file: string) => readFile(path.join(root, "dist", file), "utf8");
    const listing = await output("one & two/index.html");
    assert.match(listing, /href="#images"/);
    assert.match(listing, /href="#files"/);
    assert.match(listing, /href="\/_view\/one%20%26%20two\/lake.webp.html"/);
    assert.match(listing, /Lake &lt;view&gt;/);
    assert.doesNotMatch(listing, /<img /);
    const text = await output("_view/one & two/notes.txt.html");
    assert.match(text, /href="\/one%20%26%20two\/">one &amp; two/);
    assert.match(text, /&lt;b&gt;literal&lt;\/b&gt;/);
    assert.match(await output("_view/one & two/code.js.html"), /<code>if \(a &lt; b\)/);
    const css = await output("_assets/style.css");
    assert.ok(css.includes("#123456") && css.includes("#ffeedd"));
    assert.doesNotMatch(css, /red; display:none/);
  }));

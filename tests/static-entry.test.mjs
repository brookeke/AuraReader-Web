import assert from "node:assert/strict";
import { access, readFile } from "node:fs/promises";
import test from "node:test";

const projectRoot = new URL("../", import.meta.url);

test("the HTML entry keeps its layout when opened without Vite", async () => {
  const html = await readFile(new URL("index.html", projectRoot), "utf8");
  const main = await readFile(new URL("src/main.js", projectRoot), "utf8");

  assert.match(html, /<link rel="stylesheet" href="\.\/src\/styles\.css\?v=2\.17\.2" \/>/);
  assert.match(html, /<script type="module" src="\.\/src\/main\.js\?v=2\.17\.1"><\/script>/);
  assert.doesNotMatch(main, /import\s+["']\.\/styles\.css["']/);
});

test("branch-hosted source modules are cache-busted together", async () => {
  const main = await readFile(new URL("src/main.js", projectRoot), "utf8");

  assert.match(main, /"\.\/release-service\.js\?v=2\.17\.1"/);
  assert.match(main, /"\.\/header-visibility\.js\?v=2\.17\.1"/);
  assert.match(main, /"\.\/web-flasher\.js\?v=2\.17\.1"/);
});

test("image paths also resolve when GitHub Pages serves the repository root", async () => {
  const html = await readFile(new URL("index.html", projectRoot), "utf8");
  const imageSources = [...html.matchAll(/<img[^>]+src="([^"]+)"/g)].map(
    (match) => match[1],
  );

  assert.ok(imageSources.length > 0, "expected image sources in index.html");
  for (const source of imageSources) {
    await assert.doesNotReject(
      access(new URL(source, projectRoot)),
      `image source does not exist at repository root: ${source}`,
    );
  }
});

test("the footer does not position AuraReader as made only for Xiao Zhi Pico", async () => {
  const html = await readFile(new URL("index.html", projectRoot), "utf8");

  assert.doesNotMatch(html, /为小纸\s*Pico\s*而作/i);
});

test("the verified AuraReader and official demo releases are presented as ready", async () => {
  const html = await readFile(new URL("index.html", projectRoot), "utf8");
  const main = await readFile(new URL("src/main.js", projectRoot), "utf8");

  assert.match(html, /可刷写版本<\/dt><dd>v0\.6\.0-beta\.22/);
  assert.doesNotMatch(html, /固件加紧开发中/);
  assert.match(html, /AuraReader 与小纸 Pico 官方演示固件均提供完整镜像/);
  assert.doesNotMatch(html, /当前暂停网页烧录/);
  assert.match(main, /固件 \$\{release\.label\} 已就绪/);
  assert.match(main, /固件 v\$\{availability\.version\} 烧录已暂停/);
});

test("the changelog leads with beta.22 upgrade guidance and keeps alpha.81", async () => {
  const html = await readFile(new URL("index.html", projectRoot), "utf8");
  const section = html.slice(html.indexOf('class="release-list"'), html.indexOf('id="faq"'));
  const [latest, previous] = section.split("</article>");
  assert.match(latest, /v0\.6\.0-beta\.22/);
  assert.match(latest, /近 16 周.*阅读时间统计暂为实验性功能，仅供测试使用。.*<h4>改进<\/h4>/s);
  assert.match(latest, /电量保持在 50% 以上.*停在同一页也会计时/s);
  assert.match(latest, /正式、公测或内测.*8 个网络.*管理保存 WiFi/s);
  assert.match(latest, /设备时间已同步.*蓝牙翻页器翻页也会重置休眠计时.*TF 卡失联.*断点续传/s);
  const notes = await readFile(new URL("CHANGELOG.md", projectRoot), "utf8");
  const latestNotes = notes.split("## v0.5.9-firefly.alpha.81")[0];
  assert.match(latestNotes, /https:\/\/aurareader\.cn\/#flasher.*「先擦除再写入」/);
  for (const text of [latest, latestNotes]) {
    assert.doesNotMatch(text, /\.bin|旧版镜像|以下汇总|插图|30%|dot\.mindreset\.tech\/download/);
  }
  for (const [, item] of latest.matchAll(/<li>([^<]+)<\/li>/g)) assert.ok(notes.includes(item));
  assert.match(previous, /v0\.5\.9-firefly\.alpha\.81/);
  assert.match(previous, /腰封背景模糊度支持 0%～100%/);
});

test("the changelog displays at most the latest two releases", async () => {
  const html = await readFile(new URL("index.html", projectRoot), "utf8");
  const css = await readFile(new URL("src/styles.css", projectRoot), "utf8");
  const releaseEntries = [...html.matchAll(/<article class="release-entry reveal">/g)];

  assert.equal(releaseEntries.length, 2);
  assert.match(html, /<div class="release-list" data-visible-limit="2">/);
  assert.match(css, /\.release-list\s*>\s*\.release-entry:nth-child\(n\s*\+\s*3\)\s*\{[^}]*display:\s*none;/s);
});

test("the interface gallery becomes one readable column at the tablet breakpoint", async () => {
  const css = await readFile(new URL("src/styles.css", projectRoot), "utf8");
  const tabletStart = css.indexOf("@media (max-width: 879px)");
  const mobileStart = css.indexOf("@media (max-width: 620px)");
  const tabletStyles = css.slice(tabletStart, mobileStart);

  assert.match(tabletStyles, /\.screen-gallery\s*\{[^}]*grid-template-columns:\s*1fr;/s);
  assert.match(tabletStyles, /\.screen-card\s*\{[^}]*width:\s*min\(72vw,\s*22rem\);/s);
});

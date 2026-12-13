import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { access, readFile, stat } from "node:fs/promises";
import test from "node:test";

const projectRoot = new URL("../", import.meta.url);

test("the web flasher publishes AuraReader and the official demo as complete ESP32-S3 images", async () => {
  const manifest = JSON.parse(
    await readFile(new URL("firmware/manifest.json", projectRoot), "utf8"),
  );
  const auraReader = manifest.releases[0];
  const officialDemo = manifest.releases.find((release) => release.codename === "official-demo");
  const build = auraReader.builds.find((item) => item.chipFamily === "ESP32-S3");
  const demoBuild = officialDemo.builds.find((item) => item.chipFamily === "ESP32-S3");

  assert.equal(manifest.state, "available");
  assert.equal(manifest.releases.length, 7);
  assert.deepEqual(manifest.releases.slice(0, 5).map(({ firmwareVersion }) => firmwareVersion), ["v0.6.0-beta.22", "v0.5.9-firefly.alpha.81", "v0.5.9-firefly.alpha.79-rc.79", "v0.5.9-firefly.alpha.79-rc.78-txt-layout", "v0.5.9-firefly.alpha.79-rc.78"]);
  assert.ok(manifest.releases.every(({ firmwareVersion }) => firmwareVersion !== "v0.5.9-firefly.alpha.77"));
  assert.equal(auraReader.name, "AuraReader");
  assert.equal(auraReader.codename, "公测版");
  assert.equal(auraReader.version, "0.6.0");
  assert.equal(auraReader.firmwareVersion, "v0.6.0-beta.22");
  assert.equal(auraReader.installable, true);
  assert.equal(auraReader.channel, "beta.22");
  assert.equal(auraReader.size, 0x1000000);
  assert.equal(auraReader.sha256, "85e10f4e26b0d21be00b67028fa19bba7d38d54bbf1843ecf4fc303262d3c67b");
  assert.ok(build, "expected an ESP32-S3 build");
  assert.deepEqual(build.parts, [
    {
      path: "v0.6.0-beta.22/AuraReader-v0.6.0-beta.22-full-16MB.bin",
      offset: 0,
    },
  ]);

  assert.equal(officialDemo.name, "小纸 Pico");
  assert.equal(officialDemo.displayName, "小纸 Pico 官方演示 Demo");
  assert.equal(officialDemo.description, "硬件功能演示与自检");
  assert.equal(officialDemo.sourceRevision, "6a247cc94420b85c650b32a6b2c063a360070eee");
  assert.equal(officialDemo.installable, true);
  assert.equal(officialDemo.size, 0x1000000);
  assert.ok(demoBuild, "expected an official demo ESP32-S3 build");

  for (const release of manifest.releases) {
    const releaseBuild = release.builds.find((item) => item.chipFamily === "ESP32-S3");
    const imageUrl = new URL(`firmware/${releaseBuild.parts[0].path}`, projectRoot);
    const image = await readFile(imageUrl);
    const digest = createHash("sha256").update(image).digest("hex");
    assert.equal(image[0], 0xe9, "expected an ESP image header");
    assert.equal((await stat(imageUrl)).size, 0x1000000, "release image must be exactly 16 MiB");
    assert.equal(digest, release.sha256, "release image must match its manifest digest");
  }
});

test("the flasher defaults to beta.22 and keeps alpha.81 available for rollback", async () => {
  const html = await readFile(new URL("index.html", projectRoot), "utf8");
  const styles = await readFile(new URL("src/styles.css", projectRoot), "utf8");
  const main = await readFile(new URL("src/main.js", projectRoot), "utf8");
  const flasher = await readFile(new URL("src/web-flasher.js", projectRoot), "utf8");
  const { parseReleaseAvailability } = await import(
    new URL("src/release-service.js", projectRoot)
  );

  const manifest = JSON.parse(await readFile(new URL("firmware/manifest.json", projectRoot), "utf8"));
  const availability = parseReleaseAvailability(manifest);
  const [latest, previous] = availability.releases;
  assert.equal(availability.state, "available");
  assert.equal(availability.version, "0.6.0");
  assert.equal(latest.label, "v0.6.0-beta.22");
  assert.equal(latest.firmwareVersion, latest.label);
  assert.equal(latest.path, "./firmware/v0.6.0-beta.22/AuraReader-v0.6.0-beta.22-full-16MB.bin");
  assert.equal(latest.chipFamily, "ESP32-S3");
  assert.equal(previous.firmwareVersion, "v0.5.9-firefly.alpha.81");
  assert.equal(availability.releases.at(-1).codename, "official-demo");
  assert.match(html, /id="release-status">正在读取固件状态/);
  assert.match(html, /class="flash-product-name">AuraReader<\/span>/);
  assert.match(html, /class="flash-release-identity">\s*<span id="flash-release-codename">公测版<\/span>\s*<span id="flash-release-version">v0\.6\.0<\/span>\s*<span id="flash-release-channel">beta\.22<\/span>/s);
  assert.match(styles, /\.flash-release-identity\s*\{[^}]*font-size:\s*clamp\(1\.35rem,\s*2vw,\s*2rem\)/s);
  assert.match(main, /availability\.codename/);
  assert.match(html, /data-flow-next="erase"[^>]+disabled[^>]*>请先选择设备/s);
  assert.match(main, /availability\.state === "suspended"/);
  assert.match(flasher, /destination === "erase"[\s\S]*?!canAdvanceFromVersion/);
});

test("rollback selection distinguishes releases with the same semantic version", async () => {
  const { findReleaseByFirmwareVersion } = await import(new URL("src/web-flasher.js", projectRoot));
  const releases = [
    { version: "0.5.0", firmwareVersion: "v0.5.0-firefly.alpha.71" },
    { version: "0.5.0", firmwareVersion: "v0.5.0-firefly.alpha.70" },
  ];
  assert.equal(findReleaseByFirmwareVersion(releases, "v0.5.0-firefly.alpha.70"), releases[1]);
});

test("beta.22 ships both OTA slots and the verified application in the first slot", async () => {
  const { releases } = JSON.parse(await readFile(new URL("firmware/manifest.json", projectRoot), "utf8"));
  const [release] = releases;
  const image = await readFile(new URL("firmware/" + release.builds[0].parts[0].path, projectRoot));
  const partitions = new Map();
  for (let pos = 0x8000; pos < 0x9000 && image.readUInt16LE(pos) === 0x50aa; pos += 32) {
    const name = image.toString("ascii", pos + 12, pos + 28).split("\0")[0];
    partitions.set(name, [image.readUInt32LE(pos + 4), image.readUInt32LE(pos + 8)]);
  }
  assert.deepEqual(partitions.get("otadata"), [0xf000, 0x2000]);
  assert.deepEqual(partitions.get("ota_0"), [0x20000, 0x400000]);
  assert.deepEqual(partitions.get("ota_1"), [0x420000, 0x400000]);
  const [start] = partitions.get("ota_0");
  const app = image.subarray(start, start + 3597360);
  assert.equal(createHash("sha256").update(app).digest("hex"), "90ac37380688c91e98481a57fd8eb511648f45e64393015892f0ed1f0c32f869");
  assert.equal(app[0], 0xe9);
  assert.equal(app.toString("ascii", 0x30, 0x50).split("\0")[0], "0.6.0-beta.22");
  assert.match(app.toString("ascii", 0x120, 0x140), /^AURAREADER-RIGHTS-NOTICE-1\.0/);
  assert.equal(image.toString("ascii", 0x910000, 0x910007), "AURABMF");
});

test("alpha.81 keeps the original application layout for rollback", async () => {
  const manifest = JSON.parse(
    await readFile(new URL("firmware/manifest.json", projectRoot), "utf8"),
  );
  const release = manifest.releases.find((item) => item.firmwareVersion === "v0.5.9-firefly.alpha.81");
  const image = await readFile(
    new URL(`firmware/${release.builds[0].parts[0].path}`, projectRoot),
  );
  const digest = createHash("sha256").update(image).digest("hex");

  assert.equal(image[0], 0xe9, "expected an ESP image header");
  assert.equal(image.length, 0x1000000);
  assert.equal(digest, release.sha256);
  assert.equal(image.readUInt16LE(0x8000), 0x50aa, "expected the partition table");
  assert.equal(image[0x10000], 0xe9, "expected an application image");
  assert.equal(image.toString("ascii", 0x10030, 0x10050).split("\0")[0], release.firmwareVersion);
  assert.equal(image.toString("ascii", 0x910000, 0x910007), "AURABMF", "expected the system font");
  assert.equal(
    image.toString("ascii", 0x10120, 0x10120 + "AURAREADER-RIGHTS-NOTICE-1.0".length),
    "AURAREADER-RIGHTS-NOTICE-1.0",
    "AuraReader rights notice must remain inside the application image",
  );
});

test("downloaded firmware must match the release size, image header and sha256", async () => {
  const { validateFirmwareImage } = await import(new URL("src/web-flasher.js", projectRoot));
  const firmware = new Uint8Array([0xe9, 0x03, 0x02, 0x4f]);
  const release = {
    size: firmware.length,
    sha256: createHash("sha256").update(firmware).digest("hex"),
  };

  await assert.doesNotReject(validateFirmwareImage(firmware, release));
  await assert.rejects(validateFirmwareImage(firmware, { ...release, size: 5 }), /大小校验失败/);
  await assert.rejects(validateFirmwareImage(firmware, { ...release, sha256: "0".repeat(64) }), /SHA-256 校验失败/);
  await assert.rejects(validateFirmwareImage(new Uint8Array([0, 1, 2, 3]), release), /ESP 镜像/);
});

test("the flasher uses an inline guided flow instead of the ESP Web Tools dialog", async () => {
  const html = await readFile(new URL("index.html", projectRoot), "utf8");
  const main = await readFile(new URL("src/main.js", projectRoot), "utf8");
  const flasher = await readFile(new URL("src/web-flasher.js", projectRoot), "utf8");

  assert.doesNotMatch(html, /esp-web-install-button|esp-web-tools@/);
  assert.match(html, /id="flash-version-title"[^>]*>连接设备并选择固件<\/h4>/);
  assert.doesNotMatch(html, /name="firmware-version"[^>]+value="0\.1\.0"/s);
  assert.match(html, /正在读取可用固件/);
  assert.doesNotMatch(html, /flash-mode|data-flash-panel="console"|串口日志/);
  assert.doesNotMatch(flasher, /consoleButton|disconnectConsole|serialReader/);
  assert.match(html, /name="erase-mode"[^>]+value="overwrite"[^>]+checked/s);
  assert.match(html, /name="erase-mode"[^>]+value="erase"/s);
  assert.match(html, /id="flash-confirmation"/);
  assert.match(html, /id="flash-live-status"[^>]+role="status"/s);
  assert.match(main, /setupWebFlasher/);
  assert.match(flasher, /navigator\.serial\.requestPort/);
  assert.match(flasher, /ESPLoader/);
  assert.match(flasher, /eraseAll[,}]/);
  assert.match(flasher, /writeFlash/);
  assert.match(flasher, /after\("hard_reset"\)/);
  assert.match(flasher, /detectFlashSize\(\)/);
  assert.match(flasher, /detectedFlashSize !== "16MB"/);
  assert.match(flasher, /validateFirmwareImage\(firmware, selectedRelease\)/);
  assert.match(flasher, /flashMode:\s*"keep"/);
  assert.match(flasher, /flashFreq:\s*"keep"/);
  assert.match(flasher, /flashSize:\s*"keep"/);
  assert.match(flasher, /compress:\s*false/);
  assert.match(html, /设备内部数据将被覆盖/);
  assert.doesNotMatch(html, /保留可保留的数据/);
});

test("the inline flasher exposes testable safety gating", async () => {
  const { canAdvanceFromVersion, canStartInstall } = await import(
    new URL("src/web-flasher.js", projectRoot)
  );

  assert.equal(
    canAdvanceFromVersion({ releaseReady: true, browserSupported: true, deviceSelected: false, busy: false }),
    false,
  );
  assert.equal(
    canAdvanceFromVersion({ releaseReady: true, browserSupported: true, deviceSelected: true, busy: false }),
    true,
  );

  assert.equal(
    canStartInstall({ releaseReady: true, browserSupported: true, deviceSelected: true, confirmed: true, busy: false }),
    true,
  );
  assert.equal(
    canStartInstall({ releaseReady: true, browserSupported: true, deviceSelected: false, confirmed: true, busy: false }),
    false,
  );
  assert.equal(
    canStartInstall({ releaseReady: true, browserSupported: true, deviceSelected: true, confirmed: false, busy: false }),
    false,
  );
  assert.equal(
    canStartInstall({ releaseReady: true, browserSupported: true, deviceSelected: true, confirmed: true, busy: true }),
    false,
  );
});

test("the first step must select a serial device before firmware choices can advance", async () => {
  const html = await readFile(new URL("index.html", projectRoot), "utf8");
  const flasher = await readFile(new URL("src/web-flasher.js", projectRoot), "utf8");

  assert.match(html, /id="flash-version-title"[^>]*>连接设备并选择固件<\/h4>/);
  assert.match(html, /id="flash-device-button"[^>]*>选择 AuraReader 设备<\/button>/);
  assert.match(html, /id="flash-device-status"[^>]+role="status"[^>]*>尚未选择设备<\/p>/s);
  assert.match(html, /data-flow-next="erase"[^>]+disabled/s);
  assert.match(flasher, /deviceButton\?\.addEventListener\("click", async \(\) =>/);
  assert.match(flasher, /selectedPort = await navigator\.serial\.requestPort\(\)/);
  assert.match(flasher, /const port = selectedPort;/);
  assert.doesNotMatch(flasher, /flashButton\?\.addEventListener\([\s\S]*?const port = await navigator\.serial\.requestPort\(\)/);
});

test("the guided steps keep a stable work area and aligned actions", async () => {
  const html = await readFile(new URL("index.html", projectRoot), "utf8");
  const css = await readFile(new URL("src/styles.css", projectRoot), "utf8");
  const mobileCss = css.slice(css.indexOf("@media (max-width: 620px)"));

  assert.match(html, /data-flow-marker="version"[^>]*><span>01<\/span>开始安装<\/li>/);
  assert.doesNotMatch(html, /class="safety-note/);
  assert.doesNotMatch(html, /重要提示/);
  assert.match(css, /\.flash-workbench\s*\{[^}]*grid-column:\s*1\s*\/\s*-1;/s);
  assert.match(css, /\.flash-flow\s*\{[^}]*min-height:\s*52rem;[^}]*height:\s*52rem;[^}]*display:\s*grid;/s);
  assert.match(css, /\.flash-panel:not\(\[hidden\]\)\s*\{[^}]*display:\s*flex;[^}]*flex-direction:\s*column;/s);
  assert.match(css, /\.flash-panel-actions\s*\{[^}]*margin-top:\s*auto;/s);
  assert.match(mobileCss, /\.flash-flow\s*\{[^}]*min-height:\s*60rem;[^}]*height:\s*60rem;/s);
});

test("production builds copy the firmware tree into dist", async () => {
  const buildScript = await readFile(new URL("scripts/copy-static.mjs", projectRoot), "utf8");
  assert.match(buildScript, /cp\(source, destination, \{ recursive: true \}\)/);
});


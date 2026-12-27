import assert from "node:assert/strict";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import {
  startServer,
  freePort,
  launchChrome,
  connectCdp,
  createPage,
  sleep,
} from "./harness.mjs";
import { scenarios as baseScenarios } from "./scenarios.mjs";
import { scenarios as extraScenarios } from "./scenarios-extra.mjs";
import { scenarios as gfmScenarios } from "./scenarios-gfm.mjs";
import { scenarios as formatScenarios } from "./scenarios-formats.mjs";
import { scenarios as codeScenarios } from "./scenarios-code.mjs";
import { scenarios as coreScenarios } from "./scenarios-core.mjs";
import { scenarios as exportScenarios } from "./scenarios-export.mjs";
import { scenarios as frameworkScenarios } from "./scenarios-framework.mjs";
import { scenarios as parityScenarios } from "./scenarios-parity.mjs";
import { scenarios as settingsScenarios } from "./scenarios-settings.mjs";
import { scenarios as nestedEditScenarios } from "./scenarios-nested-edit.mjs";
import { scenarios as typoraUiScenarios } from "./scenarios-typora-ui.mjs";
import { scenarios as enterScenarios } from "./scenarios-enter.mjs";
import { scenarios as typoraExtraScenarios } from "./scenarios-typora-extra.mjs";
import { scenarios as imageTyporaScenarios } from "./scenarios-image-typora.mjs";
import { scenarios as selectionAllScenarios } from "./scenarios-selection-all.mjs";
import { scenarios as knuthPlassScenarios } from "./scenarios-knuth-plass.mjs";
import { scenarios as kissApiScenarios } from "./scenarios-kiss-api.mjs";
const scenarios = [
  ...baseScenarios,
  ...extraScenarios,
  ...gfmScenarios,
  ...formatScenarios,
  ...codeScenarios,
  ...coreScenarios,
  ...exportScenarios,
  ...frameworkScenarios,
  ...parityScenarios,
  ...settingsScenarios,
  ...nestedEditScenarios,
  ...typoraUiScenarios,
  ...enterScenarios,
  ...typoraExtraScenarios,
  ...imageTyporaScenarios,
  ...selectionAllScenarios,
  ...knuthPlassScenarios,
  ...kissApiScenarios,
];

async function main() {
  const { server, url } = await startServer();
  const port = await freePort();
  const profile = await mkdtemp(`${tmpdir()}/kulangsu-editor-`);
  const { child, socketUrl } = await launchChrome(port, profile);
  const cdp = await connectCdp(socketUrl);
  let failed = 0;
  try {
    await cdp.send("Runtime.enable");
    await cdp.send("Page.enable");
    await cdp.send("Page.navigate", { url: `${url}/demo/index.html` });
    const deadline = Date.now() + 10000;
    let ready = false;
    while (Date.now() < deadline) {
      const probed = await cdp
        .send("Runtime.evaluate", {
          expression: "Boolean(window.__kulangsu && window.__kulangsu.editor)",
          returnByValue: true,
        })
        .then((result) => result.result.value)
        .catch(() => false);
      if (probed) {
        ready = true;
        break;
      }
      await sleep(80);
    }
    assert.equal(ready, true, "demo did not become ready");
    const page = createPage(cdp);
    for (const item of scenarios) {
      try {
        await item.run(page);
        console.log(`PASS ${item.name}`);
      } catch (error) {
        failed += 1;
        console.log(`FAIL ${item.name}`);
        console.log(`  ${error?.stack ?? error}`);
      }
    }
    if (process.env.E2E_SCREENSHOT) {
      await page.setMarkdown(
        [
          "# kulangsu",
          "",
          "Plain **bold** and *italic* with `code`.",
          "",
          "- first item",
          "- [x] done item",
          "",
          "> quoted text",
          "",
          "```js",
          "const x = 1;",
          "```",
          "",
          "![]( )",
        ].join("\n"),
      );
      const shot = await cdp.send("Page.captureScreenshot", { format: "png" });
      await writeFile(process.env.E2E_SCREENSHOT, Buffer.from(shot.data, "base64"));
    }
    if (cdp.browserErrors.length > 0) {
      failed += 1;
      console.log("FAIL browser exceptions");
      for (const message of cdp.browserErrors) console.log(`  ${message}`);
    }
    console.log(`e2e: ${scenarios.length - failed}/${scenarios.length} passed`);
  } finally {
    cdp.socket.close();
    child.kill("SIGKILL");
    await new Promise((done) => {
      if (child.exitCode !== null) done();
      else child.once("exit", done);
    });
    server.close();
    await rm(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 80 }).catch(
      () => undefined,
    );
  }
  if (failed > 0) process.exitCode = 1;
}

await main();

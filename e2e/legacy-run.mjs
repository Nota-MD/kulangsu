import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import {
  startServer,
  freePort,
  launchChrome,
  connectCdp,
  createPage,
  sleep,
} from "./harness.mjs";
import { scenarios } from "./legacy-scenarios.mjs";

async function main() {
  const { server, url } = await startServer();
  const port = await freePort();
  const profile = await mkdtemp(`${tmpdir()}/kulangsu-editor-legacy-`);
  const { child, socketUrl } = await launchChrome(port, profile);
  const cdp = await connectCdp(socketUrl);
  let failed = 0;
  try {
    await cdp.send("Runtime.enable");
    await cdp.send("Page.enable");
    await cdp.send("Page.navigate", { url: `${url}/demo/index.html` });
    const deadline = Date.now() + 15000;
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
      await sleep(100);
    }
    assert.equal(ready, true, "demo did not become ready");
    const page = createPage(cdp);
    for (const item of scenarios) {
      try {
        await item.run(page);
        console.log(`PASS ${item.name}`);
      } catch (error) {
        failed += 1;
        const message = String(error?.message ?? error)
          .split("\n")
          .filter((line) => line.trim())
          .slice(0, 4)
          .join(" | ");
        console.log(`FAIL ${item.name}`);
        console.log(`  ${message}`);
      }
    }
    if (cdp.browserErrors.length > 0) {
      console.log(`Browser exceptions: ${cdp.browserErrors.length}`);
      for (const message of cdp.browserErrors) console.log(`  ${message}`);
    }
    console.log(
      `legacy report: ${scenarios.length - failed}/${scenarios.length} passed (report only)`,
    );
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
}

await main();

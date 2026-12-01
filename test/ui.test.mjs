import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { runInNewContext } from "node:vm";
const html = await readFile(new URL("../index.html", import.meta.url), "utf8");
const script = html.match(/<script type="module">([\s\S]*?)<\/script>/)[1];
const ready = (draft) => ({ status: "ready", topic: "delivery", draft });
const response = (data, status = 200) => ({ status, ok: status === 200, json: async () => data });
function setup(fetch) {
  let submit;
  const nodes = {
    form: { addEventListener: (_, listener) => { submit = listener; } },
    "#message": { value: "" }, "#status": { textContent: "" }, "#result": { textContent: "" },
  };
  runInNewContext(script, { document: { querySelector: key => nodes[key] }, AbortController, fetch });
  return { nodes, send(text) { nodes["#message"].value = text; return submit({ preventDefault() {} }); } };
}
test("UI clears previous draft and retains input on manual review", async () => {
  const ui = setup(async (_, options) => response(JSON.parse(options.body).text === "ok" ? ready("Old draft") : { status: "manual_review", topic: null, draft: null }));
  await ui.send("ok");
  assert.match(ui.nodes["#result"].textContent, /Old draft/);
  await ui.send("[error]");
  assert.equal(ui.nodes["#result"].textContent, "");
  assert.match(ui.nodes["#status"].textContent, /вручную/);
  assert.equal(ui.nodes["#message"].value, "[error]");
});
test("UI does not send whitespace and clears previous draft", async () => {
  let calls = 0;
  const ui = setup(async () => { calls++; return response(ready("Old")); });
  await ui.send("ok");
  await ui.send("  \n");
  assert.equal(calls, 1);
  assert.equal(ui.nodes["#result"].textContent, "");
  assert.match(ui.nodes["#status"].textContent, /Введите/);
});
test("UI ignores stale response even if transport ignores abort", async () => {
  const pending = [];
  const ui = setup((_, options) => new Promise(resolve => pending.push({ resolve, signal: options.signal })));
  const first = ui.send("first");
  const second = ui.send("second");
  assert.equal(pending[0].signal.aborted, true);
  pending[1].resolve(response(ready("Fresh")));
  await second;
  pending[0].resolve(response(ready("Stale")));
  await first;
  assert.match(ui.nodes["#result"].textContent, /Fresh/);
  assert.doesNotMatch(ui.nodes["#result"].textContent, /Stale/);
});
test("UI handles network error", async () => {
  const ui = setup(async () => { throw new Error("offline"); });
  await ui.send("request");
  assert.equal(ui.nodes["#result"].textContent, "");
  assert.match(ui.nodes["#status"].textContent, /вручную/);
});

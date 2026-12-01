import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { once } from "node:events";
import { performance } from "node:perf_hooks";

let server;
let url;
before(async () => {
  process.env.PORT = "0";
  ({ server } = await import("../server.mjs"));
  if (!server.listening) await once(server, "listening");
  url = `http://127.0.0.1:${server.address().port}/api/triage`;
});
after(async () => {
  if (server) await new Promise((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
});
async function post(body) {
  const response = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body });
  return { code: response.status, body: await response.json() };
}
const manual = { code: 200, body: { status: "manual_review", topic: null, draft: null } };

for (const body of ["", "{", "null", "{}", '{"text":42}', '{"text":""}', '{"text":"  \\n"}']) {
  test(`invalid input: ${JSON.stringify(body)}`, async () => {
    assert.deepEqual(await post(body), { code: 400, body: { status: "invalid_input" } });
  });
}
for (const [text, topic] of [["Когда доставка?", "delivery"], ["Какая цена?", "pricing"], ["Здравствуйте", "other"]]) {
  test(`valid result: ${topic}`, async () => {
    assert.deepEqual(await post(JSON.stringify({ text })), { code: 200, body: { status: "ready", topic, draft: "Спасибо за обращение. Уточним детали заявки." } });
  });
}
for (const marker of ["[error]", "[bad-json]", "[bad-topic]", "[empty-draft]"]) {
  test(`fallback: ${marker}`, async () => {
    assert.deepEqual(await post(JSON.stringify({ text: marker })), manual);
  });
}
test("timeout returns manual review before the mock completes", async () => {
  const start = performance.now();
  assert.deepEqual(await post(JSON.stringify({ text: "[timeout]" })), manual);
  // Allow transport and scheduling overhead, while detecting a full 1200 ms wait.
  assert.ok(performance.now() - start < 1000);
});
test("a subsequent valid request succeeds after a failure", async () => {
  assert.deepEqual(await post(JSON.stringify({ text: "[error]" })), manual);
  assert.equal((await post(JSON.stringify({ text: "Доставка" }))).body.status, "ready");
});

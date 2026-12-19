import test from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { once } from "node:events";
import { WebSocket } from "ws";
import { stats, incidents } from "./metrics.mjs";
import { createMonitor, alerts } from "./server.mjs";
const listen = async (s) => {
  s.listen(0, "127.0.0.1");
  await once(s, "listening");
  return "http://127.0.0.1:" + s.address().port;
};
test("nearest-rank p95 ignores failed responses", () => {
  assert.deepEqual(
    stats([
      { ms: 10, ok: true },
      { ms: 400, ok: false },
    ]),
    { p95: "10 ms", uptime: "50.00%" },
  );
  assert.equal(stats([]).p95, "—");
});
test("real HTTP probes, WebSocket, access control, public summaries and recovery", async (t) => {
  let status = 200;
  const stub = createServer((req, res) => res.writeHead(status).end());
  const target = await listen(stub),
    events = [];
  const app = createMonitor({
    targets: { Fixture: target },
    users: { tester: "local-fixture-only" },
    file: ":memory:",
    publicStatus: true,
    notify: async (...args) => events.push(args),
  });
  const address = await listen(app.server);
  t.after(() => {
    app.close();
    stub.close();
  });
  assert.equal((await fetch(address + "/api/status")).status, 401);
  const headers = {
    authorization:
      "Basic " + Buffer.from("tester:local-fixture-only").toString("base64"),
  };
  const socket = new WebSocket(
    address.replace("http:", "ws:") + "/api/stream",
    { origin: address, headers },
  );
  await once(socket, "message");
  for (const code of [200, 503, 503, 200]) {
    status = code;
    const next = once(socket, "message");
    await app.sample();
    const [msg] = await next;
    assert.equal(JSON.parse(msg).services[0].points.at(-1).ok, code === 200);
  }
  assert.deepEqual(events, [
    ["Fixture", false],
    ["Fixture", true],
  ]);
  assert.equal(incidents(app.snapshot().services).length, 1);
  assert.equal(
    (await (await fetch(address + "/api/history", { headers })).json())
      .services[0].points.length,
    4,
  );
  const pub = await (await fetch(address + "/status.json")).json();
  assert.equal(pub[0].uptime, "50.00%");
  assert(!JSON.stringify(pub).includes(target));
  assert.equal(
    (await fetch(address + "/live/server.mjs", { headers })).status,
    404,
  );
});
test("notification payload suppresses mentions using a mock transport", async () => {
  let payload;
  await alerts(
    { DISCORD_WEBHOOK: "https://discord.com/api/webhooks/test" },
    async (url, opts) => {
      payload = JSON.parse(opts.body);
      return { ok: true };
    },
  )("Storefront", false);
  assert.deepEqual(payload.allowed_mentions.parse, []);
  assert.match(payload.content, /down/);
});

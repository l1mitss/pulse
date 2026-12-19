import { createMonitor } from "./server.mjs";
import { createServer } from "node:http";
import { once } from "node:events";
const fixture = createServer((req, res) => res.writeHead(204).end());
fixture.listen(0, "127.0.0.1");
await once(fixture, "listening");
const monitor = createMonitor({
  targets: { Fixture: "http://127.0.0.1:" + fixture.address().port },
  file: ":memory:",
});
const durations = [];
for (let i = 0; i < 110; i++) {
  const start = performance.now();
  await monitor.sample();
  if (i >= 10) durations.push(performance.now() - start);
}
if (!monitor.snapshot().services[0].points.every((p) => p.ok))
  throw Error("Fixture unavailable");
durations.sort((a, b) => a - b);
console.log(
  "Node",
  process.version,
  "100 local rounds, median",
  durations[49].toFixed(3),
  "ms, p95",
  durations[94].toFixed(3),
  "ms",
);
monitor.close();
fixture.close();

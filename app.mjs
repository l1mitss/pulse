const $ = (id) => document.getElementById(id);

import { subscribe, simulate } from "./feed.mjs";
import { stats, incidents } from "./metrics.mjs";
let snapshot;
const el = (tag, value, cls = "") => {
  const e = document.createElement(tag);
  e.className = cls;
  e.textContent = value;
  return e;
};
const stamp = (t) =>
  new Date(t).toLocaleTimeString([], {
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  });
function eventList(id, list) {
  const parent = $(id);
  parent.replaceChildren();
  if (!list.length)
    parent.append(el("p", "No incidents in this window.", "muted"));
  for (const { name, start, end, partial } of list) {
    const row = el("div", "", "event"),
      heading = el("strong", name);
    heading.append(el("em", end ? "Resolved" : "Ongoing", end ? "" : "open"));
    row.append(
      heading,
      el(
        "small",
        (partial ? "Since at least " : "") +
          stamp(start) +
          " · " +
          (end
            ? Math.round((end - start) / 1000) + "s to recovery"
            : "Awaiting a successful check"),
      ),
    );
    parent.append(row);
  }
}
function paint(state) {
  if (state.error) {
    $("caption").textContent = state.error;
    return;
  }
  snapshot = state;
  const { services, demo } = state;
  $("source").textContent = demo ? "Simulation" : "Live monitor";
  $("caption").textContent =
    (demo ? "Simulated data · 5s interval" : "Self-hosted · measured checks") +
    " · " +
    stamp(Date.now());
  $("simulate").hidden = !demo;
  $("simulate").textContent = state.outage
    ? "Recover service"
    : "Simulate outage";
  const metrics = stats(services.flatMap((s) => s.points)),
    online = services.filter((s) => s.points.at(-1)?.ok).length;
  $("summary").replaceChildren(
    ...[
      ["Online", online + " / " + services.length],
      ["Uptime", metrics.uptime],
      ["P95 latency", metrics.p95],
    ].map(([k, v]) => {
      const m = el("div", "", "metric");
      m.append(el("span", k, "tag"), el("b", v));
      return m;
    }),
  );
  const old = $("target").value;
  $("target").replaceChildren(
    ...services.map((s) => new Option(s.name, s.name)),
  );
  if (services.some((s) => s.name === old)) $("target").value = old;
  $("services").replaceChildren();
  for (const { name, points } of services) {
    const latest = points.at(-1),
      row = el("div", "", "service"),
      bars = el("div", "", "history");
    for (let i = points.length - 60; i < points.length; i++) {
      let point = points[i];
      const bar = el("i", "", !point ? "empty" : point.ok ? "" : "bad");
      if (point)
        bar.title =
          stamp(point.t) + " · " + (point.ok ? point.ms + " ms" : "Failed");
      bars.append(bar);
    }
    row.append(
      el(
        "strong",
        name,
        "dot " + (!latest ? "unknown" : latest.ok ? "" : "down"),
      ),
      bars,
      el("span", stats(points).uptime),
      el("span", !latest ? "Pending" : latest.ok ? latest.ms + " ms" : "Down"),
    );
    $("services").append(row);
  }
  const list = incidents(services);
  eventList("events", list.slice(0, 3));
  eventList("log", list);
  renderNetwork();
  chart();
}
function chart() {
  const points =
    snapshot.services.find((s) => s.name === $("target").value)?.points || [];
  const max = Math.max(100, ...points.filter((p) => p.ok).map((p) => p.ms));
  const ceil = Math.ceil(max / 100) * 100;
  let svg = "",
    path = "",
    pen = false,
    last;
  for (let i = 0; i <= 4; i++) {
    let y = 202 - 46 * i;
    svg +=
      '<path stroke="#dce6e3" d="M60 ' +
      y +
      'H628"/><text x="0" y="' +
      (y + 5) +
      '" fill="#657970" font-size="14">' +
      (i * ceil) / 4 +
      "</text>";
  }
  points.forEach((p, i) => {
    let x = 628 - (points.length - i - 1) * 9.6,
      y = 202 - (184 * p.ms) / ceil;
    if (!p.ok) {
      svg +=
        '<rect x="' +
        (x - 4) +
        '" y="18" width="9" height="184" fill="#fae0d9"/>';
      pen = false;
      return;
    }
    path += (pen ? "L" : "M") + x + " " + y;
    pen = true;
    last = [x, y];
    svg +=
      '<circle cx="' +
      x +
      '" cy="' +
      y +
      '" r="3" fill="#047959"><title>' +
      p.ms +
      " ms</title></circle>";
  });
  $("chart").innerHTML =
    svg +
    '<path stroke="#047959" fill="none" stroke-width="3" d="' +
    path +
    '"/>' +
    (last
      ? '<circle cx="' +
        last[0] +
        '" cy="' +
        last[1] +
        '" r="6" fill="#047959"/>'
      : "");
}
$("history").onclick = () => document.querySelector("dialog").showModal();
$("close").onclick = () => document.querySelector("dialog").close();
$("simulate").onclick = simulate;

function renderNetwork() {
  $("nodes").replaceChildren(
    ...snapshot.services.map(({ name, points }) => {
      const b = el("button", name),
        last = points.at(-1);
      b.setAttribute("aria-pressed", name === $("target").value);
      b.append(
        el("small", !last ? "Waiting" : last.ok ? last.ms + " ms" : "Offline"),
      );
      b.onclick = () => {
        $("target").value = name;
        chart();
        renderNetwork();
        $("nodes")
          .querySelector("[aria-pressed=true]")
          .focus({ preventScroll: true });
      };
      return b;
    }),
  );
}
$("target").onchange = () => {
  chart();
  renderNetwork();
};
$("mapToggle").onclick = () => {
  const active = $("network").hidden;
  $("services").hidden = active;
  $("network").hidden = !active;
  $("mapToggle").setAttribute("aria-pressed", active);
  $("mapToggle").textContent = active ? "List view" : "Network view";
};
subscribe(paint);

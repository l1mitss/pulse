const $ = (id) => document.getElementById(id);

import { subscribe, simulate } from "./feed.mjs?v=e3fbdf8f";
import { stats, incidents } from "./metrics.mjs?v=e3fbdf8f";
let snapshot, raw;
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
  raw = state;
  const size = +$("range").value,
    limit = +$("threshold").value;
  state = {
    ...state,
    services: state.services.map((s) => ({
      ...s,
      points: s.points.slice(-size),
    })),
  };
  snapshot = state;
  $("window").textContent = "Last " + size + " checks";
  $("key").textContent = "Healthy   /   Slow > " + limit + " ms   /   Failed";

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
      [
        "Slow checks",
        services.flatMap((s) => s.points).filter((p) => p.ok && p.ms > limit)
          .length,
      ],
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
    const status = !latest
      ? "pending"
      : !latest.ok
        ? "failed"
        : latest.ms > limit
          ? "slow"
          : "ok";
    if ($("health").value !== "all" && $("health").value !== status) continue;
    for (let i = points.length - size; i < points.length; i++) {
      let point = points[i];
      const bar = el(
        "i",
        "",
        !point ? "empty" : !point.ok ? "bad" : point.ms > limit ? "slow" : "",
      );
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
  if (!$("services").children.length)
    $("services").append(el("p", "No monitors match this filter.", "muted"));
  const list = incidents(services);
  eventList("events", list.slice(0, 3));
  eventList("log", list);
  renderNetwork();
  chart();
}
function chart() {
  const points =
    snapshot.services.find((s) => s.name === $("target").value)?.points || [];
  const values = points
    .filter((p) => p.ok)
    .map((p) => p.ms)
    .sort((a, b) => a - b);
  $("distribution").textContent = values.length
    ? ["P50", "P90", "P99"]
        .map(
          (label, i) =>
            label +
            "  " +
            values[Math.ceil(values.length * [0.5, 0.9, 0.99][i]) - 1] +
            " ms",
        )
        .join("     ·     ")
    : "No successful checks";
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
    let x = 628 - (points.length - i - 1) * (568 / (+$("range").value - 1)),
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
      '" r="3" fill="#426bdf"><title>' +
      p.ms +
      " ms</title></circle>";
  });
  $("chart").innerHTML =
    svg +
    '<path stroke="#426bdf" fill="none" stroke-width="3" d="' +
    path +
    '"/>' +
    (last
      ? '<circle cx="' +
        last[0] +
        '" cy="' +
        last[1] +
        '" r="6" fill="#426bdf"/>'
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
  $("services").hidden = $("health").hidden = $("key").hidden = active;
  $("network").hidden = !active;
  $("mapToggle").setAttribute("aria-pressed", active);
  $("mapToggle").textContent = active ? "List view" : "Network view";
};
$("logLink").onclick = $("history").onclick;
for (const k of ["range", "threshold", "health"])
  $(k).onchange = () => {
    if (raw) paint(raw);
  };
$("download").onclick = () => {
  if (!snapshot) return;
  const a = document.createElement("a");
  a.href = URL.createObjectURL(
    new Blob(
      [
        JSON.stringify(
          {
            captured: new Date(),
            thresholdMs: +$("threshold").value,
            checks: +$("range").value,
            ...snapshot,
          },
          null,
          2,
        ),
      ],
      { type: "application/json" },
    ),
  );
  a.download = "pulse.json";
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
};
subscribe(paint);

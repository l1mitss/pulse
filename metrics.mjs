export function stats(points) {
  const latencies = points
    .filter((p) => p.ok)
    .map((p) => p.ms)
    .sort((a, b) => a - b);
  return {
    uptime: points.length
      ? ((100 * latencies.length) / points.length).toFixed(2) + "%"
      : "—",
    p95: latencies.length
      ? latencies[Math.ceil(latencies.length * 0.95) - 1] + " ms"
      : "—",
  };
}
export function incidents(services) {
  const log = [];
  for (const { name, points } of services) {
    let active;
    points.forEach((p, i) => {
      if (!p.ok && !active) {
        active = { name, start: p.t, partial: i === 0 };
        log.push(active);
      }
      if (p.ok && active) {
        active.end = p.t;
        active = null;
      }
    });
  }
  return log.sort(
    (a, b) => Number(!b.end) - Number(!a.end) || b.start - a.start,
  );
}

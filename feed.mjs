// GitHub Pages serves only synthetic checks. An explicit /live/ path opts into the server feed.
let update,
  down = false;
export function simulate() {
  down = !down;
  update?.();
}
export function subscribe(render) {
  if (location.pathname.startsWith("/live/")) {
    function connect() {
      const socket = new WebSocket(
        (location.protocol === "https:" ? "wss:" : "ws:") +
          "//" +
          location.host +
          "/api/stream",
      );
      socket.onmessage = (e) => render(JSON.parse(e.data));
      socket.onclose = () => {
        render({ error: "Live connection interrupted. Reconnecting…" });
        setTimeout(connect, 4000);
      };
    }
    connect();
    return;
  }
  const services = ["Gateway", "Storefront", "Payments", "Event queue"].map(
    (name) => ({ name, points: [] }),
  );
  const now = Date.now();
  let seq = 0;
  function check(t) {
    services.forEach(({ points }, i) => {
      const ok = !(
        (i === 0 && (down || seq === 18 || seq === 19)) ||
        (i === 2 && seq >= 42 && seq < 45) ||
        (i === 3 && seq === 29)
      );
      const ms = Math.round(
        86 +
          i * 33 +
          18 * Math.sin(seq * 0.64 + i) +
          24 * Math.cos(seq * 2.41) +
          ((seq + i) % 23 === 0 ? 113 : 0),
      );
      points.push({ t, ms, ok });
      if (points.length > 60) points.shift();
    });
    seq++;
  }
  for (let i = 59; i >= 0; i--) check(now - 5000 * i);
  const emit = () => render({ demo: true, services, outage: down });
  update = () => {
    check(Date.now());
    emit();
  };
  emit();
  setInterval(update, 5000);
}

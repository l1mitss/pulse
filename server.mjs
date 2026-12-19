import { DatabaseSync } from "node:sqlite";
import { createServer } from "node:http";
import { readFileSync } from "node:fs";
import { timingSafeEqual } from "node:crypto";
import { pathToFileURL } from "node:url";
import { WebSocketServer } from "ws";
import nodemailer from "nodemailer";
import { incidents, stats } from "./metrics.mjs";

export function alerts(env, send = fetch) {
  const mail = env.SMTP_URL ? nodemailer.createTransport(env.SMTP_URL) : null;
  if (mail && (!env.MAIL_FROM || !env.MAIL_TO))
    throw Error("Set MAIL_FROM and MAIL_TO");
  if (
    env.DISCORD_WEBHOOK &&
    !/^https:\/\/discord\.com\/api\/webhooks\//.test(env.DISCORD_WEBHOOK)
  )
    throw Error("Invalid Discord webhook");
  return async (name, ok) => {
    const text = "Pulse · " + name + (ok ? " recovered" : " is down");
    const calls = [];
    if (mail)
      calls.push(
        mail.sendMail({
          from: env.MAIL_FROM,
          to: env.MAIL_TO,
          subject: text,
          text,
        }),
      );
    if (env.DISCORD_WEBHOOK)
      calls.push(
        send(env.DISCORD_WEBHOOK, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            content: text,
            allowed_mentions: { parse: [] },
          }),
          redirect: "error",
          signal: AbortSignal.timeout(5000),
        }).then((r) => {
          if (!r.ok) throw Error("Discord rejected notification");
        }),
      );
    await Promise.all(calls);
  };
}
export function createMonitor({
  targets,
  users = {},
  file = "pulse.sqlite",
  notify = async () => {},
  publicStatus = false,
}) {
  // The operator configures a fixed list. No HTTP route accepts a destination URL.
  const names = Object.keys(targets);
  if (!names.length || names.length > 30)
    throw Error("Configure 1 to 30 services");
  for (const name of names) {
    const url = new URL(targets[name]);
    if (
      !/^https?:$/.test(url.protocol) ||
      url.username ||
      url.password ||
      !name.trim() ||
      name.length > 50
    )
      throw Error("Invalid service configuration");
  }
  const accounts = Object.entries(users);
  for (const [login, pass] of accounts)
    if (
      !login ||
      login.includes(":") ||
      typeof pass !== "string" ||
      pass.length < 12
    )
      throw Error("Invalid viewer configuration");
  const db = new DatabaseSync(file);
  db.exec(
    "CREATE TABLE IF NOT EXISTS checks(id INTEGER PRIMARY KEY,name TEXT,t INTEGER,ok INTEGER,ms INTEGER);CREATE INDEX IF NOT EXISTS recent ON checks(name,id DESC)",
  );
  const latest = db.prepare(
    "SELECT t,ok,ms FROM checks WHERE name=? ORDER BY id DESC LIMIT ?",
  );
  const insert = db.prepare("INSERT INTO checks(name,t,ok,ms) VALUES(?,?,?,?)");
  const purge = db.prepare("DELETE FROM checks WHERE t < ?");
  function snapshot(limit = 60) {
    return {
      demo: false,
      services: names.map((name) => ({
        name,
        points: latest
          .all(name, limit)
          .reverse()
          .map((p) => ({ ...p, ok: Boolean(p.ok) })),
      })),
    };
  }
  const sockets = new WebSocketServer({ noServer: true, maxPayload: 1024 });
  let busy = false;
  async function sample() {
    if (busy) return;
    busy = true;
    try {
      await Promise.all(
        names.map(async (name) => {
          const started = performance.now();
          let ok = false;
          try {
            const res = await fetch(targets[name], {
              method: "GET",
              redirect: "manual",
              signal: AbortSignal.timeout(5000),
            });
            ok = res.ok;
            await res.body?.cancel();
          } catch {}
          const prior = latest.get(name, 1);
          insert.run(
            name,
            Date.now(),
            Number(ok),
            Math.round(performance.now() - started),
          );
          if (prior ? Boolean(prior.ok) !== ok : !ok)
            await notify(name, ok).catch(() =>
              console.error("Delivery failed for", name),
            );
        }),
      );
      purge.run(Date.now() - 7 * 86400000);
      const msg = JSON.stringify(snapshot());
      for (const client of sockets.clients)
        if (client.readyState === 1) client.send(msg);
    } finally {
      busy = false;
    }
  }
  function authorized(req) {
    if (!accounts.length) return true;
    const auth = Buffer.from(req.headers.authorization || "");
    return accounts.some(([user, password]) => {
      const expected = Buffer.from(
        "Basic " + Buffer.from(user + ":" + password).toString("base64"),
      );
      return auth.length === expected.length && timingSafeEqual(auth, expected);
    });
  }
  const types = {
    "index.html": "text/html",
    "style.css": "text/css",
    "app.mjs": "text/javascript",
    "feed.mjs": "text/javascript",
    "metrics.mjs": "text/javascript",
    "status.html": "text/html",
  };
  const server = createServer((req, res) => {
    const path = req.url.split("?")[0];
    res.setHeader("Cache-Control", "no-store");
    if (req.method !== "GET") return res.writeHead(405).end();
    if (path === "/health") return res.end("ok");
    if (path === "/") return res.writeHead(302, { Location: "/live/" }).end();
    const send = (x) =>
      res
        .writeHead(200, { "content-type": "application/json" })
        .end(JSON.stringify(x));
    if (publicStatus && path === "/status.json")
      return send(
        snapshot().services.map(({ name, points }) => ({
          name,
          online: points.at(-1)?.ok ?? null,
          ...stats(points),
        })),
      );
    if (publicStatus && path === "/status")
      return res
        .writeHead(200, { "content-type": "text/html; charset=utf-8" })
        .end(readFileSync(new URL("./public.html", import.meta.url)));
    if (!authorized(req))
      return res
        .writeHead(401, { "WWW-Authenticate": 'Basic realm="Pulse"' })
        .end();
    if (path === "/api/status") return send(snapshot());
    if (path === "/api/history") return send(snapshot(1440));
    if (path === "/api/incidents")
      return send(incidents(snapshot(1440).services));
    const asset = path.slice(6) || "index.html";
    if (!path.startsWith("/live/") || !Object.hasOwn(types, asset))
      return res.writeHead(404).end();
    res
      .writeHead(200, { "content-type": types[asset] + "; charset=utf-8" })
      .end(readFileSync(new URL(asset, import.meta.url)));
  });
  server.on("upgrade", (req, socket, head) => {
    if (
      req.url !== "/api/stream" ||
      !authorized(req) ||
      !["http://" + req.headers.host, "https://" + req.headers.host].includes(
        req.headers.origin,
      )
    )
      return socket.destroy();
    sockets.handleUpgrade(req, socket, head, (client) =>
      client.send(JSON.stringify(snapshot())),
    );
  });
  return {
    server,
    sample,
    snapshot,
    close() {
      for (const client of sockets.clients) client.terminate();
      sockets.close();
      server.close();
      db.close();
    },
  };
}
if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  const env = process.env,
    port = Number(env.PORT || 8080),
    host = env.BIND || "127.0.0.1";
  const users = JSON.parse(env.VIEWERS || "{}");
  if (host !== "127.0.0.1" && !Object.keys(users).length)
    throw Error("Configure VIEWERS before binding outside loopback");
  const app = createMonitor({
    targets: JSON.parse(
      env.TARGETS ||
        JSON.stringify({
          "Pulse health": "http://127.0.0.1:" + port + "/health",
        }),
    ),
    file: env.DB_PATH,
    users,
    publicStatus: env.PUBLIC_STATUS === "yes",
    notify: alerts(env),
  });
  app.server.listen(port, host, () => {
    console.log("Pulse listening on port", port);
    app.sample();
    setInterval(app.sample, 30000);
  });
}

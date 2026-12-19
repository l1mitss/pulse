# Pulse

Monitor the availability and response times of your own HTTP services. The public dashboard uses simulated checks. A local Node.js server records real health checks in SQLite.

[Open the interactive demo](https://l1mitss.github.io/pulse/?v=e3fbdf8f) · [Amar Sultan](https://github.com/l1mitss)

[![Pulse demo preview](preview.webp)](https://l1mitss.github.io/pulse/?v=e3fbdf8f)

## Try it

Choose the last 15, 30 or 60 checks per service. Adjust the latency threshold to see which monitors exceed it, filter the list by health, and inspect the selected service’s response-time distribution. Download a JSON snapshot of the window for offline analysis. The threshold is local to the dashboard and does not change server alerting.

## Try an outage

Click **Simulate outage**, inspect the incident log and choose **Recover service**. Switch to network view to select a monitor and inspect its latency chart. Each public demo tab has independent synthetic history. No server or notification provider is connected to the demo.

## Run your own monitor

Use Node 24. Run `npm ci`, then `npm start` and open http://127.0.0.1:8080/live/. The default configuration checks the monitor's own health route. To monitor services you operate, set TARGETS to a JSON object mapping names to dedicated health endpoints.

```sh
TARGETS='{"Store":"http://127.0.0.1:3000/health"}' npm start
```

Every 30 seconds, Pulse checks each configured endpoint once. HTTP 2xx counts as up. Redirects are not followed. Timeouts after five seconds count as failures. Latency measures response headers and cancellation of the response body. SQL history retains seven days. The dashboard shows the latest 60 checks, with availability calculated by successful check count and nearest-rank p95 over successful samples.

```mermaid
flowchart LR
  A[Configured services] --> B[HTTP checks]
  B --> C[(SQLite)]
  C --> D[Read API]
  C --> E[WebSocket feed]
  E --> F[Dashboard]
  B --> G[State changes]
  G --> H[Email or Discord]
```

## Configuration

| Variable | Purpose |
| --- | --- |
| TARGETS | Up to 30 operator-configured HTTP or HTTPS health endpoints |
| VIEWERS | JSON object mapping viewer names to unique passwords of 12+ characters. Add or remove read-only accounts by updating the configuration and restarting. |
| PUBLIC_STATUS | Set to yes to expose /status and /status.json without viewer credentials. Service names and aggregate availability become public. |
| DB_PATH | SQLite path. Defaults to pulse.sqlite. |
| SMTP_URL, MAIL_FROM, MAIL_TO | Optional SMTP transport, sender and recipient for email alerts |
| DISCORD_WEBHOOK | Optional Discord incoming webhook URL |

Keep credentials out of Git. Default access is local and unauthenticated. Set VIEWERS for Basic authentication and use HTTPS behind a trusted reverse proxy for any non-local deployment. Preserve Host and WebSocket upgrade headers. Only use dedicated health endpoints that are safe to request repeatedly. Initial failure and subsequent state changes trigger alerts. Delivery is best effort with no retry queue.

## Docker

```sh
docker build -t pulse .
docker run --rm -p 127.0.0.1:8080:8080 --env-file .env -v pulse-data:/data pulse
```

Set VIEWERS in the local .env file before starting the container. The container binds to all internal interfaces, so accounts are required. Loopback URLs inside the container refer to that container.

## API and tests

- GET /api/status returns the current window. GET /api/history returns up to 1,440 checks per service.
- GET /api/incidents groups consecutive failed checks in that larger window. An incident already open at the start has a partial flag.
- /api/stream pushes snapshots via same-origin WebSocket.

Run `npm test` for local HTTP, access control, WebSocket updates, recovery, statistics and a mocked Discord payload. Run `node benchmark.mjs` to measure sampling overhead. One development run on Node 24.24.0 measured a median of 0.468 ms and p95 of 0.685 ms over 100 sequential rounds after 10 warmups, using a loopback HTTP 204 fixture and in-memory SQLite. Real network latency and disk writes are excluded.

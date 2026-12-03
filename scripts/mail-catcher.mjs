import http from "node:http";
import { SMTPServer } from "smtp-server";
import { simpleParser } from "mailparser";

const SMTP_PORT = Number(process.env.SMTP_PORT || 1025);
const HTTP_PORT = Number(process.env.MAIL_CATCHER_HTTP_PORT || 8025);

/** @type {Array<{id: string, from: string, to: string[], subject: string, text: string, html: string, receivedAt: string}>} */
const capturedMessages = [];

export function startMailCatcher({ smtpPort = SMTP_PORT, httpPort = HTTP_PORT } = {}) {
  const smtpServer = new SMTPServer({
    authOptional: true,
    disabledCommands: ["STARTTLS"],
    onData(stream, _session, callback) {
      simpleParser(stream)
        .then((parsed) => {
          const toList = Array.isArray(parsed.to)
            ? parsed.to.flatMap((t) => t.value.map((v) => v.address || ""))
            : parsed.to?.value.map((v) => v.address || "") || [];
          capturedMessages.unshift({
            id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
            from: parsed.from?.text || "",
            to: toList.filter(Boolean),
            subject: parsed.subject || "(no subject)",
            text: parsed.text || "",
            html: typeof parsed.html === "string" ? parsed.html : "",
            receivedAt: new Date().toISOString(),
          });
          if (capturedMessages.length > 200) capturedMessages.length = 200;
          callback();
        })
        .catch((err) => callback(err));
    },
  });

  const httpServer = http.createServer((req, res) => {
    const url = new URL(req.url || "/", `http://localhost:${httpPort}`);
    if (url.pathname === "/api/messages" && req.method === "GET") {
      res.writeHead(200, { "Content-Type": "application/json; charset=utf-8" });
      res.end(JSON.stringify({ total: capturedMessages.length, messages: capturedMessages }));
      return;
    }
    if (url.pathname === "/api/messages" && req.method === "DELETE") {
      capturedMessages.length = 0;
      res.writeHead(200, { "Content-Type": "application/json; charset=utf-8" });
      res.end(JSON.stringify({ cleared: true }));
      return;
    }
    const rows = capturedMessages
      .map(
        (m) => `
      <div style="border:1px solid #cbd5e1;border-radius:8px;padding:12px;margin-bottom:12px;background:#fff">
        <div style="display:flex;justify-content:space-between;font-size:12px;color:#475569;margin-bottom:6px">
          <span><strong>To:</strong> ${escapeHtml(m.to.join(", "))} | <strong>From:</strong> ${escapeHtml(m.from)}</span>
          <span>${escapeHtml(m.receivedAt)}</span>
        </div>
        <div style="font-weight:600;color:#0f172a;margin-bottom:8px">${escapeHtml(m.subject)}</div>
        <pre style="white-space:pre-wrap;font-family:system-ui,sans-serif;font-size:13px;background:#f8fafc;padding:10px;border-radius:6px;margin:0">${escapeHtml(m.text)}</pre>
      </div>`
      )
      .join("");

    res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
    res.end(`<!doctype html>
<html>
<head><meta charset="utf-8"><title>Patrex Local Mail Catcher</title></head>
<body style="font-family:system-ui,sans-serif;background:#f1f5f9;margin:0;padding:24px;color:#0f172a">
  <div style="max-width:920px;margin:0 auto">
    <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:16px">
      <div>
        <h1 style="margin:0;font-size:20px">Patrex Local Mail Catcher</h1>
        <p style="margin:4px 0 0;color:#475569;font-size:13px">SMTP listening on port ${smtpPort} — ${capturedMessages.length} captured message(s)</p>
      </div>
      <div>
        <button onclick="location.reload()" style="padding:8px 12px;border-radius:6px;border:1px solid #cbd5e1;background:#fff;cursor:pointer">Refresh</button>
        <button onclick="fetch('/api/messages',{method:'DELETE'}).then(()=>location.reload())" style="padding:8px 12px;border-radius:6px;border:none;background:#0f172a;color:#fff;cursor:pointer">Clear</button>
      </div>
    </div>
    ${rows || '<div style="padding:24px;background:#fff;border-radius:8px;border:1px solid #cbd5e1;color:#64748b">No emails captured yet.</div>'}
  </div>
</body>
</html>`);
  });

  return new Promise((resolve) => {
    smtpServer.listen(smtpPort, "127.0.0.1", () => {
      httpServer.listen(httpPort, "127.0.0.1", () => {
        console.log(`[mail-catcher] SMTP :${smtpPort}, Web UI http://localhost:${httpPort}`);
        resolve({
          stop: () =>
            Promise.all([
              new Promise((r) => smtpServer.close(() => r())),
              new Promise((r) => httpServer.close(() => r())),
            ]),
        });
      });
    });
  });
}

function escapeHtml(str) {
  return String(str)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

if (import.meta.url === `file://${process.argv[1]}` || process.argv[1]?.endsWith("mail-catcher.mjs")) {
  startMailCatcher().catch((err) => {
    console.error("[mail-catcher] failed:", err);
    process.exit(1);
  });
}

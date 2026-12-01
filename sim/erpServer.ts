/** ERP-Mock als HTTP-Server: http://localhost:4010/wp-json/lw16/v1/lager */
import { createServer } from "node:http";
import { ErpMock } from "./erpMock";

export async function erpServerStarten(port = Number(process.env.SIM_ERP_PORT ?? 4010), mock = ErpMock.beispiel()) {
  const server = createServer((req, res) => {
    let text = "";
    req.on("data", (c) => (text += c));
    req.on("end", () => {
      const headers: Record<string, string> = {};
      for (const [k, v] of Object.entries(req.headers)) if (typeof v === "string") headers[k] = v;
      let body: unknown;
      try {
        body = text ? JSON.parse(text) : undefined;
      } catch {
        res.writeHead(400).end();
        return;
      }
      const a = mock.handle(req.method ?? "GET", req.url ?? "/", headers, body);
      if (a === "netzwerk") {
        req.socket.destroy();
        return;
      }
      console.log(`[erp] ${req.method} ${req.url} → ${a.status}`);
      res.writeHead(a.status, { "content-type": "application/json; charset=utf-8", ...a.headers });
      res.end(a.status === 304 || a.body == null ? undefined : JSON.stringify(a.body));
    });
  });
  await new Promise<void>((r) => server.listen(port, r));
  console.log(`[erp] Mock auf http://localhost:${port}/wp-json/lw16/v1/lager (Benutzer lagerhub / geheim)`);
  return { server, mock };
}

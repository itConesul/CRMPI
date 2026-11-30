import { parse } from "node:url";

import { describe, expect, it } from "vitest";

import { endpointPermitido } from "./endpoint-permitido";

describe("endpointPermitido", () => {
  it.each([
    "https://fcm.googleapis.com/fcm/send/abc:APA91bE_-x",
    "https://updates.push.services.mozilla.com/wpush/v2/gAAAAAB",
    "https://wns2-par02p.notify.windows.com/w/?token=BQYAAA%2b%3d",
    "https://web.push.apple.com/QGsY",
  ])("aceita o serviço de push %s", (url) => {
    expect(endpointPermitido(url, "")).toBe(url);
  });

  it.each([
    "https://10.0.0.5:8443/admin",
    "https://127.0.0.1/x",
    "https://localhost/x",
    "https://[::1]/x",
    "https://site-qualquer.com/coletar",
    "https://fcm.googleapis.com:8443/x",
    "http://fcm.googleapis.com/x",
    "https://usuario:senha@fcm.googleapis.com/x",
    "https://fcm.googleapis.com@site-qualquer.com/x",
    "https://fcm.googleapis.com.exemplo.com/x",
    "https://xfcm.googleapis.com/x",
    "https://notify.windows.com.exemplo.com/x",
    "https://evilpush.apple.com/x",
    "https://site-qualquer.com\@fcm.googleapis.com/x",
    "https://fcm.googleapis.com\.site-qualquer.com/x",
    "https:\\fcm.googleapis.com/x",
    " https://fcm.googleapis.com/x",
    "https://fcm.googleapis.com/x\n",
    "https://fcm%2egoogleapis%2ecom/x",
    "não é url",
    "",
  ])("recusa %j", (url) => {
    expect(endpointPermitido(url, "")).toBeNull();
  });

  it("o que é aceito chega ao mesmo host no parser que a biblioteca de envio usa", () => {
    const saida = endpointPermitido("https://FCM.googleapis.com:443/fcm/send/a", "")!;
    expect(saida).toBe("https://fcm.googleapis.com/fcm/send/a");
    expect(parse(saida).hostname).toBe("fcm.googleapis.com");
    expect(parse(saida).port).toBeNull();
  });

  describe("hosts acrescentados por quem opera", () => {
    const extras = " push.exemplo.test , 127.0.0.1:8443";

    it("libera o host, na porta padrão", () => {
      expect(endpointPermitido("https://push.exemplo.test/a", extras)).not.toBeNull();
      expect(endpointPermitido("https://push.exemplo.test:9000/a", extras)).toBeNull();
    });

    it("libera host:porta só naquela porta", () => {
      expect(endpointPermitido("https://127.0.0.1:8443/a", extras)).not.toBeNull();
      expect(endpointPermitido("https://127.0.0.1/a", extras)).toBeNull();
      expect(endpointPermitido("https://127.0.0.1:9000/a", extras)).toBeNull();
    });

    it("não libera subdomínio nem http", () => {
      expect(endpointPermitido("https://a.push.exemplo.test/a", extras)).toBeNull();
      expect(endpointPermitido("http://push.exemplo.test/a", extras)).toBeNull();
    });
  });
});

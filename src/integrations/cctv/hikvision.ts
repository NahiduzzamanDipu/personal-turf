import { createWriteStream } from "node:fs";
import { mkdir } from "node:fs/promises";
import path from "node:path";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { randomUUID } from "node:crypto";
import { buildDigestHeader, parseDigestChallenge } from "./digest";
import { recordApiCall } from "../http";
import { TZ_OFFSET_MIN } from "@/lib/time";
import type { DeviceInfo, HikvisionProviderInterface, NvrCapabilities, NvrConnection, RecordingSegment } from "./types";

/** Minimal tag extractor — ISAPI responses are simple, namespaced XML. */
export function xmlTag(xml: string, tag: string): string | undefined {
  const m = xml.match(new RegExp(`<(?:\\w+:)?${tag}(?:\\s[^>]*)?>([\\s\\S]*?)</(?:\\w+:)?${tag}>`));
  return m?.[1].trim();
}

export function xmlBlocks(xml: string, tag: string): string[] {
  return [...xml.matchAll(new RegExp(`<(?:\\w+:)?${tag}(?:\\s[^>]*)?>([\\s\\S]*?)</(?:\\w+:)?${tag}>`, "g"))].map((m) => m[1]);
}

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

/**
 * Many Hikvision NVRs interpret search times as device-local time even though the
 * format carries a trailing "Z". `timeMode: "local"` (default) sends Asia/Dhaka wall time.
 */
export function isapiTime(d: Date, mode: "local" | "utc" = "local") {
  const t = mode === "local" ? new Date(d.getTime() + TZ_OFFSET_MIN * 60_000) : d;
  return t.toISOString().replace(/\.\d{3}Z$/, "Z");
}

export function buildSearchXml(trackId: number, start: Date, end: Date, mode: "local" | "utc", position = 0) {
  return `<?xml version="1.0" encoding="UTF-8"?>
<CMSearchDescription>
  <searchID>${randomUUID().toUpperCase()}</searchID>
  <trackIDList><trackID>${trackId}</trackID></trackIDList>
  <timeSpanList><timeSpan><startTime>${isapiTime(start, mode)}</startTime><endTime>${isapiTime(end, mode)}</endTime></timeSpan></timeSpanList>
  <maxResults>50</maxResults>
  <searchResultPostion>${position}</searchResultPostion>
  <metadataList><metadataDescriptor>//recordType.meta.std-cgi.com</metadataDescriptor></metadataList>
</CMSearchDescription>`;
}

export class HikvisionClient implements HikvisionProviderInterface {
  constructor(private c: NvrConnection, private integrationKey = "cctv.hikvision") {}

  private base() {
    return `${this.c.protocol}://${this.c.host}:${this.c.port}`;
  }

  /** Performs a request with HTTP Digest auth (challenge → retry). Credentials never leave the server. */
  async request(method: string, uri: string, body?: string, opts: { raw?: boolean; timeoutMs?: number } = {}): Promise<Response> {
    const url = this.base() + uri;
    const started = Date.now();
    const timeoutMs = opts.timeoutMs ?? this.c.timeoutMs ?? 8000;
    const doFetch = async (auth?: string) => {
      const ctl = new AbortController();
      const t = setTimeout(() => ctl.abort(), timeoutMs);
      try {
        return await fetch(url, {
          method,
          body,
          headers: { ...(body ? { "Content-Type": "application/xml" } : {}), ...(auth ? { Authorization: auth } : {}) },
          signal: ctl.signal,
          cache: "no-store",
        });
      } finally {
        clearTimeout(t);
      }
    };
    let res: Response | null = null;
    let error: string | undefined;
    try {
      res = await doFetch();
      if (res.status === 401) {
        const challenge = res.headers.get("www-authenticate") ?? "";
        await res.body?.cancel();
        if (/^Digest/i.test(challenge)) {
          res = await doFetch(buildDigestHeader({ username: this.c.username, password: this.c.password, method, uri, challenge: parseDigestChallenge(challenge) }));
        } else if (/^Basic/i.test(challenge)) {
          res = await doFetch(`Basic ${Buffer.from(`${this.c.username}:${this.c.password}`).toString("base64")}`);
        }
      }
      if (!res.ok) error = res.status === 401 ? "Authentication failed (check NVR username/password)" : `HTTP ${res.status}`;
    } catch (e: any) {
      error = e?.name === "AbortError" ? `NVR did not respond within ${timeoutMs}ms (offline?)` : `Cannot reach NVR: ${e?.cause?.code ?? e?.message ?? e}`;
    }
    await recordApiCall(this.integrationKey, {
      action: uri.split("?")[0],
      method,
      endpoint: `${this.c.protocol}://${this.c.host}:${this.c.port}${uri.split("?")[0]}`,
      statusCode: res?.status ?? null,
      durationMs: Date.now() - started,
      success: !error,
      error,
      requestId: randomUUID(),
      retryCount: 0,
    });
    if (error) {
      await res?.body?.cancel().catch(() => {});
      const err = new Error(error) as Error & { status?: number };
      err.status = res?.status;
      throw err;
    }
    return res!;
  }

  private async getText(uri: string) {
    const res = await this.request("GET", uri);
    return res.text();
  }

  async getDeviceInfo(): Promise<DeviceInfo> {
    const xml = await this.getText("/ISAPI/System/deviceInfo");
    return {
      deviceName: xmlTag(xml, "deviceName"),
      model: xmlTag(xml, "model"),
      serialNumber: xmlTag(xml, "serialNumber"),
      firmwareVersion: xmlTag(xml, "firmwareVersion"),
    };
  }

  async listChannels() {
    // NVRs expose IP cameras via InputProxy; DVRs/analog via Video inputs. Try both.
    for (const uri of ["/ISAPI/ContentMgmt/InputProxy/channels", "/ISAPI/System/Video/inputs/channels"]) {
      try {
        const xml = await this.getText(uri);
        const blocks = [...xmlBlocks(xml, "InputProxyChannel"), ...xmlBlocks(xml, "VideoInputChannel")];
        const list = blocks
          .map((b) => ({ channelNo: Number(xmlTag(b, "id")), name: xmlTag(b, "name") ?? `Camera ${xmlTag(b, "id")}` }))
          .filter((c) => Number.isFinite(c.channelNo) && c.channelNo > 0);
        if (list.length) return list;
      } catch (e: any) {
        if (!(e?.status === 404 || e?.status === 403)) throw e;
      }
    }
    return [];
  }

  async detectCapabilities(): Promise<NvrCapabilities> {
    const caps: NvrCapabilities = { deviceInfo: false, channelList: false, recordSearch: false, download: false, notes: [], timeMode: this.c.timeMode ?? "local" };
    try {
      await this.getDeviceInfo();
      caps.deviceInfo = true;
    } catch (e: any) {
      caps.notes.push(`deviceInfo: ${e.message}`);
      if (e?.status === 401 || /reach|respond/.test(e.message)) return caps; // no point probing further
    }
    try {
      caps.channelList = (await this.listChannels()).length > 0;
      if (!caps.channelList) caps.notes.push("No channels returned");
    } catch (e: any) {
      caps.notes.push(`channels: ${e.message}`);
    }
    try {
      const xml = await this.getText("/ISAPI/ContentMgmt/capabilities");
      caps.recordSearch = true; // ContentMgmt present ⇒ CMSearch is standard on recording devices
      const dl = xmlTag(xml, "isSupportDownloadByTime") ?? xmlTag(xml, "isSupportDownload");
      caps.download = dl ? dl === "true" : true;
      if (!dl) caps.notes.push("Download capability flag not advertised; will attempt and fall back to admin-assisted export on failure");
    } catch (e: any) {
      caps.notes.push(`ContentMgmt capabilities: ${e.message}`);
    }
    return caps;
  }

  async searchRecordings(channelNo: number, start: Date, end: Date): Promise<RecordingSegment[]> {
    const trackId = channelNo * 100 + 1; // main stream
    const out: RecordingSegment[] = [];
    for (let pos = 0, guard = 0; guard < 10; guard++) {
      const res = await this.request("POST", "/ISAPI/ContentMgmt/search", buildSearchXml(trackId, start, end, this.c.timeMode ?? "local", pos));
      const xml = await res.text();
      const items = xmlBlocks(xml, "searchMatchItem");
      for (const it of items) {
        const uri = xmlTag(it, "playbackURI");
        if (!uri) continue;
        out.push({ trackId, startTime: xmlTag(it, "startTime") ?? "", endTime: xmlTag(it, "endTime") ?? "", playbackURI: uri.replace(/&amp;/g, "&") });
      }
      const status = xmlTag(xml, "responseStatusStrg");
      if (status !== "MORE" || !items.length) break;
      pos += items.length;
    }
    return out;
  }

  async downloadSegment(playbackURI: string, destPath: string) {
    const body = `<?xml version="1.0" encoding="UTF-8"?><downloadRequest><playbackURI>${esc(playbackURI)}</playbackURI></downloadRequest>`;
    const res = await this.request("POST", "/ISAPI/ContentMgmt/download", body, { timeoutMs: 10 * 60_000 });
    if (!res.body) throw new Error("Empty download response");
    await mkdir(path.dirname(destPath), { recursive: true });
    let bytes = 0;
    const counter = new TransformStream<Uint8Array, Uint8Array>({
      transform(chunk, ctl) {
        bytes += chunk.byteLength;
        ctl.enqueue(chunk);
      },
    });
    await pipeline(Readable.fromWeb(res.body.pipeThrough(counter) as any), createWriteStream(destPath));
    if (bytes < 1024) throw new Error("Device returned an empty or invalid clip");
    return { bytes, contentType: res.headers.get("content-type") ?? "video/mp4" };
  }
}

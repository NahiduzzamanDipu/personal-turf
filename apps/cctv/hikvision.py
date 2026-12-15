"""Hikvision ISAPI client (HTTP Digest auth).

Endpoints used: /ISAPI/System/deviceInfo, /ISAPI/ContentMgmt/InputProxy/channels (NVR) or
/ISAPI/System/Video/inputs/channels (DVR), /ISAPI/ContentMgmt/capabilities,
POST /ISAPI/ContentMgmt/search (CMSearchDescription), POST /ISAPI/ContentMgmt/download.
Support varies by model/firmware, so capabilities are detected per device and the footage
workflow falls back to admin-assisted export when automatic export is not available.
"""
import re
import time
import uuid
from datetime import datetime, timedelta
from pathlib import Path
from xml.sax.saxutils import escape

import requests
from requests.auth import HTTPDigestAuth

from apps.integrations.http import record

KEY = "cctv.hikvision"


def xml_tag(xml: str, tag: str) -> str | None:
    escaped = re.escape(tag)
    m = re.search(rf"<(?:\w+:)?{escaped}(?:\s[^>]*)?>([\s\S]*?)</(?:\w+:)?{escaped}>", xml)
    return m.group(1).strip() if m else None


def xml_blocks(xml: str, tag: str) -> list[str]:
    escaped = re.escape(tag)
    return [m.group(1) for m in re.finditer(rf"<(?:\w+:)?{escaped}(?:\s[^>]*)?>([\s\S]*?)</(?:\w+:)?{escaped}>", xml)]


def isapi_time(dt: datetime, mode: str = "local") -> str:
    """Many NVRs read search times as device-local even with a trailing Z; 'local' sends Dhaka wall time."""
    t = dt + timedelta(hours=6) if mode == "local" else dt
    return t.strftime("%Y-%m-%dT%H:%M:%SZ")


def search_xml(track_id: int, start: datetime, end: datetime, mode: str, position: int = 0) -> str:
    return (
        '<?xml version="1.0" encoding="UTF-8"?><CMSearchDescription>'
        f"<searchID>{str(uuid.uuid4()).upper()}</searchID>"
        f"<trackIDList><trackID>{track_id}</trackID></trackIDList>"
        f"<timeSpanList><timeSpan><startTime>{isapi_time(start, mode)}</startTime><endTime>{isapi_time(end, mode)}</endTime></timeSpan></timeSpanList>"
        f"<maxResults>50</maxResults><searchResultPostion>{position}</searchResultPostion>"
        "<metadataList><metadataDescriptor>//recordType.meta.std-cgi.com</metadataDescriptor></metadataList>"
        "</CMSearchDescription>"
    )


class NvrError(Exception):
    def __init__(self, msg, status=None):
        super().__init__(msg)
        self.status = status


class HikvisionClient:
    def __init__(self, host, port, protocol, username, password, time_mode="local", timeout=8):
        self.base = f"{protocol}://{host}:{port}"
        self.auth = HTTPDigestAuth(username, password)
        self.time_mode, self.timeout = time_mode, timeout

    def request(self, method, uri, body=None, stream=False, timeout=None) -> requests.Response:
        started = time.monotonic()
        err, resp = None, None
        try:
            resp = requests.request(method, self.base + uri, data=body.encode() if body else None, auth=self.auth, stream=stream, verify=False,
                                    headers={"Content-Type": "application/xml"} if body else None, timeout=timeout or self.timeout)
            if resp.status_code == 401:
                err = "Authentication failed (check NVR username/password)"
            elif not resp.ok:
                err = f"HTTP {resp.status_code}"
        except requests.Timeout:
            err = f"NVR did not respond within {timeout or self.timeout}s (offline?)"
        except requests.RequestException as e:
            err = f"Cannot reach NVR: {e.__class__.__name__}"
        record(KEY, action=uri.split("?")[0], method=method, endpoint=self.base + uri.split("?")[0], status=resp.status_code if resp is not None else None,
               duration_ms=int((time.monotonic() - started) * 1000), success=err is None, error=err)
        if err:
            raise NvrError(err, resp.status_code if resp is not None else None)
        return resp

    def device_info(self) -> dict:
        x = self.request("GET", "/ISAPI/System/deviceInfo").text
        return {k: xml_tag(x, k) for k in ("deviceName", "model", "serialNumber", "firmwareVersion")}

    def channels(self) -> list[dict]:
        for uri in ("/ISAPI/ContentMgmt/InputProxy/channels", "/ISAPI/System/Video/inputs/channels"):
            try:
                x = self.request("GET", uri).text
            except NvrError as e:
                if e.status in (403, 404):
                    continue
                raise
            out = []
            for b in xml_blocks(x, "InputProxyChannel") + xml_blocks(x, "VideoInputChannel"):
                cid = xml_tag(b, "id")
                if cid and cid.isdigit():
                    out.append({"channel_no": int(cid), "name": xml_tag(b, "name") or f"Camera {cid}"})
            if out:
                return out
        return []

    def capabilities(self) -> dict:
        caps = {"deviceInfo": False, "channelList": False, "recordSearch": False, "download": False, "notes": []}
        try:
            self.device_info()
            caps["deviceInfo"] = True
        except NvrError as e:
            caps["notes"].append(f"deviceInfo: {e}")
            if e.status == 401 or "reach" in str(e) or "respond" in str(e):
                return caps
        try:
            caps["channelList"] = bool(self.channels())
            if not caps["channelList"]:
                caps["notes"].append("No channels returned")
        except NvrError as e:
            caps["notes"].append(f"channels: {e}")
        try:
            x = self.request("GET", "/ISAPI/ContentMgmt/capabilities").text
            caps["recordSearch"] = True
            flag = xml_tag(x, "isSupportDownloadByTime") or xml_tag(x, "isSupportDownload")
            caps["download"] = flag == "true" if flag else True
            if not flag:
                caps["notes"].append("Download flag not advertised; will attempt and fall back to admin-assisted export on failure")
        except NvrError as e:
            caps["notes"].append(f"ContentMgmt capabilities: {e}")
        return caps

    def search(self, channel_no: int, start: datetime, end: datetime) -> list[dict]:
        if start >= end:
            return []
        track = channel_no * 100 + 1
        out, pos = [], 0
        for _ in range(10):
            x = self.request("POST", "/ISAPI/ContentMgmt/search", search_xml(track, start, end, self.time_mode, pos)).text
            items = xml_blocks(x, "searchMatchItem")
            for it in items:
                uri = xml_tag(it, "playbackURI")
                if uri:
                    out.append({"track": track, "start": xml_tag(it, "startTime"), "end": xml_tag(it, "endTime"), "uri": uri.replace("&amp;", "&")})
            if xml_tag(x, "responseStatusStrg") != "MORE" or not items:
                break
            pos += len(items)
        return out

    def download(self, playback_uri: str, dest: Path) -> tuple[int, str]:
        body = f'<?xml version="1.0" encoding="UTF-8"?><downloadRequest><playbackURI>{escape(playback_uri)}</playbackURI></downloadRequest>'
        resp = self.request("POST", "/ISAPI/ContentMgmt/download", body, stream=True, timeout=600)
        dest.parent.mkdir(parents=True, exist_ok=True)
        size = 0
        with open(dest, "wb") as f:
            for chunk in resp.iter_content(1024 * 256):
                size += len(chunk)
                f.write(chunk)
        if size < 1024:
            dest.unlink(missing_ok=True)
            raise NvrError("Device returned an empty or invalid clip")
        return size, resp.headers.get("content-type", "video/mp4")


def narrow_uri(uri: str, start: datetime, end: datetime, mode: str) -> str:
    """playbackURI usually carries starttime/endtime; narrow them to the requested window."""
    fmt = lambda d: isapi_time(d, mode).replace("-", "").replace(":", "")  # noqa: E731
    if not re.search(r"starttime=", uri, re.I):
        return uri
    uri = re.sub(r"(?i)starttime=[^&]*", f"starttime={fmt(start)}", uri)
    return re.sub(r"(?i)endtime=[^&]*", f"endtime={fmt(end)}", uri)

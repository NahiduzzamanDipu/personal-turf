"""SMS provider interface + BulkSMSBD adapter.

BulkSMSBD publishes its API reference only inside the customer panel, so this adapter does not
hard-code endpoints or response codes: the operator enters the send URL, optional balance URL,
sender ID and success codes in Admin → API & Integrations. The request uses the parameter names
from BulkSMSBD's panel documentation (api_key, senderid, number, message, type); adjust PARAMS
if your account's docs differ.
"""
import json
import re
from dataclasses import dataclass

from apps.core.utils import msisdn

from .http import logged_request
from .registry import load

PARAMS = {"api_key": "api_key", "sender": "senderid", "number": "number", "message": "message", "type": "type"}


@dataclass
class SendResult:
    ok: bool
    message_id: str | None = None
    error: str = ""
    retryable: bool = False
    raw: str = ""


class SMSProvider:
    name = "base"

    def send(self, to: str, message: str) -> SendResult:  # pragma: no cover - interface
        raise NotImplementedError

    def balance(self):
        return None

    def health_check(self):
        return True, "OK"


def parse_response(text: str, success_codes: list) -> SendResult:
    raw = (text or "").strip()
    if not raw:
        return SendResult(False, error="BulkSMSBD returned an empty response", retryable=True, raw=raw)
    code = message_id = message = None
    try:
        j = json.loads(raw)
        for k in ("response_code", "code", "status"):
            if isinstance(j, dict) and j.get(k) not in (None, ""):
                code = str(j[k])
                break
        if isinstance(j, dict):
            message_id = j.get("message_id") or j.get("messageId")
            message = j.get("success_message") or j.get("error_message") or j.get("message")
        else:
            code = str(j)
    except json.JSONDecodeError:
        m = re.search(r"\b(\d{3,4})\b", raw)
        code = m.group(1) if m else None
        message = raw[:200]
    if code and code in success_codes:
        return SendResult(True, str(message_id) if message_id else None, raw=raw)
    if not success_codes:
        return SendResult(False, error="Success codes not configured for BulkSMSBD; cannot confirm delivery", raw=raw)
    retryable = not code or code.startswith("5")
    detail = (f" (code {code})" if code else "") + (f": {message}" if message else "")
    return SendResult(False, error=f"BulkSMSBD rejected the message{detail}", retryable=retryable, raw=raw)


class BulkSmsBd(SMSProvider):
    name = "BulkSMSBD"

    def __init__(self, send_url, sender_id, api_key, success_codes, balance_url=None, msg_type=None, timeout_ms=10000):
        self.send_url, self.sender_id, self.api_key = send_url, sender_id, api_key
        self.success_codes, self.balance_url, self.msg_type, self.timeout_ms = success_codes, balance_url, msg_type, timeout_ms

    def send(self, to, message):
        data = {PARAMS["api_key"]: self.api_key, PARAMS["sender"]: self.sender_id, PARAMS["number"]: msisdn(to), PARAMS["message"]: message}
        if self.msg_type:
            data[PARAMS["type"]] = self.msg_type
        r = logged_request("sms.bulksmsbd", "send", "POST", self.send_url, data=data, timeout_ms=self.timeout_ms,
                           log_body={"number": msisdn(to), "senderid": self.sender_id, "length": len(message)})
        if r.status is None or r.status >= 500:
            return SendResult(False, error=r.error or "Network error", retryable=True)
        return parse_response(r.text, self.success_codes)

    def balance(self):
        if not self.balance_url:
            return None
        r = logged_request("sms.bulksmsbd", "balance", "GET", self.balance_url, params={PARAMS["api_key"]: self.api_key}, timeout_ms=self.timeout_ms)
        if not r.ok:
            return {"ok": False, "error": r.error}
        try:
            j = json.loads(r.text)
            if isinstance(j, dict):
                if "balance" not in j and "Balance" not in j:
                    return {"ok": False, "error": str(j.get("error_message") or j.get("error") or "Invalid balance response")[:120]}
                val = j.get("balance") if "balance" in j else j.get("Balance")
            else:
                val = j
            return {"ok": True, "balance": str(val)[:60]}
        except json.JSONDecodeError:
            text = r.text.strip()
            if not text:
                return {"ok": False, "error": "Empty balance response"}
            return {"ok": True, "balance": text[:60]}

    def health_check(self):
        b = self.balance()
        if b is None:
            return True, "Configured. Add the balance URL for live health checks, or send a test SMS."
        return (True, f"Connected. Balance: {b['balance']}") if b["ok"] else (False, b["error"])


def get_sms_provider():
    i = load("sms.bulksmsbd")
    if not i or not i["enabled"]:
        return None
    c, s = i["config"], i["secrets"]
    if not c.get("sendUrl") or not c.get("senderId") or not s.get("apiKey"):
        return None
    codes = [x.strip() for x in (c.get("successCodes") or "").split(",") if x.strip()]
    return BulkSmsBd(c["sendUrl"], c["senderId"], s["apiKey"], codes, c.get("balanceUrl") or None, c.get("type") or None, i["timeout_ms"])

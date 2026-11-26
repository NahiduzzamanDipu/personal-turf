"""Payment provider interface. Manual methods (cash / send-money with TrxID) are fully working.
The bKash Tokenized Checkout adapter is intentionally not implemented beyond the interface:
endpoints, headers and the grant-token flow must come from the official merchant guide."""


class PaymentProvider:
    key = "base"

    def is_available(self) -> bool:
        return False

    def create_checkout(self, booking_code: str, amount: int, callback_url: str):
        raise NotImplementedError

    def verify(self, provider_ref: str) -> dict:
        raise NotImplementedError


class ManualProvider(PaymentProvider):
    key = "payment.manual"

    def is_available(self):
        return True

    def create_checkout(self, booking_code, amount, callback_url):
        return None  # customer pays out of band and submits a TrxID

    def verify(self, provider_ref):
        return {"status": "PENDING"}  # staff verify in the panel


class BkashProvider(PaymentProvider):
    key = "payment.bkash"

    def is_available(self):
        return False  # enable once the official adapter is implemented with merchant credentials

    def create_checkout(self, booking_code, amount, callback_url):
        raise RuntimeError("bKash gateway is awaiting merchant credentials and official integration docs")

    def verify(self, provider_ref):
        raise RuntimeError("bKash gateway is awaiting merchant credentials and official integration docs")

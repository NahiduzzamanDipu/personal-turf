from django import forms

from .base import JsonListField

TYPES = [("TURF", "TURF"), ("GAMING", "GAMING")]
PAYMENT_METHODS = [(s, s) for s in ["CASH", "BKASH", "NAGAD", "ROCKET", "BANK", "CARD", "GATEWAY", "OTHER"]]


class SelectionForm(forms.Form):
    type = forms.ChoiceField(choices=TYPES)
    resourceId = forms.CharField(max_length=32)
    date = forms.DateField()
    slotStarts = JsonListField(max_items=24, required=True)


class HoldForm(SelectionForm):
    previousToken = forms.CharField(max_length=64, required=False)


class QuoteForm(SelectionForm):
    couponCode = forms.CharField(max_length=40, required=False)
    phone = forms.CharField(max_length=20, required=False)
    gameId = forms.CharField(max_length=32, required=False)


class CustomerForm(forms.Form):
    name = forms.CharField(min_length=2, max_length=80, error_messages={"min_length": "Enter your name", "required": "Enter your name"})
    phone = forms.CharField(min_length=10, max_length=20, error_messages={"required": "Enter your mobile number"})
    email = forms.EmailField(max_length=120, required=False)


class BookingForm(QuoteForm):
    players = forms.IntegerField(min_value=1, max_value=30, required=False)
    paymentMethod = forms.ChoiceField(choices=PAYMENT_METHODS)
    paymentReference = forms.CharField(max_length=64, required=False)
    customerNote = forms.CharField(max_length=500, required=False)
    holdToken = forms.CharField(max_length=64, required=False)
    source = forms.ChoiceField(choices=[(s, s) for s in ["WEB", "ADMIN", "PHONE", "WALK_IN", "API"]], required=False)
    initialStatus = forms.ChoiceField(choices=[(s, s) for s in ["PENDING", "CONFIRMED", "RESERVED"]], required=False)


class LookupForm(forms.Form):
    code = forms.CharField(min_length=4, max_length=20)
    phone = forms.CharField(max_length=20)


class RescheduleForm(forms.Form):
    access = forms.CharField(max_length=400, required=False)
    date = forms.DateField()
    slotStarts = JsonListField(max_items=24, required=True)
    resourceId = forms.CharField(max_length=32, required=False)


class FootageForm(forms.Form):
    access = forms.CharField(max_length=400, required=False)
    segment = forms.ChoiceField(choices=[(s, s) for s in ["FULL", "FIRST_HALF", "SECOND_HALF", "CUSTOM"]])
    customStart = forms.DateTimeField(required=False)
    customEnd = forms.DateTimeField(required=False)
    channelIds = JsonListField(max_items=8, required=False)
    note = forms.CharField(max_length=500, required=False)


class ContactForm(forms.Form):
    name = forms.CharField(min_length=2, max_length=80)
    phone = forms.CharField(max_length=20)
    email = forms.EmailField(max_length=120, required=False)
    message = forms.CharField(min_length=5, max_length=2000)


class EventRegisterForm(forms.Form):
    name = forms.CharField(min_length=2, max_length=80)
    phone = forms.CharField(max_length=20)
    teamName = forms.CharField(max_length=80, required=False)
    members = forms.CharField(max_length=1000, required=False)


class StatusForm(forms.Form):
    to = forms.ChoiceField(choices=[(s, s) for s in ["PENDING", "AWAITING_PAYMENT", "CONFIRMED", "RESERVED", "CHECKED_IN", "IN_PROGRESS", "COMPLETED", "CANCELLED", "REJECTED", "NO_SHOW", "REFUND_PENDING", "REFUNDED"]])
    note = forms.CharField(max_length=500, required=False)


class PaymentForm(forms.Form):
    amount = forms.IntegerField(min_value=1)
    method = forms.ChoiceField(choices=PAYMENT_METHODS)
    transactionId = forms.CharField(max_length=64, required=False)
    note = forms.CharField(max_length=300, required=False)

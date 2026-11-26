from django import forms
from django.contrib.auth.password_validation import validate_password

from apps.core.utils import normalize_bd_phone

from .models import User


class LoginForm(forms.Form):
    identifier = forms.CharField(label="Email or mobile", max_length=120)
    password = forms.CharField(widget=forms.PasswordInput, max_length=200)


class RegisterForm(forms.Form):
    name = forms.CharField(label="Full name", min_length=2, max_length=80)
    phone = forms.CharField(label="Mobile number", max_length=20, help_text="Used for booking SMS and sign-in")
    email = forms.EmailField(label="Email (optional)", required=False, max_length=120)
    password = forms.CharField(widget=forms.PasswordInput, min_length=8, max_length=200, help_text="At least 8 characters")

    def clean_phone(self):
        p = normalize_bd_phone(self.cleaned_data["phone"])
        if not p:
            raise forms.ValidationError("Enter a valid Bangladesh mobile number (01XXXXXXXXX)")
        if User.objects.filter(phone=p).exists():
            raise forms.ValidationError("An account with this phone already exists. Please sign in.")
        return p

    def clean_email(self):
        e = (self.cleaned_data.get("email") or "").lower()
        if e and User.objects.filter(email=e).exists():
            raise forms.ValidationError("An account with this email already exists.")
        return e or None

    def clean_password(self):
        pw = self.cleaned_data["password"]
        validate_password(pw)
        return pw

from django.contrib.auth import authenticate, login, logout
from django.db import transaction
from django.shortcuts import redirect, render
from django.utils.http import url_has_allowed_host_and_scheme
from django.views.decorators.http import require_POST

from apps.core.errors import AppError
from apps.core.services import client_ip, rate_limit

from .forms import LoginForm, RegisterForm
from .models import User


def _next(request, default):
    nxt = request.POST.get("next") or request.GET.get("next")
    return nxt if nxt and url_has_allowed_host_and_scheme(nxt, allowed_hosts={request.get_host()}) else default


def login_view(request):
    if request.user.is_authenticated:
        return redirect("/panel/" if request.user.is_staff_member else "/account/")
    form = LoginForm(request.POST or None)
    error = None
    if request.method == "POST":
        try:
            rate_limit(f"login:{client_ip(request)}", 15, 900)
        except AppError as e:
            error = e.message
        if not error and form.is_valid():
            user = authenticate(request, username=form.cleaned_data["identifier"], password=form.cleaned_data["password"])
            if user:
                login(request, user)
                request.session.cycle_key()
                return redirect(_next(request, "/panel/" if user.is_staff_member else "/account/"))
            error = getattr(request, "login_error", None) or "Invalid credentials"
    return render(request, "web/login.html", {"form": form, "error": error, "next": request.GET.get("next", "")})


def register_view(request):
    if request.user.is_authenticated:
        return redirect("/account/")
    form = RegisterForm(request.POST or None)
    error = None
    if request.method == "POST":
        try:
            rate_limit(f"register:{client_ip(request)}", 5, 3600)
        except AppError as e:
            error = e.message
        if not error and form.is_valid():
            from apps.bookings.models import Customer

            d = form.cleaned_data
            with transaction.atomic():
                user = User.objects.create_user(email=d["email"], phone=d["phone"], password=d["password"], name=d["name"])
                # Link earlier guest bookings made with the same phone.
                cust = Customer.objects.filter(phone=d["phone"]).first()
                if cust and not cust.user_id:
                    cust.user = user
                    cust.email = cust.email or d["email"]
                    cust.save(update_fields=["user", "email"])
                elif not cust:
                    Customer.objects.create(name=d["name"], phone=d["phone"], email=d["email"], user=user)
            login(request, user, backend="apps.accounts.backends.EmailOrPhoneBackend")
            return redirect(_next(request, "/account/"))
    return render(request, "web/register.html", {"form": form, "error": error})


@require_POST
def logout_view(request):
    logout(request)
    return redirect("/")


def password_change_view(request):
    """Any signed-in user (staff or customer) changes their own password. Stored hashed in the
    database; other sessions are signed out, this one stays signed in."""
    from django.contrib import messages
    from django.contrib.auth import update_session_auth_hash
    from django.contrib.auth.forms import PasswordChangeForm

    from apps.core.services import audit

    if not request.user.is_authenticated:
        return redirect(f"/login/?next={request.path}")
    form = PasswordChangeForm(request.user, request.POST or None)
    for f in form.fields.values():
        f.widget.attrs["class"] = "input"
    if request.method == "POST" and form.is_valid():
        user = form.save()
        update_session_auth_hash(request, user)
        _end_other_sessions(user.pk, request.session.session_key)
        audit(user, "user.password_change", "User", user.pk)
        messages.success(request, "Password changed. Use the new password next time you sign in.")
        return redirect("/panel/" if user.is_staff_member else "/account/")
    template = "panel/password_change.html" if request.user.is_staff_member else "web/password_change.html"
    return render(request, template, {"form": form})


def _end_other_sessions(user_id, keep_key):
    from django.contrib.sessions.models import Session
    from django.utils import timezone

    for s in Session.objects.filter(expire_date__gt=timezone.now()).exclude(session_key=keep_key):
        if str(s.get_decoded().get("_auth_user_id")) == str(user_id):
            s.delete()

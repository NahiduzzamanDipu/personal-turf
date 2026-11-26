from django.contrib import messages
from django.core.paginator import Paginator
from django.db import IntegrityError, models
from django.db.models import ProtectedError, Q
from django.http import Http404
from django.shortcuts import get_object_or_404, redirect, render
from django.views.decorators.http import require_POST

from apps.accounts.decorators import staff_required
from apps.bookings.models import Booking
from apps.core.errors import AppError
from apps.core.services import audit

from .crud import ENTITIES, make_form
from .fields import resource_choices
from .nav import GROUPS
from .uploads import save_upload


def _entity(request, key):
    e = ENTITIES.get(key)
    if not e:
        raise Http404
    if not request.user.can(e.permission):
        raise Http404
    return e


def _display(obj, name, e):
    f = obj._meta.get_field(name)
    v = getattr(obj, name)
    if f.choices:
        return getattr(obj, f"get_{name}_display")()
    if name == "resource_id":
        return dict(resource_choices()).get(v, "All")
    return v


@staff_required()
def crud_list(request, key):
    e = _entity(request, key)
    qs = e.model.objects.all()
    q = request.GET.get("q", "").strip()
    if q and e.search:
        cond = Q()
        for s in e.search:
            cond |= Q(**{f"{s}__icontains": q})
        qs = qs.filter(cond)
    filters = []
    for fname in e.filters:
        f = e.model._meta.get_field(fname)
        choices = list(f.choices) if f.choices else [(str(o.pk), str(o)) for o in f.related_model.objects.all()] if f.is_relation else []
        val = request.GET.get(fname, "")
        if val:
            qs = qs.filter(**{f"{fname}_id" if f.is_relation else fname: val})
        filters.append({"name": fname, "label": f.verbose_name.capitalize(), "choices": choices, "value": val})
    page = Paginator(qs, 25).get_page(request.GET.get("page"))
    cols = [(c, e.model._meta.get_field(c)) for c in e.columns]
    rows = [{"obj": o, "cells": [(_display(o, c, e), f) for c, f in cols]} for o in page]
    return render(request, "panel/crud_list.html", {"e": e, "page": page, "rows": rows, "cols": cols, "q": q, "filters": filters, "tabs": GROUPS.get(key, [])})


def _apply_uploads(request, e, obj):
    for fname in e.image_fields:
        files = request.FILES.getlist(f"upload_{fname}")
        if not files:
            continue
        urls = [save_upload(f) for f in files]
        cur = getattr(obj, fname)
        if isinstance(cur, list):
            setattr(obj, fname, (cur + urls)[:20])
        else:
            setattr(obj, fname, urls[-1])


@staff_required()
def crud_edit(request, key, pk=None):
    e = _entity(request, key)
    obj = get_object_or_404(e.model, pk=pk) if pk else None
    Form = make_form(e)
    form = Form(request.POST or None, instance=obj)
    if request.method == "POST" and form.is_valid():
        try:
            inst = form.save(commit=False)
            _apply_uploads(request, e, inst)
            if "resource_ids" in form.cleaned_data:
                inst.resource_ids = list(form.cleaned_data["resource_ids"])
            if hasattr(inst, "code") and e.key == "coupons":
                inst.code = inst.code.strip().upper().replace(" ", "")
            inst.save()
            form.save_m2m()
            audit(request.user, f"{key}.{'update' if obj else 'create'}", e.model.__name__, inst.pk, {"fields": list(form.changed_data)})
            messages.success(request, f"{e.singular} {'updated' if obj else 'created'}")
            return redirect(f"/panel/c/{key}/")
        except AppError as err:
            form.add_error(None, err.message)
        except IntegrityError:
            form.add_error(None, f"Another {e.singular.lower()} already uses one of these unique values (slug / code).")
    image_previews = {f: getattr(obj, f) for f in e.image_fields} if obj else {}
    return render(request, "panel/crud_form.html", {"e": e, "form": form, "obj": obj, "tabs": GROUPS.get(key, []), "image_fields": e.image_fields, "previews": image_previews})


@require_POST
@staff_required()
def crud_delete(request, key, pk):
    e = _entity(request, key)
    obj = get_object_or_404(e.model, pk=pk)
    # Things with booking history are deactivated rather than deleted to keep records intact.
    has_history = False
    if key == "facilities":
        has_history = Booking.objects.filter(type="TURF", resource_id=str(pk)).exists()
    elif key == "setups":
        has_history = Booking.objects.filter(type="GAMING", resource_id=str(pk)).exists()
    elif key == "games":
        has_history = Booking.objects.filter(game_id=pk).exists()
    elif key == "coupons":
        has_history = Booking.objects.filter(coupon_id=pk).exists()
    if has_history:
        if key == "setups":
            obj.status = "INACTIVE"
            obj.save(update_fields=["status"])
        else:
            setattr(obj, e.soft_delete or "is_active", False)
            obj.save()
        audit(request.user, f"{key}.deactivate", e.model.__name__, pk)
        messages.success(request, f"{e.singular} has booking history, so it was deactivated instead of deleted.")
        return redirect(f"/panel/c/{key}/")
    try:
        obj.delete()
        audit(request.user, f"{key}.delete", e.model.__name__, pk)
        messages.success(request, f"{e.singular} deleted")
    except (ProtectedError, models.RestrictedError):
        messages.error(request, f"This {e.singular.lower()} is in use and cannot be deleted. Deactivate it instead.")
    return redirect(f"/panel/c/{key}/")

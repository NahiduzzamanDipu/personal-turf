from functools import wraps

from django.http import Http404
from django.shortcuts import redirect


def staff_required(*perms):
    """Page guard: anonymous → login; non-staff or missing permission → 404 (don't reveal pages)."""

    def deco(view):
        @wraps(view)
        def wrapper(request, *args, **kwargs):
            u = request.user
            if not u.is_authenticated:
                return redirect(f"/login/?next={request.get_full_path()}")
            if not u.is_staff_member or (perms and not u.can(*perms)):
                raise Http404
            return view(request, *args, **kwargs)

        return wrapper

    return deco

from django.urls import path

from . import views as v
from . import views_crud as c
from . import views_ops as o

urlpatterns = [
    path("", v.dashboard),
    path("bookings/", v.bookings),
    path("bookings/export/", v.bookings_export),
    path("bookings/new/", v.booking_new),
    path("bookings/<int:pk>/", v.booking_detail),
    path("calendar/", v.calendar),
    path("gaming/", v.gaming),
    path("customers/", v.customers),
    path("customers/<int:pk>/", v.customer_detail),
    path("payments/", v.payments),
    path("payments/<int:pk>/verify/", v.payment_verify),
    path("refunds/<int:pk>/complete/", v.refund_complete),
    path("cctv/", o.cctv),
    path("sms/", o.sms),
    path("notifications/", o.notifications),
    path("notifications/<int:pk>/retry/", o.notification_retry),
    path("integrations/", o.integrations),
    path("reports/", o.reports),
    path("reports/export/", o.reports_export),
    path("staff/", o.staff),
    path("settings/", o.settings_view),
    path("audit/", o.audit_log),
    path("registrations/", o.registrations),
    path("c/<slug:key>/", c.crud_list),
    path("c/<slug:key>/new/", c.crud_edit),
    path("c/<slug:key>/<int:pk>/", c.crud_edit),
    path("c/<slug:key>/<int:pk>/delete/", c.crud_delete),
]

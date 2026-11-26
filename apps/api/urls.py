from django.urls import path

from . import views as v

urlpatterns = [
    path("availability", v.availability),
    path("holds", v.holds),
    path("quote", v.quote),
    path("bookings", v.bookings),
    path("bookings/lookup", v.lookup),
    path("bookings/<int:pk>/cancel", v.booking_cancel),
    path("bookings/<int:pk>/reschedule", v.booking_reschedule),
    path("bookings/<int:pk>/footage", v.booking_footage),
    path("footage/<int:pk>/link", v.footage_link),
    path("footage/files/<int:pk>/", v.footage_file),
    path("contact", v.contact),
    path("events/<int:pk>/register", v.event_register),
    # staff / API-key
    path("admin/resources", v.admin_resources),
    path("admin/bookings", v.admin_bookings),
    path("admin/bookings/<int:pk>", v.admin_booking),
    path("admin/bookings/<int:pk>/status", v.admin_booking_status),
    path("admin/bookings/<int:pk>/payments", v.admin_booking_payment),
    path("admin/payments/<int:pk>/verify", v.admin_payment_verify),
]

from django.urls import include, path

from . import views as v

urlpatterns = [
    path("i18n/", include("django.conf.urls.i18n")),
    path("", v.home, name="home"),
    path("book/", v.book, name="book"),
    path("branding/logo/", v.branding_logo, name="branding-logo"),
    path("branding/favicon/", v.branding_favicon, name="branding-favicon"),
    path("gaming/", v.gaming, name="gaming"),
    path("facilities/", v.facilities, name="facilities"),
    path("about/", v.about, name="about"),
    path("gallery/", v.gallery, name="gallery"),
    path("pricing/", v.pricing, name="pricing"),
    path("contact/", v.contact, name="contact"),
    path("events/", v.events, name="events"),
    path("events/<slug:slug>/", v.event_detail, name="event"),
    path("booking/lookup/", v.lookup, name="lookup"),
    path("booking/<int:pk>/", v.booking_detail, name="booking"),
    path("account/", v.account, name="account"),
    path("account/bookings/<int:pk>/", v.booking_detail),
    path("developers/", v.developers, name="developers"),
]

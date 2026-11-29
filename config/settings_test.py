"""Test settings. TEST_DB=mysql or TEST_DB=postgres uses the configured server (needs CREATE DATABASE rights); otherwise a temporary SQLite file."""
import os

os.environ.setdefault("DJANGO_DEBUG", "1")

from .settings import *  # noqa: E402,F401,F403
from .settings import BASE_DIR  # noqa: E402

if os.environ.get("TEST_DB") not in ("mysql", "postgres"):
    DATABASES = {
        "default": {
            "ENGINE": "django.db.backends.sqlite3",
            "NAME": BASE_DIR / "test.sqlite3",
            "OPTIONS": {"timeout": 30},
            "TEST": {"NAME": BASE_DIR / "test.sqlite3"},
        }
    }
PASSWORD_HASHERS = ["django.contrib.auth.hashers.MD5PasswordHasher"]
SECURE_SSL_REDIRECT = False
PRIVATE_STORAGE_DIR = BASE_DIR / ".test-storage"
MEDIA_ROOT = BASE_DIR / ".test-media"

from django.contrib.auth.base_user import AbstractBaseUser, BaseUserManager
from django.db import models


class AccessPermission(models.Model):
    key = models.CharField(max_length=60, unique=True)
    group = models.CharField(max_length=40)
    label = models.CharField(max_length=120)

    class Meta:
        ordering = ["group", "key"]

    def __str__(self):
        return self.key


class Role(models.Model):
    key = models.CharField(max_length=40, unique=True)
    name = models.CharField(max_length=80)
    description = models.CharField(max_length=255, blank=True, default="")
    is_system = models.BooleanField(default=False)
    permissions = models.ManyToManyField(AccessPermission, blank=True, related_name="roles")
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["created_at", "id"]

    def __str__(self):
        return self.name


class UserManager(BaseUserManager):
    def create_user(self, email=None, phone=None, password=None, role_key="customer", **extra):
        if not email and not phone:
            raise ValueError("Email or phone is required")
        role = Role.objects.get(key=role_key)
        user = self.model(email=self.normalize_email(email).lower() if email else None, phone=phone, role=role, **extra)
        user.set_password(password)
        user.save(using=self._db)
        return user

    def create_superuser(self, email, password, **extra):
        extra.setdefault("name", "Super Admin")
        return self.create_user(email=email, password=password, role_key="super_admin", **extra)


class User(AbstractBaseUser):
    name = models.CharField(max_length=80)
    email = models.EmailField(max_length=191, unique=True, null=True, blank=True)
    phone = models.CharField(max_length=20, unique=True, null=True, blank=True)
    role = models.ForeignKey(Role, on_delete=models.PROTECT, related_name="users")
    is_active = models.BooleanField(default=True)
    failed_logins = models.PositiveIntegerField(default=0)
    locked_until = models.DateTimeField(null=True, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)

    USERNAME_FIELD = "email"
    REQUIRED_FIELDS = []
    objects = UserManager()

    def __str__(self):
        return self.name

    # ── RBAC ──
    @property
    def is_staff_member(self) -> bool:
        return self.role.key != "customer"

    @property
    def is_super(self) -> bool:
        return self.role.key == "super_admin"

    @property
    def perm_keys(self) -> set:
        if not hasattr(self, "_perm_cache"):
            scoped = getattr(self, "_api_scopes", None)
            self._perm_cache = set(scoped) if scoped is not None else set(self.role.permissions.values_list("key", flat=True))
        return self._perm_cache

    def can(self, *keys) -> bool:
        if self.is_super and getattr(self, "_api_scopes", None) is None:
            return True
        return any(k in self.perm_keys for k in keys)

    @property
    def customer_profile(self):
        return getattr(self, "customer", None)


class LoginHistory(models.Model):
    user = models.ForeignKey(User, null=True, blank=True, on_delete=models.SET_NULL, related_name="logins")
    identifier = models.CharField(max_length=120)
    success = models.BooleanField()
    ip = models.CharField(max_length=64, blank=True, default="")
    user_agent = models.CharField(max_length=300, blank=True, default="")
    reason = models.CharField(max_length=40, blank=True, default="")
    created_at = models.DateTimeField(auto_now_add=True, db_index=True)

    class Meta:
        ordering = ["-created_at"]


class ApiKey(models.Model):
    name = models.CharField(max_length=60)
    prefix = models.CharField(max_length=8, unique=True)
    key_hash = models.CharField(max_length=64, unique=True)
    scopes = models.JSONField(default=list)
    created_by = models.ForeignKey(User, on_delete=models.CASCADE, related_name="api_keys")
    last_used_at = models.DateTimeField(null=True, blank=True)
    revoked_at = models.DateTimeField(null=True, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["-created_at"]

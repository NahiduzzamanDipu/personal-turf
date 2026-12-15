"""Pure scheduling and pricing helpers (no database) — unit tested in tests/test_unit.py."""
from dataclasses import dataclass
from datetime import date, datetime, timedelta

from apps.core.timeutil import fmt_minute, local_date_of, local_minute_of, local_to_utc, weekday_sun0


@dataclass
class ResourceConfig:
    type: str  # TURF | GAMING
    id: str
    name: str
    base_price: int
    open_minute: int
    close_minute: int
    slot_minutes: int
    buffer_minutes: int
    min_slots: int
    max_slots: int
    advance_days: int
    cancel_hours_before: int
    deposit_percent: int
    is_active: bool
    under_maintenance: bool

    @property
    def key(self):
        return f"{self.type}:{self.id}"


@dataclass
class GridSlot:
    start_minute: int
    starts_at: datetime
    ends_at: datetime


def effective_close(open_m: int, close_m: int) -> int:
    return close_m + 1440 if close_m <= open_m else close_m


def generate_grid(cfg: ResourceConfig, d: date) -> list[GridSlot]:
    """Slot grid for an operating day. Step = slot + buffer; each slot lasts slot_minutes."""
    out = []
    close = effective_close(cfg.open_minute, cfg.close_minute)
    step = cfg.slot_minutes + max(0, cfg.buffer_minutes)
    if cfg.slot_minutes <= 0:
        return out
    m = cfg.open_minute
    while m + cfg.slot_minutes <= close:
        s = local_to_utc(d, m)
        out.append(GridSlot(m, s, s + timedelta(minutes=cfg.slot_minutes)))
        m += step
    return out


def in_minute_range(m: int, start: int, end: int) -> bool:
    """m in [start, end) with wrap-around when end <= start."""
    x = m % 1440
    s = start % 1440
    e = 1440 if end == 1440 else end % 1440
    if s == e:
        return True
    return s <= x < e if s < e else (x >= s or x < e)


def classify_session(start_minute: int, sessions) -> object | None:
    for s in sorted(sessions, key=lambda s: s.sort_order):
        if in_minute_range(start_minute, s.start_minute, s.end_minute):
            return s
    return None


def validate_selection(grid: list[GridSlot], starts: list[str], cfg: ResourceConfig):
    """Selected slot start ISO strings must exist, be consecutive and within min/max."""
    if not starts:
        return None, "Select at least one time slot"
    wanted = set()
    for s in starts:
        if not isinstance(s, str):
            return None, "Invalid slot"
        try:
            dt = datetime.fromisoformat(s.strip().replace("Z", "+00:00"))
        except ValueError:
            return None, "Invalid slot"
        if dt.tzinfo is None:
            return None, "Invalid slot"
        if dt in wanted:
            return None, "Duplicate time slots selected"
        wanted.add(dt)
    idx = sorted(i for i, g in enumerate(grid) if g.starts_at in wanted)
    if len(idx) != len(wanted):
        return None, "One or more selected slots are not valid for this date"
    if any(idx[i] != idx[i - 1] + 1 for i in range(1, len(idx))):
        return None, "Selected slots must be consecutive"
    if len(idx) < cfg.min_slots:
        return None, f"Minimum booking is {cfg.min_slots} slot(s)"
    if len(idx) > cfg.max_slots:
        return None, f"Maximum booking is {cfg.max_slots} slot(s)"
    return [grid[i] for i in idx], None


def overlaps(a_start, a_end, b_start, b_end) -> bool:
    return a_start < b_end and a_end > b_start


def slot_label(m: int) -> str:
    return fmt_minute(m)


# ───────── Pricing ─────────


def _rule_matches(rule, at: datetime) -> bool:
    raw_days = [x.strip() for x in str(rule.days_of_week or "").split(",") if x.strip()]
    try:
        days = [int(x) for x in raw_days]
    except ValueError:
        return False
    if days and weekday_sun0(local_date_of(at)) not in days:
        return False
    if not in_minute_range(local_minute_of(at), rule.start_minute, rule.end_minute):
        return False
    if rule.date_from and at < rule.date_from:
        return False
    if rule.date_to and at > rule.date_to:
        return False
    return True


def price_slot(starts_at: datetime, minutes: int, base: int, rules, special_for_day=()):
    """Highest-priority matching rule wins; on a tie a resource-specific rule beats a type-wide one.
    Holiday / special dates then apply a multiplier. Returns (per_hour, amount, label, rule_id)."""
    chosen = None
    for r in rules:
        if not _rule_matches(r, starts_at):
            continue
        if chosen is None or r.priority > chosen.priority or (r.priority == chosen.priority and r.resource_id and not chosen.resource_id):
            chosen = r
    per_hour = chosen.price_per_hour if chosen else base
    label = chosen.label if chosen else "STANDARD"
    special = next((s for s in special_for_day if s.price_multiplier_pct and s.type != "BLACKOUT"), None)
    if special:
        per_hour = round(per_hour * special.price_multiplier_pct / 100)
        label = "HOLIDAY" if special.type == "HOLIDAY" else "SPECIAL"
    return per_hour, round(per_hour * minutes / 60), label, (chosen.pk if chosen else None)


def evaluate_coupon(c, subtotal: int, resource_type: str, resource_id: str, customer_tags=(), at: datetime | None = None):
    """Returns (discount, error)."""
    from apps.core.timeutil import now

    at = at or now()
    if not c.is_active:
        return 0, "This coupon is not active"
    if c.valid_from and at < c.valid_from:
        return 0, "This coupon is not valid yet"
    if c.valid_to and at > c.valid_to:
        return 0, "This coupon has expired"
    if c.usage_limit is not None and c.used_count >= c.usage_limit:
        return 0, "This coupon has reached its usage limit"
    if c.applies_to != "ALL" and c.applies_to != resource_type:
        return 0, "This coupon does not apply to this booking"
    if c.resource_ids and str(resource_id) not in [str(x) for x in c.resource_ids]:
        return 0, "This coupon does not apply to this facility"
    if c.customer_tag and c.customer_tag not in customer_tags:
        return 0, "This coupon is reserved for selected customers"
    if subtotal < c.min_amount:
        return 0, f"Minimum booking amount for this coupon is ৳{c.min_amount}"
    d = round(subtotal * c.value / 100) if c.type == "PERCENT" else c.value
    if c.max_discount is not None:
        d = min(d, c.max_discount)
    return max(0, min(d, subtotal)), None

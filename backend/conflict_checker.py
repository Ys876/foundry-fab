from __future__ import annotations

from dataclasses import dataclass, field
from datetime import date
from typing import List, Optional

from ontology import Equipment, Lot, load_equipment, load_lots

HEALTH_THRESHOLD: float = 0.5
CALIBRATION_MAX_DAYS: int = 7
YIELD_QUARANTINE_THRESHOLD: float = 82.0
MISSING_DATA_CONFIDENCE_PENALTY: float = 0.1


@dataclass
class Flag:
    entity_id: str
    entity_type: str          # "equipment" | "lot"
    rule: str
    severity: str             # "warning" | "critical"
    detail: str


@dataclass
class ConflictReport:
    flags: List[Flag] = field(default_factory=list)
    quarantined_lots: List[str] = field(default_factory=list)
    missing_data_entities: List[str] = field(default_factory=list)
    confidence: float = 1.0


def _check_equipment(eq: Equipment, today: date) -> List[Flag]:
    flags: List[Flag] = []

    if eq.health_score < HEALTH_THRESHOLD:
        flags.append(Flag(
            entity_id=eq.id,
            entity_type="equipment",
            rule="health_below_threshold",
            severity="critical",
            detail=(
                f"Health score {eq.health_score:.2f} is below threshold "
                f"{HEALTH_THRESHOLD} — take offline for maintenance"
            ),
        ))

    days_stale = (today - eq.calibration_date).days
    if days_stale > CALIBRATION_MAX_DAYS:
        flags.append(Flag(
            entity_id=eq.id,
            entity_type="equipment",
            rule="calibration_overdue",
            severity="warning",
            detail=(
                f"Last calibrated {days_stale}d ago "
                f"(limit: {CALIBRATION_MAX_DAYS}d) — schedule recalibration"
            ),
        ))

    return flags


def _check_lot(lot: Lot) -> tuple[List[Flag], bool, bool]:
    """Returns (flags, quarantine, has_missing_data)."""
    flags: List[Flag] = []

    missing = (
        lot.yield_pct is None
        or lot.equipment_ids is None
        or lot.process_step is None
    )

    if lot.yield_pct is not None and lot.yield_pct < YIELD_QUARANTINE_THRESHOLD:
        flags.append(Flag(
            entity_id=lot.id,
            entity_type="lot",
            rule="yield_below_quarantine_threshold",
            severity="critical",
            detail=(
                f"Yield {lot.yield_pct:.1f}% is below quarantine threshold "
                f"{YIELD_QUARANTINE_THRESHOLD}% — lot held pending review"
            ),
        ))
        quarantine = True
    else:
        quarantine = False

    return flags, quarantine, missing


def run_checks(today: Optional[date] = None) -> ConflictReport:
    """
    Load equipment and lots fresh from disk and apply all deterministic rules.
    Confidence degrades by MISSING_DATA_CONFIDENCE_PENALTY per lot with null fields.
    """
    if today is None:
        today = date.today()

    report = ConflictReport()

    for eq in load_equipment():
        report.flags.extend(_check_equipment(eq, today))

    lots = load_lots()
    missing_count = 0
    for lot in lots:
        lot_flags, quarantine, missing = _check_lot(lot)
        report.flags.extend(lot_flags)
        if quarantine:
            report.quarantined_lots.append(lot.id)
        if missing:
            missing_count += 1
            report.missing_data_entities.append(lot.id)

    report.confidence = max(0.0, 1.0 - missing_count * MISSING_DATA_CONFIDENCE_PENALTY)
    return report


if __name__ == "__main__":
    report = run_checks()
    print(f"Confidence: {report.confidence:.2f}")
    print(f"Quarantined lots ({len(report.quarantined_lots)}): {report.quarantined_lots}")
    print(f"Missing data entities ({len(report.missing_data_entities)}): {report.missing_data_entities}")
    print(f"\nFlags ({len(report.flags)}):")
    for f in report.flags:
        print(f"  [{f.severity.upper():8s}] {f.entity_id} — {f.rule}")
        print(f"             {f.detail}")

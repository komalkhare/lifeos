from datetime import datetime
from typing import Any, Dict
from sqlalchemy.orm import Session

from app.core.time_utils import utc_now
from app.models.models import Integration
from app.services.audit_service import log_activity


INTEGRATION_CAPABILITIES = {
    "gmail": {
        "mode": "OAuth2 (Phase 5 ready)",
        "description": "Read authorized messages, draft replies, and send only after explicit confirmation.",
        "required_env": ["GOOGLE_CLIENT_ID", "GOOGLE_CLIENT_SECRET"],
        "requires_confirmation_to_send": True,
    },
    "google_calendar": {
        "mode": "OAuth2 / ICS Export (Phase 5 ready)",
        "description": "Read and create authorized calendar events. Local .ics export works immediately without credentials.",
        "required_env": ["GOOGLE_CLIENT_ID", "GOOGLE_CLIENT_SECRET"],
    },
    "whatsapp": {
        "mode": "Official WhatsApp Cloud API (Phase 5 ready)",
        "description": "Send reminder notifications through Meta's official WhatsApp Business Cloud API.",
        "required_env": ["WHATSAPP_TOKEN", "WHATSAPP_PHONE_NUMBER_ID"],
    },
    "job_portals": {
        "mode": "Authorized RSS / Official APIs",
        "description": "Discover vacancies through permitted job feeds without unauthorized scraping.",
        "required_env": [],
    },
    "office_attendance": {
        "mode": "Reminder + Authorized Portal Link",
        "description": "Provides check-in/check-out reminders and quick links. Never automates unauthorized portal logins.",
        "required_env": [],
    },
    "learning_platforms": {
        "mode": "Webhook / Manual Sync",
        "description": "Track chapters, coding practice, and study milestones across courses.",
        "required_env": [],
    },
}


def update_integration_config(
    db: Session,
    integration: Integration,
    status: str | None,
    config_json: Dict[str, Any] | None,
) -> Integration:
    # Security guard: strip any accidental raw password fields
    if config_json is not None:
        sanitized = {
            k: v for k, v in config_json.items()
            if "password" not in k.lower() and "secret" not in k.lower()
        }
        merged = dict(integration.config_json or {})
        merged.update(sanitized)
        integration.config_json = merged

    if status is not None:
        # Never allow falsely marking external OAuth providers as "connected" unless credentials exist
        if status == "connected" and integration.provider in ("gmail", "google_calendar", "whatsapp"):
            raise ValueError(
                f"Cannot mark {integration.display_name} as connected without completed OAuth/API credentials. "
                "Save configuration as 'configured' or configure credentials in .env."
            )
        integration.status = status

    integration.updated_at = utc_now()
    log_activity(
        db,
        integration.user_id,
        "integration_updated",
        "integration",
        integration.id,
        {"provider": integration.provider, "status": integration.status},
    )
    db.commit()
    db.refresh(integration)
    return integration


def disconnect_integration(db: Session, integration: Integration) -> Integration:
    integration.status = "disconnected"
    integration.config_json = {}
    integration.last_synced_at = None
    integration.updated_at = utc_now()
    log_activity(
        db,
        integration.user_id,
        "integration_disconnected",
        "integration",
        integration.id,
        {"provider": integration.provider},
    )
    db.commit()
    db.refresh(integration)
    return integration

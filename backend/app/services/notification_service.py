import asyncio
import json
import logging
from pathlib import Path
from typing import Any, Dict, List, Optional, Set
from sqlalchemy.orm import Session

from app.core.config import get_settings
from app.core.time_utils import utc_now
from app.models.models import DeviceSubscription, Notification, UserPreference

logger = logging.getLogger(__name__)

VAPID_FILE = Path(__file__).resolve().parents[2] / "vapid_keys.json"


class NotificationBroadcaster:
    """In-memory pub/sub for active SSE clients; DB + Web Push handle closed tabs."""

    def __init__(self) -> None:
        self._queues: Dict[str, Set[asyncio.Queue]] = {}

    def subscribe(self, user_id: str) -> asyncio.Queue:
        q: asyncio.Queue = asyncio.Queue(maxsize=100)
        self._queues.setdefault(user_id, set()).add(q)
        return q

    def unsubscribe(self, user_id: str, q: asyncio.Queue) -> None:
        if user_id in self._queues:
            self._queues[user_id].discard(q)

    def publish_sync(self, user_id: str, event: Dict[str, Any]) -> None:
        queues = self._queues.get(user_id)
        if not queues:
            return
        for q in list(queues):
            try:
                q.put_nowait(event)
            except asyncio.QueueFull:
                pass


broadcaster = NotificationBroadcaster()


def get_or_create_vapid_keys() -> Dict[str, str]:
    settings = get_settings()
    if settings.VAPID_PUBLIC_KEY and settings.VAPID_PRIVATE_KEY:
        return {
            "public_key": settings.VAPID_PUBLIC_KEY,
            "private_key": settings.VAPID_PRIVATE_KEY,
            "subject": settings.VAPID_SUBJECT,
        }

    if VAPID_FILE.exists():
        try:
            data = json.loads(VAPID_FILE.read_text(encoding="utf-8"))
            if data.get("public_key") and data.get("private_key"):
                return {
                    "public_key": data["public_key"],
                    "private_key": data["private_key"],
                    "subject": settings.VAPID_SUBJECT,
                }
        except Exception as exc:
            logger.warning("Failed reading vapid_keys.json: %s", exc)

    try:
        from py_vapid import Vapid
        from cryptography.hazmat.primitives import serialization
        import base64

        vapid = Vapid()
        vapid.generate_keys()
        raw_pub = vapid.public_key.public_bytes(
            encoding=serialization.Encoding.X962,
            format=serialization.PublicFormat.UncompressedPoint,
        )
        pub_b64 = base64.urlsafe_b64encode(raw_pub).rstrip(b"=").decode("ascii")
        priv_pem = vapid.private_pem().decode("ascii")
        data = {"public_key": pub_b64, "private_key": priv_pem}
        VAPID_FILE.write_text(json.dumps(data, indent=2), encoding="utf-8")
        return {
            "public_key": pub_b64,
            "private_key": priv_pem,
            "subject": settings.VAPID_SUBJECT,
        }
    except Exception as exc:
        logger.warning("Could not auto-generate VAPID keys: %s", exc)
        return {"public_key": "", "private_key": "", "subject": settings.VAPID_SUBJECT}


def send_web_push_to_user(db: Session, user_id: str, title: str, body: str, data: Optional[Dict[str, Any]] = None) -> int:
    prefs = db.query(UserPreference).filter(UserPreference.user_id == user_id).first()
    if prefs and not prefs.push_notifications_enabled:
        return 0

    subs: List[DeviceSubscription] = (
        db.query(DeviceSubscription)
        .filter(DeviceSubscription.user_id == user_id, DeviceSubscription.is_active.is_(True))
        .all()
    )
    if not subs:
        return 0

    keys = get_or_create_vapid_keys()
    if not keys.get("private_key"):
        return 0

    try:
        from pywebpush import webpush, WebPushException
    except ImportError:
        return 0

    sent_count = 0
    payload = json.dumps({"title": title, "body": body, "data": data or {}})
    for sub in subs:
        sub_info = {
            "endpoint": sub.endpoint,
            "keys": {"p256dh": sub.p256dh, "auth": sub.auth},
        }
        try:
            webpush(
                subscription_info=sub_info,
                data=payload,
                vapid_private_key=keys["private_key"],
                vapid_claims={"sub": keys["subject"]},
                ttl=3600,
            )
            sub.last_used_at = utc_now()
            sent_count += 1
        except WebPushException as exc:
            status_code = getattr(getattr(exc, "response", None), "status_code", None)
            if status_code in (404, 410):
                sub.is_active = False
            logger.warning("WebPush failed for sub %s: %s", sub.id, exc)
        except Exception as exc:
            logger.warning("WebPush unexpected error for sub %s: %s", sub.id, exc)
    return sent_count


def create_and_dispatch_notification(
    db: Session,
    user_id: str,
    title: str,
    body: str,
    notification_type: str = "reminder",
    priority: str = "medium",
    task_id: Optional[str] = None,
    reminder_id: Optional[str] = None,
    payload: Optional[Dict[str, Any]] = None,
    created_at: Optional[Any] = None,
) -> Notification:
    if reminder_id:
        existing = db.query(Notification).filter(Notification.reminder_id == reminder_id).first()
        if existing:
            return existing

    notif = Notification(
        user_id=user_id,
        task_id=task_id,
        reminder_id=reminder_id,
        title=title,
        body=body,
        notification_type=notification_type,
        channel="in_app",
        priority=priority,
        payload=payload or {},
        created_at=created_at or utc_now(),
    )
    db.add(notif)
    db.flush()

    pushed = send_web_push_to_user(
        db,
        user_id,
        title=title,
        body=body,
        data={"notification_id": notif.id, "task_id": task_id, "type": notification_type, **(payload or {})},
    )
    if pushed > 0:
        notif.delivered_push = True

    broadcaster.publish_sync(
        user_id,
        {
            "id": notif.id,
            "title": notif.title,
            "body": notif.body,
            "notification_type": notif.notification_type,
            "priority": notif.priority,
            "task_id": notif.task_id,
            "created_at": notif.created_at.isoformat() + "Z",
        },
    )
    return notif

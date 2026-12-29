import asyncio
import json
from typing import List
from fastapi import APIRouter, Depends, HTTPException, Request, Response, status
from fastapi.responses import StreamingResponse
from sqlalchemy.orm import Session

from app.api.deps import get_current_user
from app.core.database import get_db
from app.models.models import DeviceSubscription, Notification, User
from app.schemas.schemas import NotificationOut, PushSubscriptionIn
from app.services.notification_service import (
    broadcaster,
    create_and_dispatch_notification,
    get_or_create_vapid_keys,
)

router = APIRouter(prefix="/api/notifications", tags=["notifications"])


@router.get("", response_model=List[NotificationOut])
def list_notifications(unread_only: bool = False, limit: int = 50, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    q = db.query(Notification).filter(Notification.user_id == user.id)
    if unread_only:
        q = q.filter(Notification.is_read.is_(False))
    return q.order_by(Notification.created_at.desc()).limit(limit).all()


@router.post("/{notif_id}/read", response_model=NotificationOut)
def mark_read(notif_id: str, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    n = db.query(Notification).filter(Notification.id == notif_id, Notification.user_id == user.id).first()
    if not n:
        raise HTTPException(status_code=404, detail="Notification not found.")
    n.is_read = True
    db.commit()
    db.refresh(n)
    return n


@router.post("/read-all")
def mark_all_read(user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    updated = (
        db.query(Notification)
        .filter(Notification.user_id == user.id, Notification.is_read.is_(False))
        .update({"is_read": True})
    )
    db.commit()
    return {"marked_read": updated}


@router.get("/vapid-public-key")
def get_vapid_public_key(user: User = Depends(get_current_user)):
    keys = get_or_create_vapid_keys()
    return {"public_key": keys.get("public_key", ""), "supported": bool(keys.get("public_key"))}


@router.post("/subscribe")
def subscribe_push(
    payload: PushSubscriptionIn,
    request: Request,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    p256dh = payload.keys.get("p256dh", "")
    auth = payload.keys.get("auth", "")
    if not p256dh or not auth:
        raise HTTPException(status_code=400, detail="Missing p256dh or auth push keys.")

    existing = db.query(DeviceSubscription).filter(DeviceSubscription.endpoint == payload.endpoint).first()
    if existing:
        existing.user_id = user.id
        existing.p256dh = p256dh
        existing.auth = auth
        existing.device_label = payload.device_label
        existing.is_active = True
        sub = existing
    else:
        sub = DeviceSubscription(
            user_id=user.id,
            endpoint=payload.endpoint,
            p256dh=p256dh,
            auth=auth,
            device_label=payload.device_label,
            user_agent=request.headers.get("user-agent", "")[:300],
            is_active=True,
        )
        db.add(sub)
    db.commit()
    return {"subscribed": True, "subscription_id": sub.id}


@router.delete("/subscribe", status_code=status.HTTP_204_NO_CONTENT)
def unsubscribe_push(endpoint: str, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    sub = db.query(DeviceSubscription).filter(
        DeviceSubscription.endpoint == endpoint,
        DeviceSubscription.user_id == user.id,
    ).first()
    if sub:
        sub.is_active = False
        db.commit()
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.post("/test")
def send_test_notification(user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    notif = create_and_dispatch_notification(
        db,
        user_id=user.id,
        title="My Life OS Test Notification",
        body="Desktop & push reminder delivery is working!",
        notification_type="system",
        priority="medium",
    )
    db.commit()
    return {"notification_id": notif.id, "delivered_push": notif.delivered_push}


@router.get("/stream")
async def stream_notifications(request: Request, user: User = Depends(get_current_user)):
    queue = broadcaster.subscribe(user.id)

    async def event_generator():
        try:
            yield "event: connected\ndata: {\"status\": \"ok\"}\n\n"
            while True:
                if await request.is_disconnected():
                    break
                try:
                    item = await asyncio.wait_for(queue.get(), timeout=25.0)
                    yield f"event: notification\ndata: {json.dumps(item)}\n\n"
                except asyncio.TimeoutError:
                    yield ": keepalive\n\n"
        finally:
            broadcaster.unsubscribe(user.id, queue)

    return StreamingResponse(event_generator(), media_type="text/event-stream")

from fastapi import APIRouter, Depends, Response, status
from sqlalchemy.orm import Session

from app.api.deps import get_current_user
from app.api.tasks import serialize_task
from app.core.database import get_db
from app.models.models import AiConversation, User
from app.schemas.schemas import AiChatRequest, AiChatResponse
from app.services.ai_assistant import handle_ai_chat

router = APIRouter(prefix="/api/ai", tags=["ai"])


@router.post("/chat", response_model=AiChatResponse)
async def ai_chat(payload: AiChatRequest, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    result = await handle_ai_chat(
        db=db,
        user=user,
        message=payload.message,
        session_id=payload.session_id,
        confirm_proposed_action=payload.confirm_proposed_action,
        proposed_payload=payload.proposed_payload,
    )
    return AiChatResponse(
        reply=result["reply"],
        intent=result["intent"],
        provider_used=result["provider_used"],
        needs_clarification=result.get("needs_clarification", False),
        clarification_question=result.get("clarification_question"),
        needs_confirmation=result.get("needs_confirmation", False),
        proposed_action=result.get("proposed_action"),
        created_tasks=[serialize_task(t) for t in result.get("created_tasks", [])],
        updated_tasks=[serialize_task(t) for t in result.get("updated_tasks", [])],
        data=result.get("data"),
    )


@router.get("/history")
def get_chat_history(session_id: str = "default", limit: int = 50, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    rows = (
        db.query(AiConversation)
        .filter(AiConversation.user_id == user.id, AiConversation.session_id == session_id)
        .order_by(AiConversation.created_at.asc())
        .limit(limit)
        .all()
    )
    return [
        {
            "id": r.id,
            "role": r.role,
            "content": r.content,
            "intent": r.intent,
            "provider_used": r.provider_used,
            "created_at": r.created_at.isoformat() + "Z",
        }
        for r in rows
    ]


@router.delete("/history", status_code=status.HTTP_204_NO_CONTENT)
def clear_chat_history(session_id: str = "default", user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    db.query(AiConversation).filter(
        AiConversation.user_id == user.id,
        AiConversation.session_id == session_id,
    ).delete()
    db.commit()
    return Response(status_code=status.HTTP_204_NO_CONTENT)

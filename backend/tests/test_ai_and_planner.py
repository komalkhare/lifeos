def test_ai_clarification_never_invents_datetime(client):
    # Ambiguous request with date only and no time -> must ask clarification!
    resp = client.post("/api/ai/chat", json={"message": "Tomorrow remind me to send an email to HR"})
    assert resp.status_code == 200
    data = resp.json()
    assert data["needs_clarification"] is True
    assert "time" in data["clarification_question"].lower()
    assert len(data["created_tasks"]) == 0

    # Follow-up answer supplies time -> creates task!
    resp2 = client.post("/api/ai/chat", json={"message": "10:30 AM"})
    assert resp2.status_code == 200
    data2 = resp2.json()
    assert data2["needs_clarification"] is False
    assert len(data2["created_tasks"]) == 1
    assert "email to hr" in data2["created_tasks"][0]["title"].lower()


def test_ai_breakdown_and_task_queries(client):
    # Breakdown 3 Python topics
    resp = client.post("/api/ai/chat", json={"message": "I need to finish three Python topics this week"})
    assert resp.status_code == 200
    data = resp.json()
    assert data["needs_confirmation"] is True
    assert len(data["proposed_action"]["tasks"]) == 3

    # Confirm proposed action
    confirm = client.post(
        "/api/ai/chat",
        json={
            "message": "Confirm",
            "confirm_proposed_action": True,
            "proposed_payload": data["proposed_action"],
        },
    )
    assert confirm.status_code == 200
    assert len(confirm.json()["created_tasks"]) == 3

    # Query pending & next
    pending = client.post("/api/ai/chat", json={"message": "What are my pending tasks?"}).json()
    assert pending["intent"] == "list_pending"
    assert pending["data"]["count"] == 3

    nxt = client.post("/api/ai/chat", json={"message": "What should I do next?"}).json()
    assert nxt["intent"] == "suggest_next"
    assert nxt["data"]["title"]

    # Attach follow-up interval to active task via natural language
    fu = client.post("/api/ai/chat", json={"message": "Remind me every 30 minutes until I complete this task"}).json()
    assert fu["intent"] == "set_follow_up"
    assert fu["updated_tasks"][0]["follow_up_interval_minutes"] == 30

    # Complete task via voice-style command
    title_part = fu["updated_tasks"][0]["title"][:12]
    comp = client.post("/api/ai/chat", json={"message": f"Mark {title_part} as completed"}).json()
    assert comp["intent"] == "complete_task"
    assert comp["updated_tasks"][0]["status"] == "completed"


def test_daily_planner_slots_and_conflicts(client):
    plan = client.get("/api/planner/daily").json()
    assert "scheduled_tasks" in plan
    assert "available_slots" in plan
    assert "conflicts" in plan

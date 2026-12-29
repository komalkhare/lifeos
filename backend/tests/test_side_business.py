from datetime import timedelta
from app.core.time_utils import utc_now


def test_side_business_money_leads_scorecard_and_checklist(client):
    # 1. Log revenue & expense entries
    r1 = client.post(
        "/api/side-business/money",
        json={
            "entry_type": "revenue",
            "category": "40_advance",
            "title": "Coaching FAQ Pilot Advance",
            "client_name": "ABC Coaching",
            "amount_inr": 6000,
            "hours_spent": 4,
            "payment_stage": "40_advance",
        },
    )
    assert r1.status_code == 201

    r2 = client.post(
        "/api/side-business/money",
        json={
            "entry_type": "expense",
            "category": "hosting_api",
            "title": "Initial API credits",
            "amount_inr": 1000,
            "hours_spent": 0,
            "payment_stage": "one_time",
        },
    )
    assert r2.status_code == 201

    # 2. Create lead with follow-up date -> auto-creates Task + Reminder
    follow_dt = (utc_now() + timedelta(days=2)).replace(microsecond=0)
    lead = client.post(
        "/api/side-business/leads",
        json={
            "business_name": "Sunrise Coaching",
            "contact_role": "Owner",
            "niche": "Coaching",
            "source": "Google Maps",
            "package_name": "Starter workflow",
            "estimated_value_inr": 5000,
            "status": "contacted",
            "next_action": "Send demo video",
            "follow_up_at": follow_dt.isoformat() + "Z",
        },
    )
    assert lead.status_code == 201
    lead_id = lead.json()["id"]

    tasks = client.get("/api/tasks").json()
    assert any("Sunrise Coaching" in t["title"] for t in tasks)

    # 3. Weekly score & checklist toggle
    sc = client.patch("/api/side-business/weekly-score", json={"prospects_researched": 15, "first_contacts": 10})
    assert sc.status_code == 200
    assert sc.json()["prospects_researched"] == 15

    ck = client.post("/api/side-business/checklist", json={"item_key": "day_1", "completed": True})
    assert ck.status_code == 200 and ck.json()["completed"] is True

    # 4. Summary totals & export
    summary = client.get("/api/side-business/summary").json()
    assert summary["gross_revenue_inr"] == 6000
    assert summary["total_expenses_inr"] == 1000
    assert summary["net_profit_inr"] == 5000
    assert summary["effective_inr_per_hour"] == 1250.0
    assert summary["pipeline_value_inr"] == 5000
    assert summary["checklist"]["day_1"]["completed"] is True

    exp = client.get("/api/settings/export").json()
    assert len(exp["side_business_leads"]) == 1
    assert len(exp["side_money_entries"]) == 2

    # 5. Update & delete lead/entry
    assert client.patch(f"/api/side-business/leads/{lead_id}", json={"status": "won"}).json()["status"] == "won"
    assert client.delete(f"/api/side-business/leads/{lead_id}").status_code == 204
    assert client.delete(f"/api/side-business/money/{r1.json()['id']}").status_code == 204

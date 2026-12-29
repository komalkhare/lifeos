def test_multi_user_isolation_export_delete_and_integrations(client):
    # Register two users and verify data isolation via Bearer tokens
    u1 = client.post("/api/auth/register", json={"email": "alice@example.com", "password": "Password123!", "full_name": "Alice"}).json()
    u2 = client.post("/api/auth/register", json={"email": "bob@example.com", "password": "Password123!", "full_name": "Bob"}).json()

    h1 = {"Authorization": f"Bearer {u1['access_token']}"}
    h2 = {"Authorization": f"Bearer {u2['access_token']}"}

    client.post("/api/tasks", json={"title": "Alice Private Task", "category_slug": "personal"}, headers=h1)
    bob_tasks = client.get("/api/tasks", headers=h2).json()
    assert all(t["title"] != "Alice Private Task" for t in bob_tasks)

    # Export JSON
    exp = client.get("/api/settings/export", headers=h1)
    assert exp.status_code == 200
    assert any(t["title"] == "Alice Private Task" for t in exp.json()["tasks"])

    # Integration disconnect & audit log
    integs = client.get("/api/integrations", headers=h1).json()
    assert len(integs) >= 6
    disc = client.post("/api/integrations/gmail/disconnect", headers=h1)
    assert disc.status_code == 200
    assert disc.json()["status"] == "disconnected"

    # Guard against faking OAuth connection without credentials
    bad_conn = client.patch("/api/integrations/gmail", json={"status": "connected"}, headers=h1)
    assert bad_conn.status_code == 400

    # Delete user data
    wipe = client.delete("/api/settings/data", headers=h1)
    assert wipe.status_code == 200
    assert len(client.get("/api/tasks", headers=h1).json()) == 0

    logs = client.get("/api/settings/audit-logs", headers=h1).json()
    assert any(l["action"] == "user_data_deleted" for l in logs)

    # Verify query-param token auth (used by SSE EventSource)
    me_via_query = client.get(f"/api/auth/me?token={u2['access_token']}")
    assert me_via_query.status_code == 200
    assert me_via_query.json()["email"] == "bob@example.com"


def test_security_headers_and_production_guard():
    import pytest
    from app.core.config import DEV_FALLBACK_SECRET, Settings

    unsafe_prod = Settings(ENVIRONMENT="production", ENABLE_AUTH=True, SECRET_KEY=DEV_FALLBACK_SECRET)
    with pytest.raises(RuntimeError):
        unsafe_prod.validate_production_safety()

    no_auth_prod = Settings(ENVIRONMENT="production", ENABLE_AUTH=False, SECRET_KEY="x" * 40)
    with pytest.raises(RuntimeError):
        no_auth_prod.validate_production_safety()

    safe_prod = Settings(ENVIRONMENT="production", ENABLE_AUTH=True, SECRET_KEY="y" * 48)
    safe_prod.validate_production_safety()


def test_security_response_headers_and_auth_rate_limit(client, monkeypatch):
    from app.api.auth import reset_auth_rate_limits
    from app.core.config import get_settings

    h_resp = client.get("/api/health")
    assert h_resp.status_code == 200
    assert h_resp.headers.get("x-content-type-options") == "nosniff"
    assert h_resp.headers.get("x-frame-options") == "DENY"

    monkeypatch.setenv("AUTH_RATE_LIMIT_MAX_ATTEMPTS", "2")
    monkeypatch.setenv("AUTH_RATE_LIMIT_WINDOW_SECONDS", "60")
    get_settings.cache_clear()
    reset_auth_rate_limits()
    try:
        assert client.post("/api/auth/login", json={"email": "nobody@example.com", "password": "bad"}).status_code == 401
        assert client.post("/api/auth/login", json={"email": "nobody@example.com", "password": "bad"}).status_code == 401
        limited = client.post("/api/auth/login", json={"email": "nobody@example.com", "password": "bad"})
        assert limited.status_code == 429
    finally:
        reset_auth_rate_limits()
        monkeypatch.delenv("AUTH_RATE_LIMIT_MAX_ATTEMPTS", raising=False)
        monkeypatch.delenv("AUTH_RATE_LIMIT_WINDOW_SECONDS", raising=False)
        get_settings.cache_clear()

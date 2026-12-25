import json
from pathlib import Path
from fastapi.testclient import TestClient
from main import app

client = TestClient(app)


def test_root_endpoint():
    """Test the root endpoint returns expected response"""
    response = client.get("/")
    assert response.status_code == 200
    data = response.json()
    assert data["status"] == "ok"
    assert "message" in data
    assert data["version"] == app.version


def test_health_endpoint():
    """Test the health check endpoint"""
    response = client.get("/health")
    # Health endpoint may return 200 or 503 depending on DB availability in test context
    assert response.status_code in [200, 503]
    data = response.json()
    assert "status" in data
    assert "database" in data
    assert "timestamp" in data


def test_app_startup():
    """Test that the FastAPI app starts successfully"""
    assert app.title == "ChainLines API"
    assert app.version == "1.1.2"


def test_backend_version_matches_frontend_package_json():
    """Ensure backend API version stays in sync with frontend/package.json."""
    frontend_pkg = Path(__file__).resolve().parents[2] / "frontend" / "package.json"
    if not frontend_pkg.exists():
        return
    pkg_data = json.loads(frontend_pkg.read_text(encoding="utf-8"))
    assert app.version == pkg_data["version"]

from __future__ import annotations

import io
from pathlib import Path

from fastapi.testclient import TestClient
from PIL import Image

from app.config import Settings
from app.main import create_app


def _make_test_client(tmp_path: Path) -> TestClient:
    settings = Settings(
        detector_backend="mock",
        llm_provider="fallback",
        gemini_api_key="",
        storage_backend="sqlite",
        sqlite_db_path=str(tmp_path / "test_carbonmind.db"),
        local_upload_dir=str(tmp_path / "uploads"),
    )
    app = create_app(settings)
    return TestClient(app)


def _sample_jpeg_bytes() -> bytes:
    img = Image.new("RGB", (800, 440), color=(220, 230, 225))
    buf = io.BytesIO()
    img.save(buf, format="JPEG")
    return buf.getvalue()


def test_full_api_contract_lifecycle(tmp_path: Path) -> None:
    with _make_test_client(tmp_path) as client:
        # 1. Health & dynamic catalog
        health = client.get("/api/v1/health")
        assert health.status_code == 200
        hdata = health.json()
        assert hdata["status"] == "ok"
        assert hdata["storage_backend"] == "sqlite"
        assert hdata["known_classes_count"] >= 20

        cat = client.get("/api/v1/catalog/classes")
        assert cat.status_code == 200
        assert any(c["class_key"] == "desk" for c in cat.json()["classes"])

        # 2. Sample room audit (4.1)
        sample = client.get("/api/v1/audits/sample")
        assert sample.status_code == 200
        sdata = sample.json()
        assert sdata["audit_id"] == "aud_sample_lab_01"
        assert len(sdata["detections"]) >= 5

        # 3. Upload & detect room (4.2) + CORS header check
        detect = client.post(
            "/api/v1/audits/detect",
            files={"image": ("Test_Lab.jpg", _sample_jpeg_bytes(), "image/jpeg")},
            headers={"Origin": "http://localhost:5173"},
        )
        assert detect.status_code == 200
        assert detect.headers.get("access-control-allow-origin") == "http://localhost:5173"
        ddata = detect.json()
        audit_id = ddata["audit_id"]
        assert ddata["image"]["coord_space"] == {"width": 400, "height": 220}
        assert any(d["flagged"] and d["flag_status"] == "pending" for d in ddata["detections"])
        # MockDetector includes `desk` to prove all-class dynamic output works
        assert any(d["class_key"] == "desk" for d in ddata["detections"])

        # 4. Human Check Verify (4.3)
        verified_payload = []
        for det in ddata["detections"]:
            item = {
                "id": det["id"],
                "class_key": det["class_key"],
                "name": det["name"],
                "qty": det["qty"],
                "watts": det["watts"],
                "hours_per_day": det["hours_per_day"],
                "embodied_per_unit_kg": det["embodied_per_unit_kg"],
                "flagged": det["flagged"],
                "flag_status": "confirmed" if det["flagged"] else det["flag_status"],
                "merged_into_id": None,
            }
            verified_payload.append(item)

        verify = client.put(f"/api/v1/audits/{audit_id}/verify", json={"items": verified_payload})
        assert verify.status_code == 200
        vdata = verify.json()
        assert vdata["pending_flags"] == 0
        assert vdata["verified_count"] > 0

        # 5. Calculate Carbon Ledgers (4.4)
        calc = client.post(
            f"/api/v1/audits/{audit_id}/calculate",
            json={"items": vdata["items"], "forecast_years": 3},
        )
        assert calc.status_code == 200
        cdata = calc.json()
        assert cdata["grid_factor_kg_per_kwh"] == 0.45
        assert cdata["operational"]["yearly_kg_co2e"] > 0
        assert cdata["embodied"]["total_kg_co2e"] > 0
        assert cdata["forecast"]["forecast_years"] == 3

        # 6. Save Action Plan (4.5)
        actions = ddata["recommendations"]
        plan = client.put(
            f"/api/v1/audits/{audit_id}/action-plan",
            json={"actions": actions, "items": vdata["items"]},
        )
        assert plan.status_code == 200
        pdata = plan.json()
        assert pdata["baseline_yearly_kg_co2e"] == cdata["operational"]["yearly_kg_co2e"]
        assert pdata["saved_yearly_kg_co2e"] > 0
        assert pdata["updated_at"].endswith("Z")

        # 7. Grounded AI Assistant (4.6)
        chat = client.post(
            f"/api/v1/audits/{audit_id}/assistant",
            json={
                "question": "Which item uses the most electricity?",
                "filename": "Test_Lab.jpg",
                "history": [],
                "metrics": {
                    "yearly_use_kg_co2e": cdata["operational"]["yearly_kg_co2e"],
                    "yearly_kwh": cdata["operational"]["yearly_kwh"],
                    "daily_kg_co2e": cdata["operational"]["daily_kg_co2e"],
                    "manufacturing_kg_co2e": cdata["embodied"]["total_kg_co2e"],
                    "years_equivalent": cdata["embodied"]["years_equivalent"],
                    "saved_yearly_kg_co2e": pdata["saved_yearly_kg_co2e"],
                    "saved_pct": pdata["saved_pct"],
                },
                "items": vdata["items"],
                "lighting": ddata["lighting"],
                "recommendations": [
                    {"id": r["id"], "title": r["title"], "kind": r["kind"], "annual_kg_saved": 100, "applied": r["applied"], "dismissed": r["dismissed"]}
                    for r in actions
                ],
            },
        )
        assert chat.status_code == 200
        assert "AC" in chat.json()["reply_text"]

        # 8. History endpoints & invalid upload error envelope
        history = client.get("/api/v1/audits")
        assert history.status_code == 200
        assert any(row["audit_id"] == audit_id for row in history.json())

        bad = client.post(
            "/api/v1/audits/detect",
            files={"image": ("not_an_image.txt", b"hello world", "text/plain")},
        )
        assert bad.status_code == 400
        assert "detail" in bad.json()

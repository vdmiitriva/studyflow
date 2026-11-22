from fastapi.testclient import TestClient


def test_root_serves_the_frontend_page(client: TestClient) -> None:
    response = client.get("/")

    assert response.status_code == 200
    assert response.headers["content-type"].startswith("text/html")
    assert "StudyFlow" in response.text


def test_api_still_works_after_mounting_the_frontend(client: TestClient) -> None:
    response = client.get("/api/v1/health")

    assert response.status_code == 200
    assert response.json() == {"status": "ok"}


def test_api_docs_are_not_hidden_by_the_frontend(client: TestClient) -> None:
    response = client.get("/docs")

    assert response.status_code == 200


def test_unknown_file_returns_404(client: TestClient) -> None:
    response = client.get("/there-is-no-such-file.js")

    assert response.status_code == 404

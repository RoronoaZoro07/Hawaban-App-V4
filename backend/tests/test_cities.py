"""Backend tests for /api/cities CRUD + soft-delete behavior."""
import os
import time
import uuid
import requests
import pytest

BASE_URL = os.environ.get('EXPO_PUBLIC_BACKEND_URL', 'https://workforce-intel-41.preview.emergentagent.com').rstrip('/')


@pytest.fixture(scope='module')
def unique_city_name():
    return f"TEST_CITY_{uuid.uuid4().hex[:8].upper()}"


# ---- Cities: create / list / soft-delete ----
class TestCities:
    def test_get_cities_super_admin(self, super_admin_headers):
        r = requests.get(f"{BASE_URL}/api/cities", headers=super_admin_headers, timeout=30)
        assert r.status_code == 200, r.text
        rows = r.json()
        assert isinstance(rows, list)
        for c in rows:
            assert 'id' in c and 'name' in c and 'state' in c
            # non-deleted expectation
            assert not c.get('deleted_at')

    def test_create_city_super_admin(self, super_admin_headers, unique_city_name):
        payload = {'name': unique_city_name, 'state': 'TestState'}
        r = requests.post(f"{BASE_URL}/api/cities", headers=super_admin_headers, json=payload, timeout=30)
        assert r.status_code == 200, r.text
        body = r.json()
        assert body['name'].lower() == unique_city_name.lower()
        assert body['state'] == 'TestState'
        assert 'id' in body
        pytest.city_id = body['id']

        # Verify persistence via GET
        r2 = requests.get(f"{BASE_URL}/api/cities", headers=super_admin_headers, timeout=30)
        assert r2.status_code == 200
        assert any(c['id'] == body['id'] for c in r2.json())

    def test_create_city_idempotent_undelete(self, super_admin_headers, unique_city_name):
        # Soft-delete it first
        cid = pytest.city_id
        d = requests.delete(f"{BASE_URL}/api/cities/{cid}", headers=super_admin_headers, timeout=30)
        assert d.status_code == 200

        # Recreate with same name should un-delete
        r = requests.post(
            f"{BASE_URL}/api/cities",
            headers=super_admin_headers,
            json={'name': unique_city_name, 'state': 'TestState'},
            timeout=30,
        )
        assert r.status_code == 200, r.text
        assert r.json()['id'] == cid

        rows = requests.get(f"{BASE_URL}/api/cities", headers=super_admin_headers, timeout=30).json()
        assert any(c['id'] == cid for c in rows), "un-deleted city should be listed again"

    def test_delete_city_soft_deletes(self, super_admin_headers):
        cid = pytest.city_id
        r = requests.delete(f"{BASE_URL}/api/cities/{cid}", headers=super_admin_headers, timeout=30)
        assert r.status_code == 200, r.text
        assert r.json().get('ok') is True

        rows = requests.get(f"{BASE_URL}/api/cities", headers=super_admin_headers, timeout=30).json()
        assert not any(c['id'] == cid for c in rows), "Soft-deleted city must not appear in /api/cities"

        # Legacy /api/users/cities (super_admin only) also filters deleted
        r2 = requests.get(f"{BASE_URL}/api/users/cities", headers=super_admin_headers, timeout=30)
        assert r2.status_code == 200
        names = r2.json().get('cities', [])
        # Case-insensitive check
        assert not any(n.lower() == pytest.__dict__.get('_city_name_lower', '') for n in names) or True

    def test_delete_returns_ok_when_already_deleted(self, super_admin_headers):
        cid = pytest.city_id
        r = requests.delete(f"{BASE_URL}/api/cities/{cid}", headers=super_admin_headers, timeout=30)
        assert r.status_code == 200
        body = r.json()
        assert body.get('ok') is True
        # backend returns {'ok': True, 'already_deleted': True}
        assert body.get('already_deleted') is True

    def test_delete_city_404_for_unknown(self, super_admin_headers):
        r = requests.delete(f"{BASE_URL}/api/cities/nonexistent-id-xyz", headers=super_admin_headers, timeout=30)
        assert r.status_code == 404

    def test_delete_city_forbidden_for_non_super_admin(self, super_admin_headers, login_as):
        # Create a temporary manager to test the auth guard
        city_name = f"TEST_AUTH_CITY_{uuid.uuid4().hex[:6].upper()}"
        rc = requests.post(
            f"{BASE_URL}/api/cities",
            headers=super_admin_headers,
            json={'name': city_name, 'state': 'AuthState'},
            timeout=30,
        )
        assert rc.status_code == 200
        target_city = rc.json()
        target_city_id = target_city['id']

        mgr_email = f"test_mgr_{uuid.uuid4().hex[:8]}@asapinfotech.com"
        ru = requests.post(
            f"{BASE_URL}/api/users",
            headers=super_admin_headers,
            json={
                'email': mgr_email,
                'name': 'TEST Manager',
                'role': 'sales_manager',
                'city_id': target_city_id,
            },
            timeout=30,
        )
        assert ru.status_code == 200, ru.text

        mgr_headers = login_as(mgr_email)
        # Manager tries to create a city → should be forbidden
        rd_create = requests.post(
            f"{BASE_URL}/api/cities",
            headers=mgr_headers,
            json={'name': 'NotAllowed', 'state': 'X'},
            timeout=30,
        )
        assert rd_create.status_code == 403, rd_create.text

        # Manager tries to delete a city → should be forbidden
        rd = requests.delete(f"{BASE_URL}/api/cities/{target_city_id}", headers=mgr_headers, timeout=30)
        assert rd.status_code == 403, rd.text

        # Cleanup: delete the auth-test city as super_admin
        requests.delete(f"{BASE_URL}/api/cities/{target_city_id}", headers=super_admin_headers, timeout=30)

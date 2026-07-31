import os
import pytest
import requests

BASE_URL = os.environ.get('EXPO_PUBLIC_BACKEND_URL', 'https://workforce-intel-41.preview.emergentagent.com').rstrip('/')


def _login_otp(email: str) -> str:
    r = requests.post(f"{BASE_URL}/api/auth/request-otp", json={'email': email}, timeout=30)
    r.raise_for_status()
    code = r.json().get('dev_otp')
    assert code, f"dev_otp missing in response for {email}: {r.text}"
    r2 = requests.post(f"{BASE_URL}/api/auth/verify-otp", json={'email': email, 'code': code}, timeout=30)
    r2.raise_for_status()
    tok = r2.json().get('token') or r2.json().get('access_token')
    assert tok, f"token missing for {email}: {r2.text}"
    return tok


@pytest.fixture(scope='session')
def base_url():
    return BASE_URL


@pytest.fixture(scope='session')
def super_admin_token():
    return _login_otp('kane.p@asapinfotech.com')


@pytest.fixture(scope='session')
def super_admin_headers(super_admin_token):
    return {'Authorization': f'Bearer {super_admin_token}', 'Content-Type': 'application/json'}


@pytest.fixture(scope='session')
def login_as():
    """Helper to log in any user by email and get Authorization headers."""
    def _do(email: str):
        tok = _login_otp(email)
        return {'Authorization': f'Bearer {tok}', 'Content-Type': 'application/json'}
    return _do

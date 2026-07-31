"""Tests for HR analytics summary, on-leave, and availability endpoints."""
import os
import requests
from datetime import datetime, timezone

BASE_URL = os.environ.get('EXPO_PUBLIC_BACKEND_URL', 'https://workforce-intel-41.preview.emergentagent.com').rstrip('/')


class TestHrAnalyticsSummary:
    def test_summary_shape_super_admin(self, super_admin_headers):
        r = requests.get(f"{BASE_URL}/api/hr/analytics/summary", headers=super_admin_headers, timeout=30)
        assert r.status_code == 200, r.text
        data = r.json()
        for key in ('month_start', 'month_end', 'leaves_by_type', 'top_late', 'total_leave_days', 'total_pending'):
            assert key in data, f"missing key: {key}"

        # Dates format
        datetime.strptime(data['month_start'], '%Y-%m-%d')
        datetime.strptime(data['month_end'], '%Y-%m-%d')
        # month_start must be the 1st of some month
        assert data['month_start'].endswith('-01'), data['month_start']

        assert isinstance(data['leaves_by_type'], list)
        for e in data['leaves_by_type']:
            assert 'leave_type_name' in e and 'days' in e

        assert isinstance(data['top_late'], list)
        for e in data['top_late']:
            assert 'salesman_id' in e and 'name' in e and 'late_count' in e

        assert isinstance(data['total_leave_days'], (int, float))
        assert isinstance(data['total_pending'], int)

    def test_summary_manager_scope(self, super_admin_headers):
        # Uses super_admin only — we cannot easily get a manager token here without new users.
        # Basic sanity test for city_id filter — pass a random UUID; should return empty scope.
        r = requests.get(
            f"{BASE_URL}/api/hr/analytics/summary",
            headers=super_admin_headers,
            params={'city_id': 'no-such-city-id'},
            timeout=30,
        )
        assert r.status_code == 200, r.text
        data = r.json()
        # scope=[] path returns empty leaves_by_type and top_late
        assert data['leaves_by_type'] == []
        assert data['top_late'] == []


class TestHrOnLeave:
    def test_on_leave_default_today(self, super_admin_headers):
        r = requests.get(f"{BASE_URL}/api/hr/on-leave", headers=super_admin_headers, timeout=30)
        assert r.status_code == 200, r.text
        data = r.json()
        assert 'date' in data and 'rows' in data
        datetime.strptime(data['date'], '%Y-%m-%d')
        assert isinstance(data['rows'], list)

    def test_on_leave_specific_date(self, super_admin_headers):
        today = datetime.now(timezone.utc).strftime('%Y-%m-%d')
        r = requests.get(
            f"{BASE_URL}/api/hr/on-leave",
            headers=super_admin_headers,
            params={'date': today},
            timeout=30,
        )
        assert r.status_code == 200
        data = r.json()
        assert data['date'] == today

    def test_on_leave_rejects_bad_date(self, super_admin_headers):
        r = requests.get(
            f"{BASE_URL}/api/hr/on-leave",
            headers=super_admin_headers,
            params={'date': 'not-a-date'},
            timeout=30,
        )
        assert r.status_code == 400


class TestHrAvailability:
    def test_availability_shape(self, super_admin_headers):
        today = datetime.now(timezone.utc).strftime('%Y-%m-%d')
        r = requests.get(
            f"{BASE_URL}/api/hr/availability",
            headers=super_admin_headers,
            params={'date': today},
            timeout=30,
        )
        assert r.status_code == 200, r.text
        data = r.json()
        assert data['date'] == today
        assert 'by_salesman' in data
        assert isinstance(data['by_salesman'], dict)

    def test_availability_with_salesman_ids(self, super_admin_headers):
        today = datetime.now(timezone.utc).strftime('%Y-%m-%d')
        r = requests.get(
            f"{BASE_URL}/api/hr/availability",
            headers=super_admin_headers,
            params={'date': today, 'salesman_ids': 'nobody-1,nobody-2'},
            timeout=30,
        )
        assert r.status_code == 200
        assert r.json()['by_salesman'] == {}

    def test_availability_rejects_bad_date(self, super_admin_headers):
        r = requests.get(
            f"{BASE_URL}/api/hr/availability",
            headers=super_admin_headers,
            params={'date': 'garbage'},
            timeout=30,
        )
        assert r.status_code == 400

    def test_availability_missing_date(self, super_admin_headers):
        r = requests.get(f"{BASE_URL}/api/hr/availability", headers=super_admin_headers, timeout=30)
        assert r.status_code == 422  # FastAPI missing required query param

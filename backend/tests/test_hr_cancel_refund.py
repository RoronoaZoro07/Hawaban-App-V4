"""Backend tests for HR request cancel with refund modes."""
import os
import uuid
import requests
import pytest

BASE_URL = os.environ.get('EXPO_PUBLIC_BACKEND_URL', 'https://workforce-intel-41.preview.emergentagent.com').rstrip('/')


def _find_balance(headers, salesman_id, leave_type_id, year):
    r = requests.get(
        f"{BASE_URL}/api/hr/leave-balances",
        headers=headers,
        params={'salesman_id': salesman_id, 'year': year},
        timeout=30,
    )
    assert r.status_code == 200, r.text
    rows = r.json()
    for b in rows:
        if b['leave_type_id'] == leave_type_id and b['year'] == year:
            return b
    return None


@pytest.fixture(scope='module')
def hr_setup(super_admin_headers, login_as):
    """Create city, manager, salesman, leave_type, allocate balance."""
    from datetime import datetime
    year = datetime.utcnow().year

    city_name = f"TEST_HRCITY_{uuid.uuid4().hex[:6].upper()}"
    rc = requests.post(
        f"{BASE_URL}/api/cities",
        headers=super_admin_headers,
        json={'name': city_name, 'state': 'HRState'},
        timeout=30,
    )
    assert rc.status_code == 200, rc.text
    city_id = rc.json()['id']

    mgr_email = f"test_hrmgr_{uuid.uuid4().hex[:8]}@asapinfotech.com"
    rm = requests.post(
        f"{BASE_URL}/api/users",
        headers=super_admin_headers,
        json={'email': mgr_email, 'name': 'TEST HR Mgr', 'role': 'sales_manager', 'city_id': city_id},
        timeout=30,
    )
    assert rm.status_code == 200, rm.text
    mgr = rm.json()

    sm_email = f"test_hrsm_{uuid.uuid4().hex[:8]}@asapinfotech.com"
    rs = requests.post(
        f"{BASE_URL}/api/users",
        headers=super_admin_headers,
        json={
            'email': sm_email,
            'name': 'TEST HR SM',
            'role': 'salesman',
            'city_id': city_id,
            'manager_id': mgr['id'],
        },
        timeout=30,
    )
    assert rs.status_code == 200, rs.text
    sm = rs.json()

    lt_name = f"TEST_LT_{uuid.uuid4().hex[:6].upper()}"
    rlt = requests.post(
        f"{BASE_URL}/api/hr/leave-types",
        headers=super_admin_headers,
        json={'name': lt_name, 'annual_days': 20},
        timeout=30,
    )
    assert rlt.status_code == 200, rlt.text
    lt = rlt.json()

    mgr_headers = login_as(mgr_email)
    sm_headers = login_as(sm_email)

    yield {
        'year': year,
        'city_id': city_id,
        'manager': mgr,
        'salesman': sm,
        'salesman_email': sm_email,
        'manager_email': mgr_email,
        'leave_type': lt,
        'mgr_headers': mgr_headers,
        'sm_headers': sm_headers,
    }


def _create_and_approve(super_admin_headers, sm_headers, mgr_headers, salesman_id, leave_type_id, date_from, date_to):
    """Salesman creates a leave request; manager approves it. Returns request dict."""
    rq = requests.post(
        f"{BASE_URL}/api/hr/requests",
        headers=sm_headers,
        json={
            'request_type': 'leave',
            'leave_type_id': leave_type_id,
            'date_from': date_from,
            'date_to': date_to,
            'reason': 'TEST',
        },
        timeout=30,
    )
    assert rq.status_code == 200, rq.text
    req = rq.json()
    ap = requests.post(
        f"{BASE_URL}/api/hr/requests/{req['id']}/approve",
        headers=mgr_headers,
        timeout=30,
    )
    assert ap.status_code == 200, ap.text
    return ap.json()


class TestHrCancelRefund:
    def test_refund_full_restores_used_to_zero(self, super_admin_headers, hr_setup):
        s = hr_setup
        sm_id = s['salesman']['id']
        lt_id = s['leave_type']['id']

        # baseline
        b0 = _find_balance(super_admin_headers, sm_id, lt_id, s['year'])
        assert b0 is not None, "balance auto-init should have run"
        used_before = float(b0['used'])

        req = _create_and_approve(super_admin_headers, s['sm_headers'], s['mgr_headers'],
                                  sm_id, lt_id, f"{s['year']}-06-02", f"{s['year']}-06-04")
        assert req['status'] == 'approved'
        days = float(req['days_count'])
        assert days == 3.0, f"expected 3 days, got {days}"

        # Confirm used went up by 3
        b1 = _find_balance(super_admin_headers, sm_id, lt_id, s['year'])
        assert abs(b1['used'] - (used_before + days)) < 1e-6

        # Cancel with full refund
        rc = requests.post(
            f"{BASE_URL}/api/hr/requests/{req['id']}/cancel",
            headers=s['mgr_headers'],
            json={'refund': 'full', 'reason': 'TEST full refund'},
            timeout=30,
        )
        assert rc.status_code == 200, rc.text
        assert rc.json()['status'] == 'cancelled'

        b2 = _find_balance(super_admin_headers, sm_id, lt_id, s['year'])
        assert abs(b2['used'] - used_before) < 1e-6, (
            f"full refund should restore used from {b1['used']} back to {used_before}, got {b2['used']}"
        )

        # Notification emitted to salesman
        rn = requests.get(f"{BASE_URL}/api/notifications", headers=s['sm_headers'], timeout=30)
        assert rn.status_code == 200
        types = [n.get('type') or n.get('ntype') for n in rn.json()]
        assert 'hr_request_cancelled' in types, f"missing hr_request_cancelled notification, got {types[:10]}"

    def test_refund_half_restores_half_of_days(self, super_admin_headers, hr_setup):
        s = hr_setup
        sm_id = s['salesman']['id']
        lt_id = s['leave_type']['id']

        b0 = _find_balance(super_admin_headers, sm_id, lt_id, s['year'])
        used_before = float(b0['used'])

        req = _create_and_approve(super_admin_headers, s['sm_headers'], s['mgr_headers'],
                                  sm_id, lt_id, f"{s['year']}-07-10", f"{s['year']}-07-13")
        days = float(req['days_count'])
        assert days == 4.0

        b1 = _find_balance(super_admin_headers, sm_id, lt_id, s['year'])
        assert abs(b1['used'] - (used_before + days)) < 1e-6

        rc = requests.post(
            f"{BASE_URL}/api/hr/requests/{req['id']}/cancel",
            headers=s['mgr_headers'],
            json={'refund': 'half', 'reason': 'TEST half'},
            timeout=30,
        )
        assert rc.status_code == 200, rc.text

        b2 = _find_balance(super_admin_headers, sm_id, lt_id, s['year'])
        # half refund => refunded = days/2 = 2. used = used_before + 4 - 2 = used_before + 2
        assert abs(b2['used'] - (used_before + days / 2)) < 1e-6, (
            f"half refund expected used={used_before + days/2}, got {b2['used']}"
        )

    def test_refund_none_leaves_used_unchanged(self, super_admin_headers, hr_setup):
        s = hr_setup
        sm_id = s['salesman']['id']
        lt_id = s['leave_type']['id']

        b0 = _find_balance(super_admin_headers, sm_id, lt_id, s['year'])
        used_before = float(b0['used'])

        req = _create_and_approve(super_admin_headers, s['sm_headers'], s['mgr_headers'],
                                  sm_id, lt_id, f"{s['year']}-08-15", f"{s['year']}-08-16")
        days = float(req['days_count'])
        assert days == 2.0

        b1 = _find_balance(super_admin_headers, sm_id, lt_id, s['year'])
        assert abs(b1['used'] - (used_before + days)) < 1e-6

        rc = requests.post(
            f"{BASE_URL}/api/hr/requests/{req['id']}/cancel",
            headers=s['mgr_headers'],
            json={'refund': 'none', 'reason': 'TEST none'},
            timeout=30,
        )
        assert rc.status_code == 200, rc.text

        b2 = _find_balance(super_admin_headers, sm_id, lt_id, s['year'])
        assert abs(b2['used'] - b1['used']) < 1e-6, (
            f"none refund should NOT change used; before-cancel {b1['used']}, after {b2['used']}"
        )

    def test_cancel_invalid_refund_mode_rejected(self, super_admin_headers, hr_setup):
        s = hr_setup
        req = _create_and_approve(super_admin_headers, s['sm_headers'], s['mgr_headers'],
                                  s['salesman']['id'], s['leave_type']['id'],
                                  f"{s['year']}-09-01", f"{s['year']}-09-01")
        rc = requests.post(
            f"{BASE_URL}/api/hr/requests/{req['id']}/cancel",
            headers=s['mgr_headers'],
            json={'refund': 'bogus'},
            timeout=30,
        )
        assert rc.status_code == 400, rc.text
        # cleanup — cancel it properly
        requests.post(
            f"{BASE_URL}/api/hr/requests/{req['id']}/cancel",
            headers=s['mgr_headers'],
            json={'refund': 'full'},
            timeout=30,
        )

    def test_manager_can_cancel_own_teams_request(self, super_admin_headers, hr_setup):
        """Managers CAN cancel requests they own (per problem statement)."""
        s = hr_setup
        req = _create_and_approve(super_admin_headers, s['sm_headers'], s['mgr_headers'],
                                  s['salesman']['id'], s['leave_type']['id'],
                                  f"{s['year']}-10-05", f"{s['year']}-10-05")
        rc = requests.post(
            f"{BASE_URL}/api/hr/requests/{req['id']}/cancel",
            headers=s['mgr_headers'],
            json={'refund': 'full'},
            timeout=30,
        )
        assert rc.status_code == 200, rc.text

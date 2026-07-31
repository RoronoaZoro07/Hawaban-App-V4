# SalesBeat / Hawaban — Product Requirements (Phase 9: HR & Attendance)

## Overview
Extends the existing SalesBeat app with an HR / Attendance / Leave module for salesmen, with manager approvals and city-scoped visibility.

## Roles
- `salesman` — applies for leave / partial day, views own logs & balances.
- `sales_manager` — approves/rejects requests from own city's team; sees On Leave board scoped to city.
- `super_admin` — configures shift schedule + leave types; adjusts balances; sees all requests across cities.

## Features shipped in Phase 9
1. **Shift schedule (global)** — Super admin edits start_time, end_time, late_grace_minutes, week_off_days, timezone offset.
2. **Leave types + balances** — Super admin CRUD; balances (allocated / used / remaining) initialised per salesman per leave type per year. Adjustable by super admin.
3. **Requests** — `leave` (multi-day) or `partial_day` (0.5 day, first/second half). Balance-guarded at submission and again at approval.
4. **Approvals** — Manager scoped to own city; super_admin sees all. By-ID endpoints return 404 for out-of-scope items.
5. **On Leave Today board** — Avatar row on the dashboard with AM/PM half-day badge; overflow `+N` opens full list.
6. **Availability-aware Assign Visits** — Approved full-day leave triggers confirm dialog on Assign; partial-day shows AM/PM suffix in salesman picker.
7. **Logs & shifts** — Extended shift history with status badges: ON_TIME, LATE, SWIPES_MISSING, WEEK_OFF, ON_LEAVE, NO_RECORD.
8. **Notifications** — In-app notifications (existing collection) for request created / approved / rejected. Push deferred to mobile build.

## Backend endpoints (all prefixed `/api`)
- `GET/PUT /hr/schedule`
- `GET/POST/PUT/DELETE /hr/leave-types(/{id})`
- `GET /hr/leave-balances`, `POST /hr/leave-balances/adjust`
- `POST /hr/requests`, `GET /hr/requests`, `GET /hr/requests/pending-count`, `POST /hr/requests/{id}/approve|reject`
- `GET /hr/on-leave`
- `GET /hr/availability`
- `GET /hr/shifts/logs`

## Collections
- `hr_settings` — single doc `{id:'schedule', ...}`
- `leave_types` — `{id, name, annual_days, created_at}`
- `leave_balances` — `{id, salesman_id, leave_type_id, year, allocated, used, created_at}`
- `hr_requests` — `{id, salesman_id, request_type, leave_type_id, date_from, date_to, partial_period, days_count, reason, status, created_at, decided_by, decided_at, decision_reason}`

## Frontend
- Entry point: **More → "Attendance & Leave"** (single link, works for all roles → routes to `/hr`).
- HR hub adapts by role (salesman = raise request + logs + balances; manager = pending approvals + all requests; super_admin = HR settings + approvals + all requests).
- Existing dashboards get the On Leave Today board.

## Deferred
- Push notifications (`EMERGENT_PUSH_KEY` provisioning) will be wired in when the user adds native push, after deployment.

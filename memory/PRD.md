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
- New `admin` role (between sales_manager and super_admin) so manager leave requests flow up to Admin — requires cascading changes to `require_role`, `_manager_owns_request`, and the approver-notification logic.

## Phase 10 — Polish & Insights (latest)
- **HR Analytics tile** on admin & manager dashboards (`/hr/analytics/summary`): leaves-this-month by type + top late arrivals + total leave days + pending count.
- **Permanent "On Leave Today" tile** — deep charcoal design (no purple gradient), always visible, empty-state included, tap opens a full sheet listing everyone on leave with FULL / HALF badges.
- **Notification interactability** — hr_request_created notifications route to `/hr/pending-approvals?highlight={id}` and pulse-scroll to the exact row; hr_request_approved/rejected/cancelled route to `/hr/requests-history?highlight={id}` with the same pulse animation.
- **Cancel-with-refund** on approved leaves (`POST /hr/requests/{id}/cancel`): full / half / none refund options adjust `leave_balances.used`; new `refunded_days` field on the request; salesman gets an `hr_request_cancelled` notification. UI exposed in RequestsHistoryScreen for managers/super_admin.
- **City soft-delete** (`DELETE /cities/{id}`, super_admin only) — cities disappear from every picker (add retailer, dealer filters, city dropdowns) but existing dealers keep their references. Re-creating an existing name resurrects the row (idempotent).
- **City filter dropdown** on DealersScreen — replaces the cluttered horizontal city-chip row with a single "Filter by city" dropdown chip that opens a bottom sheet; super_admin gets an inline delete button per city inside the sheet.
- **Yellow (warning) tint on Assign Visits** salesman picker for anyone on approved leave — thicker 2-px border and darker text so it can never be mistaken for a normal available salesman.
- **Global dark mode toggle** (More → Appearance sun/moon switch). Stored under `app_theme_mode` (AsyncStorage). `theme.colors` is mutated in place at boot before styles are computed, so both the legacy light screens and the dark HR section adopt the same palette. Toggling calls `Updates.reloadAsync()` for a clean JS reload.

import { storage } from './utils/storage';

const BASE = process.env.EXPO_PUBLIC_BACKEND_URL as string;
export const API_URL = `${BASE}/api`;
export const TOKEN_KEY = 'sb_auth_token';

export async function getToken(): Promise<string | null> {
  return await storage.secureGet<string>(TOKEN_KEY, '');
}

export async function setToken(token: string): Promise<void> {
  await storage.secureSet(TOKEN_KEY, token);
}

export async function clearToken(): Promise<void> {
  await storage.secureRemove(TOKEN_KEY);
}

export interface ApiError extends Error {
  status?: number;
  detail?: string;
}

async function request<T = any>(
  path: string,
  opts: { method?: string; body?: any; auth?: boolean } = {}
): Promise<T> {
  const { method = 'GET', body, auth = true } = opts;
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (auth) {
    const t = await getToken();
    if (t) headers['Authorization'] = `Bearer ${t}`;
  }
  const res = await fetch(`${API_URL}${path}`, {
    method,
    headers,
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  let data: any = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = text;
  }
  if (!res.ok) {
    const err: ApiError = new Error(
      (data && (data.detail || data.message)) || `Request failed (${res.status})`
    );
    err.status = res.status;
    err.detail = data?.detail;
    throw err;
  }
  return data as T;
}

export const api = {
  requestOtp: (email: string) => request('/auth/request-otp', { method: 'POST', body: { email }, auth: false }),
  verifyOtp: (email: string, code: string) => request<{ token: string; user: any }>('/auth/verify-otp', { method: 'POST', body: { email, code }, auth: false }),
  me: () => request('/auth/me'),

  listUsers: (cityId?: string | null) => {
    const qs = cityId ? `?city_id=${encodeURIComponent(cityId)}` : '';
    return request<any[]>(`/users${qs}`);
  },
  listUserCities: () => request<{ cities: string[] }>('/users/cities'),
  listCities: () => request<Array<{ id: string; name: string; state: string; created_at: string }>>('/cities'),
  createCity: (data: { name: string; state: string }) => request('/cities', { method: 'POST', body: data }),
  deleteCity: (id: string) => request<{ ok: boolean }>(`/cities/${id}`, { method: 'DELETE' }),
  listRegions: (cityId?: string | null) => {
    const qs = cityId ? `?city_id=${encodeURIComponent(cityId)}` : '';
    return request<Array<{ id: string; name: string; city_id: string; city_name?: string; created_at: string }>>(`/regions${qs}`);
  },
  createRegion: (data: { name: string; city_id: string }) => request('/regions', { method: 'POST', body: data }),
  createUser: (data: any) => request('/users', { method: 'POST', body: data }),
  updateUser: (id: string, data: any) => request(`/users/${id}`, { method: 'PUT', body: data }),
  deleteUser: (id: string) => request(`/users/${id}`, { method: 'DELETE' }),
  setSalesmanTarget: (id: string, data: {
    target_visits_monthly?: number | null;
    target_revenue_monthly?: number | null;
    target_product_units_monthly?: number | null;
    target_retailers_monthly?: number | null;
    target_product_id?: string | null;
  }) => request(`/salesman/${id}/target`, { method: 'PUT', body: data }),

  listDealers: (cityId?: string | null) => {
    const qs = cityId ? `?city_id=${encodeURIComponent(cityId)}` : '';
    return request<any[]>(`/dealers${qs}`);
  },
  createDealer: (data: any) => request('/dealers', { method: 'POST', body: data }),
  updateDealer: (id: string, data: any) => request(`/dealers/${id}`, { method: 'PUT', body: data }),
  deleteDealer: (id: string) => request(`/dealers/${id}`, { method: 'DELETE' }),

  listProducts: (params?: { q?: string; category?: string }) => {
    const qs = params
      ? '?' + Object.entries(params).filter(([, v]) => v).map(([k, v]) => `${k}=${encodeURIComponent(String(v))}`).join('&')
      : '';
    return request<any[]>(`/products${qs}`);
  },
  listProductCategories: () =>
    request<{ categories: string[] }>('/products/categories'),
  createProduct: (data: any) => request('/products', { method: 'POST', body: data }),
  updateProduct: (id: string, data: any) => request(`/products/${id}`, { method: 'PUT', body: data }),
  deleteProduct: (id: string) => request(`/products/${id}`, { method: 'DELETE' }),

  assignVisits: (data: { salesman_id: string; date: string; dealer_ids: string[] }) =>
    request<{ ok: boolean; assigned: number; already_assigned: number; total_requested: number }>('/visits/assign', { method: 'POST', body: data }),
  listVisits: (params?: { date?: string; salesman_id?: string }) => {
    const qs = params
      ? '?' + Object.entries(params).filter(([, v]) => v).map(([k, v]) => `${k}=${encodeURIComponent(String(v))}`).join('&')
      : '';
    return request<any[]>(`/visits${qs}`);
  },
  getVisit: (id: string) => request<any>(`/visits/${id}`),
  deleteVisit: (id: string) => request(`/visits/${id}`, { method: 'DELETE' }),
  checkIn: (id: string, latitude: number, longitude: number) =>
    request<any>(`/visits/${id}/check-in`, { method: 'POST', body: { latitude, longitude } }),
  checkOut: (id: string, latitude: number, longitude: number) =>
    request<any>(`/visits/${id}/check-out`, { method: 'POST', body: { latitude, longitude } }),
  addPhoto: (id: string, data: string, latitude?: number | null, longitude?: number | null) =>
    request<any>(`/visits/${id}/photos`, { method: 'POST', body: { data, latitude, longitude } }),
  deletePhoto: (id: string, photoId: string) =>
    request<any>(`/visits/${id}/photos/${photoId}`, { method: 'DELETE' }),
  photoRawUrl: (visitId: string, photoId: string) =>
    `${API_URL}/visits/${visitId}/photos/${photoId}/raw`,

  // Phase 6 — Visit Notes
  addVisitNote: (id: string, text: string) =>
    request<any>(`/visits/${id}/notes`, { method: 'POST', body: { text } }),
  deleteVisitNote: (id: string, noteId: string) =>
    request<any>(`/visits/${id}/notes/${noteId}`, { method: 'DELETE' }),

  // Phase 6 — Off-site Approvals
  listPendingApprovals: () =>
    request<{ rows: any[] }>('/visits/pending-approval'),
  approveCheckin: (visitId: string, acceptLocation: boolean = true) =>
    request<any>(`/visits/${visitId}/approve-checkin?accept_suggested_location=${acceptLocation}`, {
      method: 'POST',
    }),
  rejectCheckin: (visitId: string, reason?: string) =>
    request<any>(`/visits/${visitId}/reject-checkin`, {
      method: 'POST',
      body: { reason: reason || null },
    }),

  // Phase 6 — Dealer 360
  dealerSummary: (dealerId: string) =>
    request<any>(`/dealers/${dealerId}/summary`),

  // Phase 7 — Bulk Assign
  bulkAssignVisits: (rows: { salesman_email: string; dealer_name: string; date: string }[]) =>
    request<any>('/visits/bulk-assign', { method: 'POST', body: { rows } }),

  // Phase 7 — Dashboard filters
  dashboardOverviewFiltered: (params: {
    days?: number;
    salesman_id?: string | null;
    dealer_id?: string | null;
    product_id?: string | null;
    city?: string | null;
  }) => {
    const qs = Object.entries(params)
      .filter(([, v]) => v !== undefined && v !== null && v !== '')
      .map(([k, v]) => `${k}=${encodeURIComponent(String(v))}`)
      .join('&');
    return request<any>(`/dashboard/overview${qs ? '?' + qs : ''}`);
  },

  // Phase 3 — Orders
  createOrder: (data: { visit_id: string; items: { product_id: string; quantity: number }[] }) =>
    request<any>('/orders', { method: 'POST', body: data }),
  listOrders: (params?: { visit_id?: string; salesman_id?: string; date?: string }) => {
    const qs = params
      ? '?' + Object.entries(params).filter(([, v]) => v).map(([k, v]) => `${k}=${encodeURIComponent(String(v))}`).join('&')
      : '';
    return request<any[]>(`/orders${qs}`);
  },
  getOrder: (id: string) => request<any>(`/orders/${id}`),

  // Phase 3 — Notifications
  listNotifications: (unreadOnly = false) =>
    request<any[]>(`/notifications${unreadOnly ? '?unread_only=true' : ''}`),
  notificationsUnreadCount: () => request<{ count: number }>('/notifications/unread-count'),
  markNotificationRead: (id: string) =>
    request<any>(`/notifications/${id}/read`, { method: 'POST' }),
  markAllNotificationsRead: () =>
    request<{ ok: boolean; updated: number }>('/notifications/read-all', { method: 'POST' }),

  // Phase 4 — Payments
  createCheckoutSession: (orderId: string, returnUrl: string) =>
    request<any>(`/orders/${orderId}/checkout-session`, {
      method: 'POST',
      body: { return_url: returnUrl },
    }),
  manualCollectPayment: (sessionId: string, note?: string) =>
    request<any>(`/payments/${sessionId}/manual-collect`, { method: 'POST', body: { note } }),
  getPaymentSession: (sessionId: string) =>
    request<any>(`/payments/session/${sessionId}`),
  managerBeat: (params?: { date?: string; date_from?: string; date_to?: string; salesman_id?: string; status?: string; payment_status?: string }) => {
    const qs = params
      ? '?' + Object.entries(params).filter(([, v]) => v).map(([k, v]) => `${k}=${encodeURIComponent(String(v))}`).join('&')
      : '';
    return request<{ date: string; rows: any[] }>(`/manager/beat${qs}`);
  },

  // Salesman personal metrics + activity timeline
  salesmanMetrics: (days: number = 7) =>
    request<any>(`/salesman/metrics?days=${days}`),

  // Phase 5 — Dashboard
  dashboardOverview: (days: number = 7) =>
    request<any>(`/dashboard/overview?days=${days}`),

  // Phase 8 — Clock-in / Live tracking
  trackingClockIn: (latitude: number, longitude: number, accuracy?: number | null) =>
    request<any>('/tracking/clock-in', { method: 'POST', body: { latitude, longitude, accuracy } }),
  trackingClockOut: (latitude: number, longitude: number, accuracy?: number | null) =>
    request<any>('/tracking/clock-out', { method: 'POST', body: { latitude, longitude, accuracy } }),
  trackingPing: (pings: { latitude: number; longitude: number; accuracy?: number | null; ts?: string }[]) =>
    request<{ ok: boolean; accepted: number }>('/tracking/ping', { method: 'POST', body: { pings } }),
  trackingMe: () => request<{ active: any | null; last: any | null }>('/tracking/me'),
  trackingActive: () => request<{ rows: any[] }>('/tracking/active'),
  trackingShift: (shiftId: string) => request<any>(`/tracking/shift/${shiftId}`),
  trackingListShifts: (salesmanId: string, params?: { date?: string; limit?: number }) => {
    const qs = params
      ? '?' + Object.entries(params).filter(([, v]) => v !== undefined && v !== null).map(([k, v]) => `${k}=${encodeURIComponent(String(v))}`).join('&')
      : '';
    return request<{ rows: any[] }>(`/tracking/salesman/${salesmanId}/shifts${qs}`);
  },

  // Phase 9 — HR / Attendance / Leave
  hrGetSchedule: () => request<any>('/hr/schedule'),
  hrUpdateSchedule: (data: {
    start_time?: string;
    end_time?: string;
    late_grace_minutes?: number;
    week_off_days?: number[];
    timezone_offset_minutes?: number;
  }) => request<any>('/hr/schedule', { method: 'PUT', body: data }),
  hrListLeaveTypes: () => request<any[]>('/hr/leave-types'),
  hrCreateLeaveType: (data: { name: string; annual_days: number }) =>
    request<any>('/hr/leave-types', { method: 'POST', body: data }),
  hrUpdateLeaveType: (id: string, data: { name: string; annual_days: number }) =>
    request<any>(`/hr/leave-types/${id}`, { method: 'PUT', body: data }),
  hrDeleteLeaveType: (id: string) =>
    request<any>(`/hr/leave-types/${id}`, { method: 'DELETE' }),
  hrListLeaveBalances: (params?: { salesman_id?: string; year?: number }) => {
    const qs = params
      ? '?' +
        Object.entries(params)
          .filter(([, v]) => v !== undefined && v !== null && v !== '')
          .map(([k, v]) => `${k}=${encodeURIComponent(String(v))}`)
          .join('&')
      : '';
    return request<any[]>(`/hr/leave-balances${qs}`);
  },
  hrAdjustLeaveBalance: (data: {
    salesman_id: string;
    leave_type_id: string;
    year: number;
    allocated?: number;
    used?: number;
    delta_allocated?: number;
  }) => request<any>('/hr/leave-balances/adjust', { method: 'POST', body: data }),
  hrCreateRequest: (data: {
    request_type: 'leave' | 'partial_day';
    leave_type_id: string;
    date_from: string;
    date_to: string;
    partial_period?: 'first_half' | 'second_half';
    reason?: string;
  }) => request<any>('/hr/requests', { method: 'POST', body: data }),
  hrListRequests: (params?: {
    status?: string;
    salesman_id?: string;
    city_id?: string;
  }) => {
    const qs = params
      ? '?' +
        Object.entries(params)
          .filter(([, v]) => v !== undefined && v !== null && v !== '')
          .map(([k, v]) => `${k}=${encodeURIComponent(String(v))}`)
          .join('&')
      : '';
    return request<any[]>(`/hr/requests${qs}`);
  },
  hrPendingCount: () => request<{ count: number }>('/hr/requests/pending-count'),
  hrApproveRequest: (id: string) =>
    request<any>(`/hr/requests/${id}/approve`, { method: 'POST' }),
  hrRejectRequest: (id: string, reason?: string) =>
    request<any>(`/hr/requests/${id}/reject`, {
      method: 'POST',
      body: { reason: reason || null },
    }),
  hrCancelRequest: (id: string, data: { refund: 'full' | 'half' | 'none'; reason?: string }) =>
    request<any>(`/hr/requests/${id}/cancel`, {
      method: 'POST',
      body: data,
    }),
  hrAnalyticsSummary: (cityId?: string) =>
    request<{
      month_start: string;
      month_end: string;
      leaves_by_type: { leave_type_name: string; days: number }[];
      top_late: { salesman_id: string; name: string; late_count: number }[];
      total_leave_days: number;
      total_pending: number;
    }>(`/hr/analytics/summary${cityId ? `?city_id=${encodeURIComponent(cityId)}` : ''}`),
  hrOnLeave: (params?: { date?: string; city_id?: string }) => {
    const qs = params
      ? '?' +
        Object.entries(params)
          .filter(([, v]) => v !== undefined && v !== null && v !== '')
          .map(([k, v]) => `${k}=${encodeURIComponent(String(v))}`)
          .join('&')
      : '';
    return request<{ date: string; rows: any[] }>(`/hr/on-leave${qs}`);
  },
  hrAvailability: (params: { date: string; salesman_ids?: string[] }) => {
    const qs =
      `?date=${encodeURIComponent(params.date)}` +
      (params.salesman_ids && params.salesman_ids.length
        ? `&salesman_ids=${encodeURIComponent(params.salesman_ids.join(','))}`
        : '');
    return request<{ date: string; by_salesman: Record<string, any> }>(`/hr/availability${qs}`);
  },
  hrShiftLogs: (params?: { days?: number; salesman_id?: string }) => {
    const qs = params
      ? '?' +
        Object.entries(params)
          .filter(([, v]) => v !== undefined && v !== null && v !== '')
          .map(([k, v]) => `${k}=${encodeURIComponent(String(v))}`)
          .join('&')
      : '';
    return request<{ rows: any[]; schedule: any }>(`/hr/shifts/logs${qs}`);
  },
};

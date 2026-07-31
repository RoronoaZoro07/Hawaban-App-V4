import os
import logging
import random
import hashlib
import hmac
import json
import uuid
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import List, Optional

import jwt
import httpx
from fastapi import FastAPI, APIRouter, HTTPException, Depends, Request
from fastapi.security import HTTPBearer, HTTPAuthorizationCredentials
from fastapi.responses import HTMLResponse
from dotenv import load_dotenv
from starlette.middleware.cors import CORSMiddleware
from motor.motor_asyncio import AsyncIOMotorClient
from pydantic import BaseModel, Field, EmailStr

ROOT_DIR = Path(__file__).parent
load_dotenv(ROOT_DIR / '.env')

MONGO_URL = os.environ['MONGO_URL']
DB_NAME = os.environ['DB_NAME']
JWT_SECRET = os.environ['JWT_SECRET']
JWT_ALG = 'HS256'
JWT_EXP_HOURS = 24 * 30  # 30 days
OTP_EXP_MINUTES = 10
# Emergent-managed Resend email integration (proxy URL is a constant, must not be env-based)
EMAIL_BASE_URL = 'https://integrations.emergentagent.com'
EMERGENT_EMAIL_KEY = os.environ.get('EMERGENT_EMAIL_KEY', '')
EMAIL_FROM_NAME = os.environ.get('EMAIL_FROM_NAME', 'SalesBeat')
SEED_SUPER_ADMIN_EMAIL = os.environ.get('SEED_SUPER_ADMIN_EMAIL', 'kane.p@asapinfotech.com')
DEV_EXPOSE_OTP = os.environ.get('DEV_EXPOSE_OTP', 'false').lower() == 'true'

# Resend (direct) as alternate email provider
RESEND_API_KEY = os.environ.get('RESEND_API_KEY', '').strip()
RESEND_FROM_ADDRESS = os.environ.get('RESEND_FROM_ADDRESS', 'SalesBeat <onboarding@resend.dev>')

# Razorpay (test / sandbox). If unset, we fall back to a manual "collected via UPI" flow.
RAZORPAY_KEY_ID = os.environ.get('RAZORPAY_KEY_ID', '').strip()
RAZORPAY_KEY_SECRET = os.environ.get('RAZORPAY_KEY_SECRET', '').strip()
RAZORPAY_WEBHOOK_SECRET = os.environ.get('RAZORPAY_WEBHOOK_SECRET', '').strip()
PUBLIC_BACKEND_URL = os.environ.get('PUBLIC_BACKEND_URL', '').rstrip('/')
RAZORPAY_API_BASE = 'https://api.razorpay.com/v1'
RAZORPAY_ENABLED = bool(RAZORPAY_KEY_ID and RAZORPAY_KEY_SECRET)

client = AsyncIOMotorClient(MONGO_URL)
db = client[DB_NAME]

app = FastAPI(title='SalesBeat API')
api_router = APIRouter(prefix='/api')

logging.basicConfig(level=logging.INFO, format='%(asctime)s - %(name)s - %(levelname)s - %(message)s')
logger = logging.getLogger(__name__)

ROLES = ('super_admin', 'admin', 'sales_manager', 'salesman')
# Numeric rank — higher = more authority. Used by HR approvals so a request
# always flows to the role directly above the applicant.
ROLE_RANK = {
    'salesman': 1,
    'sales_manager': 2,
    'admin': 3,
    'super_admin': 4,
}


def _approver_role_for(applicant_role: str) -> Optional[str]:
    """Which role approves leave for the given applicant role.

    salesman → sales_manager (city-scoped)
    sales_manager → admin (global)
    admin → super_admin (global)
    super_admin → None (can't request leave)
    """
    return {
        'salesman': 'sales_manager',
        'sales_manager': 'admin',
        'admin': 'super_admin',
    }.get(applicant_role)
security = HTTPBearer(auto_error=True)

# Geo-fence radius for check-in validation (metres)
CHECKIN_GEOFENCE_M = int(os.environ.get('CHECKIN_GEOFENCE_M', '100'))
MAX_VISIT_NOTES = 20
MAX_PHOTOS_PER_VISIT_HARD_CAP = 60  # generous cap; keeps a document from ballooning


def haversine_m(lat1: float, lng1: float, lat2: float, lng2: float) -> float:
    """Great-circle distance in metres between two lat/lng points."""
    import math
    R = 6371000.0
    p1 = math.radians(lat1)
    p2 = math.radians(lat2)
    dp = math.radians(lat2 - lat1)
    dl = math.radians(lng2 - lng1)
    a = math.sin(dp / 2) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(dl / 2) ** 2
    return 2 * R * math.asin(math.sqrt(a))


def _order_total_for_product(order: dict, product_id: Optional[str]) -> float:
    """Return an order's contribution, optionally restricted to a single product."""
    if not product_id:
        return float(order.get('total', 0))
    total = 0.0
    for it in (order.get('items') or []):
        if it.get('product_id') == product_id:
            total += float(it.get('quantity', 0)) * float(it.get('unit_price', 0))
    return total


# ---------------- Models ----------------
class OtpRequest(BaseModel):
    email: EmailStr


class OtpVerify(BaseModel):
    email: EmailStr
    code: str


class UserCreate(BaseModel):
    email: EmailStr
    name: str
    role: str
    manager_id: Optional[str] = None
    phone: Optional[str] = None
    city: Optional[str] = None
    state: Optional[str] = None
    city_id: Optional[str] = None


class UserUpdate(BaseModel):
    name: Optional[str] = None
    role: Optional[str] = None
    manager_id: Optional[str] = None
    active: Optional[bool] = None
    phone: Optional[str] = None
    city: Optional[str] = None
    state: Optional[str] = None
    city_id: Optional[str] = None


class UserOut(BaseModel):
    id: str
    email: EmailStr
    name: str
    role: str
    manager_id: Optional[str] = None
    active: bool = True
    phone: Optional[str] = None
    city: Optional[str] = None
    state: Optional[str] = None
    city_id: Optional[str] = None
    target_visits_monthly: Optional[int] = None
    target_revenue_monthly: Optional[float] = None
    target_product_units_monthly: Optional[int] = None
    target_retailers_monthly: Optional[int] = None
    target_product_id: Optional[str] = None
    created_at: str


class SalesmanTargetIn(BaseModel):
    target_visits_monthly: Optional[int] = None
    target_revenue_monthly: Optional[float] = None
    target_product_units_monthly: Optional[int] = None
    target_retailers_monthly: Optional[int] = None
    target_product_id: Optional[str] = None


class DealerIn(BaseModel):
    name: str
    address: str = ''
    phone: str = ''
    gst_no: str = ''
    region: str = ''
    region_id: Optional[str] = None
    city: Optional[str] = None
    city_id: Optional[str] = None
    latitude: Optional[float] = None
    longitude: Optional[float] = None
    salesman_id: Optional[str] = None
    photo_base64: Optional[str] = None


class DealerOut(DealerIn):
    id: str
    created_at: str
    added_by_id: Optional[str] = None
    added_by_name: Optional[str] = None


class CityIn(BaseModel):
    name: str
    state: str


class CityOut(BaseModel):
    id: str
    name: str
    state: str
    created_at: str


class RegionIn(BaseModel):
    name: str
    city_id: str


class RegionOut(BaseModel):
    id: str
    name: str
    city_id: str
    city_name: Optional[str] = None
    created_at: str


class ProductIn(BaseModel):
    name: str
    unit_price: float
    category: Optional[str] = None
    stock: Optional[int] = None
    image_url: Optional[str] = None
    sku: Optional[str] = None
    description: Optional[str] = None


class ProductOut(ProductIn):
    id: str
    created_at: str


class AssignVisits(BaseModel):
    salesman_id: str
    date: str  # YYYY-MM-DD
    dealer_ids: List[str]


class GeoPoint(BaseModel):
    latitude: float
    longitude: float


class PhotoUpload(BaseModel):
    data: str  # base64 (data URL or raw)
    latitude: Optional[float] = None
    longitude: Optional[float] = None


class VisitPhotoOut(BaseModel):
    id: str
    taken_at: str
    latitude: Optional[float] = None
    longitude: Optional[float] = None
    data: Optional[str] = None


class VisitNoteOut(BaseModel):
    id: str
    text: str
    created_at: str
    author_id: str
    author_name: Optional[str] = None


class VisitNoteIn(BaseModel):
    text: str


class VisitOut(BaseModel):
    id: str
    salesman_id: str
    dealer_id: str
    dealer_name: str
    date: str
    status: str
    is_future: bool = False
    check_in_at: Optional[str] = None
    check_in_lat: Optional[float] = None
    check_in_lng: Optional[float] = None
    check_in_distance_m: Optional[float] = None
    check_out_at: Optional[str] = None
    check_out_lat: Optional[float] = None
    check_out_lng: Optional[float] = None
    photo_count: int = 0
    photos: Optional[List[VisitPhotoOut]] = None
    notes: Optional[List[VisitNoteOut]] = None
    off_site: bool = False
    pending_approval: bool = False
    approved_by: Optional[str] = None
    approved_at: Optional[str] = None
    assigned_by: Optional[str] = None
    created_at: str


# ---------------- Phase 3 Models: Orders & Notifications ----------------
class OrderItemIn(BaseModel):
    product_id: str
    quantity: int


class OrderCreate(BaseModel):
    visit_id: str
    items: List[OrderItemIn]


class OrderItemOut(BaseModel):
    product_id: str
    product_name: str
    unit_price: float
    quantity: int
    line_total: float


class OrderOut(BaseModel):
    id: str
    visit_id: str
    dealer_id: str
    dealer_name: str
    salesman_id: str
    items: List[OrderItemOut]
    total: float
    payment_status: str = 'unpaid'
    amount_paid: float = 0.0
    paid_at: Optional[str] = None
    payment_method: Optional[str] = None
    payment_reference: Optional[str] = None
    created_at: str


class NotificationOut(BaseModel):
    id: str
    user_id: str
    type: str
    title: str
    body: str
    ref_type: Optional[str] = None
    ref_id: Optional[str] = None
    read: bool
    created_at: str


class CheckoutSessionIn(BaseModel):
    return_url: str


class ManualCollectIn(BaseModel):
    note: Optional[str] = None


class PaymentSessionOut(BaseModel):
    session_id: str
    mode: str  # 'razorpay' | 'manual'
    checkout_url: Optional[str] = None
    razorpay_key_id: Optional[str] = None
    razorpay_order_id: Optional[str] = None
    amount_paise: int
    currency: str
    status: str


class VerifyPaymentIn(BaseModel):
    session_id: str
    razorpay_payment_id: str
    razorpay_order_id: str
    razorpay_signature: str


# ---------------- Helpers ----------------
def now_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


def today_iso() -> str:
    return datetime.now(timezone.utc).strftime('%Y-%m-%d')


def hash_otp(code: str) -> str:
    return hashlib.sha256(f"{code}:{JWT_SECRET}".encode()).hexdigest()


def make_jwt(user_id: str) -> str:
    payload = {
        'sub': user_id,
        'iat': datetime.now(timezone.utc),
        'exp': datetime.now(timezone.utc) + timedelta(hours=JWT_EXP_HOURS),
    }
    return jwt.encode(payload, JWT_SECRET, algorithm=JWT_ALG)


def decode_jwt(token: str) -> str:
    try:
        payload = jwt.decode(token, JWT_SECRET, algorithms=[JWT_ALG])
        return payload['sub']
    except jwt.PyJWTError:
        raise HTTPException(401, 'Invalid or expired token')


def user_public(u: dict) -> dict:
    return {
        'id': u['id'],
        'email': u['email'],
        'name': u['name'],
        'role': u['role'],
        'manager_id': u.get('manager_id'),
        'active': u.get('active', True),
        'phone': u.get('phone'),
        'city': u.get('city'),
        'state': u.get('state'),
        'city_id': u.get('city_id'),
        'target_visits_monthly': u.get('target_visits_monthly'),
        'target_revenue_monthly': u.get('target_revenue_monthly'),
        'target_product_units_monthly': u.get('target_product_units_monthly'),
        'target_retailers_monthly': u.get('target_retailers_monthly'),
        'target_product_id': u.get('target_product_id'),
        'created_at': u.get('created_at', ''),
    }


async def get_current_user(cred: HTTPAuthorizationCredentials = Depends(security)) -> dict:
    uid = decode_jwt(cred.credentials)
    u = await db.users.find_one({'id': uid}, {'_id': 0})
    if not u:
        raise HTTPException(401, 'User not found')
    if not u.get('active', True):
        raise HTTPException(403, 'Account deactivated')
    return u


def require_role(*roles):
    async def dep(user=Depends(get_current_user)):
        if user['role'] not in roles:
            raise HTTPException(403, 'Forbidden: insufficient role')
        return user
    return dep


async def _count_active_super_admins(exclude_id: Optional[str] = None) -> int:
    q: dict = {'role': 'super_admin', 'active': True}
    if exclude_id:
        q['id'] = {'$ne': exclude_id}
    return await db.users.count_documents(q)


async def _manager_city_id(user: dict) -> Optional[str]:
    """Return the sales_manager's canonical city_id, resolving legacy free-text
    `city` on the fly when the account predates the master-list migration."""
    if not user:
        return None
    cid = user.get('city_id')
    if cid:
        return cid
    if user.get('city'):
        c = await _resolve_city(None, user.get('city'), user.get('state') or '')
        return c['id'] if c else None
    return None


async def _manager_owns_salesman(manager: dict, salesman: Optional[dict]) -> bool:
    """City-based ownership check: a sales_manager can act on any salesman in
    the same city. Historically we gated by `salesman.manager_id == manager.id`,
    but managers in the same city now share the whole team (see PRD)."""
    if not salesman:
        return False
    if manager.get('role') != 'sales_manager':
        return True
    mgr_city = await _manager_city_id(manager)
    sm_city = salesman.get('city_id')
    if not sm_city and salesman.get('city'):
        c = await _resolve_city(None, salesman.get('city'), salesman.get('state') or '')
        sm_city = c['id'] if c else None
    if not mgr_city:
        # Manager has no city on file — fall back to legacy manager_id gate so
        # we never widen access unexpectedly for a broken profile.
        return salesman.get('manager_id') == manager['id']
    return sm_city == mgr_city


async def _team_salesman_ids(manager_id: str) -> List[str]:
    """Return every salesman user-id visible to a given sales_manager.

    Scope is *city-wide*: any active-or-inactive salesman in the manager's
    canonical city is part of their team, regardless of who created them or
    which manager they were originally assigned to. This mirrors dealer scoping
    and matches the product spec (two managers in the same city share the same
    team; a salesman added by a super_admin becomes visible to every manager
    in that city immediately)."""
    mgr = await db.users.find_one({'id': manager_id}, {'_id': 0})
    if not mgr:
        return []
    city_id = await _manager_city_id(mgr)
    if city_id:
        q: dict = {'role': 'salesman', 'city_id': city_id}
    else:
        # Broken/legacy manager without a resolvable city — fall back to the
        # historical manager_id gate rather than exposing everyone.
        q = {'role': 'salesman', 'manager_id': manager_id}
    rows = await db.users.find(q, {'_id': 0, 'id': 1}).to_list(2000)
    return [r['id'] for r in rows]


def _norm_city_key(name: str) -> str:
    return ' '.join((name or '').split()).lower()


async def _upsert_city(name: str, state: str) -> Optional[dict]:
    """Case/whitespace-insensitive upsert into the cities collection.
    Returns the persisted city doc (or None if name is empty).
    """
    name = ' '.join((name or '').split())
    state = ' '.join((state or '').split())
    if not name:
        return None
    key = name.lower()
    existing = await db.cities.find_one({'name_lower': key}, {'_id': 0})
    if existing:
        # Backfill state onto legacy rows that were saved without one.
        if state and not existing.get('state'):
            await db.cities.update_one({'id': existing['id']}, {'$set': {'state': state}})
            existing['state'] = state
        return existing
    doc = {
        'id': str(uuid.uuid4()),
        'name': name,
        'name_lower': key,
        'state': state,
        'created_at': now_iso(),
    }
    await db.cities.insert_one(doc)
    return {k: v for k, v in doc.items() if k != '_id'}


async def _resolve_city(
    city_id: Optional[str], name: Optional[str], state: Optional[str] = ''
) -> Optional[dict]:
    """Resolve a city reference from either an id or a name (case-insensitive)."""
    if city_id:
        c = await db.cities.find_one({'id': city_id}, {'_id': 0})
        if c:
            return c
    if name:
        key = _norm_city_key(name)
        if key:
            return await db.cities.find_one({'name_lower': key}, {'_id': 0})
    return None


def _norm_region_key(name: str) -> str:
    return ' '.join((name or '').split()).lower()


async def _upsert_region(name: str, city_id: str) -> Optional[dict]:
    """Case/whitespace-insensitive upsert into the regions collection, scoped
    to a city. Returns the persisted region doc (or None if name or city_id is
    empty)."""
    name = ' '.join((name or '').split())
    if not name or not city_id:
        return None
    key = name.lower()
    existing = await db.regions.find_one(
        {'city_id': city_id, 'name_lower': key}, {'_id': 0}
    )
    if existing:
        return existing
    doc = {
        'id': str(uuid.uuid4()),
        'name': name,
        'name_lower': key,
        'city_id': city_id,
        'created_at': now_iso(),
    }
    await db.regions.insert_one(doc)
    return {k: v for k, v in doc.items() if k != '_id'}


async def _resolve_region(
    region_id: Optional[str], name: Optional[str], city_id: Optional[str]
) -> Optional[dict]:
    """Resolve a region reference from either an id or (name + city_id)."""
    if region_id:
        r = await db.regions.find_one({'id': region_id}, {'_id': 0})
        if r:
            return r
    if name and city_id:
        key = _norm_region_key(name)
        if key:
            return await db.regions.find_one(
                {'city_id': city_id, 'name_lower': key}, {'_id': 0}
            )
    return None


async def create_notification(
    user_id: str,
    ntype: str,
    title: str,
    body: str,
    ref_type: Optional[str] = None,
    ref_id: Optional[str] = None,
) -> None:
    """Insert an in-app notification for the given user. Never raises."""
    try:
        doc = {
            'id': str(uuid.uuid4()),
            'user_id': user_id,
            'type': ntype,
            'title': title,
            'body': body,
            'ref_type': ref_type,
            'ref_id': ref_id,
            'read': False,
            'created_at': now_iso(),
        }
        await db.notifications.insert_one(doc)
    except Exception as e:
        logger.error(f"create_notification failed: {e}")


def _notification_public(n: dict) -> dict:
    return {
        'id': n['id'],
        'user_id': n['user_id'],
        'type': n.get('type', ''),
        'title': n.get('title', ''),
        'body': n.get('body', ''),
        'ref_type': n.get('ref_type'),
        'ref_id': n.get('ref_id'),
        'read': bool(n.get('read', False)),
        'created_at': n.get('created_at', ''),
    }


async def send_otp_email(email: str, code: str) -> None:
    """Send OTP email. Tries Resend first, then Emergent-managed email. Logs to console if neither is configured."""
    subject = 'Your SalesBeat Login Code'
    html = f"""
    <html><body style="font-family:Arial,sans-serif;background:#F4F5F7;padding:24px;">
      <div style="max-width:480px;margin:0 auto;background:#FFFFFF;border-radius:12px;padding:32px;border:1px solid #E5E7EB;">
        <h2 style="color:#2F5233;margin:0 0 8px 0;">SalesBeat Login Code</h2>
        <p style="color:#374151;margin:0 0 24px 0;">Use this one-time code to sign in to your account:</p>
        <div style="background:#E2EAE5;border-radius:8px;padding:16px;text-align:center;">
          <span style="font-size:32px;letter-spacing:8px;color:#2F5233;font-weight:700;">{code}</span>
        </div>
        <p style="color:#4B5563;font-size:13px;margin-top:24px;">This code expires in {OTP_EXP_MINUTES} minutes. If you didn't request this, you can safely ignore this email.</p>
      </div>
    </body></html>
    """

    # 1) Prefer Resend if configured
    if RESEND_API_KEY:
        try:
            async with httpx.AsyncClient(timeout=15) as client_http:
                resp = await client_http.post(
                    'https://api.resend.com/emails',
                    headers={
                        'Authorization': f'Bearer {RESEND_API_KEY}',
                        'Content-Type': 'application/json',
                    },
                    json={
                        'from': RESEND_FROM_ADDRESS,
                        'to': [email],
                        'subject': subject,
                        'html': html,
                    },
                )
            resp.raise_for_status()
            logger.info(f"OTP email sent via Resend to {email}")
            return
        except httpx.HTTPStatusError as e:
            logger.error(f"Resend send failed ({e.response.status_code}): {e.response.text}")
        except Exception as e:
            logger.error(f"Resend send error for {email}: {e}")

    # 2) Fall back to Emergent-managed email if configured
    if EMERGENT_EMAIL_KEY:
        payload = {
            'to': [email],
            'subject': subject,
            'html': html,
            'from_name': EMAIL_FROM_NAME,
        }
        try:
            async with httpx.AsyncClient(timeout=30) as client_http:
                resp = await client_http.post(
                    f"{EMAIL_BASE_URL}/api/v1/email/send",
                    headers={'X-Email-Key': EMERGENT_EMAIL_KEY},
                    json=payload,
                )
            resp.raise_for_status()
            logger.info(f"OTP email sent via Emergent to {email}")
            return
        except httpx.HTTPStatusError as e:
            logger.error(f"Emergent email send failed ({e.response.status_code}): {e.response.text}")
        except Exception as e:
            logger.error(f"Emergent email send error for {email}: {e}")

    # 3) Nothing configured — log the code in dev mode so the app is usable
    logger.warning(f"[DEV MODE] OTP for {email}: {code} (no email provider configured)")


# ---------------- Auth Routes ----------------
@api_router.post('/auth/request-otp')
async def request_otp(body: OtpRequest):
    email = body.email.lower().strip()
    user = await db.users.find_one({'email': email}, {'_id': 0})
    if not user:
        raise HTTPException(404, 'No account with this email. Please contact your administrator.')
    if not user.get('active', True):
        raise HTTPException(403, 'This account has been deactivated.')

    code = f"{random.randint(0, 999999):06d}"
    otp_doc = {
        'id': str(uuid.uuid4()),
        'email': email,
        'code_hash': hash_otp(code),
        'created_at': now_iso(),
        'expires_at': (datetime.now(timezone.utc) + timedelta(minutes=OTP_EXP_MINUTES)).isoformat(),
        'used': False,
        'attempts': 0,
    }
    await db.otps.delete_many({'email': email})
    await db.otps.insert_one(otp_doc)
    await send_otp_email(email, code)
    resp = {'ok': True, 'message': f'OTP sent to {email}', 'expires_in_minutes': OTP_EXP_MINUTES}
    if DEV_EXPOSE_OTP:
        # Dev/test only. NEVER enable in production. Controlled by DEV_EXPOSE_OTP env var.
        resp['dev_otp'] = code
    return resp


@api_router.post('/auth/verify-otp')
async def verify_otp(body: OtpVerify):
    email = body.email.lower().strip()
    code = body.code.strip()
    otp = await db.otps.find_one({'email': email}, sort=[('created_at', -1)])
    if not otp:
        raise HTTPException(400, 'No active OTP. Please request a new code.')
    if otp.get('used'):
        raise HTTPException(400, 'This code has already been used.')
    if datetime.now(timezone.utc) > datetime.fromisoformat(otp['expires_at']):
        raise HTTPException(400, 'This code has expired. Please request a new one.')
    if otp.get('attempts', 0) >= 5:
        raise HTTPException(429, 'Too many failed attempts. Please request a new code.')
    if otp['code_hash'] != hash_otp(code):
        await db.otps.update_one({'id': otp['id']}, {'$inc': {'attempts': 1}})
        raise HTTPException(400, 'Invalid code. Please try again.')

    await db.otps.update_one({'id': otp['id']}, {'$set': {'used': True}})
    user = await db.users.find_one({'email': email}, {'_id': 0})
    if not user or not user.get('active', True):
        raise HTTPException(403, 'Account not available.')
    token = make_jwt(user['id'])
    return {'token': token, 'user': user_public(user)}


@api_router.get('/auth/me')
async def get_me(user=Depends(get_current_user)):
    return user_public(user)


# ---------------- User Management ----------------
@api_router.get('/users', response_model=List[UserOut])
async def list_users(
    user=Depends(require_role('super_admin', 'sales_manager')),
    city: Optional[str] = None,
    city_id: Optional[str] = None,
):
    if user['role'] == 'sales_manager':
        # Managers in the same city share the same team: they see themselves,
        # every peer manager in that city, and every salesman in that city —
        # regardless of who originally created any given account.
        mgr_city_id = await _manager_city_id(user)
        if not mgr_city_id:
            # Broken profile — degrade to the legacy single-manager view.
            users = await db.users.find(
                {'$or': [
                    {'id': user['id']},
                    {'role': 'salesman', 'manager_id': user['id']},
                ]},
                {'_id': 0},
            ).to_list(1000)
        else:
            mgr_city = await db.cities.find_one({'id': mgr_city_id}, {'_id': 0, 'name': 1})
            city_clause: dict = {'city_id': mgr_city_id}
            if mgr_city and mgr_city.get('name'):
                # Include legacy rows that still only have the free-text city.
                city_clause = {'$or': [
                    {'city_id': mgr_city_id},
                    {'city': mgr_city['name']},
                ]}
            users = await db.users.find(
                {
                    '$and': [
                        {'role': {'$in': ['sales_manager', 'salesman']}},
                        city_clause,
                    ],
                },
                {'_id': 0},
            ).to_list(1000)
            # Guarantee the caller themself is always in the list (in case of
            # any city-mismatch on their own row).
            if not any(u['id'] == user['id'] for u in users):
                users.insert(0, user)
    else:
        q: dict = {}
        resolved = await _resolve_city(city_id, city)
        if resolved:
            q['$or'] = [
                {'city_id': resolved['id']},
                {'city': resolved['name']},
            ]
        users = await db.users.find(q, {'_id': 0}).to_list(1000)
    return [user_public(u) for u in users]


@api_router.get('/users/cities')
async def list_user_cities_legacy(user=Depends(require_role('super_admin'))):
    """Kept for backward-compatibility: returns just the string names.
    New callers should use `/cities` which returns id, name and state."""
    rows = await db.cities.find(
        {'$or': [{'deleted_at': None}, {'deleted_at': {'$exists': False}}]},
        {'_id': 0},
    ).sort('name', 1).to_list(2000)
    return {'cities': [c['name'] for c in rows]}


@api_router.get('/cities', response_model=List[CityOut])
async def list_cities(user=Depends(get_current_user)):
    # Hide soft-deleted cities from all callers so they can no longer be
    # picked in "add retailer", filters, etc. Existing rows that reference
    # a deleted city keep their `city_id`, but the city no longer appears.
    rows = await db.cities.find(
        {'$or': [{'deleted_at': None}, {'deleted_at': {'$exists': False}}]},
        {'_id': 0, 'name_lower': 0},
    ).sort('name', 1).to_list(2000)
    return rows


@api_router.post('/cities', response_model=CityOut)
async def create_city(body: CityIn, user=Depends(require_role('super_admin'))):
    name = (body.name or '').strip()
    state = (body.state or '').strip()
    if not name:
        raise HTTPException(400, 'City name is required')
    if not state:
        raise HTTPException(400, 'State is required')
    doc = await _upsert_city(name, state)
    # If the row exists but is soft-deleted, un-delete it (super_admin
    # explicitly re-added the city).
    if doc and doc.get('deleted_at'):
        await db.cities.update_one({'id': doc['id']}, {'$unset': {'deleted_at': ''}})
        doc.pop('deleted_at', None)
    return {k: v for k, v in doc.items() if k != 'name_lower'}


@api_router.delete('/cities/{city_id}')
async def delete_city(city_id: str, user=Depends(require_role('super_admin'))):
    """Soft-delete a city. The row stays in place so existing dealers /
    salesmen keep a stable reference, but it disappears from the picker
    lists (add retailer, filters, city dropdowns) app-wide.
    """
    c = await db.cities.find_one({'id': city_id}, {'_id': 0})
    if not c:
        raise HTTPException(404, 'City not found')
    if c.get('deleted_at'):
        return {'ok': True, 'already_deleted': True}
    await db.cities.update_one(
        {'id': city_id},
        {'$set': {'deleted_at': now_iso(), 'deleted_by': user['id']}},
    )
    return {'ok': True}


@api_router.get('/regions', response_model=List[RegionOut])
async def list_regions(
    user=Depends(get_current_user),
    city_id: Optional[str] = None,
):
    """List regions. Optional `city_id` filter. Managers/salesmen with a city
    on their profile are always scoped to their own city (they cannot see
    regions in other cities).
    """
    q: dict = {}
    if user['role'] in ('sales_manager', 'salesman'):
        # Force to caller's own city — mirrors the dealer/city rules.
        user_city_id = user.get('city_id')
        if not user_city_id:
            # Legacy user with just a free-text city — resolve it.
            c = await _resolve_city(None, user.get('city') or '', user.get('state') or '')
            user_city_id = c['id'] if c else None
        if not user_city_id:
            return []
        q['city_id'] = user_city_id
    elif city_id:
        q['city_id'] = city_id
    rows = await db.regions.find(q, {'_id': 0, 'name_lower': 0}).sort('name', 1).to_list(2000)
    # Attach city_name for convenience.
    city_ids = list({r['city_id'] for r in rows if r.get('city_id')})
    cmap: dict = {}
    if city_ids:
        async for c in db.cities.find({'id': {'$in': city_ids}}, {'_id': 0, 'id': 1, 'name': 1}):
            cmap[c['id']] = c['name']
    for r in rows:
        r['city_name'] = cmap.get(r.get('city_id'))
    return rows


@api_router.post('/regions', response_model=RegionOut)
async def create_region(
    body: RegionIn,
    user=Depends(require_role('super_admin', 'sales_manager')),
):
    name = (body.name or '').strip()
    if not name:
        raise HTTPException(400, 'Region name is required')
    if not body.city_id:
        raise HTTPException(400, 'City is required')
    city = await db.cities.find_one({'id': body.city_id}, {'_id': 0})
    if not city:
        raise HTTPException(400, 'Selected city is invalid')
    # Managers can only add regions in their OWN city.
    if user['role'] == 'sales_manager':
        mgr_city = user.get('city_id')
        if not mgr_city:
            c = await _resolve_city(None, user.get('city') or '', user.get('state') or '')
            mgr_city = c['id'] if c else None
        if mgr_city and mgr_city != body.city_id:
            raise HTTPException(403, 'You can only add regions in your own city')
    doc = await _upsert_region(name, body.city_id)
    out = {k: v for k, v in (doc or {}).items() if k != 'name_lower'}
    out['city_name'] = city.get('name')
    return out


async def _resolve_city_for_create(
    role: str, body_city_id: Optional[str], body_city: Optional[str], body_state: Optional[str]
) -> Optional[dict]:
    """For super_admin creates. Resolves to a canonical city doc, refusing free-text."""
    if role not in ('sales_manager', 'salesman'):
        return None
    if body_city_id:
        c = await db.cities.find_one({'id': body_city_id}, {'_id': 0})
        if not c:
            raise HTTPException(400, 'Selected city is invalid')
        return c
    if body_city:
        c = await _resolve_city(None, body_city, body_state or '')
        if not c:
            raise HTTPException(
                400,
                f"City '{body_city}' is not in the master list. Ask a Super Admin to add it first.",
            )
        return c
    raise HTTPException(400, 'City is required for manager/salesman accounts')


@api_router.post('/users', response_model=UserOut)
async def create_user(
    body: UserCreate,
    current=Depends(require_role('super_admin', 'sales_manager')),
):
    if body.role not in ROLES:
        raise HTTPException(400, 'Invalid role')
    email = body.email.lower().strip()
    if await db.users.find_one({'email': email}):
        raise HTTPException(400, 'A user with this email already exists')

    manager_id: Optional[str] = None
    city_id: Optional[str] = None
    city: Optional[str] = None
    state: Optional[str] = None
    role = body.role

    if current['role'] == 'sales_manager':
        # Managers can ONLY create salesmen, under themselves, in their own city.
        if role != 'salesman':
            raise HTTPException(403, 'Managers can only create salesmen accounts')
        if not current.get('city_id') and not current.get('city'):
            raise HTTPException(
                400,
                'Your account is missing a city. Ask a Super Admin to update your profile before adding salesmen.',
            )
        manager_id = current['id']
        city_id = current.get('city_id')
        city = current.get('city')
        state = current.get('state')
        # Best-effort: if the manager still has a free-text city but no city_id (legacy),
        # try to migrate them onto a canonical row now.
        if not city_id and city:
            canonical = await _resolve_city(None, city, state or '')
            if canonical:
                city_id = canonical['id']
                city = canonical['name']
                state = canonical.get('state') or state
    else:
        # super_admin path
        if role == 'salesman' and body.manager_id:
            mgr = await db.users.find_one({'id': body.manager_id, 'role': 'sales_manager'})
            if not mgr:
                raise HTTPException(400, 'Selected manager is invalid')
            manager_id = body.manager_id
        canonical = await _resolve_city_for_create(role, body.city_id, body.city, body.state)
        if canonical:
            city_id = canonical['id']
            city = canonical['name']
            state = canonical.get('state')

    doc = {
        'id': str(uuid.uuid4()),
        'email': email,
        'name': body.name.strip(),
        'role': role,
        'manager_id': manager_id,
        'active': True,
        'phone': (body.phone or '').strip() or None,
        'city': city,
        'state': state,
        'city_id': city_id,
        'created_at': now_iso(),
    }
    await db.users.insert_one(doc)
    # Seed leave balances for anyone who can now request time off.
    if doc['role'] in ('salesman', 'sales_manager', 'admin'):
        try:
            await _init_leave_balances_for_salesman(doc['id'])
        except Exception as e:  # noqa: BLE001
            logger.warning(f"leave balance seed failed for {doc['id']}: {e}")
    return user_public(doc)


@api_router.put('/users/{user_id}', response_model=UserOut)
async def update_user(user_id: str, body: UserUpdate, current=Depends(require_role('super_admin'))):
    target = await db.users.find_one({'id': user_id}, {'_id': 0})
    if not target:
        raise HTTPException(404, 'User not found')

    updates: dict = {}
    if body.name is not None:
        updates['name'] = body.name.strip()

    if body.role is not None:
        if body.role not in ROLES:
            raise HTTPException(400, 'Invalid role')
        if target['role'] == 'super_admin' and body.role != 'super_admin':
            if await _count_active_super_admins(exclude_id=user_id) < 1:
                raise HTTPException(400, 'Cannot demote the last remaining Super Admin')
        updates['role'] = body.role
        if body.role != 'salesman':
            updates['manager_id'] = None

    if body.manager_id is not None:
        final_role = updates.get('role', target['role'])
        if final_role == 'salesman':
            if body.manager_id:
                mgr = await db.users.find_one({'id': body.manager_id, 'role': 'sales_manager'})
                if not mgr:
                    raise HTTPException(400, 'Selected manager is invalid')
                updates['manager_id'] = body.manager_id
            else:
                updates['manager_id'] = None

    if body.active is not None:
        if target['role'] == 'super_admin' and body.active is False:
            if await _count_active_super_admins(exclude_id=user_id) < 1:
                raise HTTPException(400, 'Cannot deactivate the last remaining Super Admin')
        updates['active'] = body.active

    if body.phone is not None:
        updates['phone'] = (body.phone or '').strip() or None

    if body.city is not None or body.city_id is not None or body.state is not None:
        # For manager/salesman, resolve to a canonical city row.
        final_role = updates.get('role', target['role'])
        if final_role in ('sales_manager', 'salesman') and (body.city or body.city_id):
            c = None
            if body.city_id:
                c = await db.cities.find_one({'id': body.city_id}, {'_id': 0})
                if not c:
                    raise HTTPException(400, 'Selected city is invalid')
            else:
                c = await _resolve_city(None, body.city, body.state or '')
                if not c:
                    raise HTTPException(
                        400,
                        f"City '{body.city}' is not in the master list. Ask a Super Admin to add it first.",
                    )
            updates['city_id'] = c['id']
            updates['city'] = c['name']
            updates['state'] = c.get('state')
        else:
            # Allow clearing city/state (super_admin editing themselves, etc.)
            if body.city is not None:
                updates['city'] = (body.city or '').strip() or None
            if body.state is not None:
                updates['state'] = (body.state or '').strip() or None
            if body.city_id is not None:
                updates['city_id'] = body.city_id or None

    # If final role is manager/salesman, require city to be present
    # (either just set in this update, or already on the record).
    final_role = updates.get('role', target['role'])
    if final_role in ('sales_manager', 'salesman'):
        final_city = updates.get('city', target.get('city'))
        touching_geo = (
            body.city is not None or body.city_id is not None or body.role is not None
        )
        if touching_geo and not final_city:
            raise HTTPException(400, 'City is required for manager/salesman accounts')

    if updates:
        await db.users.update_one({'id': user_id}, {'$set': updates})
    updated = await db.users.find_one({'id': user_id}, {'_id': 0})
    return user_public(updated)


@api_router.delete('/users/{user_id}')
async def delete_user(user_id: str, current=Depends(require_role('super_admin'))):
    target = await db.users.find_one({'id': user_id}, {'_id': 0})
    if not target:
        raise HTTPException(404, 'User not found')
    if target['id'] == current['id']:
        raise HTTPException(400, 'You cannot delete your own account while signed in')
    if target['role'] == 'super_admin' and target.get('active', True):
        if await _count_active_super_admins(exclude_id=user_id) < 1:
            raise HTTPException(400, 'Cannot delete the last remaining Super Admin')
    await db.users.delete_one({'id': user_id})
    return {'ok': True}


@api_router.put('/salesman/{user_id}/target', response_model=UserOut)
async def set_salesman_target(
    user_id: str,
    body: SalesmanTargetIn,
    current=Depends(require_role('super_admin', 'sales_manager')),
):
    """Update monthly targets for a salesman. Any subset of fields can be sent;
    passing `null` clears that particular target."""
    target = await db.users.find_one({'id': user_id}, {'_id': 0})
    if not target:
        raise HTTPException(404, 'User not found')
    if target['role'] != 'salesman':
        raise HTTPException(400, 'Targets can only be set for salesmen')

    # Managers can only set targets for salesmen in their own city (shared team).
    if current['role'] == 'sales_manager' and not await _manager_owns_salesman(current, target):
        raise HTTPException(403, "You can only set targets for salesmen in your city")

    updates: dict = {}
    if body.target_visits_monthly is not None:
        if body.target_visits_monthly < 0:
            raise HTTPException(400, 'Visits target must be zero or a positive number')
        updates['target_visits_monthly'] = int(body.target_visits_monthly)
    if body.target_revenue_monthly is not None:
        if body.target_revenue_monthly < 0:
            raise HTTPException(400, 'Revenue target must be zero or a positive number')
        updates['target_revenue_monthly'] = float(body.target_revenue_monthly)
    if body.target_product_units_monthly is not None:
        if body.target_product_units_monthly < 0:
            raise HTTPException(400, 'Product-unit target must be zero or a positive number')
        updates['target_product_units_monthly'] = int(body.target_product_units_monthly)
    if body.target_retailers_monthly is not None:
        if body.target_retailers_monthly < 0:
            raise HTTPException(400, 'Retailers target must be zero or a positive number')
        updates['target_retailers_monthly'] = int(body.target_retailers_monthly)
    if body.target_product_id is not None:
        pid = body.target_product_id.strip()
        if pid:
            prod = await db.products.find_one({'id': pid}, {'_id': 0})
            if not prod:
                raise HTTPException(400, 'Selected product is invalid')
            updates['target_product_id'] = pid
        else:
            updates['target_product_id'] = None

    if updates:
        await db.users.update_one({'id': user_id}, {'$set': updates})
    updated = await db.users.find_one({'id': user_id}, {'_id': 0})
    return user_public(updated)


# ---------------- Dealer Management ----------------
@api_router.get('/dealers', response_model=List[DealerOut])
async def list_dealers(
    user=Depends(get_current_user),
    city: Optional[str] = None,
    city_id: Optional[str] = None,
):
    q: dict = {}
    if user['role'] == 'salesman':
        q = {'salesman_id': user['id']}
    elif user['role'] == 'sales_manager':
        team = await _team_salesman_ids(user['id'])
        # Manager sees dealers in their own city (canonical city_id match) OR
        # dealers assigned to their team OR added by them.
        or_clauses: List[dict] = [
            {'salesman_id': {'$in': team}},
            {'added_by_id': {'$in': team + [user['id']]}},
        ]
        if user.get('city_id'):
            or_clauses.append({'city_id': user['city_id']})
        q = {'$or': or_clauses}
    else:
        # super_admin: optional city filter for cross-city visibility (accept id or name).
        filter_city = await _resolve_city(city_id, city)
        if filter_city:
            q['$or'] = [
                {'city_id': filter_city['id']},
                {'city': filter_city['name']},
            ]
    items = await db.dealers.find(q, {'_id': 0}).to_list(2000)
    return items


@api_router.post('/dealers', response_model=DealerOut)
async def create_dealer(body: DealerIn, user=Depends(require_role('super_admin', 'sales_manager', 'salesman'))):
    # Salesmen can only create retailers assigned to themselves.
    salesman_id = body.salesman_id
    if user['role'] == 'salesman':
        salesman_id = user['id']
    if salesman_id:
        s = await db.users.find_one({'id': salesman_id, 'role': 'salesman'})
        if not s:
            raise HTTPException(400, 'Selected salesman is invalid')
        # A manager can only assign the dealer to a salesman in their own city
        if user['role'] == 'sales_manager' and not await _manager_owns_salesman(user, s):
            raise HTTPException(403, 'You can only assign retailers to salesmen in your city')

    # City rules — resolve to a canonical city row
    resolved: Optional[dict] = None
    if user['role'] in ('sales_manager', 'salesman'):
        # Force to caller's own city.
        if user.get('city_id'):
            resolved = await db.cities.find_one({'id': user['city_id']}, {'_id': 0})
        if not resolved and user.get('city'):
            resolved = await _resolve_city(None, user.get('city'), user.get('state') or '')
        if not resolved:
            raise HTTPException(
                400,
                'Your account is missing a city. Ask a Super Admin to update your profile before adding retailers.',
            )
    else:  # super_admin
        if body.city_id:
            resolved = await db.cities.find_one({'id': body.city_id}, {'_id': 0})
            if not resolved:
                raise HTTPException(400, 'Selected city is invalid')
        elif body.city:
            resolved = await _resolve_city(None, body.city)
            if not resolved:
                raise HTTPException(
                    400,
                    f"City '{body.city}' is not in the master list. Ask a Super Admin to add it first.",
                )
        else:
            raise HTTPException(400, 'City is required when adding a retailer')

    payload = body.dict()
    payload['salesman_id'] = salesman_id
    payload['city'] = resolved['name']
    payload['city_id'] = resolved['id']

    # Resolve/normalise region → canonical regions row scoped to this city.
    region_doc: Optional[dict] = None
    if body.region_id:
        region_doc = await db.regions.find_one({'id': body.region_id}, {'_id': 0})
        if not region_doc:
            raise HTTPException(400, 'Selected region is invalid')
        if region_doc.get('city_id') != resolved['id']:
            raise HTTPException(400, "Selected region doesn't belong to this city")
    elif (body.region or '').strip():
        # Salesmen can only pick existing regions (they can't add new).
        if user['role'] == 'salesman':
            region_doc = await _resolve_region(None, body.region, resolved['id'])
            if not region_doc:
                raise HTTPException(
                    400,
                    f"Region '{body.region}' isn't in your city yet. Ask a Manager to add it first.",
                )
        else:
            region_doc = await _upsert_region(body.region, resolved['id'])
    payload['region_id'] = region_doc['id'] if region_doc else None
    payload['region'] = region_doc['name'] if region_doc else ''

    doc = {
        **payload,
        'id': str(uuid.uuid4()),
        'created_at': now_iso(),
        'added_by_id': user['id'],
        'added_by_name': user.get('name', ''),
    }
    await db.dealers.insert_one(doc)
    return {k: v for k, v in doc.items() if k != '_id'}


@api_router.put('/dealers/{dealer_id}', response_model=DealerOut)
async def update_dealer(dealer_id: str, body: DealerIn, user=Depends(require_role('super_admin', 'sales_manager'))):
    existing = await db.dealers.find_one({'id': dealer_id}, {'_id': 0})
    if not existing:
        raise HTTPException(404, 'Dealer not found')
    if body.salesman_id:
        s = await db.users.find_one({'id': body.salesman_id, 'role': 'salesman'})
        if not s:
            raise HTTPException(400, 'Selected salesman is invalid')
        if user['role'] == 'sales_manager' and not await _manager_owns_salesman(user, s):
            raise HTTPException(403, 'You can only assign retailers to salesmen in your city')

    updates = body.dict()

    # City rules on edit — manager forced to own city; super_admin uses master list.
    resolved: Optional[dict] = None
    if user['role'] == 'sales_manager':
        if user.get('city_id'):
            resolved = await db.cities.find_one({'id': user['city_id']}, {'_id': 0})
        if not resolved and user.get('city'):
            resolved = await _resolve_city(None, user.get('city'), user.get('state') or '')
        if not resolved:
            raise HTTPException(400, 'Your account is missing a city.')
    else:
        if body.city_id:
            resolved = await db.cities.find_one({'id': body.city_id}, {'_id': 0})
            if not resolved:
                raise HTTPException(400, 'Selected city is invalid')
        elif body.city:
            resolved = await _resolve_city(None, body.city)
            if not resolved:
                raise HTTPException(
                    400,
                    f"City '{body.city}' is not in the master list. Ask a Super Admin to add it first.",
                )
        elif existing.get('city_id'):
            resolved = await db.cities.find_one({'id': existing['city_id']}, {'_id': 0})
        elif existing.get('city'):
            resolved = await _resolve_city(None, existing['city'])
        if not resolved:
            raise HTTPException(400, 'City is required when saving a retailer')

    updates['city'] = resolved['name']
    updates['city_id'] = resolved['id']

    # Resolve/normalise region → canonical regions row scoped to this city.
    region_doc: Optional[dict] = None
    if body.region_id:
        region_doc = await db.regions.find_one({'id': body.region_id}, {'_id': 0})
        if not region_doc:
            raise HTTPException(400, 'Selected region is invalid')
        if region_doc.get('city_id') != resolved['id']:
            raise HTTPException(400, "Selected region doesn't belong to this city")
    elif (body.region or '').strip():
        region_doc = await _upsert_region(body.region, resolved['id'])
    updates['region_id'] = region_doc['id'] if region_doc else None
    updates['region'] = region_doc['name'] if region_doc else ''

    # Preserve added_by_* — they're set at creation and never changed on edit
    updates['added_by_id'] = existing.get('added_by_id')
    updates['added_by_name'] = existing.get('added_by_name')
    await db.dealers.update_one({'id': dealer_id}, {'$set': updates})
    d = await db.dealers.find_one({'id': dealer_id}, {'_id': 0})
    return d


@api_router.delete('/dealers/{dealer_id}')
async def delete_dealer(dealer_id: str, user=Depends(require_role('super_admin', 'sales_manager'))):
    r = await db.dealers.delete_one({'id': dealer_id})
    if r.deleted_count == 0:
        raise HTTPException(404, 'Dealer not found')
    return {'ok': True}


# ---------------- Product Management ----------------
@api_router.get('/products/categories')
async def list_product_categories(user=Depends(get_current_user)):
    """Return unique, non-empty product categories in the catalog."""
    cats = await db.products.distinct('category')
    return {'categories': sorted([c for c in cats if c])}


@api_router.get('/products', response_model=List[ProductOut])
async def list_products(
    user=Depends(get_current_user),
    q: Optional[str] = None,
    category: Optional[str] = None,
):
    query: dict = {}
    if category:
        query['category'] = category
    if q:
        query['name'] = {'$regex': q.strip(), '$options': 'i'}
    items = await db.products.find(query, {'_id': 0}).sort('name', 1).to_list(1000)
    return items


@api_router.post('/products', response_model=ProductOut)
async def create_product(body: ProductIn, user=Depends(require_role('super_admin', 'sales_manager'))):
    if body.unit_price < 0:
        raise HTTPException(400, 'Unit price cannot be negative')
    doc = {**body.dict(), 'id': str(uuid.uuid4()), 'created_at': now_iso()}
    await db.products.insert_one(doc)
    return {k: v for k, v in doc.items() if k != '_id'}


@api_router.put('/products/{product_id}', response_model=ProductOut)
async def update_product(product_id: str, body: ProductIn, user=Depends(require_role('super_admin', 'sales_manager'))):
    if body.unit_price < 0:
        raise HTTPException(400, 'Unit price cannot be negative')
    r = await db.products.update_one({'id': product_id}, {'$set': body.dict()})
    if r.matched_count == 0:
        raise HTTPException(404, 'Product not found')
    p = await db.products.find_one({'id': product_id}, {'_id': 0})
    return p


@api_router.delete('/products/{product_id}')
async def delete_product(product_id: str, user=Depends(require_role('super_admin', 'sales_manager'))):
    r = await db.products.delete_one({'id': product_id})
    if r.deleted_count == 0:
        raise HTTPException(404, 'Product not found')
    return {'ok': True}


# ---------------- Visit Assignment ----------------
MAX_PHOTOS_PER_VISIT = MAX_PHOTOS_PER_VISIT_HARD_CAP


def _visit_public(v: dict, include_photos: bool = False) -> dict:
    photos = v.get('photos')
    photo_count = len(photos) if photos is not None else int(v.get('photo_count', 0))
    v_date = v.get('date', '')
    today = today_iso()
    out = {
        'id': v['id'],
        'salesman_id': v['salesman_id'],
        'dealer_id': v['dealer_id'],
        'dealer_name': v.get('dealer_name', ''),
        'date': v_date,
        'status': v.get('status', 'pending'),
        'is_future': v_date > today,
        'check_in_at': v.get('check_in_at'),
        'check_in_lat': v.get('check_in_lat'),
        'check_in_lng': v.get('check_in_lng'),
        'check_in_distance_m': v.get('check_in_distance_m'),
        'check_out_at': v.get('check_out_at'),
        'check_out_lat': v.get('check_out_lat'),
        'check_out_lng': v.get('check_out_lng'),
        'photo_count': photo_count,
        'off_site': bool(v.get('off_site', False)),
        'pending_approval': bool(v.get('pending_approval', False)),
        'approved_by': v.get('approved_by'),
        'approved_at': v.get('approved_at'),
        'assigned_by': v.get('assigned_by'),
        'created_at': v.get('created_at', ''),
    }
    if include_photos:
        out['photos'] = [
            {
                'id': p.get('id'),
                'taken_at': p.get('taken_at'),
                'latitude': p.get('latitude'),
                'longitude': p.get('longitude'),
                'data': p.get('data'),
            }
            for p in (photos or [])
        ]
        out['notes'] = [
            {
                'id': n.get('id'),
                'text': n.get('text', ''),
                'created_at': n.get('created_at', ''),
                'author_id': n.get('author_id', ''),
                'author_name': n.get('author_name'),
            }
            for n in (v.get('notes') or [])
        ]
    return out


@api_router.post('/visits/assign')
async def assign_visits(body: AssignVisits, current=Depends(require_role('super_admin', 'sales_manager'))):
    # validate date format
    try:
        datetime.strptime(body.date, '%Y-%m-%d')
    except ValueError:
        raise HTTPException(400, 'Date must be YYYY-MM-DD')

    salesman = await db.users.find_one({'id': body.salesman_id, 'role': 'salesman', 'active': True})
    if not salesman:
        raise HTTPException(400, 'Selected salesman is invalid or inactive')
    if current['role'] == 'sales_manager' and not await _manager_owns_salesman(current, salesman):
        raise HTTPException(403, 'You can only assign visits to salesmen in your city')

    if not body.dealer_ids:
        raise HTTPException(400, 'Pick at least one dealer')

    dealers = await db.dealers.find({'id': {'$in': body.dealer_ids}}, {'_id': 0}).to_list(1000)
    known_ids = {d['id'] for d in dealers}
    missing = [d for d in body.dealer_ids if d not in known_ids]
    if missing:
        raise HTTPException(400, f'Some dealers not found: {missing[:3]}')

    created: list = []
    skipped: list = []
    for d in dealers:
        exists = await db.visits.find_one(
            {'salesman_id': body.salesman_id, 'dealer_id': d['id'], 'date': body.date},
            {'_id': 0},
        )
        if exists:
            skipped.append(d['id'])
            continue
        doc = {
            'id': str(uuid.uuid4()),
            'salesman_id': body.salesman_id,
            'dealer_id': d['id'],
            'dealer_name': d['name'],
            'date': body.date,
            'status': 'pending',
            'assigned_by': current['id'],
            'photos': [],
            'created_at': now_iso(),
        }
        await db.visits.insert_one(doc)
        created.append(doc['id'])
        # Notify assigned salesman
        await create_notification(
            user_id=body.salesman_id,
            ntype='visit_assigned',
            title='New visit assigned',
            body=f"{d['name']} · {body.date}",
            ref_type='visit',
            ref_id=doc['id'],
        )

    return {'ok': True, 'assigned': len(created), 'already_assigned': len(skipped), 'total_requested': len(body.dealer_ids)}


# ---------------- Bulk Visit Assignment (CSV) ----------------
class BulkAssignRow(BaseModel):
    salesman_email: str
    dealer_name: str
    date: str


class BulkAssignRequest(BaseModel):
    rows: List[BulkAssignRow]


@api_router.post('/visits/bulk-assign')
async def bulk_assign_visits(
    body: BulkAssignRequest,
    current=Depends(require_role('super_admin', 'sales_manager')),
):
    """Bulk-create visits from parsed CSV rows. Each row: {salesman_email, dealer_name, date}.

    - date must be YYYY-MM-DD
    - salesman_email must be an active salesman
    - dealer_name is matched case-insensitively against `dealers.name`
    - existing (salesman, dealer, date) triples are skipped
    Returns a per-row result so the caller can show a preview + errors table.
    """
    if not body.rows:
        raise HTTPException(400, 'No rows provided')
    if len(body.rows) > 500:
        raise HTTPException(400, 'Too many rows (max 500 per upload)')

    # Prefetch salesmen & dealers to avoid N queries
    sm_query: dict = {'role': 'salesman', 'active': True}
    if current['role'] == 'sales_manager':
        # City-wide scope: any salesman in the manager's city is fair game.
        mgr_city_id = await _manager_city_id(current)
        if mgr_city_id:
            sm_query['city_id'] = mgr_city_id
        else:
            # Legacy manager with no resolvable city — degrade to old gate.
            sm_query['manager_id'] = current['id']
    salesmen = await db.users.find(
        sm_query, {'_id': 0}
    ).to_list(2000)
    sm_by_email = {s['email'].lower(): s for s in salesmen}
    dealers = await db.dealers.find({}, {'_id': 0}).to_list(5000)
    d_by_name = {d['name'].strip().lower(): d for d in dealers}

    results: List[dict] = []
    created = 0
    skipped = 0
    failed = 0
    notify_ids: set = set()

    for idx, row in enumerate(body.rows, start=1):
        email = (row.salesman_email or '').strip().lower()
        dname = (row.dealer_name or '').strip().lower()
        date = (row.date or '').strip()

        result: dict = {'row': idx, 'salesman_email': row.salesman_email, 'dealer_name': row.dealer_name, 'date': row.date}
        if not email or not dname or not date:
            failed += 1
            result.update({'status': 'error', 'error': 'Missing required field'})
            results.append(result)
            continue
        try:
            datetime.strptime(date, '%Y-%m-%d')
        except ValueError:
            failed += 1
            result.update({'status': 'error', 'error': 'Date must be YYYY-MM-DD'})
            results.append(result)
            continue
        salesman = sm_by_email.get(email)
        if not salesman:
            failed += 1
            result.update({'status': 'error', 'error': 'Salesman not found or inactive'})
            results.append(result)
            continue
        dealer = d_by_name.get(dname)
        if not dealer:
            failed += 1
            result.update({'status': 'error', 'error': 'Dealer not found'})
            results.append(result)
            continue

        exists = await db.visits.find_one(
            {'salesman_id': salesman['id'], 'dealer_id': dealer['id'], 'date': date},
            {'_id': 1},
        )
        if exists:
            skipped += 1
            result.update({'status': 'skipped', 'reason': 'Already assigned'})
            results.append(result)
            continue

        doc = {
            'id': str(uuid.uuid4()),
            'salesman_id': salesman['id'],
            'dealer_id': dealer['id'],
            'dealer_name': dealer['name'],
            'date': date,
            'status': 'pending',
            'assigned_by': current['id'],
            'photos': [],
            'created_at': now_iso(),
        }
        await db.visits.insert_one(doc)
        created += 1
        notify_ids.add(salesman['id'])
        result.update({'status': 'created', 'visit_id': doc['id']})
        results.append(result)

    # One consolidated notification per salesman
    for sid in notify_ids:
        n_created = sum(1 for r in results if r.get('status') == 'created' and (sm_by_email.get(r['salesman_email'].lower()) or {}).get('id') == sid)
        await create_notification(
            user_id=sid,
            ntype='visit_assigned',
            title='New visits assigned',
            body=f'{n_created} visit(s) added to your calendar.',
            ref_type='bulk_assign',
            ref_id=None,
        )

    return {
        'ok': True,
        'total': len(body.rows),
        'created': created,
        'skipped': skipped,
        'failed': failed,
        'results': results,
    }


@api_router.get('/visits/pending-approval')
async def list_pending_approvals(current=Depends(require_role('super_admin', 'sales_manager'))):
    q: dict = {'pending_approval': True}
    if current['role'] == 'sales_manager':
        team = await _team_salesman_ids(current['id'])
        if not team:
            return {'rows': []}
        q['salesman_id'] = {'$in': team}
    visits = await db.visits.find(
        q, {'_id': 0, 'photos': 0}
    ).sort('check_in_at', -1).to_list(200)
    salesman_ids = list({v['salesman_id'] for v in visits})
    smap: dict = {}
    if salesman_ids:
        users_cursor = db.users.find({'id': {'$in': salesman_ids}}, {'_id': 0})
        async for u in users_cursor:
            smap[u['id']] = {'id': u['id'], 'name': u['name'], 'email': u['email']}
    return {
        'rows': [
            {
                **_visit_public(v, include_photos=False),
                'salesman': smap.get(v['salesman_id'], {'id': v['salesman_id'], 'name': 'Unknown', 'email': ''}),
            }
            for v in visits
        ]
    }


@api_router.get('/visits', response_model=List[VisitOut])
async def list_visits(
    user=Depends(get_current_user),
    date: Optional[str] = None,
    salesman_id: Optional[str] = None,
):
    q: dict = {}
    if user['role'] == 'salesman':
        q['salesman_id'] = user['id']
    elif user['role'] == 'sales_manager':
        team = await _team_salesman_ids(user['id'])
        if salesman_id:
            if salesman_id not in team:
                raise HTTPException(403, 'You can only view visits of your own salesmen')
            q['salesman_id'] = salesman_id
        else:
            if not team:
                return []
            q['salesman_id'] = {'$in': team}
    elif salesman_id:
        q['salesman_id'] = salesman_id
    if date:
        q['date'] = date
    items = await db.visits.find(q, {'_id': 0, 'photos': 0}).sort('created_at', -1).to_list(1000)
    # attach photo_count via aggregation-lite
    ids = [it['id'] for it in items]
    counts: dict = {}
    if ids:
        agg = await db.visits.aggregate([
            {'$match': {'id': {'$in': ids}}},
            {'$project': {'id': 1, 'count': {'$size': {'$ifNull': ['$photos', []]}}}},
        ]).to_list(1000)
        counts = {a['id']: a['count'] for a in agg}
    for it in items:
        it['photo_count'] = counts.get(it['id'], 0)
        it.setdefault('dealer_name', '')
    return [_visit_public(it) for it in items]


@api_router.get('/visits/{visit_id}', response_model=VisitOut)
async def get_visit(visit_id: str, user=Depends(get_current_user)):
    v = await db.visits.find_one({'id': visit_id}, {'_id': 0})
    if not v:
        raise HTTPException(404, 'Visit not found')
    if user['role'] == 'salesman' and v['salesman_id'] != user['id']:
        raise HTTPException(403, 'Forbidden')
    return _visit_public(v, include_photos=True)


@api_router.delete('/visits/{visit_id}')
async def delete_visit(visit_id: str, user=Depends(require_role('super_admin', 'sales_manager'))):
    r = await db.visits.delete_one({'id': visit_id})
    if r.deleted_count == 0:
        raise HTTPException(404, 'Visit not found')
    return {'ok': True}


@api_router.post('/visits/{visit_id}/check-in', response_model=VisitOut)
async def check_in(visit_id: str, body: GeoPoint, user=Depends(get_current_user)):
    v = await db.visits.find_one({'id': visit_id}, {'_id': 0})
    if not v:
        raise HTTPException(404, 'Visit not found')
    if v['salesman_id'] != user['id']:
        raise HTTPException(403, 'Only the assigned salesman can check in')
    if v.get('status') == 'visited':
        raise HTTPException(400, 'Visit is already completed')
    if v.get('date', '') > today_iso():
        raise HTTPException(400, f"This visit is scheduled for {v.get('date')}. You can check in on that day.")

    # Geo-fence: enforce 100 m radius when dealer has GPS on file
    dealer = await db.dealers.find_one({'id': v['dealer_id']}, {'_id': 0})
    d_lat = dealer.get('latitude') if dealer else None
    d_lng = dealer.get('longitude') if dealer else None
    distance_m: Optional[float] = None
    off_site = False
    pending_approval = False
    if d_lat is not None and d_lng is not None:
        distance_m = round(haversine_m(d_lat, d_lng, body.latitude, body.longitude), 1)
        if distance_m > CHECKIN_GEOFENCE_M:
            raise HTTPException(
                400,
                f"You are {int(distance_m)} m from {dealer.get('name', 'the dealer')}. "
                f"Move within {CHECKIN_GEOFENCE_M} m to check in.",
            )
    else:
        # Dealer GPS is missing — allow check-in but flag for manager approval and
        # auto-save the salesman's coordinates as a suggested dealer location.
        off_site = True
        pending_approval = True
        if dealer is not None:
            await db.dealers.update_one(
                {'id': v['dealer_id']},
                {'$set': {
                    'suggested_latitude': body.latitude,
                    'suggested_longitude': body.longitude,
                    'suggested_by': user['id'],
                    'suggested_at': now_iso(),
                }},
            )

    updates: dict = {
        'status': 'in_progress',
        'check_in_at': now_iso(),
        'check_in_lat': body.latitude,
        'check_in_lng': body.longitude,
        'check_in_distance_m': distance_m,
        'off_site': off_site,
        'pending_approval': pending_approval,
    }
    await db.visits.update_one({'id': visit_id}, {'$set': updates})

    # Notify managers/admins when approval is required
    if pending_approval:
        managers = await db.users.find(
            {'role': {'$in': ['sales_manager', 'super_admin']}, 'active': True},
            {'_id': 0, 'id': 1},
        ).to_list(200)
        for m in managers:
            await create_notification(
                user_id=m['id'],
                ntype='check_in_approval',
                title='Off-site check-in needs review',
                body=f"{user.get('name', 'A salesman')} checked in at {v.get('dealer_name', 'a dealer')} without a saved location.",
                ref_type='visit',
                ref_id=visit_id,
            )

    v = await db.visits.find_one({'id': visit_id}, {'_id': 0})
    return _visit_public(v, include_photos=True)


@api_router.post('/visits/{visit_id}/check-out', response_model=VisitOut)
async def check_out(visit_id: str, body: GeoPoint, user=Depends(get_current_user)):
    v = await db.visits.find_one({'id': visit_id}, {'_id': 0})
    if not v:
        raise HTTPException(404, 'Visit not found')
    if v['salesman_id'] != user['id']:
        raise HTTPException(403, 'Only the assigned salesman can check out')
    if not v.get('check_in_at'):
        raise HTTPException(400, 'You must check in before checking out')
    updates = {
        'status': 'visited',
        'check_out_at': now_iso(),
        'check_out_lat': body.latitude,
        'check_out_lng': body.longitude,
    }
    await db.visits.update_one({'id': visit_id}, {'$set': updates})
    v = await db.visits.find_one({'id': visit_id}, {'_id': 0})
    return _visit_public(v, include_photos=True)


@api_router.post('/visits/{visit_id}/photos', response_model=VisitOut)
async def add_photo(visit_id: str, body: PhotoUpload, user=Depends(get_current_user)):
    v = await db.visits.find_one({'id': visit_id}, {'_id': 0})
    if not v:
        raise HTTPException(404, 'Visit not found')
    if v['salesman_id'] != user['id']:
        raise HTTPException(403, 'Only the assigned salesman can add photos')
    if not v.get('check_in_at'):
        raise HTTPException(400, 'You must check in before adding photos')
    if len(v.get('photos') or []) >= MAX_PHOTOS_PER_VISIT:
        raise HTTPException(400, f'Maximum {MAX_PHOTOS_PER_VISIT} photos per visit')
    if not body.data or len(body.data) < 40:
        raise HTTPException(400, 'Photo data is missing or invalid')
    photo = {
        'id': str(uuid.uuid4()),
        'data': body.data,
        'latitude': body.latitude,
        'longitude': body.longitude,
        'taken_at': now_iso(),
    }
    await db.visits.update_one({'id': visit_id}, {'$push': {'photos': photo}})
    v = await db.visits.find_one({'id': visit_id}, {'_id': 0})
    return _visit_public(v, include_photos=True)


@api_router.delete('/visits/{visit_id}/photos/{photo_id}', response_model=VisitOut)
async def delete_photo(visit_id: str, photo_id: str, user=Depends(get_current_user)):
    v = await db.visits.find_one({'id': visit_id}, {'_id': 0})
    if not v:
        raise HTTPException(404, 'Visit not found')
    if v['salesman_id'] != user['id']:
        raise HTTPException(403, 'Only the assigned salesman can delete photos')
    await db.visits.update_one({'id': visit_id}, {'$pull': {'photos': {'id': photo_id}}})
    v = await db.visits.find_one({'id': visit_id}, {'_id': 0})
    return _visit_public(v, include_photos=True)


@api_router.get('/visits/{visit_id}/photos/{photo_id}/raw')
async def get_photo_raw(
    visit_id: str,
    photo_id: str,
    token: Optional[str] = None,
    cred: Optional[HTTPAuthorizationCredentials] = Depends(HTTPBearer(auto_error=False)),
):
    """Return the raw image bytes for a visit photo so managers/admins can view or download it.

    Accepts auth via `Authorization: Bearer <token>` header (preferred) or `?token=<jwt>`
    query param — the query-param form is used by mobile `Linking.openURL` since native
    OS browsers can't attach custom headers.
    Salesmen can only download their own visit photos; managers/admins can access any.
    """
    from fastapi.responses import Response
    import base64 as _b64

    jwt_token = None
    if cred and cred.credentials:
        jwt_token = cred.credentials
    elif token:
        jwt_token = token
    if not jwt_token:
        raise HTTPException(401, 'Missing auth token')
    uid = decode_jwt(jwt_token)
    user = await db.users.find_one({'id': uid}, {'_id': 0})
    if not user or not user.get('active', True):
        raise HTTPException(401, 'User not found or inactive')

    v = await db.visits.find_one({'id': visit_id}, {'_id': 0})
    if not v:
        raise HTTPException(404, 'Visit not found')
    if user['role'] == 'salesman' and v['salesman_id'] != user['id']:
        raise HTTPException(403, 'Forbidden')

    photo = next((p for p in (v.get('photos') or []) if p.get('id') == photo_id), None)
    if not photo or not photo.get('data'):
        raise HTTPException(404, 'Photo not found')

    data = photo['data']
    # Accept both data-URLs ("data:image/jpeg;base64,AAAA") and raw base64
    mime = 'image/jpeg'
    if isinstance(data, str) and data.startswith('data:'):
        try:
            head, b64 = data.split(',', 1)
            mime = head.split(';')[0].split(':', 1)[1] or mime
        except Exception:
            b64 = data
    else:
        b64 = data
    try:
        raw = _b64.b64decode(b64, validate=False)
    except Exception:
        raise HTTPException(500, 'Photo data is corrupted')

    fname = f"visit-{visit_id[:8]}-{photo_id[:8]}.jpg"
    return Response(
        content=raw,
        media_type=mime,
        headers={'Content-Disposition': f'attachment; filename="{fname}"'},
    )


# ---------------- Visit Notes ----------------
@api_router.post('/visits/{visit_id}/notes', response_model=VisitOut)
async def add_visit_note(visit_id: str, body: VisitNoteIn, user=Depends(get_current_user)):
    v = await db.visits.find_one({'id': visit_id}, {'_id': 0})
    if not v:
        raise HTTPException(404, 'Visit not found')
    if user['role'] == 'salesman' and v['salesman_id'] != user['id']:
        raise HTTPException(403, 'Only the assigned salesman can add notes')
    if user['role'] == 'salesman' and not v.get('check_in_at'):
        raise HTTPException(400, 'Check in first to add notes')
    text = (body.text or '').strip()
    if not text:
        raise HTTPException(400, 'Note text cannot be empty')
    if len(text) > 500:
        raise HTTPException(400, 'Note is too long (500 char max)')
    if len(v.get('notes') or []) >= MAX_VISIT_NOTES:
        raise HTTPException(400, f'Maximum {MAX_VISIT_NOTES} notes per visit')
    note = {
        'id': str(uuid.uuid4()),
        'text': text,
        'created_at': now_iso(),
        'author_id': user['id'],
        'author_name': user.get('name', ''),
    }
    await db.visits.update_one({'id': visit_id}, {'$push': {'notes': note}})
    v = await db.visits.find_one({'id': visit_id}, {'_id': 0})
    return _visit_public(v, include_photos=True)


@api_router.delete('/visits/{visit_id}/notes/{note_id}', response_model=VisitOut)
async def delete_visit_note(visit_id: str, note_id: str, user=Depends(get_current_user)):
    v = await db.visits.find_one({'id': visit_id}, {'_id': 0})
    if not v:
        raise HTTPException(404, 'Visit not found')
    note = next((n for n in (v.get('notes') or []) if n.get('id') == note_id), None)
    if not note:
        raise HTTPException(404, 'Note not found')
    if user['role'] == 'salesman' and note.get('author_id') != user['id']:
        raise HTTPException(403, 'You can only delete your own notes')
    await db.visits.update_one({'id': visit_id}, {'$pull': {'notes': {'id': note_id}}})
    v = await db.visits.find_one({'id': visit_id}, {'_id': 0})
    return _visit_public(v, include_photos=True)


# ---------------- Off-site Check-in Approval ----------------
@api_router.post('/visits/{visit_id}/approve-checkin', response_model=VisitOut)
async def approve_checkin(
    visit_id: str,
    current=Depends(require_role('super_admin', 'sales_manager')),
    accept_suggested_location: bool = True,
):
    v = await db.visits.find_one({'id': visit_id}, {'_id': 0})
    if not v:
        raise HTTPException(404, 'Visit not found')
    if not v.get('pending_approval'):
        raise HTTPException(400, 'This check-in does not need approval')

    await db.visits.update_one(
        {'id': visit_id},
        {'$set': {
            'pending_approval': False,
            'approved_by': current['id'],
            'approved_at': now_iso(),
        }},
    )

    # Optionally persist the suggested GPS onto the dealer record
    if accept_suggested_location:
        dealer = await db.dealers.find_one({'id': v['dealer_id']}, {'_id': 0})
        if dealer and dealer.get('suggested_latitude') is not None and dealer.get('suggested_longitude') is not None:
            await db.dealers.update_one(
                {'id': v['dealer_id']},
                {'$set': {
                    'latitude': dealer['suggested_latitude'],
                    'longitude': dealer['suggested_longitude'],
                }, '$unset': {'suggested_latitude': '', 'suggested_longitude': '', 'suggested_by': '', 'suggested_at': ''}},
            )

    # Notify the salesman
    await create_notification(
        user_id=v['salesman_id'],
        ntype='check_in_approved',
        title='Off-site check-in approved',
        body=f"Your check-in at {v.get('dealer_name', 'the dealer')} was approved.",
        ref_type='visit',
        ref_id=visit_id,
    )

    v = await db.visits.find_one({'id': visit_id}, {'_id': 0})
    return _visit_public(v, include_photos=True)


class RejectCheckinIn(BaseModel):
    reason: Optional[str] = None


@api_router.post('/visits/{visit_id}/reject-checkin', response_model=VisitOut)
async def reject_checkin(
    visit_id: str,
    body: RejectCheckinIn,
    current=Depends(require_role('super_admin', 'sales_manager')),
):
    """Reject an off-site check-in that is awaiting manager approval.

    The check-in timestamp, GPS and photos are cleared so the salesman can retry
    from the correct location. The visit is put back to `pending` status.
    """
    v = await db.visits.find_one({'id': visit_id}, {'_id': 0})
    if not v:
        raise HTTPException(404, 'Visit not found')
    if not v.get('pending_approval'):
        raise HTTPException(400, 'This check-in is not awaiting approval')

    reason = (body.reason or '').strip()

    await db.visits.update_one(
        {'id': visit_id},
        {
            '$set': {
                'pending_approval': False,
                'off_site': False,
                'status': 'pending',
                'rejected_by': current['id'],
                'rejected_at': now_iso(),
                'rejection_reason': reason or None,
                'check_in_at': None,
                'check_in_lat': None,
                'check_in_lng': None,
                'check_in_distance_m': None,
                'photos': [],
            }
        },
    )

    # Notify the salesman
    body_msg = f"Your off-site check-in at {v.get('dealer_name', 'the dealer')} was rejected."
    if reason:
        body_msg += f" Reason: {reason}"
    await create_notification(
        user_id=v['salesman_id'],
        ntype='check_in_rejected',
        title='Off-site check-in rejected',
        body=body_msg,
        ref_type='visit',
        ref_id=visit_id,
    )

    v = await db.visits.find_one({'id': visit_id}, {'_id': 0})
    return _visit_public(v, include_photos=True)


# ---------------- Dealer 360 ----------------
@api_router.get('/dealers/{dealer_id}/summary')
async def dealer_summary(dealer_id: str, user=Depends(get_current_user)):
    dealer = await db.dealers.find_one({'id': dealer_id}, {'_id': 0})
    if not dealer:
        raise HTTPException(404, 'Dealer not found')
    if user['role'] == 'salesman' and dealer.get('salesman_id') != user['id']:
        raise HTTPException(403, 'Forbidden')

    # Visits (most recent first)
    visits = await db.visits.find(
        {'dealer_id': dealer_id}, {'_id': 0, 'photos': 0}
    ).sort('date', -1).to_list(200)
    visit_ids = [v['id'] for v in visits]

    # Orders
    orders = await db.orders.find(
        {'dealer_id': dealer_id}, {'_id': 0}
    ).sort('created_at', -1).to_list(500)

    total_orders = len(orders)
    total_revenue = round(sum(float(o.get('total', 0)) for o in orders), 2)
    total_paid = round(
        sum(float(o.get('amount_paid', 0)) for o in orders if o.get('payment_status') == 'paid'), 2
    )
    outstanding = round(total_revenue - total_paid, 2)

    last_visit = visits[0] if visits else None
    completed_visits = sum(1 for v in visits if v.get('status') == 'visited')

    # Photos from recent visits (max 6)
    recent_visits_full = await db.visits.find(
        {'dealer_id': dealer_id, 'photos.0': {'$exists': True}}, {'_id': 0}
    ).sort('date', -1).limit(4).to_list(4)
    recent_photos: list = []
    for v in recent_visits_full:
        for p in (v.get('photos') or []):
            if len(recent_photos) >= 6:
                break
            recent_photos.append({
                'id': p.get('id'),
                'data': p.get('data'),
                'taken_at': p.get('taken_at'),
                'visit_id': v['id'],
            })
        if len(recent_photos) >= 6:
            break

    # Assigned salesman info (if any)
    assigned_salesman = None
    if dealer.get('salesman_id'):
        u = await db.users.find_one({'id': dealer['salesman_id']}, {'_id': 0})
        if u:
            assigned_salesman = {'id': u['id'], 'name': u.get('name', ''), 'email': u.get('email', '')}

    return {
        'dealer': {
            'id': dealer['id'],
            'name': dealer.get('name', ''),
            'address': dealer.get('address', ''),
            'phone': dealer.get('phone', ''),
            'gst_no': dealer.get('gst_no', ''),
            'region': dealer.get('region', ''),
            'photo_base64': dealer.get('photo_base64'),
            'latitude': dealer.get('latitude'),
            'longitude': dealer.get('longitude'),
            'salesman': assigned_salesman,
            'added_by_id': dealer.get('added_by_id'),
            'added_by_name': dealer.get('added_by_name'),
            'created_at': dealer.get('created_at', ''),
        },
        'stats': {
            'total_visits': len(visits),
            'completed_visits': completed_visits,
            'total_orders': total_orders,
            'total_revenue': total_revenue,
            'total_paid': total_paid,
            'outstanding': outstanding,
        },
        'last_visit': _visit_public(last_visit) if last_visit else None,
        'recent_visits': [_visit_public(v) for v in visits[:5]],
        'recent_orders': [_order_public(o) for o in orders[:5]],
        'recent_photos': recent_photos,
    }


# ---------------- Orders (Phase 3) ----------------
def _order_public(o: dict) -> dict:
    return {
        'id': o['id'],
        'visit_id': o['visit_id'],
        'dealer_id': o['dealer_id'],
        'dealer_name': o.get('dealer_name', ''),
        'salesman_id': o['salesman_id'],
        'items': [
            {
                'product_id': it['product_id'],
                'product_name': it.get('product_name', ''),
                'unit_price': float(it.get('unit_price', 0)),
                'quantity': int(it.get('quantity', 0)),
                'line_total': float(it.get('line_total', 0)),
            }
            for it in (o.get('items') or [])
        ],
        'total': float(o.get('total', 0)),
        'payment_status': o.get('payment_status', 'unpaid'),
        'amount_paid': float(o.get('amount_paid', 0)),
        'paid_at': o.get('paid_at'),
        'payment_method': o.get('payment_method'),
        'payment_reference': o.get('payment_reference'),
        'created_at': o.get('created_at', ''),
    }


@api_router.post('/orders', response_model=OrderOut)
async def create_order(body: OrderCreate, user=Depends(get_current_user)):
    if user['role'] != 'salesman':
        raise HTTPException(403, 'Only salesmen can book orders')
    if not body.items:
        raise HTTPException(400, 'Add at least one product to the order')

    visit = await db.visits.find_one({'id': body.visit_id}, {'_id': 0})
    if not visit:
        raise HTTPException(404, 'Visit not found')
    if visit['salesman_id'] != user['id']:
        raise HTTPException(403, 'You can only book orders on your own visits')
    if not visit.get('check_in_at'):
        raise HTTPException(400, 'Check in at the dealer before booking an order')

    product_ids = [it.product_id for it in body.items]
    products = await db.products.find({'id': {'$in': product_ids}}, {'_id': 0}).to_list(1000)
    pmap = {p['id']: p for p in products}
    missing = [pid for pid in product_ids if pid not in pmap]
    if missing:
        raise HTTPException(400, f'Some products not found: {missing[:3]}')

    items_out: list = []
    total = 0.0
    for it in body.items:
        if it.quantity <= 0:
            raise HTTPException(400, 'Quantity must be greater than zero')
        p = pmap[it.product_id]
        unit_price = float(p.get('unit_price', 0))
        line_total = round(unit_price * it.quantity, 2)
        total += line_total
        items_out.append({
            'product_id': p['id'],
            'product_name': p['name'],
            'unit_price': unit_price,
            'quantity': it.quantity,
            'line_total': line_total,
        })
    total = round(total, 2)

    doc = {
        'id': str(uuid.uuid4()),
        'visit_id': visit['id'],
        'dealer_id': visit['dealer_id'],
        'dealer_name': visit.get('dealer_name', ''),
        'salesman_id': user['id'],
        'items': items_out,
        'total': total,
        'payment_status': 'unpaid',
        'amount_paid': 0.0,
        'created_at': now_iso(),
    }
    await db.orders.insert_one(doc)

    # Notify salesman that their order is booked
    await create_notification(
        user_id=user['id'],
        ntype='order_booked',
        title='Order booked',
        body=f"{visit.get('dealer_name', 'Dealer')} · ₹{total:.2f} · {len(items_out)} item(s)",
        ref_type='order',
        ref_id=doc['id'],
    )

    return _order_public(doc)


@api_router.get('/orders', response_model=List[OrderOut])
async def list_orders(
    user=Depends(get_current_user),
    visit_id: Optional[str] = None,
    salesman_id: Optional[str] = None,
    date: Optional[str] = None,
):
    q: dict = {}
    if user['role'] == 'salesman':
        q['salesman_id'] = user['id']
    elif user['role'] == 'sales_manager':
        team = await _team_salesman_ids(user['id'])
        if salesman_id:
            if salesman_id not in team:
                raise HTTPException(403, 'You can only view orders of your own salesmen')
            q['salesman_id'] = salesman_id
        else:
            if not team:
                return []
            q['salesman_id'] = {'$in': team}
    elif salesman_id:
        q['salesman_id'] = salesman_id
    if visit_id:
        q['visit_id'] = visit_id
    if date:
        # match by created_at prefix (YYYY-MM-DD)
        q['created_at'] = {'$regex': f'^{date}'}
    items = await db.orders.find(q, {'_id': 0}).sort('created_at', -1).to_list(1000)
    return [_order_public(o) for o in items]


@api_router.get('/orders/{order_id}', response_model=OrderOut)
async def get_order(order_id: str, user=Depends(get_current_user)):
    o = await db.orders.find_one({'id': order_id}, {'_id': 0})
    if not o:
        raise HTTPException(404, 'Order not found')
    if user['role'] == 'salesman' and o['salesman_id'] != user['id']:
        raise HTTPException(403, 'Forbidden')
    return _order_public(o)


# ---------------- Notifications (Phase 3) ----------------
@api_router.get('/notifications', response_model=List[NotificationOut])
async def list_notifications(user=Depends(get_current_user), unread_only: bool = False):
    q: dict = {'user_id': user['id']}
    if unread_only:
        q['read'] = False
    items = await db.notifications.find(q, {'_id': 0}).sort('created_at', -1).to_list(500)
    return [_notification_public(n) for n in items]


@api_router.get('/notifications/unread-count')
async def notifications_unread_count(user=Depends(get_current_user)):
    count = await db.notifications.count_documents({'user_id': user['id'], 'read': False})
    return {'count': count}


@api_router.post('/notifications/{notif_id}/read', response_model=NotificationOut)
async def mark_notification_read(notif_id: str, user=Depends(get_current_user)):
    n = await db.notifications.find_one({'id': notif_id}, {'_id': 0})
    if not n:
        raise HTTPException(404, 'Notification not found')
    if n['user_id'] != user['id']:
        raise HTTPException(403, 'Forbidden')
    if not n.get('read', False):
        await db.notifications.update_one({'id': notif_id}, {'$set': {'read': True}})
    n = await db.notifications.find_one({'id': notif_id}, {'_id': 0})
    return _notification_public(n)


@api_router.post('/notifications/read-all')
async def mark_all_notifications_read(user=Depends(get_current_user)):
    r = await db.notifications.update_many(
        {'user_id': user['id'], 'read': False}, {'$set': {'read': True}}
    )
    return {'ok': True, 'updated': r.modified_count}


# ---------------- Payments (Phase 4) ----------------
def _payment_session_public(p: dict) -> dict:
    return {
        'session_id': p['id'],
        'mode': p.get('mode', 'manual'),
        'checkout_url': p.get('checkout_url'),
        'razorpay_key_id': p.get('razorpay_key_id'),
        'razorpay_order_id': p.get('razorpay_order_id'),
        'razorpay_payment_id': p.get('razorpay_payment_id'),
        'amount_paise': int(p.get('amount_paise', 0)),
        'currency': p.get('currency', 'INR'),
        'status': p.get('status', 'created'),
        'order_id': p.get('order_id'),
        'dealer_name': p.get('dealer_name', ''),
        'amount_paid': float(p.get('amount_paid', 0)),
        'paid_at': p.get('paid_at'),
        'note': p.get('note'),
    }


async def _rzp_create_order(amount_paise: int, receipt: str, notes: dict) -> dict:
    async with httpx.AsyncClient(auth=(RAZORPAY_KEY_ID, RAZORPAY_KEY_SECRET), timeout=30) as c:
        r = await c.post(
            f'{RAZORPAY_API_BASE}/orders',
            json={'amount': amount_paise, 'currency': 'INR', 'receipt': receipt, 'notes': notes},
        )
    if r.status_code >= 400:
        logger.error(f'Razorpay order create failed: {r.status_code} {r.text}')
        raise HTTPException(502, 'Payment gateway error')
    return r.json()


async def _rzp_fetch_payment(payment_id: str) -> dict:
    async with httpx.AsyncClient(auth=(RAZORPAY_KEY_ID, RAZORPAY_KEY_SECRET), timeout=30) as c:
        r = await c.get(f'{RAZORPAY_API_BASE}/payments/{payment_id}')
    if r.status_code >= 400:
        logger.error(f'Razorpay payment fetch failed: {r.status_code} {r.text}')
        raise HTTPException(502, 'Payment gateway error')
    return r.json()


async def _mark_order_paid(order: dict, amount: float, method: str, reference: Optional[str]) -> dict:
    updates = {
        'payment_status': 'paid',
        'amount_paid': float(amount),
        'payment_method': method,
        'payment_reference': reference,
        'paid_at': now_iso(),
    }
    await db.orders.update_one({'id': order['id']}, {'$set': updates})
    # Notify salesman
    await create_notification(
        user_id=order['salesman_id'],
        ntype='payment_collected',
        title='Payment collected',
        body=f"{order.get('dealer_name', 'Dealer')} · ₹{float(amount):.2f} · {method.upper()}",
        ref_type='order',
        ref_id=order['id'],
    )
    return {**order, **updates}


@api_router.post('/orders/{order_id}/checkout-session', response_model=PaymentSessionOut)
async def create_checkout_session(order_id: str, body: CheckoutSessionIn, user=Depends(get_current_user)):
    order = await db.orders.find_one({'id': order_id}, {'_id': 0})
    if not order:
        raise HTTPException(404, 'Order not found')
    if user['role'] == 'salesman' and order['salesman_id'] != user['id']:
        raise HTTPException(403, 'You can only collect payment on your own orders')
    if order.get('payment_status') == 'paid':
        raise HTTPException(400, 'Order is already paid')

    amount_paise = int(round(float(order['total']) * 100))
    session_id = str(uuid.uuid4())
    now = now_iso()

    if RAZORPAY_ENABLED:
        rzp_order = await _rzp_create_order(
            amount_paise=amount_paise,
            receipt=order['id'][:40],
            notes={'app_order_id': order['id'], 'salesman_id': order['salesman_id']},
        )
        base = PUBLIC_BACKEND_URL or ''
        # In dev PUBLIC_BACKEND_URL may be empty; the frontend will build the URL itself using its own backend URL.
        checkout_url = f"{base}/api/payments/checkout/{session_id}" if base else f"/api/payments/checkout/{session_id}"
        doc = {
            'id': session_id,
            'order_id': order['id'],
            'salesman_id': order['salesman_id'],
            'dealer_name': order.get('dealer_name', ''),
            'mode': 'razorpay',
            'razorpay_order_id': rzp_order['id'],
            'razorpay_key_id': RAZORPAY_KEY_ID,
            'checkout_url': checkout_url,
            'return_url': body.return_url,
            'amount_paise': amount_paise,
            'currency': 'INR',
            'status': 'created',
            'created_at': now,
        }
    else:
        doc = {
            'id': session_id,
            'order_id': order['id'],
            'salesman_id': order['salesman_id'],
            'dealer_name': order.get('dealer_name', ''),
            'mode': 'manual',
            'amount_paise': amount_paise,
            'currency': 'INR',
            'status': 'created',
            'return_url': body.return_url,
            'created_at': now,
        }

    await db.payment_sessions.insert_one(doc)
    return _payment_session_public(doc)


@api_router.get('/payments/checkout/{session_id}', response_class=HTMLResponse)
async def payment_checkout_page(session_id: str):
    p = await db.payment_sessions.find_one({'id': session_id}, {'_id': 0})
    if not p:
        raise HTTPException(404, 'Session not found')
    if p.get('mode') != 'razorpay':
        raise HTTPException(400, 'Not a hosted checkout session')

    html = f"""<!doctype html>
<html>
  <head>
    <meta name='viewport' content='width=device-width, initial-scale=1' />
    <title>Pay via UPI</title>
    <script src='https://checkout.razorpay.com/v1/checkout.js'></script>
    <style>body{{font-family:-apple-system,sans-serif;padding:24px;color:#2F5233;text-align:center}}</style>
  </head>
  <body>
    <p>Opening secure UPI checkout...</p>
    <script>
      const sessionId = {json.dumps(session_id)};
      const returnUrl = {json.dumps(p.get('return_url', ''))};
      const options = {{
        key: {json.dumps(p.get('razorpay_key_id', ''))},
        order_id: {json.dumps(p.get('razorpay_order_id', ''))},
        amount: {json.dumps(str(p.get('amount_paise', 0)))},
        currency: 'INR',
        name: 'SalesBeat',
        description: 'Order payment',
        retry: {{ enabled: false }},
        modal: {{
          ondismiss: function () {{
            if (returnUrl) window.location.href = returnUrl + '?session_id=' + encodeURIComponent(sessionId) + '&dismissed=1';
          }}
        }},
        config: {{
          display: {{
            blocks: {{
              upi_only: {{
                name: 'Pay via UPI',
                instruments: [{{ method: 'upi' }}]
              }}
            }},
            sequence: ['block.upi_only'],
            preferences: {{ show_default_blocks: false }}
          }}
        }},
        handler: async function (response) {{
          try {{
            await fetch('/api/payments/verify', {{
              method: 'POST',
              headers: {{ 'Content-Type': 'application/json' }},
              body: JSON.stringify({{
                session_id: sessionId,
                razorpay_payment_id: response.razorpay_payment_id,
                razorpay_order_id: response.razorpay_order_id,
                razorpay_signature: response.razorpay_signature
              }})
            }});
          }} catch (e) {{ /* ignore, backend will still finalize via webhook */ }}
          if (returnUrl) window.location.href = returnUrl + '?session_id=' + encodeURIComponent(sessionId);
        }}
      }};
      new Razorpay(options).open();
    </script>
  </body>
</html>"""
    return HTMLResponse(html)


@api_router.post('/payments/verify')
async def verify_payment(body: VerifyPaymentIn):
    p = await db.payment_sessions.find_one({'id': body.session_id}, {'_id': 0})
    if not p:
        raise HTTPException(404, 'Session not found')
    if p.get('mode') != 'razorpay':
        raise HTTPException(400, 'Not a Razorpay session')

    expected = hmac.new(
        RAZORPAY_KEY_SECRET.encode(),
        f"{p['razorpay_order_id']}|{body.razorpay_payment_id}".encode(),
        hashlib.sha256,
    ).hexdigest()
    if not hmac.compare_digest(expected, body.razorpay_signature):
        await db.payment_sessions.update_one({'id': p['id']}, {'$set': {'status': 'signature_failed'}})
        raise HTTPException(400, 'Invalid payment signature')

    rp = await _rzp_fetch_payment(body.razorpay_payment_id)
    if rp.get('order_id') != p['razorpay_order_id']:
        raise HTTPException(400, 'Payment/order mismatch')
    if rp.get('method') != 'upi':
        raise HTTPException(400, 'Non-UPI payment rejected')

    captured = bool(rp.get('captured')) or rp.get('status') == 'captured'
    new_status = 'paid' if captured else rp.get('status', 'authorized')
    await db.payment_sessions.update_one(
        {'id': p['id']},
        {'$set': {
            'status': new_status,
            'razorpay_payment_id': body.razorpay_payment_id,
            'razorpay_signature': body.razorpay_signature,
            'payment': rp,
            'verified_at': now_iso(),
        }},
    )
    if new_status == 'paid':
        order = await db.orders.find_one({'id': p['order_id']}, {'_id': 0})
        if order and order.get('payment_status') != 'paid':
            paid = float(int(p['amount_paise']) / 100.0)
            await _mark_order_paid(order, paid, 'upi', body.razorpay_payment_id)
    return {'ok': True, 'status': new_status}


@api_router.post('/payments/{session_id}/manual-collect', response_model=PaymentSessionOut)
async def manual_collect(session_id: str, body: ManualCollectIn, user=Depends(get_current_user)):
    p = await db.payment_sessions.find_one({'id': session_id}, {'_id': 0})
    if not p:
        raise HTTPException(404, 'Session not found')
    if p.get('mode') != 'manual':
        raise HTTPException(400, 'This session must be completed via the Razorpay checkout')
    order = await db.orders.find_one({'id': p['order_id']}, {'_id': 0})
    if not order:
        raise HTTPException(404, 'Order not found')
    if user['role'] == 'salesman' and order['salesman_id'] != user['id']:
        raise HTTPException(403, 'You can only collect payment on your own orders')
    if order.get('payment_status') == 'paid':
        raise HTTPException(400, 'Order is already paid')

    ref = f'manual-{uuid.uuid4().hex[:8]}'
    paid_amount = float(int(p['amount_paise']) / 100.0)
    await _mark_order_paid(order, paid_amount, 'upi', ref)
    await db.payment_sessions.update_one(
        {'id': session_id},
        {'$set': {
            'status': 'paid',
            'note': body.note or 'Marked as collected via UPI',
            'amount_paid': paid_amount,
            'paid_at': now_iso(),
            'payment_reference': ref,
        }},
    )
    p = await db.payment_sessions.find_one({'id': session_id}, {'_id': 0})
    return _payment_session_public(p)


@api_router.get('/payments/session/{session_id}')
async def get_payment_session(session_id: str, user=Depends(get_current_user)):
    p = await db.payment_sessions.find_one({'id': session_id}, {'_id': 0})
    if not p:
        raise HTTPException(404, 'Session not found')
    order = await db.orders.find_one({'id': p['order_id']}, {'_id': 0})
    if not order:
        raise HTTPException(404, 'Order not found')
    if user['role'] == 'salesman' and order['salesman_id'] != user['id']:
        raise HTTPException(403, 'Forbidden')
    return {
        'session': _payment_session_public(p),
        'order': _order_public(order),
    }


@app.post('/api/webhooks/razorpay')
async def razorpay_webhook(request: Request):
    raw = await request.body()
    signature = request.headers.get('X-Razorpay-Signature', '')
    event_id = request.headers.get('x-razorpay-event-id', '')
    if not RAZORPAY_WEBHOOK_SECRET:
        raise HTTPException(400, 'Webhook secret not configured')
    expected = hmac.new(RAZORPAY_WEBHOOK_SECRET.encode(), raw, hashlib.sha256).hexdigest()
    if not hmac.compare_digest(expected, signature):
        raise HTTPException(400, 'Invalid webhook signature')

    if event_id and await db.webhook_events.find_one({'id': event_id}):
        return {'ok': True, 'duplicate': True}
    try:
        payload = json.loads(raw.decode('utf-8'))
    except Exception:
        raise HTTPException(400, 'Invalid JSON')

    event = payload.get('event', '')
    if event_id:
        await db.webhook_events.insert_one({'id': event_id, 'event': event, 'created_at': now_iso()})

    payment_entity = ((payload.get('payload') or {}).get('payment') or {}).get('entity', {})
    order_entity = ((payload.get('payload') or {}).get('order') or {}).get('entity', {})
    rzp_order_id = payment_entity.get('order_id') or order_entity.get('id')
    if event in ('payment.captured', 'order.paid') and rzp_order_id:
        session = await db.payment_sessions.find_one({'razorpay_order_id': rzp_order_id}, {'_id': 0})
        if session:
            await db.payment_sessions.update_one(
                {'id': session['id']},
                {'$set': {'status': 'paid', 'payment': payment_entity or order_entity, 'webhook_confirmed_at': now_iso()}},
            )
            order = await db.orders.find_one({'id': session['order_id']}, {'_id': 0})
            if order and order.get('payment_status') != 'paid':
                paid = float(int(session['amount_paise']) / 100.0)
                await _mark_order_paid(order, paid, 'upi', payment_entity.get('id'))
    elif event == 'payment.failed' and rzp_order_id:
        await db.payment_sessions.update_one(
            {'razorpay_order_id': rzp_order_id},
            {'$set': {'status': 'failed', 'failed_at': now_iso()}},
        )
    return {'ok': True}


# ---------------- Dashboard (Super Admin & Sales Manager) ----------------
@api_router.get('/dashboard/overview')
async def dashboard_overview(
    user=Depends(require_role('super_admin', 'sales_manager')),
    days: int = 7,
    salesman_id: Optional[str] = None,
    dealer_id: Optional[str] = None,
    product_id: Optional[str] = None,
    city: Optional[str] = None,
):
    """Aggregated KPIs and time-series for the admin & manager dashboards.

    Optional filters (`salesman_id`, `dealer_id`, `product_id`) restrict the
    dataset used for KPI, series and top-salesmen calculations. The overall
    counts (`total_users`, `total_dealers`, ...) always reflect the whole org.
    `city` is a super_admin-only filter (ignored for managers, who are always
    scoped to their own salesmen).
    """
    days = max(1, min(days, 30))
    today = datetime.now(timezone.utc).date()
    today_str = today.strftime('%Y-%m-%d')

    # Base counts (respect scope)
    user_scope: dict = {'active': True}
    dealer_scope: dict = {}
    manager_team_ids: Optional[List[str]] = None
    manager_scope_city: Optional[str] = None
    if user['role'] == 'sales_manager':
        manager_team_ids = await _team_salesman_ids(user['id'])
        manager_scope_city = user.get('city')
        user_scope['id'] = {'$in': manager_team_ids + [user['id']]}
        dealer_scope['$or'] = [
            {'salesman_id': {'$in': manager_team_ids}},
            {'added_by_id': {'$in': manager_team_ids + [user['id']]}},
        ]
    elif city:
        # super_admin explicit city filter — resolve to canonical row so that
        # case/whitespace variants (Indore vs indore) all match.
        resolved_city_doc = await _resolve_city(None, city)
        if resolved_city_doc:
            user_scope['$or'] = [
                {'city_id': resolved_city_doc['id']},
                {'city': resolved_city_doc['name']},
            ]
            dealer_scope['$or'] = [
                {'city_id': resolved_city_doc['id']},
                {'city': resolved_city_doc['name']},
            ]
        else:
            user_scope['city'] = city
            dealer_scope['city'] = city

    total_users = await db.users.count_documents(user_scope)
    _sm_scope = {**user_scope, 'role': 'salesman'}
    total_salesmen = await db.users.count_documents(_sm_scope)
    _mgr_scope = {**{k: v for k, v in user_scope.items() if k != 'id'}, 'role': 'sales_manager'}
    if user['role'] == 'sales_manager':
        total_managers = 0
    else:
        total_managers = await db.users.count_documents(_mgr_scope)
    total_dealers = await db.dealers.count_documents(dealer_scope)
    total_products = await db.products.count_documents({})

    # Retailers added in the last N days (dashboard KPI)
    retailers_added_period = await db.dealers.count_documents(
        {**dealer_scope, 'created_at': {'$gte': (today - timedelta(days=days - 1)).strftime('%Y-%m-%d')}}
    )

    # Filters for orders & visits
    order_filter: dict = {}
    visit_filter: dict = {}
    if user['role'] == 'sales_manager':
        if not manager_team_ids:
            manager_team_ids = []
        order_filter['salesman_id'] = {'$in': manager_team_ids}
        visit_filter['salesman_id'] = {'$in': manager_team_ids}
    elif city:
        # For super_admin city filter, restrict to salesmen in that city (canonical match)
        resolved_city_doc = await _resolve_city(None, city)
        if resolved_city_doc:
            rows = await db.users.find(
                {'role': 'salesman', '$or': [
                    {'city_id': resolved_city_doc['id']},
                    {'city': resolved_city_doc['name']},
                ]}, {'_id': 0, 'id': 1}
            ).to_list(2000)
        else:
            rows = await db.users.find({'role': 'salesman', 'city': city}, {'_id': 0, 'id': 1}).to_list(2000)
        ids = [r['id'] for r in rows]
        order_filter['salesman_id'] = {'$in': ids}
        visit_filter['salesman_id'] = {'$in': ids}

    if salesman_id:
        if user['role'] == 'sales_manager' and salesman_id not in (manager_team_ids or []):
            raise HTTPException(403, 'You can only view your own salesmen')
        order_filter['salesman_id'] = salesman_id
        visit_filter['salesman_id'] = salesman_id
    if dealer_id:
        order_filter['dealer_id'] = dealer_id
        visit_filter['dealer_id'] = dealer_id

    # Today
    today_visit_filter = {'date': today_str, **visit_filter}
    today_visits = await db.visits.count_documents(today_visit_filter)
    today_completed = await db.visits.count_documents({**today_visit_filter, 'status': 'visited'})
    today_in_progress = await db.visits.count_documents({**today_visit_filter, 'status': 'in_progress'})
    today_pending = await db.visits.count_documents({**today_visit_filter, 'status': 'pending'})

    today_order_filter: dict = {'created_at': {'$regex': f'^{today_str}'}, **order_filter}
    orders_today = await db.orders.find(today_order_filter, {'_id': 0}).to_list(2000)
    if product_id:
        orders_today = [o for o in orders_today if any(it.get('product_id') == product_id for it in (o.get('items') or []))]
    revenue_today = round(sum(_order_total_for_product(o, product_id) for o in orders_today), 2)
    collected_today = round(
        sum(
            float(o.get('amount_paid', 0))
            for o in orders_today
            if o.get('payment_status') == 'paid'
        ),
        2,
    )

    # Last N days series
    start_date = today - timedelta(days=days - 1)
    day_labels = [(start_date + timedelta(days=i)).strftime('%Y-%m-%d') for i in range(days)]
    start_prefix = start_date.strftime('%Y-%m-%d')
    series_orders = await db.orders.find(
        {'created_at': {'$gte': start_prefix}, **order_filter}, {'_id': 0}
    ).to_list(5000)
    if product_id:
        series_orders = [o for o in series_orders if any(it.get('product_id') == product_id for it in (o.get('items') or []))]
    series_visits = await db.visits.find(
        {'date': {'$gte': start_prefix, '$lte': today_str}, **visit_filter},
        {'_id': 0, 'photos': 0},
    ).to_list(5000)

    rev_by_day = {d: 0.0 for d in day_labels}
    ord_by_day = {d: 0 for d in day_labels}
    for o in series_orders:
        day = str(o.get('created_at', ''))[:10]
        if day in rev_by_day:
            rev_by_day[day] += _order_total_for_product(o, product_id)
            ord_by_day[day] += 1
    vis_by_day = {d: 0 for d in day_labels}
    done_by_day = {d: 0 for d in day_labels}
    for v in series_visits:
        d = v.get('date')
        if d in vis_by_day:
            vis_by_day[d] += 1
            if v.get('status') == 'visited':
                done_by_day[d] += 1

    revenue_series = [
        {'date': d, 'revenue': round(rev_by_day[d], 2), 'orders': ord_by_day[d]}
        for d in day_labels
    ]
    visits_series = [
        {'date': d, 'visits': vis_by_day[d], 'completed': done_by_day[d]}
        for d in day_labels
    ]

    total_revenue = round(sum(rev_by_day.values()), 2)
    total_orders = sum(ord_by_day.values())

    # Top salesmen (period)
    salesmen_docs = await db.users.find({'role': 'salesman'}, {'_id': 0}).to_list(500)
    smap = {s['id']: s for s in salesmen_docs}
    rev_by_sm: dict = {}
    ord_by_sm: dict = {}
    for o in series_orders:
        sid = o.get('salesman_id')
        if not sid:
            continue
        rev_by_sm[sid] = rev_by_sm.get(sid, 0.0) + _order_total_for_product(o, product_id)
        ord_by_sm[sid] = ord_by_sm.get(sid, 0) + 1
    vis_by_sm: dict = {}
    for v in series_visits:
        sid = v.get('salesman_id')
        if not sid:
            continue
        vis_by_sm[sid] = vis_by_sm.get(sid, 0) + 1
    top_ids = sorted(rev_by_sm.keys(), key=lambda k: rev_by_sm[k], reverse=True)[:5]
    top_salesmen = [
        {
            'id': sid,
            'name': (smap.get(sid) or {}).get('name', 'Unknown'),
            'email': (smap.get(sid) or {}).get('email', ''),
            'revenue': round(rev_by_sm.get(sid, 0.0), 2),
            'orders': ord_by_sm.get(sid, 0),
            'visits': vis_by_sm.get(sid, 0),
        }
        for sid in top_ids
    ]

    # Payment split
    paid_orders = sum(1 for o in series_orders if o.get('payment_status') == 'paid')
    unpaid_orders = len(series_orders) - paid_orders
    paid_amount = round(
        sum(float(o.get('amount_paid', 0)) for o in series_orders if o.get('payment_status') == 'paid'),
        2,
    )
    outstanding_amount = round(total_revenue - paid_amount, 2)

    return {
        'range_days': days,
        'today': today_str,
        'kpis': {
            'today_visits': today_visits,
            'today_completed': today_completed,
            'today_in_progress': today_in_progress,
            'today_pending': today_pending,
            'revenue_today': revenue_today,
            'collected_today': collected_today,
            'total_users': total_users,
            'total_salesmen': total_salesmen,
            'total_managers': total_managers,
            'total_dealers': total_dealers,
            'total_products': total_products,
            'retailers_added_period': retailers_added_period,
            'total_revenue': total_revenue,
            'total_orders': total_orders,
            'paid_orders': paid_orders,
            'unpaid_orders': unpaid_orders,
            'paid_amount': paid_amount,
            'outstanding_amount': outstanding_amount,
        },
        'revenue_series': revenue_series,
        'visits_series': visits_series,
        'top_salesmen': top_salesmen,
        'visit_status_breakdown': {
            'completed': today_completed,
            'in_progress': today_in_progress,
            'pending': today_pending,
        },
    }


def _csv_escape(v) -> str:
    s = '' if v is None else str(v)
    if any(c in s for c in [',', '"', '\n', '\r']):
        s = '"' + s.replace('"', '""') + '"'
    return s


@api_router.get('/dashboard/export.csv')
async def dashboard_export_csv(
    token: Optional[str] = None,
    days: int = 7,
    user=Depends(require_role('super_admin', 'sales_manager')),
):
    """Export orders + visit summary for the given date range as CSV.

    The `token` query param is accepted for compatibility with mobile file
    downloads that cannot easily set an Authorization header; when omitted,
    the standard bearer header is required (handled by the dependency).
    """
    from fastapi.responses import PlainTextResponse

    days = max(1, min(days, 90))
    today = datetime.now(timezone.utc).date()
    start = (today - timedelta(days=days - 1)).strftime('%Y-%m-%d')

    orders = await db.orders.find(
        {'created_at': {'$gte': start}}, {'_id': 0}
    ).sort('created_at', -1).to_list(5000)
    salesman_ids = list({o.get('salesman_id') for o in orders if o.get('salesman_id')})
    smap: dict = {}
    if salesman_ids:
        async for u in db.users.find({'id': {'$in': salesman_ids}}, {'_id': 0}):
            smap[u['id']] = u.get('name', '')

    header = [
        'order_id', 'created_at', 'dealer', 'salesman', 'items',
        'quantity_total', 'total', 'amount_paid', 'payment_status', 'payment_method',
    ]
    lines = [','.join(header)]
    for o in orders:
        items = o.get('items') or []
        qty = sum(int(it.get('quantity', 0)) for it in items)
        items_str = '; '.join(f"{it.get('product_name', '')} x{it.get('quantity', 0)}" for it in items)
        row = [
            o.get('id', ''),
            o.get('created_at', ''),
            o.get('dealer_name', ''),
            smap.get(o.get('salesman_id', ''), ''),
            items_str,
            qty,
            f"{float(o.get('total', 0)):.2f}",
            f"{float(o.get('amount_paid', 0)):.2f}",
            o.get('payment_status', ''),
            o.get('payment_method') or '',
        ]
        lines.append(','.join(_csv_escape(v) for v in row))

    body = '\n'.join(lines) + '\n'
    filename = f'salesbeat-orders-{start}-to-{today.strftime("%Y-%m-%d")}.csv'
    return PlainTextResponse(
        body,
        media_type='text/csv; charset=utf-8',
        headers={'Content-Disposition': f'attachment; filename="{filename}"'},
    )


# ---------------- Manager Beat View (Phase 4) ----------------
@api_router.get('/manager/beat')
async def manager_beat(
    user=Depends(require_role('super_admin', 'sales_manager')),
    date: Optional[str] = None,
    date_from: Optional[str] = None,
    date_to: Optional[str] = None,
    salesman_id: Optional[str] = None,
    status: Optional[str] = None,
    payment_status: Optional[str] = None,
):
    """Return per-visit beat rows.

    - Single day: pass `date=YYYY-MM-DD` (default: today).
    - Range: pass `date_from` and `date_to` (inclusive).
    - Optional filters: salesman_id, status (pending/in_progress/visited),
      payment_status (paid/partial/unpaid/no_order).
    """
    q: dict = {}
    if date_from or date_to:
        df = date_from or date_to
        dt_ = date_to or date_from
        q['date'] = {'$gte': df, '$lte': dt_}
        used_date_label = f'{df} → {dt_}'
    else:
        if not date:
            date = today_iso()
        q['date'] = date
        used_date_label = date

    if salesman_id:
        q['salesman_id'] = salesman_id
    if status in ('pending', 'in_progress', 'visited'):
        q['status'] = status

    # Manager scoping — restrict to their team salesmen
    if user['role'] == 'sales_manager':
        team = await _team_salesman_ids(user['id'])
        if salesman_id and salesman_id not in team:
            raise HTTPException(403, 'You can only view beat of your own salesmen')
        if not team:
            return {'date': used_date_label, 'rows': []}
        if 'salesman_id' not in q:
            q['salesman_id'] = {'$in': team}

    visits = await db.visits.find(q, {'_id': 0}).sort('date', -1).sort('created_at', 1).to_list(2000)
    visit_ids = [v['id'] for v in visits]
    salesman_ids = list({v['salesman_id'] for v in visits})

    orders_by_visit: dict = {}
    if visit_ids:
        orders_cursor = db.orders.find({'visit_id': {'$in': visit_ids}}, {'_id': 0})
        async for o in orders_cursor:
            orders_by_visit.setdefault(o['visit_id'], []).append(_order_public(o))

    salesman_map = {}
    if salesman_ids:
        users_cursor = db.users.find({'id': {'$in': salesman_ids}}, {'_id': 0})
        async for u in users_cursor:
            salesman_map[u['id']] = {'id': u['id'], 'name': u['name'], 'email': u['email']}

    rows = []
    for v in visits:
        photos = v.get('photos') or []
        first_photo = photos[0].get('data') if photos else None
        orders = orders_by_visit.get(v['id'], [])
        order_total = round(sum(float(o.get('total', 0)) for o in orders), 2)
        paid_total = round(sum(float(o.get('amount_paid', 0)) for o in orders if o.get('payment_status') == 'paid'), 2)
        if orders:
            all_paid = all(o.get('payment_status') == 'paid' for o in orders)
            any_paid = any(o.get('payment_status') == 'paid' for o in orders)
            pay_status = 'paid' if all_paid else ('partial' if any_paid else 'unpaid')
        else:
            pay_status = 'no_order'

        if payment_status and pay_status != payment_status:
            continue

        rows.append({
            'visit_id': v['id'],
            'salesman': salesman_map.get(v['salesman_id'], {'id': v['salesman_id'], 'name': 'Unknown', 'email': ''}),
            'dealer_id': v['dealer_id'],
            'dealer_name': v.get('dealer_name', ''),
            'date': v['date'],
            'status': v.get('status', 'pending'),
            'is_future': v.get('date', '') > today_iso(),
            'check_in_at': v.get('check_in_at'),
            'check_in_lat': v.get('check_in_lat'),
            'check_in_lng': v.get('check_in_lng'),
            'check_out_at': v.get('check_out_at'),
            'check_out_lat': v.get('check_out_lat'),
            'check_out_lng': v.get('check_out_lng'),
            'photo_count': len(photos),
            'first_photo': first_photo,
            'order_count': len(orders),
            'order_total': order_total,
            'paid_total': paid_total,
            'payment_status': pay_status,
        })
    return {'date': used_date_label, 'rows': rows}


# ---------------- Salesman Metrics ----------------
@api_router.get('/salesman/metrics')
async def salesman_metrics(
    user=Depends(get_current_user),
    days: int = 7,
):
    """Return performance metrics + activity timeline for a salesman.

    - Salesmen see their own metrics. Managers/admins can pass no id (returns their own if salesman) or use the beat view.
    """
    if user['role'] != 'salesman':
        raise HTTPException(403, 'Only salesmen can view their personal metrics')

    days = max(1, min(days, 30))
    today = datetime.now(timezone.utc).date()
    today_str = today.strftime('%Y-%m-%d')
    start = (today - timedelta(days=days - 1)).strftime('%Y-%m-%d')
    week_start = (today - timedelta(days=6)).strftime('%Y-%m-%d')

    visits = await db.visits.find(
        {'salesman_id': user['id'], 'date': {'$gte': start}},
        {'_id': 0, 'photos': 0},
    ).to_list(2000)

    orders = await db.orders.find(
        {'salesman_id': user['id'], 'created_at': {'$gte': start}},
        {'_id': 0},
    ).to_list(2000)

    today_visits = [v for v in visits if v.get('date') == today_str]
    week_visits = [v for v in visits if v.get('date', '') >= week_start and v.get('date', '') <= today_str]

    def _count_completed(vs):
        return sum(1 for v in vs if v.get('status') == 'visited')

    today_done = _count_completed(today_visits)
    today_pending = len(today_visits) - today_done
    week_done = _count_completed(week_visits)
    week_pending = len(week_visits) - week_done

    revenue_today = round(sum(float(o.get('total', 0)) for o in orders if str(o.get('created_at', ''))[:10] == today_str), 2)
    collected_today = round(
        sum(float(o.get('amount_paid', 0)) for o in orders if str(o.get('created_at', ''))[:10] == today_str and o.get('payment_status') == 'paid'),
        2,
    )
    week_orders = [o for o in orders if str(o.get('created_at', ''))[:10] >= week_start]
    revenue_week = round(sum(float(o.get('total', 0)) for o in week_orders), 2)
    collected_week = round(
        sum(float(o.get('amount_paid', 0)) for o in week_orders if o.get('payment_status') == 'paid'),
        2,
    )

    # Upcoming visits (future dates)
    upcoming = await db.visits.find(
        {'salesman_id': user['id'], 'date': {'$gt': today_str}},
        {'_id': 0, 'photos': 0},
    ).sort('date', 1).to_list(50)

    # Recent activity timeline: check-ins, orders, payments (last N events)
    timeline: list = []
    for v in visits:
        if v.get('check_in_at'):
            timeline.append({
                'type': 'check_in',
                'ts': v.get('check_in_at'),
                'title': f"Checked in at {v.get('dealer_name', 'dealer')}",
                'sub': v.get('date', ''),
                'visit_id': v['id'],
            })
        if v.get('check_out_at'):
            timeline.append({
                'type': 'check_out',
                'ts': v.get('check_out_at'),
                'title': f"Completed visit at {v.get('dealer_name', 'dealer')}",
                'sub': v.get('date', ''),
                'visit_id': v['id'],
            })
    for o in orders:
        timeline.append({
            'type': 'order',
            'ts': o.get('created_at'),
            'title': f"Booked order · ₹{float(o.get('total', 0)):.0f}",
            'sub': o.get('dealer_name', ''),
            'visit_id': o.get('visit_id'),
        })
        if o.get('payment_status') == 'paid' and o.get('paid_at'):
            timeline.append({
                'type': 'payment',
                'ts': o.get('paid_at'),
                'title': f"Payment collected · ₹{float(o.get('amount_paid', 0)):.0f}",
                'sub': o.get('dealer_name', ''),
                'visit_id': o.get('visit_id'),
            })
    timeline.sort(key=lambda x: x.get('ts') or '', reverse=True)
    timeline = timeline[:20]

    # Simple daily target: from monthly visits target (spread over 26 working days) if set, else default 5.
    monthly_visits_target = user.get('target_visits_monthly')
    monthly_revenue_target = user.get('target_revenue_monthly')
    monthly_product_units_target = user.get('target_product_units_monthly')
    target_product_id = user.get('target_product_id')

    if isinstance(monthly_visits_target, (int, float)) and monthly_visits_target > 0:
        daily_target = max(1, round(monthly_visits_target / 26))
    else:
        daily_target = 5
    completion_pct = round(min(1.0, today_done / max(1, daily_target)) * 100)

    # Month-to-date progress
    month_start = today.replace(day=1).strftime('%Y-%m-%d')
    month_visits = await db.visits.count_documents({
        'salesman_id': user['id'],
        'date': {'$gte': month_start, '$lte': today_str},
        'status': 'visited',
    })
    mtd_orders = await db.orders.find(
        {'salesman_id': user['id'], 'created_at': {'$gte': month_start}},
        {'_id': 0},
    ).to_list(5000)
    month_revenue = round(sum(float(o.get('total', 0)) for o in mtd_orders), 2)

    # Retailers added by this salesman this month
    month_retailers_added = await db.dealers.count_documents({
        'added_by_id': user['id'],
        'created_at': {'$gte': month_start},
    })
    monthly_retailers_target = user.get('target_retailers_monthly')

    month_product_units = 0
    target_product_name: Optional[str] = None
    if target_product_id:
        prod = await db.products.find_one({'id': target_product_id}, {'_id': 0})
        target_product_name = prod['name'] if prod else None
        for o in mtd_orders:
            for it in o.get('items', []) or []:
                if it.get('product_id') == target_product_id:
                    month_product_units += int(it.get('quantity', 0) or 0)

    def _pct(done, target):
        try:
            if target is None or float(target) <= 0:
                return None
            return round(min(1.0, float(done) / float(target)) * 100)
        except Exception:
            return None

    target_progress = {
        'monthly_visits_target': monthly_visits_target,
        'monthly_visits_done': month_visits,
        'monthly_visits_pct': _pct(month_visits, monthly_visits_target),
        'monthly_revenue_target': monthly_revenue_target,
        'monthly_revenue_done': month_revenue,
        'monthly_revenue_pct': _pct(month_revenue, monthly_revenue_target),
        'monthly_retailers_added_target': monthly_retailers_target,
        'monthly_retailers_added_done': month_retailers_added,
        'monthly_retailers_added_pct': _pct(month_retailers_added, monthly_retailers_target),
        'monthly_product_units_target': monthly_product_units_target,
        'monthly_product_units_done': month_product_units,
        'monthly_product_units_pct': _pct(month_product_units, monthly_product_units_target),
        'target_product_id': target_product_id,
        'target_product_name': target_product_name,
    }

    return {
        'today': today_str,
        'range_days': days,
        'kpis': {
            'today_assigned': len(today_visits),
            'today_done': today_done,
            'today_pending': today_pending,
            'week_visits': len(week_visits),
            'week_done': week_done,
            'week_pending': week_pending,
            'revenue_today': revenue_today,
            'collected_today': collected_today,
            'revenue_week': revenue_week,
            'collected_week': collected_week,
            'daily_target': daily_target,
            'completion_pct': completion_pct,
            'upcoming_count': len(upcoming),
        },
        'targets': target_progress,
        'timeline': timeline,
        'upcoming': [_visit_public(v) for v in upcoming[:5]],
    }


@api_router.get('/')
async def root():
    return {'ok': True, 'service': 'SalesBeat API', 'razorpay_enabled': RAZORPAY_ENABLED}


# ---------------- Phase 8: Salesman Clock-in & Live Tracking ----------------
class ClockInBody(BaseModel):
    latitude: float
    longitude: float
    accuracy: Optional[float] = None


class ClockOutBody(BaseModel):
    latitude: float
    longitude: float
    accuracy: Optional[float] = None


class LocationPingIn(BaseModel):
    latitude: float
    longitude: float
    accuracy: Optional[float] = None
    ts: Optional[str] = None  # ISO string; falls back to server time


class LocationPingBatch(BaseModel):
    pings: List[LocationPingIn]


def _shift_public(s: dict, include_track: bool = False, pings: Optional[list] = None) -> dict:
    out = {
        'id': s['id'],
        'salesman_id': s['salesman_id'],
        'salesman_name': s.get('salesman_name', ''),
        'salesman_email': s.get('salesman_email', ''),
        'date': s.get('date', ''),
        'status': s.get('status', 'ended'),
        'clock_in_at': s.get('clock_in_at'),
        'clock_in_lat': s.get('clock_in_lat'),
        'clock_in_lng': s.get('clock_in_lng'),
        'clock_out_at': s.get('clock_out_at'),
        'clock_out_lat': s.get('clock_out_lat'),
        'clock_out_lng': s.get('clock_out_lng'),
        'last_ping_at': s.get('last_ping_at'),
        'last_lat': s.get('last_lat'),
        'last_lng': s.get('last_lng'),
        'total_pings': int(s.get('total_pings', 0)),
        'distance_m': float(s.get('distance_m', 0.0)),
    }
    if include_track:
        out['track'] = [
            {
                'lat': p['lat'],
                'lng': p['lng'],
                'ts': p.get('ts', ''),
                'accuracy': p.get('accuracy'),
            }
            for p in (pings or [])
        ]
    return out


async def _get_active_shift(salesman_id: str) -> Optional[dict]:
    return await db.shifts.find_one(
        {'salesman_id': salesman_id, 'status': 'active'}, {'_id': 0}
    )


@api_router.post('/tracking/clock-in')
async def tracking_clock_in(body: ClockInBody, user=Depends(require_role('salesman'))):
    existing = await _get_active_shift(user['id'])
    if existing:
        raise HTTPException(400, 'You are already clocked in. Clock out first.')
    # One shift per calendar day
    today = today_iso()
    prior = await db.shifts.find_one({'salesman_id': user['id'], 'date': today}, {'_id': 0})
    if prior:
        raise HTTPException(400, "You've already clocked in today. You can clock in again tomorrow.")
    now = now_iso()
    shift = {
        'id': str(uuid.uuid4()),
        'salesman_id': user['id'],
        'salesman_name': user.get('name', ''),
        'salesman_email': user.get('email', ''),
        'date': today_iso(),
        'status': 'active',
        'clock_in_at': now,
        'clock_in_lat': body.latitude,
        'clock_in_lng': body.longitude,
        'clock_in_accuracy': body.accuracy,
        'last_ping_at': now,
        'last_lat': body.latitude,
        'last_lng': body.longitude,
        'total_pings': 1,
        'distance_m': 0.0,
        'created_at': now,
    }
    await db.shifts.insert_one(shift)
    # Seed first ping so the track shows the clock-in point
    await db.location_pings.insert_one({
        'id': str(uuid.uuid4()),
        'shift_id': shift['id'],
        'salesman_id': user['id'],
        'lat': body.latitude,
        'lng': body.longitude,
        'accuracy': body.accuracy,
        'ts': now,
    })
    return _shift_public(shift)


@api_router.post('/tracking/clock-out')
async def tracking_clock_out(body: ClockOutBody, user=Depends(require_role('salesman'))):
    shift = await _get_active_shift(user['id'])
    if not shift:
        raise HTTPException(400, 'You are not currently clocked in.')
    now = now_iso()
    # Add final ping at clock-out coords
    prev_lat = shift.get('last_lat')
    prev_lng = shift.get('last_lng')
    added_dist = 0.0
    if prev_lat is not None and prev_lng is not None:
        added_dist = haversine_m(prev_lat, prev_lng, body.latitude, body.longitude)
    await db.location_pings.insert_one({
        'id': str(uuid.uuid4()),
        'shift_id': shift['id'],
        'salesman_id': user['id'],
        'lat': body.latitude,
        'lng': body.longitude,
        'accuracy': body.accuracy,
        'ts': now,
    })
    updates = {
        'status': 'ended',
        'clock_out_at': now,
        'clock_out_lat': body.latitude,
        'clock_out_lng': body.longitude,
        'clock_out_accuracy': body.accuracy,
        'last_ping_at': now,
        'last_lat': body.latitude,
        'last_lng': body.longitude,
        'total_pings': int(shift.get('total_pings', 0)) + 1,
        'distance_m': float(shift.get('distance_m', 0.0)) + added_dist,
    }
    await db.shifts.update_one({'id': shift['id']}, {'$set': updates})
    updated = await db.shifts.find_one({'id': shift['id']}, {'_id': 0})
    return _shift_public(updated)


@api_router.post('/tracking/ping')
async def tracking_ping(body: LocationPingBatch, user=Depends(require_role('salesman'))):
    if not body.pings:
        return {'ok': True, 'accepted': 0}
    shift = await _get_active_shift(user['id'])
    if not shift:
        raise HTTPException(400, 'You are not clocked in. Clock in first to record location.')
    now = now_iso()
    accepted = 0
    prev_lat = shift.get('last_lat')
    prev_lng = shift.get('last_lng')
    dist_total = float(shift.get('distance_m', 0.0))
    latest_ts = shift.get('last_ping_at') or now
    latest_lat = prev_lat
    latest_lng = prev_lng
    # Sort by timestamp for consistent distance accumulation
    sorted_pings = sorted(
        body.pings, key=lambda p: (p.ts or now)
    )
    docs = []
    for p in sorted_pings:
        ts = p.ts or now
        if prev_lat is not None and prev_lng is not None:
            dist_total += haversine_m(prev_lat, prev_lng, p.latitude, p.longitude)
        prev_lat = p.latitude
        prev_lng = p.longitude
        latest_ts = ts
        latest_lat = p.latitude
        latest_lng = p.longitude
        docs.append({
            'id': str(uuid.uuid4()),
            'shift_id': shift['id'],
            'salesman_id': user['id'],
            'lat': p.latitude,
            'lng': p.longitude,
            'accuracy': p.accuracy,
            'ts': ts,
        })
        accepted += 1
    if docs:
        await db.location_pings.insert_many(docs)
        await db.shifts.update_one(
            {'id': shift['id']},
            {'$set': {
                'last_ping_at': latest_ts,
                'last_lat': latest_lat,
                'last_lng': latest_lng,
                'distance_m': dist_total,
            }, '$inc': {'total_pings': accepted}},
        )
    return {'ok': True, 'accepted': accepted}


@api_router.get('/tracking/me')
async def tracking_me(user=Depends(require_role('salesman'))):
    shift = await _get_active_shift(user['id'])
    if not shift:
        # Also return today's last shift (if any) so UI can show "last worked" summary
        last = await db.shifts.find_one(
            {'salesman_id': user['id']}, {'_id': 0}, sort=[('clock_in_at', -1)]
        )
        return {'active': None, 'last': _shift_public(last) if last else None}
    return {'active': _shift_public(shift), 'last': None}


@api_router.get('/tracking/active')
async def tracking_active(current=Depends(require_role('super_admin', 'sales_manager'))):
    """List all currently-active salesman shifts with their last known coords."""
    q: dict = {'status': 'active'}
    shifts = await db.shifts.find(q, {'_id': 0}).sort('clock_in_at', -1).to_list(500)
    # Managers only see salesmen in their own city (shared team).
    if current['role'] == 'sales_manager':
        team_ids = set(await _team_salesman_ids(current['id']))
        shifts = [s for s in shifts if s['salesman_id'] in team_ids]
    return {'rows': [_shift_public(s) for s in shifts]}


@api_router.get('/tracking/salesman/{salesman_id}/shifts')
async def tracking_list_shifts(
    salesman_id: str,
    date: Optional[str] = None,
    limit: int = 30,
    user=Depends(get_current_user),
):
    # Access: salesman can only see own shifts. Manager can see their own team. Admin all.
    if user['role'] == 'salesman' and user['id'] != salesman_id:
        raise HTTPException(403, 'Forbidden')
    if user['role'] == 'sales_manager':
        s_user = await db.users.find_one({'id': salesman_id}, {'_id': 0})
        if not s_user or not await _manager_owns_salesman(user, s_user):
            raise HTTPException(403, 'You can only view salesmen in your city')
    q: dict = {'salesman_id': salesman_id}
    if date:
        q['date'] = date
    shifts = await db.shifts.find(q, {'_id': 0}).sort('clock_in_at', -1).limit(max(1, min(limit, 200))).to_list(200)
    return {'rows': [_shift_public(s) for s in shifts]}


@api_router.get('/tracking/shift/{shift_id}')
async def tracking_get_shift(shift_id: str, user=Depends(get_current_user)):
    s = await db.shifts.find_one({'id': shift_id}, {'_id': 0})
    if not s:
        raise HTTPException(404, 'Shift not found')
    if user['role'] == 'salesman' and s['salesman_id'] != user['id']:
        raise HTTPException(403, 'Forbidden')
    if user['role'] == 'sales_manager':
        s_user = await db.users.find_one({'id': s['salesman_id']}, {'_id': 0})
        if not s_user or not await _manager_owns_salesman(user, s_user):
            raise HTTPException(403, 'You can only view salesmen in your city')
    pings = await db.location_pings.find(
        {'shift_id': shift_id}, {'_id': 0}
    ).sort('ts', 1).to_list(50000)
    return _shift_public(s, include_track=True, pings=pings)



# ---------------- Phase 9: HR / Attendance / Leave ----------------
# Defaults for the global shift schedule. Editable by super_admin.
DEFAULT_SHIFT_SCHEDULE = {
    'start_time': '09:30',       # HH:MM (24h)
    'end_time': '18:30',
    'late_grace_minutes': 15,    # any clock-in > start + grace = LATE
    'week_off_days': [6],        # 0=Mon..6=Sun (default: Sunday)
    'timezone_offset_minutes': 330,  # IST +05:30 for badge computation
}


class HrScheduleIn(BaseModel):
    start_time: Optional[str] = None
    end_time: Optional[str] = None
    late_grace_minutes: Optional[int] = None
    week_off_days: Optional[List[int]] = None
    timezone_offset_minutes: Optional[int] = None


class HrScheduleOut(BaseModel):
    start_time: str
    end_time: str
    late_grace_minutes: int
    week_off_days: List[int]
    timezone_offset_minutes: int


class LeaveTypeIn(BaseModel):
    name: str
    annual_days: float


class LeaveTypeOut(BaseModel):
    id: str
    name: str
    annual_days: float
    created_at: str


class LeaveBalanceOut(BaseModel):
    id: str
    salesman_id: str
    leave_type_id: str
    leave_type_name: str
    year: int
    allocated: float
    used: float
    remaining: float


class LeaveBalanceAdjustIn(BaseModel):
    salesman_id: str
    leave_type_id: str
    year: int
    allocated: Optional[float] = None  # overwrite allocated
    used: Optional[float] = None       # overwrite used
    delta_allocated: Optional[float] = None  # add/subtract


class HrRequestIn(BaseModel):
    request_type: str  # 'leave' | 'partial_day'
    leave_type_id: str
    date_from: str     # YYYY-MM-DD
    date_to: str       # YYYY-MM-DD (same as date_from for partial_day)
    partial_period: Optional[str] = None  # 'first_half' | 'second_half' (partial_day only)
    reason: Optional[str] = None


class HrRequestOut(BaseModel):
    id: str
    salesman_id: str
    salesman_name: str
    request_type: str
    leave_type_id: str
    leave_type_name: str
    date_from: str
    date_to: str
    partial_period: Optional[str] = None
    days_count: float
    reason: Optional[str] = None
    status: str
    created_at: str
    decided_by: Optional[str] = None
    decided_by_name: Optional[str] = None
    decided_at: Optional[str] = None
    decision_reason: Optional[str] = None


class HrRejectIn(BaseModel):
    reason: Optional[str] = None


def _current_year() -> int:
    return datetime.now(timezone.utc).year


async def _get_hr_schedule() -> dict:
    row = await db.hr_settings.find_one({'id': 'schedule'}, {'_id': 0})
    if not row:
        row = {'id': 'schedule', **DEFAULT_SHIFT_SCHEDULE}
        await db.hr_settings.insert_one(row.copy())
    return {k: v for k, v in row.items() if k != 'id'}


def _iter_dates(date_from: str, date_to: str) -> List[str]:
    """Inclusive list of YYYY-MM-DD strings between the two dates."""
    d0 = datetime.strptime(date_from, '%Y-%m-%d').date()
    d1 = datetime.strptime(date_to, '%Y-%m-%d').date()
    if d1 < d0:
        return []
    out: List[str] = []
    cur = d0
    while cur <= d1:
        out.append(cur.strftime('%Y-%m-%d'))
        cur = cur + timedelta(days=1)
    return out


def _leave_type_public(lt: dict) -> dict:
    return {
        'id': lt['id'],
        'name': lt.get('name', ''),
        'annual_days': float(lt.get('annual_days', 0)),
        'created_at': lt.get('created_at', ''),
    }


def _leave_balance_public(b: dict, type_name: str) -> dict:
    allocated = float(b.get('allocated', 0))
    used = float(b.get('used', 0))
    return {
        'id': b['id'],
        'salesman_id': b['salesman_id'],
        'leave_type_id': b['leave_type_id'],
        'leave_type_name': type_name,
        'year': int(b.get('year', _current_year())),
        'allocated': allocated,
        'used': used,
        'remaining': round(allocated - used, 2),
    }


async def _init_leave_balances_for_salesman(salesman_id: str, year: Optional[int] = None) -> None:
    """Ensure a balance row exists for each active leave type for the given year."""
    year = year or _current_year()
    types = await db.leave_types.find({}, {'_id': 0}).to_list(200)
    for lt in types:
        existing = await db.leave_balances.find_one(
            {'salesman_id': salesman_id, 'leave_type_id': lt['id'], 'year': year},
            {'_id': 0},
        )
        if existing:
            continue
        doc = {
            'id': str(uuid.uuid4()),
            'salesman_id': salesman_id,
            'leave_type_id': lt['id'],
            'year': year,
            'allocated': float(lt.get('annual_days', 0)),
            'used': 0.0,
            'created_at': now_iso(),
        }
        await db.leave_balances.insert_one(doc)


async def _init_leave_balances_for_type(leave_type_id: str, annual_days: float, year: Optional[int] = None) -> None:
    """When a new leave type is added, seed balances for everyone who can
    raise a leave request (salesman, sales_manager, admin)."""
    year = year or _current_year()
    users = await db.users.find(
        {'role': {'$in': ['salesman', 'sales_manager', 'admin']}, 'active': True},
        {'_id': 0, 'id': 1},
    ).to_list(5000)
    for s in users:
        existing = await db.leave_balances.find_one(
            {'salesman_id': s['id'], 'leave_type_id': leave_type_id, 'year': year},
            {'_id': 0},
        )
        if existing:
            continue
        doc = {
            'id': str(uuid.uuid4()),
            'salesman_id': s['id'],
            'leave_type_id': leave_type_id,
            'year': year,
            'allocated': float(annual_days),
            'used': 0.0,
            'created_at': now_iso(),
        }
        await db.leave_balances.insert_one(doc)


async def _request_public(r: dict) -> dict:
    # Resolve names lazily.
    lt = await db.leave_types.find_one({'id': r.get('leave_type_id')}, {'_id': 0}) or {}
    sm = await db.users.find_one({'id': r.get('salesman_id')}, {'_id': 0}) or {}
    dec = None
    if r.get('decided_by'):
        dec_user = await db.users.find_one({'id': r['decided_by']}, {'_id': 0})
        dec = dec_user.get('name') if dec_user else None
    return {
        'id': r['id'],
        'salesman_id': r['salesman_id'],
        'salesman_name': sm.get('name', ''),
        'request_type': r.get('request_type', 'leave'),
        'leave_type_id': r.get('leave_type_id', ''),
        'leave_type_name': lt.get('name', ''),
        'date_from': r.get('date_from', ''),
        'date_to': r.get('date_to', ''),
        'partial_period': r.get('partial_period'),
        'days_count': float(r.get('days_count', 0)),
        'reason': r.get('reason'),
        'status': r.get('status', 'pending'),
        'created_at': r.get('created_at', ''),
        'decided_by': r.get('decided_by'),
        'decided_by_name': dec,
        'decided_at': r.get('decided_at'),
        'decision_reason': r.get('decision_reason'),
    }


async def _manager_owns_request(manager: dict, req: dict) -> bool:
    sm = await db.users.find_one({'id': req.get('salesman_id')}, {'_id': 0})
    return await _manager_owns_salesman(manager, sm) if sm else False


async def _can_approve_hr_request(user: dict, req: dict) -> bool:
    """Enforce the role hierarchy for HR approvals.

    A request can only be actioned by the role directly above the applicant:
      salesman      → sales_manager (city-scoped) or super_admin
      sales_manager → admin (global) or super_admin
      admin         → super_admin

    super_admin retains an escape-hatch: it can act on any request in the
    system so the org never gets stuck if an admin/manager seat is vacant.
    """
    applicant = await db.users.find_one({'id': req.get('salesman_id')}, {'_id': 0})
    if not applicant:
        return False
    role = user.get('role')
    applicant_role = applicant.get('role', 'salesman')
    if role == 'super_admin':
        return True
    if role == 'admin':
        # Admin approves any sales_manager's request across the org.
        return applicant_role == 'sales_manager'
    if role == 'sales_manager':
        # Managers only handle the salesmen they own via city scoping.
        if applicant_role != 'salesman':
            return False
        return await _manager_owns_salesman(user, applicant)
    return False


async def _notify_approvers(applicant: dict, request_id: str, applicant_name: str) -> None:
    """Fan out a `hr_request_created` notification to whoever needs to
    approve this request. Falls back one rung up if the expected approver
    role has no active users (e.g. no admin seated yet).
    """
    applicant_role = applicant.get('role', 'salesman')
    approver_role = _approver_role_for(applicant_role)
    if not approver_role:
        return
    recipients: List[dict] = []
    if approver_role == 'sales_manager':
        # City-scoped managers.
        recipients = await db.users.find(
            {'role': 'sales_manager', 'city_id': applicant.get('city_id'), 'active': True},
            {'_id': 0, 'id': 1},
        ).to_list(1000)
    else:
        # 'admin' or 'super_admin' — global.
        recipients = await db.users.find(
            {'role': approver_role, 'active': True},
            {'_id': 0, 'id': 1},
        ).to_list(1000)
    # Fallback: if there are no users at the expected approver rank, escalate.
    if not recipients:
        fallback_role = _approver_role_for(approver_role) or 'super_admin'
        recipients = await db.users.find(
            {'role': fallback_role, 'active': True}, {'_id': 0, 'id': 1}
        ).to_list(1000)
    body_txt = f'{applicant_name} requested time off — tap to review.'
    for r in recipients:
        await create_notification(
            user_id=r['id'],
            ntype='hr_request_created',
            title='New leave request',
            body=body_txt,
            ref_type='hr_request',
            ref_id=request_id,
        )


def _parse_hhmm_to_minutes(hhmm: str) -> Optional[int]:
    try:
        h, m = hhmm.strip().split(':')
        return int(h) * 60 + int(m)
    except Exception:
        return None


def _iso_to_local_minutes(iso_ts: str, tz_offset_min: int) -> Optional[int]:
    """Return minutes-since-midnight in the given tz for an ISO timestamp."""
    try:
        dt = datetime.fromisoformat(iso_ts.replace('Z', '+00:00'))
        if dt.tzinfo is None:
            dt = dt.replace(tzinfo=timezone.utc)
        local = dt.astimezone(timezone(timedelta(minutes=tz_offset_min)))
        return local.hour * 60 + local.minute
    except Exception:
        return None


def _weekday_from_date(date_str: str) -> Optional[int]:
    try:
        return datetime.strptime(date_str, '%Y-%m-%d').date().weekday()
    except Exception:
        return None


def _compute_shift_badge(shift: dict, schedule: dict) -> dict:
    """Return {status, late_by_seconds?, gross_hours_seconds}. Status is one of
    ON_TIME, LATE, SWIPES_MISSING, WEEK_OFF (WEEK_OFF handled at caller for empty days)."""
    tz = int(schedule.get('timezone_offset_minutes', 330))
    start_min = _parse_hhmm_to_minutes(schedule.get('start_time', '09:30')) or (9 * 60 + 30)
    grace = int(schedule.get('late_grace_minutes', 15))
    clock_in = shift.get('clock_in_at')
    clock_out = shift.get('clock_out_at')
    status = 'ON_TIME'
    late_by = 0
    late_hhmmss = None
    if clock_in:
        cin_min = _iso_to_local_minutes(clock_in, tz)
        if cin_min is not None and cin_min > (start_min + grace):
            status = 'LATE'
            late_by = (cin_min - start_min) * 60  # seconds (approx: minute precision)
            h = late_by // 3600
            m = (late_by % 3600) // 60
            s = late_by % 60
            late_hhmmss = f"{h}:{m:02d}:{s:02d}"
    # Missing clock-out → status becomes SWIPES_MISSING (badge on the row header)
    swipes_missing = bool(clock_in and not clock_out)
    gross_seconds = 0
    if clock_in and clock_out:
        try:
            din = datetime.fromisoformat(clock_in.replace('Z', '+00:00'))
            dout = datetime.fromisoformat(clock_out.replace('Z', '+00:00'))
            gross_seconds = int(max(0, (dout - din).total_seconds()))
        except Exception:
            gross_seconds = 0
    return {
        'status': status,
        'swipes_missing': swipes_missing,
        'late_by_seconds': late_by,
        'late_by_hhmmss': late_hhmmss,
        'gross_seconds': gross_seconds,
    }


# ---- HR: Schedule ----
@api_router.get('/hr/schedule', response_model=HrScheduleOut)
async def hr_get_schedule(user=Depends(get_current_user)):
    return await _get_hr_schedule()


@api_router.put('/hr/schedule', response_model=HrScheduleOut)
async def hr_update_schedule(body: HrScheduleIn, user=Depends(require_role('super_admin'))):
    updates: dict = {}
    if body.start_time is not None:
        if _parse_hhmm_to_minutes(body.start_time) is None:
            raise HTTPException(400, 'start_time must be HH:MM')
        updates['start_time'] = body.start_time
    if body.end_time is not None:
        if _parse_hhmm_to_minutes(body.end_time) is None:
            raise HTTPException(400, 'end_time must be HH:MM')
        updates['end_time'] = body.end_time
    if body.late_grace_minutes is not None:
        if body.late_grace_minutes < 0:
            raise HTTPException(400, 'late_grace_minutes must be >= 0')
        updates['late_grace_minutes'] = int(body.late_grace_minutes)
    if body.week_off_days is not None:
        cleaned = sorted({int(d) for d in body.week_off_days if 0 <= int(d) <= 6})
        updates['week_off_days'] = cleaned
    if body.timezone_offset_minutes is not None:
        updates['timezone_offset_minutes'] = int(body.timezone_offset_minutes)
    await _get_hr_schedule()  # ensure row exists
    if updates:
        await db.hr_settings.update_one({'id': 'schedule'}, {'$set': updates})
    return await _get_hr_schedule()


# ---- HR: Leave Types ----
@api_router.get('/hr/leave-types', response_model=List[LeaveTypeOut])
async def hr_list_leave_types(user=Depends(get_current_user)):
    rows = await db.leave_types.find({}, {'_id': 0}).sort('name', 1).to_list(200)
    return [_leave_type_public(r) for r in rows]


@api_router.post('/hr/leave-types', response_model=LeaveTypeOut)
async def hr_create_leave_type(body: LeaveTypeIn, user=Depends(require_role('super_admin'))):
    name = (body.name or '').strip()
    if not name:
        raise HTTPException(400, 'Name is required')
    if float(body.annual_days) < 0:
        raise HTTPException(400, 'annual_days must be >= 0')
    if await db.leave_types.find_one({'name': {'$regex': f'^{name}$', '$options': 'i'}}):
        raise HTTPException(400, 'A leave type with this name already exists')
    doc = {
        'id': str(uuid.uuid4()),
        'name': name,
        'annual_days': float(body.annual_days),
        'created_at': now_iso(),
    }
    await db.leave_types.insert_one(doc)
    # Seed balances for every active salesman for the current year.
    await _init_leave_balances_for_type(doc['id'], doc['annual_days'])
    return _leave_type_public(doc)


@api_router.put('/hr/leave-types/{type_id}', response_model=LeaveTypeOut)
async def hr_update_leave_type(type_id: str, body: LeaveTypeIn, user=Depends(require_role('super_admin'))):
    existing = await db.leave_types.find_one({'id': type_id}, {'_id': 0})
    if not existing:
        raise HTTPException(404, 'Leave type not found')
    name = (body.name or '').strip()
    if not name:
        raise HTTPException(400, 'Name is required')
    if float(body.annual_days) < 0:
        raise HTTPException(400, 'annual_days must be >= 0')
    dup = await db.leave_types.find_one({
        'id': {'$ne': type_id},
        'name': {'$regex': f'^{name}$', '$options': 'i'},
    })
    if dup:
        raise HTTPException(400, 'Another leave type already has this name')
    await db.leave_types.update_one(
        {'id': type_id},
        {'$set': {'name': name, 'annual_days': float(body.annual_days)}},
    )
    updated = await db.leave_types.find_one({'id': type_id}, {'_id': 0})
    return _leave_type_public(updated)


@api_router.delete('/hr/leave-types/{type_id}')
async def hr_delete_leave_type(type_id: str, user=Depends(require_role('super_admin'))):
    existing = await db.leave_types.find_one({'id': type_id}, {'_id': 0})
    if not existing:
        raise HTTPException(404, 'Leave type not found')
    # Refuse if any request references this type.
    ref = await db.hr_requests.find_one({'leave_type_id': type_id}, {'_id': 1})
    if ref:
        raise HTTPException(400, 'This leave type has existing requests and cannot be deleted')
    await db.leave_types.delete_one({'id': type_id})
    await db.leave_balances.delete_many({'leave_type_id': type_id})
    return {'ok': True}


# ---- HR: Leave Balances ----
@api_router.get('/hr/leave-balances', response_model=List[LeaveBalanceOut])
async def hr_list_leave_balances(
    salesman_id: Optional[str] = None,
    year: Optional[int] = None,
    user=Depends(get_current_user),
):
    year = int(year or _current_year())
    # Applicant can always see their own balance (salesman, manager, admin).
    # For someone else, only the "approver" role for that person's role can peek.
    if not salesman_id or salesman_id == user['id']:
        target_id = user['id']
    else:
        target_user = await db.users.find_one({'id': salesman_id}, {'_id': 0})
        if not target_user:
            raise HTTPException(404, 'User not found')
        allowed = False
        role = user.get('role')
        target_role = target_user.get('role')
        if role == 'super_admin':
            allowed = True
        elif role == 'admin' and target_role in ('sales_manager', 'salesman'):
            allowed = True
        elif role == 'sales_manager' and target_role == 'salesman':
            allowed = await _manager_owns_salesman(user, target_user)
        if not allowed:
            raise HTTPException(404, 'User not found')
        target_id = salesman_id
    # Ensure balances are initialised (idempotent).
    await _init_leave_balances_for_salesman(target_id, year)
    types = await db.leave_types.find({}, {'_id': 0}).to_list(200)
    type_name = {t['id']: t.get('name', '') for t in types}
    rows = await db.leave_balances.find(
        {'salesman_id': target_id, 'year': year}, {'_id': 0}
    ).to_list(500)
    return [_leave_balance_public(b, type_name.get(b['leave_type_id'], '')) for b in rows]


@api_router.post('/hr/leave-balances/adjust', response_model=LeaveBalanceOut)
async def hr_adjust_leave_balance(body: LeaveBalanceAdjustIn, user=Depends(require_role('super_admin'))):
    year = int(body.year or _current_year())
    sm = await db.users.find_one({'id': body.salesman_id, 'role': 'salesman'}, {'_id': 0})
    if not sm:
        raise HTTPException(404, 'Salesman not found')
    lt = await db.leave_types.find_one({'id': body.leave_type_id}, {'_id': 0})
    if not lt:
        raise HTTPException(404, 'Leave type not found')
    await _init_leave_balances_for_salesman(body.salesman_id, year)
    bal = await db.leave_balances.find_one(
        {'salesman_id': body.salesman_id, 'leave_type_id': body.leave_type_id, 'year': year},
        {'_id': 0},
    )
    if not bal:
        raise HTTPException(404, 'Balance not found')
    updates: dict = {}
    if body.allocated is not None:
        if float(body.allocated) < 0:
            raise HTTPException(400, 'allocated must be >= 0')
        updates['allocated'] = float(body.allocated)
    elif body.delta_allocated is not None:
        new_val = float(bal.get('allocated', 0)) + float(body.delta_allocated)
        if new_val < 0:
            raise HTTPException(400, 'Resulting allocated would be negative')
        updates['allocated'] = new_val
    if body.used is not None:
        if float(body.used) < 0:
            raise HTTPException(400, 'used must be >= 0')
        updates['used'] = float(body.used)
    if updates:
        await db.leave_balances.update_one({'id': bal['id']}, {'$set': updates})
    updated = await db.leave_balances.find_one({'id': bal['id']}, {'_id': 0})
    return _leave_balance_public(updated, lt.get('name', ''))


# ---- HR: Requests ----
async def _validate_request_body(body: HrRequestIn) -> tuple[float, str, str]:
    """Return (days_count, date_from, date_to) after validation."""
    if body.request_type not in ('leave', 'partial_day'):
        raise HTTPException(400, "request_type must be 'leave' or 'partial_day'")
    try:
        datetime.strptime(body.date_from, '%Y-%m-%d')
        datetime.strptime(body.date_to, '%Y-%m-%d')
    except ValueError:
        raise HTTPException(400, 'Dates must be YYYY-MM-DD')
    if body.date_to < body.date_from:
        raise HTTPException(400, 'date_to cannot be before date_from')
    if body.request_type == 'partial_day':
        if body.date_from != body.date_to:
            raise HTTPException(400, 'partial_day requests must be a single date')
        if body.partial_period not in ('first_half', 'second_half'):
            raise HTTPException(400, "partial_period must be 'first_half' or 'second_half'")
        return 0.5, body.date_from, body.date_to
    days = len(_iter_dates(body.date_from, body.date_to))
    return float(days), body.date_from, body.date_to


@api_router.post('/hr/requests', response_model=HrRequestOut)
async def hr_create_request(
    body: HrRequestIn,
    # Anyone below super_admin can raise a leave request. Salesman leave goes
    # to their sales_manager, sales_manager leave goes to admin, admin leave
    # goes to super_admin.
    user=Depends(require_role('salesman', 'sales_manager', 'admin')),
):
    days_count, date_from, date_to = await _validate_request_body(body)
    lt = await db.leave_types.find_one({'id': body.leave_type_id}, {'_id': 0})
    if not lt:
        raise HTTPException(400, 'Leave type is invalid')
    # Balance guard: user must have enough remaining for THIS leave type.
    year = int(date_from.split('-')[0])
    await _init_leave_balances_for_salesman(user['id'], year)
    bal = await db.leave_balances.find_one(
        {'salesman_id': user['id'], 'leave_type_id': body.leave_type_id, 'year': year},
        {'_id': 0},
    )
    allocated = float((bal or {}).get('allocated', 0))
    used = float((bal or {}).get('used', 0))
    remaining = allocated - used
    if days_count > remaining + 1e-9:
        raise HTTPException(
            400,
            f"Insufficient {lt.get('name', 'leave')} balance: need {days_count}, have {round(remaining, 2)}.",
        )
    doc = {
        'id': str(uuid.uuid4()),
        'salesman_id': user['id'],
        'request_type': body.request_type,
        'leave_type_id': body.leave_type_id,
        'date_from': date_from,
        'date_to': date_to,
        'partial_period': body.partial_period,
        'days_count': days_count,
        'reason': (body.reason or '').strip() or None,
        'status': 'pending',
        'created_at': now_iso(),
        'decided_by': None,
        'decided_at': None,
        'decision_reason': None,
    }
    await db.hr_requests.insert_one(doc.copy())
    # Fan out `hr_request_created` notifications up the chain per role.
    await _notify_approvers(user, doc['id'], user.get('name', 'Someone'))
    return await _request_public(doc)


@api_router.get('/hr/requests', response_model=List[HrRequestOut])
async def hr_list_requests(
    status: Optional[str] = None,
    salesman_id: Optional[str] = None,
    city_id: Optional[str] = None,
    user=Depends(get_current_user),
):
    q: dict = {}
    if status:
        q['status'] = status
    if user['role'] == 'salesman':
        q['salesman_id'] = user['id']
    elif user['role'] == 'sales_manager':
        team = await _team_salesman_ids(user['id'])
        if not team:
            return []
        if salesman_id:
            if salesman_id not in team:
                return []
            q['salesman_id'] = salesman_id
        else:
            q['salesman_id'] = {'$in': team}
    elif user['role'] == 'admin':
        # Admin sees every sales_manager's requests (they're the approvers
        # for that rung). They can also filter by a specific applicant.
        manager_ids = [
            m['id']
            for m in await db.users.find(
                {'role': 'sales_manager'}, {'_id': 0, 'id': 1}
            ).to_list(2000)
        ]
        if salesman_id:
            if salesman_id not in manager_ids:
                return []
            q['salesman_id'] = salesman_id
        elif city_id:
            sms = await db.users.find(
                {'role': 'sales_manager', 'city_id': city_id}, {'_id': 0, 'id': 1}
            ).to_list(2000)
            ids = [s['id'] for s in sms]
            if not ids:
                return []
            q['salesman_id'] = {'$in': ids}
        else:
            if not manager_ids:
                return []
            q['salesman_id'] = {'$in': manager_ids}
    else:
        # super_admin
        if salesman_id:
            q['salesman_id'] = salesman_id
        elif city_id:
            sms = await db.users.find(
                {'role': 'salesman', 'city_id': city_id}, {'_id': 0, 'id': 1}
            ).to_list(2000)
            ids = [s['id'] for s in sms]
            if not ids:
                return []
            q['salesman_id'] = {'$in': ids}
    rows = await db.hr_requests.find(q, {'_id': 0}).sort('created_at', -1).to_list(1000)
    return [await _request_public(r) for r in rows]


@api_router.get('/hr/requests/pending-count')
async def hr_pending_count(user=Depends(require_role('sales_manager', 'admin', 'super_admin'))):
    q: dict = {'status': 'pending'}
    if user['role'] == 'sales_manager':
        team = await _team_salesman_ids(user['id'])
        if not team:
            return {'count': 0}
        q['salesman_id'] = {'$in': team}
    elif user['role'] == 'admin':
        # Admin's queue: pending requests raised by any sales_manager.
        manager_ids = [
            m['id']
            for m in await db.users.find(
                {'role': 'sales_manager'}, {'_id': 0, 'id': 1}
            ).to_list(2000)
        ]
        if not manager_ids:
            return {'count': 0}
        q['salesman_id'] = {'$in': manager_ids}
    n = await db.hr_requests.count_documents(q)
    return {'count': n}


@api_router.post('/hr/requests/{request_id}/approve', response_model=HrRequestOut)
async def hr_approve_request(request_id: str, user=Depends(require_role('sales_manager', 'admin', 'super_admin'))):
    r = await db.hr_requests.find_one({'id': request_id}, {'_id': 0})
    if not r:
        raise HTTPException(404, 'Request not found')
    if not await _can_approve_hr_request(user, r):
        # 404 (not 403) — matches the by-ID security pattern used elsewhere
        # so people can't infer the existence of requests they can't see.
        raise HTTPException(404, 'Request not found')
    if r.get('status') != 'pending':
        raise HTTPException(400, f"Request is already {r.get('status')}")
    days_count = float(r.get('days_count', 0))
    year = int(r.get('date_from', '1970-01-01').split('-')[0])
    # Re-check balance at decision time.
    await _init_leave_balances_for_salesman(r['salesman_id'], year)
    bal = await db.leave_balances.find_one(
        {'salesman_id': r['salesman_id'], 'leave_type_id': r['leave_type_id'], 'year': year},
        {'_id': 0},
    )
    if not bal:
        raise HTTPException(400, 'Balance not initialised for this year')
    remaining = float(bal.get('allocated', 0)) - float(bal.get('used', 0))
    if days_count > remaining + 1e-9:
        raise HTTPException(400, f"Insufficient balance to approve ({days_count} > {round(remaining, 2)})")
    await db.leave_balances.update_one(
        {'id': bal['id']}, {'$inc': {'used': days_count}}
    )
    await db.hr_requests.update_one(
        {'id': request_id},
        {'$set': {
            'status': 'approved',
            'decided_by': user['id'],
            'decided_at': now_iso(),
        }},
    )
    updated = await db.hr_requests.find_one({'id': request_id}, {'_id': 0})
    # Notify the applicant
    await create_notification(
        user_id=r['salesman_id'],
        ntype='hr_request_approved',
        title='Leave approved',
        body=f"Your request for {r['date_from']}" + (f" – {r['date_to']}" if r['date_to'] != r['date_from'] else '') + ' was approved.',
        ref_type='hr_request',
        ref_id=request_id,
    )
    return await _request_public(updated)


@api_router.post('/hr/requests/{request_id}/reject', response_model=HrRequestOut)
async def hr_reject_request(
    request_id: str, body: HrRejectIn, user=Depends(require_role('sales_manager', 'admin', 'super_admin'))
):
    r = await db.hr_requests.find_one({'id': request_id}, {'_id': 0})
    if not r:
        raise HTTPException(404, 'Request not found')
    if not await _can_approve_hr_request(user, r):
        raise HTTPException(404, 'Request not found')
    if r.get('status') != 'pending':
        raise HTTPException(400, f"Request is already {r.get('status')}")
    reason = (body.reason or '').strip() or None
    await db.hr_requests.update_one(
        {'id': request_id},
        {'$set': {
            'status': 'rejected',
            'decided_by': user['id'],
            'decided_at': now_iso(),
            'decision_reason': reason,
        }},
    )
    updated = await db.hr_requests.find_one({'id': request_id}, {'_id': 0})
    await create_notification(
        user_id=r['salesman_id'],
        ntype='hr_request_rejected',
        title='Leave rejected',
        body=(reason or 'Your leave request was rejected.'),
        ref_type='hr_request',
        ref_id=request_id,
    )
    return await _request_public(updated)


class HrCancelIn(BaseModel):
    refund: str = 'full'   # 'full' | 'half' | 'none'
    reason: Optional[str] = None


@api_router.post('/hr/requests/{request_id}/cancel', response_model=HrRequestOut)
async def hr_cancel_request(
    request_id: str,
    body: HrCancelIn,
    user=Depends(require_role('sales_manager', 'admin', 'super_admin')),
):
    """Cancel an approved (or pending) leave request. Optionally refund some or
    all of the days back to the applicant's balance."""
    r = await db.hr_requests.find_one({'id': request_id}, {'_id': 0})
    if not r:
        raise HTTPException(404, 'Request not found')
    if not await _can_approve_hr_request(user, r):
        raise HTTPException(404, 'Request not found')
    if r.get('status') == 'cancelled':
        raise HTTPException(400, 'Request is already cancelled')
    if body.refund not in ('full', 'half', 'none'):
        raise HTTPException(400, "refund must be 'full', 'half' or 'none'")
    was_approved = r.get('status') == 'approved'
    days_count = float(r.get('days_count', 0))
    refunded = 0.0
    if was_approved:
        if body.refund == 'full':
            refunded = days_count
        elif body.refund == 'half':
            refunded = round(days_count / 2, 2)
    if refunded > 0:
        year = int(r.get('date_from', '1970-01-01').split('-')[0])
        bal = await db.leave_balances.find_one(
            {'salesman_id': r['salesman_id'], 'leave_type_id': r['leave_type_id'], 'year': year},
            {'_id': 0},
        )
        if bal:
            new_used = max(0.0, float(bal.get('used', 0)) - refunded)
            await db.leave_balances.update_one({'id': bal['id']}, {'$set': {'used': new_used}})
    await db.hr_requests.update_one(
        {'id': request_id},
        {'$set': {
            'status': 'cancelled',
            'decided_by': user['id'],
            'decided_at': now_iso(),
            'decision_reason': (body.reason or '').strip() or None,
            'refunded_days': refunded,
        }},
    )
    updated = await db.hr_requests.find_one({'id': request_id}, {'_id': 0})
    # Notify the salesman.
    refund_note = ''
    if was_approved:
        if body.refund == 'full':
            refund_note = f" ({refunded} day{'s' if refunded != 1 else ''} refunded)"
        elif body.refund == 'half':
            refund_note = f" ({refunded} day refunded)"
        else:
            refund_note = ' (no refund)'
    await create_notification(
        user_id=r['salesman_id'],
        ntype='hr_request_cancelled',
        title='Leave cancelled',
        body=(body.reason or 'Your leave was cancelled by your manager.') + refund_note,
        ref_type='hr_request',
        ref_id=request_id,
    )
    return await _request_public(updated)


# ---- HR: Analytics summary (this month) ----
@api_router.get('/hr/analytics/summary')
async def hr_analytics_summary(
    city_id: Optional[str] = None,
    user=Depends(require_role('sales_manager', 'admin', 'super_admin')),
):
    """Analytics tile for the admin/manager dashboard.
    Returns: {leaves_by_type: [{leave_type_name, days}], top_late: [{salesman_id, name, late_count}]}"""
    today = datetime.now(timezone.utc).date()
    month_start = today.replace(day=1).strftime('%Y-%m-%d')
    month_end = today.strftime('%Y-%m-%d')
    # Determine scope of salesmen
    scope_ids: Optional[List[str]] = None
    if user['role'] == 'sales_manager':
        scope_ids = await _team_salesman_ids(user['id'])
    elif city_id:
        sms = await db.users.find(
            {'role': 'salesman', 'city_id': city_id}, {'_id': 0, 'id': 1}
        ).to_list(5000)
        scope_ids = [s['id'] for s in sms]

    req_query: dict = {
        'status': 'approved',
        'date_from': {'$lte': month_end},
        'date_to': {'$gte': month_start},
    }
    if scope_ids is not None:
        if not scope_ids:
            return {
                'month_start': month_start,
                'month_end': month_end,
                'leaves_by_type': [],
                'top_late': [],
                'total_leave_days': 0,
                'total_pending': 0,
            }
        req_query['salesman_id'] = {'$in': scope_ids}
    reqs = await db.hr_requests.find(req_query, {'_id': 0}).to_list(5000)
    # Fetch leave type names
    lt_map: dict = {}
    async for t in db.leave_types.find({}, {'_id': 0}):
        lt_map[t['id']] = t.get('name', '')
    by_type: dict = {}
    total_days = 0.0
    for r in reqs:
        # Count only days that actually fall in this month.
        d0 = max(r.get('date_from', month_start), month_start)
        d1 = min(r.get('date_to', month_end), month_end)
        if r.get('request_type') == 'partial_day':
            days = 0.5
        else:
            try:
                d = (datetime.strptime(d1, '%Y-%m-%d').date()
                     - datetime.strptime(d0, '%Y-%m-%d').date()).days + 1
                days = max(0.0, float(d))
            except Exception:
                days = 0.0
        name = lt_map.get(r.get('leave_type_id'), 'Other')
        by_type[name] = by_type.get(name, 0.0) + days
        total_days += days
    leaves_by_type = sorted(
        [{'leave_type_name': k, 'days': round(v, 2)} for k, v in by_type.items()],
        key=lambda x: -x['days'],
    )

    # Top late arrivals this month, based on existing shifts collection.
    schedule = await _get_hr_schedule()
    tz = int(schedule.get('timezone_offset_minutes', 330))
    start_min = _parse_hhmm_to_minutes(schedule.get('start_time', '09:30')) or (9 * 60 + 30)
    grace = int(schedule.get('late_grace_minutes', 15))
    shift_query: dict = {
        'date': {'$gte': month_start, '$lte': month_end},
        'clock_in_at': {'$ne': None},
    }
    if scope_ids is not None:
        shift_query['salesman_id'] = {'$in': scope_ids}
    shifts = await db.shifts.find(shift_query, {'_id': 0}).to_list(50000)
    late_by_salesman: dict = {}
    for s in shifts:
        cin_min = _iso_to_local_minutes(s.get('clock_in_at') or '', tz)
        if cin_min is None:
            continue
        if cin_min > start_min + grace:
            late_by_salesman[s['salesman_id']] = late_by_salesman.get(s['salesman_id'], 0) + 1
    top_ids = sorted(late_by_salesman.keys(), key=lambda k: -late_by_salesman[k])[:5]
    name_map: dict = {}
    if top_ids:
        async for u in db.users.find({'id': {'$in': top_ids}}, {'_id': 0}):
            name_map[u['id']] = u.get('name', '')
    top_late = [
        {'salesman_id': sid, 'name': name_map.get(sid, ''), 'late_count': late_by_salesman[sid]}
        for sid in top_ids
    ]
    pending_query: dict = {'status': 'pending'}
    if scope_ids is not None:
        pending_query['salesman_id'] = {'$in': scope_ids}
    pending = await db.hr_requests.count_documents(pending_query)
    return {
        'month_start': month_start,
        'month_end': month_end,
        'leaves_by_type': leaves_by_type,
        'top_late': top_late,
        'total_leave_days': round(total_days, 2),
        'total_pending': pending,
    }



# ---- HR: On Leave board ----
@api_router.get('/hr/on-leave')
async def hr_on_leave(
    date: Optional[str] = None,
    city_id: Optional[str] = None,
    user=Depends(get_current_user),
):
    target = date or today_iso()
    try:
        datetime.strptime(target, '%Y-%m-%d')
    except ValueError:
        raise HTTPException(400, 'date must be YYYY-MM-DD')
    # Approved requests whose window covers `target`.
    reqs = await db.hr_requests.find(
        {'status': 'approved', 'date_from': {'$lte': target}, 'date_to': {'$gte': target}},
        {'_id': 0},
    ).to_list(1000)
    if not reqs:
        return {'date': target, 'rows': []}
    # Scope by role.
    sm_ids = list({r['salesman_id'] for r in reqs})
    users_by_id: dict = {}
    async for u in db.users.find({'id': {'$in': sm_ids}}, {'_id': 0}):
        users_by_id[u['id']] = u
    def in_scope(u: dict) -> bool:
        if user['role'] in ('super_admin', 'admin'):
            if city_id:
                return u.get('city_id') == city_id
            return True
        if user['role'] == 'sales_manager':
            mgr_city = user.get('city_id')
            return bool(mgr_city and u.get('city_id') == mgr_city)
        # salesman → their own city board
        my_city = user.get('city_id')
        return bool(my_city and u.get('city_id') == my_city)
    lt_map: dict = {}
    async for t in db.leave_types.find({}, {'_id': 0}):
        lt_map[t['id']] = t.get('name', '')
    rows = []
    for r in reqs:
        u = users_by_id.get(r['salesman_id'])
        if not u or not in_scope(u):
            continue
        rows.append({
            'request_id': r['id'],
            'salesman_id': u['id'],
            'name': u.get('name', ''),
            'email': u.get('email', ''),
            'city_id': u.get('city_id'),
            'city': u.get('city'),
            'request_type': r.get('request_type'),
            'partial_period': r.get('partial_period'),
            'leave_type_name': lt_map.get(r.get('leave_type_id'), ''),
            'date_from': r.get('date_from'),
            'date_to': r.get('date_to'),
        })
    return {'date': target, 'rows': rows}


@api_router.get('/hr/availability')
async def hr_availability(
    date: str,
    salesman_ids: Optional[str] = None,  # comma-separated
    user=Depends(require_role('super_admin', 'admin', 'sales_manager')),
):
    """For the assign-visits picker. Returns per-salesman approved leave state
    on the given date. `salesman_ids` restricts the query; if omitted, returns
    all approved requests covering that date (subject to caller's scope)."""
    try:
        datetime.strptime(date, '%Y-%m-%d')
    except ValueError:
        raise HTTPException(400, 'date must be YYYY-MM-DD')
    ids_filter: Optional[List[str]] = None
    if salesman_ids:
        ids_filter = [s.strip() for s in salesman_ids.split(',') if s.strip()]
    q: dict = {
        'status': 'approved',
        'date_from': {'$lte': date},
        'date_to': {'$gte': date},
    }
    if ids_filter:
        q['salesman_id'] = {'$in': ids_filter}
    reqs = await db.hr_requests.find(q, {'_id': 0}).to_list(1000)
    if user['role'] == 'sales_manager':
        team = set(await _team_salesman_ids(user['id']))
        reqs = [r for r in reqs if r['salesman_id'] in team]
    out: dict = {}
    for r in reqs:
        entry = {
            'request_type': r.get('request_type'),
            'partial_period': r.get('partial_period'),
            'date_from': r.get('date_from'),
            'date_to': r.get('date_to'),
        }
        out[r['salesman_id']] = entry
    return {'date': date, 'by_salesman': out}


# ---- HR: Shift logs with computed status badges ----
@api_router.get('/hr/shifts/logs')
async def hr_shift_logs(
    days: int = 30,
    salesman_id: Optional[str] = None,
    user=Depends(get_current_user),
):
    schedule = await _get_hr_schedule()
    week_off_days = set(int(x) for x in schedule.get('week_off_days', []))
    if user['role'] == 'salesman':
        target_id = user['id']
    else:
        if not salesman_id:
            raise HTTPException(400, 'salesman_id is required')
        s_user = await db.users.find_one({'id': salesman_id, 'role': 'salesman'}, {'_id': 0})
        if not s_user:
            raise HTTPException(404, 'Salesman not found')
        if user['role'] == 'sales_manager' and not await _manager_owns_salesman(user, s_user):
            raise HTTPException(404, 'Salesman not found')
        target_id = salesman_id
    days = max(1, min(int(days), 90))
    end_date = datetime.now(timezone.utc).date()
    start_date = end_date - timedelta(days=days - 1)
    date_list = [(start_date + timedelta(days=i)).strftime('%Y-%m-%d') for i in range(days)]
    date_list.reverse()  # newest first
    shifts = await db.shifts.find(
        {'salesman_id': target_id, 'date': {'$in': date_list}}, {'_id': 0}
    ).to_list(500)
    shift_by_date: dict = {s['date']: s for s in shifts}
    # Also fetch approved leave requests to mark leave days.
    reqs = await db.hr_requests.find(
        {
            'salesman_id': target_id,
            'status': 'approved',
            'date_from': {'$lte': date_list[0]},
            'date_to': {'$gte': date_list[-1]},
        },
        {'_id': 0},
    ).to_list(500)
    on_leave: dict = {}
    for r in reqs:
        for d in _iter_dates(r['date_from'], r['date_to']):
            on_leave[d] = r
    rows = []
    for d in date_list:
        wd = _weekday_from_date(d)
        is_week_off = wd is not None and wd in week_off_days
        entry: dict = {
            'date': d,
            'weekday': wd,
            'schedule_start': schedule.get('start_time'),
            'schedule_end': schedule.get('end_time'),
        }
        if d in on_leave:
            r = on_leave[d]
            entry['status'] = 'ON_LEAVE'
            entry['leave_type'] = r.get('request_type')
            entry['partial_period'] = r.get('partial_period')
            rows.append(entry)
            continue
        shift = shift_by_date.get(d)
        if not shift:
            entry['status'] = 'WEEK_OFF' if is_week_off else 'NO_RECORD'
            rows.append(entry)
            continue
        badge = _compute_shift_badge(shift, schedule)
        entry.update({
            'shift_id': shift.get('id'),
            'clock_in_at': shift.get('clock_in_at'),
            'clock_out_at': shift.get('clock_out_at'),
            'status': 'SWIPES_MISSING' if badge['swipes_missing'] else badge['status'],
            'late_by_hhmmss': badge['late_by_hhmmss'],
            'gross_seconds': badge['gross_seconds'],
        })
        rows.append(entry)
    return {'rows': rows, 'schedule': schedule}





app.include_router(api_router)

app.add_middleware(
    CORSMiddleware,
    allow_credentials=True,
    allow_origins=['*'],
    allow_methods=['*'],
    allow_headers=['*'],
)


@app.on_event('startup')
async def ensure_cities_index():
    """Case-insensitive unique index on cities.name_lower."""
    try:
        await db.cities.create_index('name_lower', unique=True)
    except Exception as e:  # noqa: BLE001
        logger.warning(f"cities index: {e}")
    # Regions are unique per city (case/whitespace-insensitive).
    try:
        await db.regions.create_index(
            [('city_id', 1), ('name_lower', 1)], unique=True
        )
    except Exception as e:  # noqa: BLE001
        logger.warning(f"regions index: {e}")


@app.on_event('startup')
async def migrate_city_master_list():
    """Backfill the canonical `cities` collection from any legacy free-text
    `city` values already stored on users/dealers, merging duplicates that
    differ only in case/whitespace. Then set a `city_id` on every user/dealer
    that has a `city` but no `city_id` yet."""
    # 1) Users → seed cities
    cursor = db.users.find(
        {'city': {'$exists': True, '$ne': None}}, {'_id': 0, 'id': 1, 'city': 1, 'state': 1, 'city_id': 1}
    )
    async for u in cursor:
        name = (u.get('city') or '').strip()
        if not name:
            continue
        state = (u.get('state') or '').strip()
        canonical = await _upsert_city(name, state)
        if not canonical:
            continue
        # Backfill user's city_id + normalised city name.
        if u.get('city_id') != canonical['id'] or u.get('city') != canonical['name']:
            update: dict = {'city_id': canonical['id'], 'city': canonical['name']}
            if canonical.get('state') and not u.get('state'):
                update['state'] = canonical['state']
            await db.users.update_one({'id': u['id']}, {'$set': update})

    # 2) Dealers → seed & backfill (state is unknown for dealers; keep empty).
    cursor = db.dealers.find(
        {'city': {'$exists': True, '$ne': None}}, {'_id': 0, 'id': 1, 'city': 1, 'city_id': 1}
    )
    async for d in cursor:
        name = (d.get('city') or '').strip()
        if not name:
            continue
        canonical = await _upsert_city(name, '')
        if not canonical:
            continue
        if d.get('city_id') != canonical['id'] or d.get('city') != canonical['name']:
            await db.dealers.update_one(
                {'id': d['id']},
                {'$set': {'city_id': canonical['id'], 'city': canonical['name']}},
            )
    logger.info('City master-list migration complete.')


@app.on_event('startup')
async def migrate_region_master_list():
    """Backfill the canonical `regions` collection from any legacy free-text
    `region` values already stored on dealers, merging duplicates (per city)
    that differ only in case/whitespace. Then set a `region_id` on every
    dealer that has a `region` but no `region_id` yet."""
    cursor = db.dealers.find(
        {'region': {'$exists': True, '$ne': ''}, 'city_id': {'$exists': True, '$ne': None}},
        {'_id': 0, 'id': 1, 'region': 1, 'region_id': 1, 'city_id': 1},
    )
    async for d in cursor:
        name = (d.get('region') or '').strip()
        city_id = d.get('city_id')
        if not name or not city_id:
            continue
        canonical = await _upsert_region(name, city_id)
        if not canonical:
            continue
        if d.get('region_id') != canonical['id'] or d.get('region') != canonical['name']:
            await db.dealers.update_one(
                {'id': d['id']},
                {'$set': {'region_id': canonical['id'], 'region': canonical['name']}},
            )
    logger.info('Region master-list migration complete.')


@app.on_event('startup')
async def seed_super_admin():
    email = SEED_SUPER_ADMIN_EMAIL.lower().strip()
    existing = await db.users.find_one({'email': email})
    if existing:
        # Force role/active state so the configured super admin always has access
        if existing.get('role') != 'super_admin' or not existing.get('active', True):
            await db.users.update_one(
                {'email': email},
                {'$set': {'role': 'super_admin', 'active': True, 'manager_id': None}},
            )
            logger.info(f"Restored Super Admin: {email}")
        return
    doc = {
        'id': str(uuid.uuid4()),
        'email': email,
        'name': 'Super Admin',
        'role': 'super_admin',
        'manager_id': None,
        'active': True,
        'created_at': now_iso(),
    }
    await db.users.insert_one(doc)
    logger.info(f"Seeded default Super Admin: {email}")


@app.on_event('shutdown')
async def shutdown_db_client():
    client.close()

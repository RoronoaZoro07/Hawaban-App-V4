import React, { useCallback, useEffect, useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  ActivityIndicator,
  Image,
  TextInput,
  Linking,
  Platform,
} from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { Feather } from '@expo/vector-icons';
import { useLocalSearchParams, useRouter, useFocusEffect } from 'expo-router';
import { api } from '@/src/api';
import { useAuth } from '@/src/auth';
import { theme } from '@/src/theme';
import { showToast } from '@/src/components/Toast';
import ConfirmDialog from '@/src/components/ConfirmDialog';
import { PrimaryButton } from '@/src/components/Form';
import { getCurrentCoords } from '@/src/utils/location';
import { capturePhoto } from '@/src/utils/camera';
import { getToken } from '@/src/api';

interface VisitPhoto {
  id: string;
  data: string;
  latitude?: number | null;
  longitude?: number | null;
  taken_at: string;
}
interface VisitNote {
  id: string;
  text: string;
  created_at: string;
  author_id: string;
  author_name?: string;
}
interface VisitDetail {
  id: string;
  salesman_id: string;
  dealer_id: string;
  dealer_name: string;
  date: string;
  status: string;
  is_future?: boolean;
  check_in_at?: string | null;
  check_in_lat?: number | null;
  check_in_lng?: number | null;
  check_in_distance_m?: number | null;
  check_out_at?: string | null;
  check_out_lat?: number | null;
  check_out_lng?: number | null;
  photo_count: number;
  photos?: VisitPhoto[];
  notes?: VisitNote[];
  off_site?: boolean;
  pending_approval?: boolean;
}

interface OrderLine {
  product_id: string;
  product_name: string;
  unit_price: number;
  quantity: number;
  line_total: number;
}
interface OrderSummary {
  id: string;
  total: number;
  items: OrderLine[];
  created_at: string;
  payment_status?: string;
  amount_paid?: number;
  payment_method?: string | null;
}

const MAX_PHOTOS = 60;

function formatTime(iso?: string | null): string {
  if (!iso) return '—';
  const d = new Date(iso);
  return d.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' });
}
function formatCoord(lat?: number | null, lng?: number | null): string {
  if (lat == null || lng == null) return '—';
  return `${lat.toFixed(5)}, ${lng.toFixed(5)}`;
}

export default function VisitDetailScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { user } = useAuth();
  const [visit, setVisit] = useState<VisitDetail | null>(null);
  const [orders, setOrders] = useState<OrderSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState<'in' | 'out' | 'photo' | null>(null);
  const [confirmPhotoDelete, setConfirmPhotoDelete] = useState<VisitPhoto | null>(null);
  const [noteText, setNoteText] = useState('');
  const [savingNote, setSavingNote] = useState(false);

  const load = useCallback(async () => {
    if (!id) return;
    try {
      const [v, ord] = await Promise.all([
        api.getVisit(id),
        api.listOrders({ visit_id: id }).catch(() => []),
      ]);
      setVisit(v as VisitDetail);
      setOrders(ord as OrderSummary[]);
    } catch (e: any) {
      showToast(e.message || 'Failed to load visit', 'error');
      router.back();
    } finally {
      setLoading(false);
    }
  }, [id, router]);

  useEffect(() => {
    load();
  }, [load]);

  useFocusEffect(
    useCallback(() => {
      load();
    }, [load])
  );

  const doCheckIn = async () => {
    if (!visit) return;
    setBusy('in');
    try {
      const coords = await getCurrentCoords();
      const updated = await api.checkIn(visit.id, coords.latitude, coords.longitude);
      setVisit(updated as VisitDetail);
      showToast('Checked in', 'success');
    } catch (e: any) {
      showToast(e.message || 'Check-in failed', 'error');
    } finally {
      setBusy(null);
    }
  };

  const doCheckOut = async () => {
    if (!visit) return;
    setBusy('out');
    try {
      const coords = await getCurrentCoords();
      const updated = await api.checkOut(visit.id, coords.latitude, coords.longitude);
      setVisit(updated as VisitDetail);
      showToast('Checked out — visit complete', 'success');
    } catch (e: any) {
      showToast(e.message || 'Check-out failed', 'error');
    } finally {
      setBusy(null);
    }
  };

  const doAddPhoto = async () => {
    if (!visit) return;
    if (!visit.check_in_at) {
      showToast('Check in first to take a photo', 'error');
      return;
    }
    if ((visit.photo_count || 0) >= MAX_PHOTOS) {
      showToast(`You can attach up to ${MAX_PHOTOS} photos per visit`, 'error');
      return;
    }
    setBusy('photo');
    try {
      const photo = await capturePhoto();
      if (!photo) {
        setBusy(null);
        return;
      }
      // Try to get coords; fall back to check-in coords or null if unavailable
      let lat: number | null = visit.check_in_lat ?? null;
      let lng: number | null = visit.check_in_lng ?? null;
      try {
        const coords = await getCurrentCoords();
        lat = coords.latitude;
        lng = coords.longitude;
      } catch {
        // ignore — use fallback
      }
      const updated = await api.addPhoto(visit.id, photo.base64, lat, lng);
      setVisit(updated as VisitDetail);
      showToast('Photo added', 'success');
    } catch (e: any) {
      showToast(e.message || 'Photo failed', 'error');
    } finally {
      setBusy(null);
    }
  };

  const doDeletePhoto = async (photo: VisitPhoto) => {
    if (!visit) return;
    try {
      const updated = await api.deletePhoto(visit.id, photo.id);
      setVisit(updated as VisitDetail);
      showToast('Photo removed', 'success');
    } catch (e: any) {
      showToast(e.message || 'Delete failed', 'error');
    } finally {
      setConfirmPhotoDelete(null);
    }
  };

  const doAddNote = async () => {
    if (!visit) return;
    const text = noteText.trim();
    if (!text) return;
    setSavingNote(true);
    try {
      const updated = await api.addVisitNote(visit.id, text);
      setVisit(updated as VisitDetail);
      setNoteText('');
      showToast('Note added', 'success');
    } catch (e: any) {
      showToast(e.message || 'Failed to add note', 'error');
    } finally {
      setSavingNote(false);
    }
  };

  const doDeleteNote = async (noteId: string) => {
    if (!visit) return;
    try {
      const updated = await api.deleteVisitNote(visit.id, noteId);
      setVisit(updated as VisitDetail);
    } catch (e: any) {
      showToast(e.message || 'Failed to delete note', 'error');
    }
  };

  if (loading || !visit) {
    return (
      <SafeAreaView style={styles.center}>
        <ActivityIndicator color={theme.colors.brandPrimary} />
      </SafeAreaView>
    );
  }

  const isFuture = !!visit.is_future;
  const canCheckIn = !visit.check_in_at && visit.status !== 'visited' && !isFuture;
  const canCheckOut = !!visit.check_in_at && visit.status !== 'visited';
  const isMine = user?.role !== 'salesman' || visit.salesman_id === user.id;

  const statusColor =
    visit.status === 'visited' ? theme.colors.success : visit.status === 'in_progress' ? theme.colors.warning : theme.colors.info;
  const statusLabel = visit.status === 'visited' ? 'Visited' : visit.status === 'in_progress' ? 'In progress' : 'Pending';

  return (
    <View style={styles.root}>
      <SafeAreaView edges={['top']} style={styles.headerBar}>
        <View style={styles.headerRow}>
          <TouchableOpacity onPress={() => router.back()} style={styles.backBtn} testID="visit-back">
            <Feather name="arrow-left" size={20} color={theme.colors.onSurface} />
          </TouchableOpacity>
          <Text style={styles.headerTitle} numberOfLines={1}>Visit</Text>
          <View style={{ width: 40 }} />
        </View>
      </SafeAreaView>

      <ScrollView contentContainerStyle={[styles.content, { paddingBottom: insets.bottom + 120 }]}>
        <View style={styles.dealerCard}>
          <View style={styles.iconBubble}>
            <Feather name="shopping-bag" size={20} color={theme.colors.brandPrimary} />
          </View>
          <View style={{ flex: 1 }}>
            <Text style={styles.dealerName} testID="visit-dealer-name">{visit.dealer_name}</Text>
            <Text style={styles.dealerSub}>Visit on {new Date(visit.date + 'T00:00:00').toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'short' })}</Text>
          </View>
          <View style={[styles.statusPill, { backgroundColor: `${statusColor}18` }]} testID="visit-status">
            <View style={[styles.dot, { backgroundColor: statusColor }]} />
            <Text style={[styles.statusText, { color: statusColor }]}>{statusLabel}</Text>
          </View>
        </View>

        {isFuture && isMine ? (
          <View
            style={[
              styles.warnBanner,
              { backgroundColor: theme.colors.accentSoft, borderColor: theme.colors.accent },
            ]}
            testID="visit-locked-future-banner"
          >
            <Feather name="lock" size={16} color={theme.colors.accent} />
            <View style={{ flex: 1 }}>
              <Text style={[styles.warnTitle, { color: theme.colors.accent }]}>
                Locked until {new Date(visit.date + 'T00:00:00').toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'short' })}
              </Text>
              <Text style={styles.warnBody}>
                This visit is scheduled for a future date. You can review the plan now, but check-in, photos, notes, and orders will unlock on the day.
              </Text>
            </View>
          </View>
        ) : null}

        {!visit.check_in_at && isMine && !isFuture ? (
          <View style={styles.warnBanner} testID="visit-need-checkin-banner">
            <Feather name="map-pin" size={16} color={theme.colors.warning} />
            <View style={{ flex: 1 }}>
              <Text style={styles.warnTitle}>Check in first</Text>
              <Text style={styles.warnBody}>
                You must check in within 100 m of the retailer before taking photos, adding notes, or booking an order.
              </Text>
            </View>
          </View>
        ) : null}

        {visit.pending_approval ? (
          <View style={styles.warnBanner} testID="visit-pending-approval-banner">
            <Feather name="clock" size={16} color={theme.colors.warning} />
            <View style={{ flex: 1 }}>
              <Text style={styles.warnTitle}>Awaiting manager approval</Text>
              <Text style={styles.warnBody}>
                This retailer had no saved location. Your manager has been notified to review this check-in.
              </Text>
            </View>
          </View>
        ) : null}

        {visit.off_site && !visit.pending_approval ? (
          <View style={[styles.warnBanner, { backgroundColor: theme.colors.successSoft, borderColor: theme.colors.success }]}>
            <Feather name="check-circle" size={16} color={theme.colors.success} />
            <View style={{ flex: 1 }}>
              <Text style={[styles.warnTitle, { color: theme.colors.success }]}>Approved</Text>
              <Text style={styles.warnBody}>This off-site check-in was reviewed and approved by your manager.</Text>
            </View>
          </View>
        ) : null}

        <View style={styles.section}>
          <Text style={styles.sectionTitle}>Timeline</Text>
          <View style={styles.timelineRow}>
            <View style={styles.timelineIcon}>
              <Feather name="log-in" size={16} color={visit.check_in_at ? theme.colors.success : theme.colors.muted} />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={styles.timelineTitle}>Checked in</Text>
              <Text style={styles.timelineSub} testID="visit-checkin-time">
                {visit.check_in_at ? `${formatTime(visit.check_in_at)} · ${formatCoord(visit.check_in_lat, visit.check_in_lng)}` : 'Not yet'}
              </Text>
            </View>
          </View>
          <View style={styles.timelineRow}>
            <View style={styles.timelineIcon}>
              <Feather name="log-out" size={16} color={visit.check_out_at ? theme.colors.success : theme.colors.muted} />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={styles.timelineTitle}>Checked out</Text>
              <Text style={styles.timelineSub} testID="visit-checkout-time">
                {visit.check_out_at ? `${formatTime(visit.check_out_at)} · ${formatCoord(visit.check_out_lat, visit.check_out_lng)}` : 'Not yet'}
              </Text>
            </View>
          </View>
        </View>

        <View style={styles.section}>
          <View style={styles.sectionHeadRow}>
            <Text style={styles.sectionTitle}>Orders</Text>
            <Text style={styles.sectionCount} testID="visit-orders-count">
              {orders.length} {orders.length === 1 ? 'order' : 'orders'}
            </Text>
          </View>
          {orders.length === 0 ? (
            <View style={styles.orderEmpty}>
              <Feather name="shopping-cart" size={22} color={theme.colors.muted} />
              <Text style={styles.photoEmptyText}>No orders booked yet for this visit.</Text>
            </View>
          ) : (
            <View style={{ gap: theme.spacing.sm }}>
              {orders.map((o) => {
                const paid = o.payment_status === 'paid';
                return (
                  <View key={o.id} style={styles.orderCard} testID={`visit-order-${o.id}`}>
                    <View style={{ flex: 1 }}>
                      <Text style={styles.orderTitle}>
                        ₹{o.total.toFixed(2)} · {o.items.length} item{o.items.length === 1 ? '' : 's'}
                      </Text>
                      <Text style={styles.orderSub} numberOfLines={2}>
                        {o.items.map((it) => `${it.product_name} × ${it.quantity}`).join(' · ')}
                      </Text>
                      <View style={styles.orderMetaRow}>
                        <View
                          style={[
                            styles.payPill,
                            { backgroundColor: paid ? `${theme.colors.success}18` : `${theme.colors.warning}18` },
                          ]}
                          testID={`visit-order-pay-${o.id}`}
                        >
                          <View
                            style={[
                              styles.dot,
                              { backgroundColor: paid ? theme.colors.success : theme.colors.warning },
                            ]}
                          />
                          <Text
                            style={[
                              styles.payPillText,
                              { color: paid ? theme.colors.success : theme.colors.warning },
                            ]}
                          >
                            {paid ? 'Paid' : 'Unpaid'}
                          </Text>
                        </View>
                        <Text style={styles.orderWhen}>{formatTime(o.created_at)}</Text>
                      </View>
                    </View>
                    {isMine && !paid ? (
                      <TouchableOpacity
                        onPress={() => router.push(`/pay/${o.id}`)}
                        style={styles.payBtn}
                        testID={`visit-order-collect-${o.id}`}
                      >
                        <Feather name="credit-card" size={14} color={theme.colors.onBrandPrimary} />
                        <Text style={styles.payBtnText}>Collect</Text>
                      </TouchableOpacity>
                    ) : paid ? (
                      <TouchableOpacity
                        onPress={() => router.push(`/pay/${o.id}`)}
                        style={styles.receiptBtn}
                        testID={`visit-order-receipt-${o.id}`}
                      >
                        <Feather name="file-text" size={14} color={theme.colors.brandPrimary} />
                        <Text style={styles.receiptBtnText}>Receipt</Text>
                      </TouchableOpacity>
                    ) : null}
                  </View>
                );
              })}
            </View>
          )}
          {isMine && visit.status !== 'visited' ? (
            visit.check_in_at ? (
              <TouchableOpacity
                onPress={() => router.push(`/order/${visit.id}`)}
                style={styles.photoBtn}
                activeOpacity={0.9}
                testID="visit-book-order-button"
              >
                <Feather name="shopping-cart" size={16} color={theme.colors.brandPrimary} />
                <Text style={styles.photoBtnText}>Book an order</Text>
              </TouchableOpacity>
            ) : (
              <View style={[styles.photoBtn, styles.photoBtnDisabled]} testID="visit-book-order-locked">
                <Feather name="lock" size={16} color={theme.colors.muted} />
                <Text style={[styles.photoBtnText, { color: theme.colors.muted }]}>
                  {isFuture ? 'Locked until visit date' : 'Check in to book an order'}
                </Text>
              </View>
            )
          ) : null}
        </View>

        <View style={styles.section}>
          <View style={styles.sectionHeadRow}>
            <Text style={styles.sectionTitle}>Photos</Text>
            <Text style={styles.sectionCount}>{visit.photo_count}</Text>
          </View>
          {visit.photos && visit.photos.length > 0 ? (
            <View style={styles.photoGrid}>
              {visit.photos.map((p) => (
                <View key={p.id} style={styles.photoTile}>
                  <Image source={{ uri: p.data }} style={styles.photoImg} resizeMode="cover" />
                  <View style={styles.photoOverlay}>
                    <Text style={styles.photoTime} numberOfLines={1}>{formatTime(p.taken_at)}</Text>
                    {user?.role !== 'salesman' ? (
                      <TouchableOpacity
                        onPress={async () => {
                          try {
                            const url = `${(process.env.EXPO_PUBLIC_BACKEND_URL as string) || ''}/api/visits/${visit.id}/photos/${p.id}/raw`;
                            const t = await getToken();
                            if (Platform.OS === 'web') {
                              const res = await fetch(url, { headers: t ? { Authorization: `Bearer ${t}` } : {} });
                              if (!res.ok) throw new Error('Download failed');
                              const blob = await res.blob();
                              const href = URL.createObjectURL(blob);
                              const a = document.createElement('a');
                              a.href = href;
                              a.download = `visit-${visit.id.slice(0, 8)}-${p.id.slice(0, 8)}.jpg`;
                              document.body.appendChild(a); a.click(); a.remove();
                              setTimeout(() => URL.revokeObjectURL(href), 1000);
                            } else {
                              const openUrl = t ? `${url}?token=${encodeURIComponent(t)}` : url;
                              const ok = await Linking.canOpenURL(openUrl);
                              if (ok) await Linking.openURL(openUrl);
                              else showToast('Could not open photo', 'error');
                            }
                          } catch (e: any) {
                            showToast(e?.message || 'Download failed', 'error');
                          }
                        }}
                        style={styles.photoDownload}
                        testID={`photo-download-${p.id}`}
                      >
                        <Feather name="download" size={12} color="#FFF" />
                      </TouchableOpacity>
                    ) : null}
                    {isMine && visit.status !== 'visited' && user?.role === 'salesman' ? (
                      <TouchableOpacity
                        onPress={() => setConfirmPhotoDelete(p)}
                        style={styles.photoDelete}
                        testID={`photo-delete-${p.id}`}
                      >
                        <Feather name="x" size={12} color="#FFF" />
                      </TouchableOpacity>
                    ) : null}
                  </View>
                </View>
              ))}
            </View>
          ) : (
            <View style={styles.photoEmpty}>
              <Feather name="camera" size={22} color={theme.colors.muted} />
              <Text style={styles.photoEmptyText}>Capture retailer visit photos here</Text>
            </View>
          )}

          {isMine && visit.status !== 'visited' && (visit.photo_count || 0) < MAX_PHOTOS ? (
            visit.check_in_at ? (
              <TouchableOpacity
                onPress={doAddPhoto}
                style={styles.photoBtn}
                disabled={busy === 'photo'}
                activeOpacity={0.9}
                testID="visit-photo-button"
              >
                {busy === 'photo' ? (
                  <ActivityIndicator color={theme.colors.brandPrimary} />
                ) : (
                  <>
                    <Feather name="camera" size={16} color={theme.colors.brandPrimary} />
                    <Text style={styles.photoBtnText}>Take a photo</Text>
                  </>
                )}
              </TouchableOpacity>
            ) : (
              <View style={[styles.photoBtn, styles.photoBtnDisabled]} testID="visit-photo-locked">
                <Feather name="lock" size={16} color={theme.colors.muted} />
                <Text style={[styles.photoBtnText, { color: theme.colors.muted }]}>
                  {isFuture ? 'Locked until visit date' : 'Check in to take a photo'}
                </Text>
              </View>
            )
          ) : null}
        </View>

        {/* Notes */}
        <View style={styles.section}>
          <View style={styles.sectionHeadRow}>
            <Text style={styles.sectionTitle}>Notes</Text>
            <Text style={styles.sectionCount}>{(visit.notes || []).length}</Text>
          </View>

          {(visit.notes || []).length === 0 ? (
            <View style={styles.photoEmpty}>
              <Feather name="edit-3" size={22} color={theme.colors.muted} />
              <Text style={styles.photoEmptyText}>Add a quick note for follow-ups later.</Text>
            </View>
          ) : (
            <View style={{ gap: theme.spacing.sm }}>
              {(visit.notes || []).map((n) => (
                <View key={n.id} style={styles.noteCard} testID={`visit-note-${n.id}`}>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.noteText}>{n.text}</Text>
                    <Text style={styles.noteMeta}>
                      {n.author_name || 'You'} · {formatTime(n.created_at)}
                    </Text>
                  </View>
                  {isMine && n.author_id === user?.id ? (
                    <TouchableOpacity
                      onPress={() => doDeleteNote(n.id)}
                      style={styles.noteDeleteBtn}
                      testID={`visit-note-delete-${n.id}`}
                    >
                      <Feather name="trash-2" size={14} color={theme.colors.error} />
                    </TouchableOpacity>
                  ) : null}
                </View>
              ))}
            </View>
          )}

          {isMine && visit.status !== 'visited' ? (
            visit.check_in_at ? (
              <View style={styles.noteInputWrap}>
                <TextInput
                  style={styles.noteInput}
                  value={noteText}
                  onChangeText={setNoteText}
                  placeholder="Add a follow-up note…"
                  placeholderTextColor={theme.colors.muted}
                  multiline
                  maxLength={500}
                  testID="visit-note-input"
                />
                <TouchableOpacity
                  onPress={doAddNote}
                  disabled={!noteText.trim() || savingNote}
                  style={[
                    styles.noteSendBtn,
                    (!noteText.trim() || savingNote) && { opacity: 0.5 },
                  ]}
                  testID="visit-note-save-button"
                >
                  {savingNote ? (
                    <ActivityIndicator size="small" color={theme.colors.onBrandPrimary} />
                  ) : (
                    <Feather name="send" size={14} color={theme.colors.onBrandPrimary} />
                  )}
                </TouchableOpacity>
              </View>
            ) : (
              <View style={[styles.photoBtn, styles.photoBtnDisabled]} testID="visit-note-locked">
                <Feather name="lock" size={16} color={theme.colors.muted} />
                <Text style={[styles.photoBtnText, { color: theme.colors.muted }]}>
                  {isFuture ? 'Locked until visit date' : 'Check in to add a note'}
                </Text>
              </View>
            )
          ) : null}
        </View>
      </ScrollView>

      {isMine && (canCheckIn || canCheckOut) ? (
        <View style={[styles.footer, { paddingBottom: Math.max(insets.bottom, 16) }]}>
          {canCheckIn ? (
            <PrimaryButton
              label="Check in with GPS"
              onPress={doCheckIn}
              loading={busy === 'in'}
              testID="visit-checkin-button"
            />
          ) : null}
          {canCheckOut ? (
            <PrimaryButton
              label="Check out with GPS"
              onPress={doCheckOut}
              loading={busy === 'out'}
              testID="visit-checkout-button"
            />
          ) : null}
        </View>
      ) : null}

      <ConfirmDialog
        visible={!!confirmPhotoDelete}
        title="Delete photo?"
        message="This photo will be permanently removed from the visit record."
        confirmLabel="Delete"
        destructive
        onCancel={() => setConfirmPhotoDelete(null)}
        onConfirm={() => confirmPhotoDelete && doDeletePhoto(confirmPhotoDelete)}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: theme.colors.surface },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: theme.colors.surface },
  headerBar: {
    backgroundColor: theme.colors.surface,
    borderBottomWidth: 1,
    borderBottomColor: theme.colors.divider,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: theme.spacing.lg,
    paddingVertical: theme.spacing.md,
    gap: theme.spacing.md,
  },
  backBtn: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: theme.colors.surfaceSecondary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerTitle: {
    flex: 1,
    fontSize: theme.font.lg,
    fontWeight: '700',
    color: theme.colors.onSurface,
    textAlign: 'center',
  },
  content: {
    padding: theme.spacing.lg,
    gap: theme.spacing.lg,
  },
  dealerCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: theme.spacing.md,
    padding: theme.spacing.lg,
    backgroundColor: theme.colors.brandTertiary,
    borderRadius: theme.radius.lg,
  },
  iconBubble: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: '#FFFFFF',
    alignItems: 'center',
    justifyContent: 'center',
  },
  dealerName: {
    fontSize: theme.font.xl,
    fontWeight: '700',
    color: theme.colors.onSurface,
  },
  dealerSub: {
    fontSize: theme.font.sm,
    color: theme.colors.onSurfaceSecondary,
    marginTop: 2,
  },
  statusPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: theme.radius.pill,
  },
  dot: { width: 6, height: 6, borderRadius: 3 },
  statusText: { fontSize: theme.font.sm, fontWeight: '700' },
  section: {
    padding: theme.spacing.lg,
    borderRadius: theme.radius.md,
    backgroundColor: theme.colors.surface,
    borderWidth: 1,
    borderColor: theme.colors.border,
    gap: theme.spacing.md,
  },
  sectionHeadRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  sectionTitle: {
    fontSize: theme.font.lg,
    fontWeight: '700',
    color: theme.colors.onSurface,
  },
  sectionCount: {
    fontSize: theme.font.sm,
    color: theme.colors.muted,
    fontWeight: '600',
  },
  timelineRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: theme.spacing.md,
    paddingVertical: 6,
  },
  timelineIcon: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: theme.colors.surfaceSecondary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  timelineTitle: {
    fontSize: theme.font.base,
    fontWeight: '600',
    color: theme.colors.onSurface,
  },
  timelineSub: {
    fontSize: theme.font.sm,
    color: theme.colors.muted,
    marginTop: 2,
  },
  photoGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: theme.spacing.md,
  },
  photoTile: {
    width: 96,
    height: 96,
    borderRadius: theme.radius.md,
    overflow: 'hidden',
    backgroundColor: theme.colors.surfaceSecondary,
  },
  photoImg: { width: '100%', height: '100%' },
  photoOverlay: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    top: 0,
    justifyContent: 'flex-end',
    padding: 4,
  },
  photoTime: {
    color: '#FFF',
    fontSize: 10,
    fontWeight: '700',
    backgroundColor: 'rgba(0,0,0,0.5)',
    alignSelf: 'flex-start',
    paddingHorizontal: 4,
    paddingVertical: 2,
    borderRadius: 4,
  },
  photoDelete: {
    position: 'absolute',
    top: 4,
    right: 4,
    width: 20,
    height: 20,
    borderRadius: 10,
    backgroundColor: 'rgba(0,0,0,0.55)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  photoDownload: {
    position: 'absolute',
    top: 4,
    right: 4,
    width: 20,
    height: 20,
    borderRadius: 10,
    backgroundColor: 'rgba(0,0,0,0.55)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  photoEmpty: {
    alignItems: 'center',
    gap: 6,
    padding: theme.spacing.lg,
    backgroundColor: theme.colors.surfaceSecondary,
    borderRadius: theme.radius.md,
    borderStyle: 'dashed',
    borderWidth: 1,
    borderColor: theme.colors.borderStrong,
  },
  orderEmpty: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    padding: theme.spacing.md,
    backgroundColor: theme.colors.surfaceSecondary,
    borderRadius: theme.radius.md,
  },
  orderCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: theme.spacing.md,
    padding: theme.spacing.md,
    backgroundColor: theme.colors.surfaceSecondary,
    borderRadius: theme.radius.md,
    borderWidth: 1,
    borderColor: theme.colors.border,
  },
  orderTitle: {
    fontSize: theme.font.base,
    fontWeight: '700',
    color: theme.colors.onSurface,
  },
  orderSub: {
    fontSize: theme.font.sm,
    color: theme.colors.onSurfaceSecondary,
    marginTop: 4,
    lineHeight: 18,
  },
  orderMetaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: theme.spacing.sm,
    marginTop: 6,
    flexWrap: 'wrap',
  },
  payPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: theme.radius.pill,
  },
  payPillText: {
    fontSize: 11,
    fontWeight: '700',
  },
  orderWhen: {
    fontSize: 11,
    color: theme.colors.muted,
  },
  payBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 10,
    paddingVertical: 8,
    borderRadius: theme.radius.pill,
    backgroundColor: theme.colors.brandPrimary,
  },
  payBtnText: {
    fontSize: 12,
    fontWeight: '700',
    color: theme.colors.onBrandPrimary,
  },
  receiptBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 10,
    paddingVertical: 8,
    borderRadius: theme.radius.pill,
    backgroundColor: theme.colors.brandTertiary,
  },
  receiptBtnText: {
    fontSize: 12,
    fontWeight: '700',
    color: theme.colors.brandPrimary,
  },
  photoEmptyText: {
    fontSize: theme.font.sm,
    color: theme.colors.muted,
    textAlign: 'center',
  },
  photoBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 12,
    backgroundColor: theme.colors.brandTertiary,
    borderRadius: theme.radius.md,
  },
  photoBtnText: {
    fontSize: theme.font.base,
    fontWeight: '700',
    color: theme.colors.brandPrimary,
  },
  photoBtnDisabled: {
    backgroundColor: theme.colors.surfaceSecondary,
    borderWidth: 1,
    borderColor: theme.colors.border,
    borderStyle: 'dashed',
  },
  warnBanner: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: theme.spacing.md,
    padding: theme.spacing.md,
    backgroundColor: theme.colors.warningSoft,
    borderRadius: theme.radius.md,
    borderWidth: 1,
    borderColor: theme.colors.warning,
  },
  warnTitle: {
    fontSize: theme.font.base,
    fontWeight: '700',
    color: theme.colors.warning,
  },
  warnBody: {
    fontSize: theme.font.sm,
    color: theme.colors.onSurfaceSecondary,
    marginTop: 2,
    lineHeight: 18,
  },
  noteCard: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: theme.spacing.md,
    padding: theme.spacing.md,
    backgroundColor: theme.colors.surfaceSecondary,
    borderRadius: theme.radius.md,
    borderWidth: 1,
    borderColor: theme.colors.border,
  },
  noteText: {
    fontSize: theme.font.base,
    color: theme.colors.onSurface,
    lineHeight: 20,
  },
  noteMeta: {
    fontSize: 11,
    color: theme.colors.muted,
    marginTop: 4,
  },
  noteDeleteBtn: {
    width: 28,
    height: 28,
    borderRadius: 14,
    backgroundColor: theme.colors.errorSoft,
    alignItems: 'center',
    justifyContent: 'center',
  },
  noteInputWrap: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    gap: theme.spacing.sm,
    marginTop: theme.spacing.sm,
  },
  noteInput: {
    flex: 1,
    backgroundColor: theme.colors.surfaceSecondary,
    borderRadius: theme.radius.md,
    borderWidth: 1,
    borderColor: theme.colors.border,
    paddingHorizontal: theme.spacing.md,
    paddingVertical: 10,
    fontSize: theme.font.base,
    color: theme.colors.onSurface,
    maxHeight: 100,
    minHeight: 44,
  },
  noteSendBtn: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: theme.colors.brandPrimary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  footer: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: theme.colors.surface,
    borderTopWidth: 1,
    borderTopColor: theme.colors.divider,
    padding: theme.spacing.lg,
    gap: theme.spacing.md,
  },
});

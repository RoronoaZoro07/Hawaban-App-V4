import React, { useCallback, useState } from 'react';
import { View, Text, StyleSheet, ScrollView, TextInput, TouchableOpacity, ActivityIndicator, Platform, Image } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Feather } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import * as Location from 'expo-location';
import { api } from '@/src/api';
import { theme } from '@/src/theme';
import { showToast } from '@/src/components/Toast';
import { getCurrentCoords } from '@/src/utils/location';
import { capturePhoto } from '@/src/utils/camera';
import { useAuth } from '@/src/auth';
import RegionSelect from '@/src/components/RegionSelect';

export default function NewRetailerScreen() {
  const router = useRouter();
  const { user } = useAuth();
  const [name, setName] = useState('');
  const [address, setAddress] = useState('');
  const [phone, setPhone] = useState('');
  const [gstNo, setGstNo] = useState('');
  const [regionId, setRegionId] = useState<string | null>(null);
  const [regionName, setRegionName] = useState<string>('');
  const [lat, setLat] = useState<string>('');
  const [lng, setLng] = useState<string>('');
  const [photo, setPhoto] = useState<string | null>(null);
  const [locating, setLocating] = useState(false);
  const [saving, setSaving] = useState(false);
  const [capturing, setCapturing] = useState(false);

  // Managers can add regions inline; salesmen just pick from existing.
  const canAddRegions = user?.role === 'super_admin' || user?.role === 'sales_manager';
  const userCityId = (user as any)?.city_id || null;
  const userCity = user?.city || null;

  const useMyLocation = useCallback(async () => {
    if (locating) return;
    setLocating(true);
    try {
      if (Platform.OS !== 'web') {
        const { status } = await Location.requestForegroundPermissionsAsync();
        if (status !== 'granted') {
          showToast('Location permission denied', 'error');
          return;
        }
      }
      const c = await getCurrentCoords();
      setLat(String(c.latitude.toFixed(6)));
      setLng(String(c.longitude.toFixed(6)));
      showToast('Location captured', 'success');
    } catch (e: any) {
      showToast(e?.message || 'Could not get location', 'error');
    } finally {
      setLocating(false);
    }
  }, [locating]);

  const takePhoto = useCallback(async () => {
    if (capturing) return;
    setCapturing(true);
    try {
      const p = await capturePhoto();
      if (p) setPhoto(p.base64);
    } catch (e: any) {
      showToast(e?.message || 'Could not take photo', 'error');
    } finally {
      setCapturing(false);
    }
  }, [capturing]);

  const save = useCallback(async () => {
    if (saving) return;
    if (!name.trim()) return showToast('Retailer name is required', 'error');
    const parsedLat = lat.trim() ? parseFloat(lat) : null;
    const parsedLng = lng.trim() ? parseFloat(lng) : null;
    if (lat.trim() && (parsedLat === null || Number.isNaN(parsedLat))) return showToast('Latitude must be a number', 'error');
    if (lng.trim() && (parsedLng === null || Number.isNaN(parsedLng))) return showToast('Longitude must be a number', 'error');
    setSaving(true);
    try {
      await api.createDealer({
        name: name.trim(),
        address: address.trim(),
        phone: phone.trim(),
        gst_no: gstNo.trim(),
        region: regionName.trim(),
        region_id: regionId,
        latitude: parsedLat,
        longitude: parsedLng,
        photo_base64: photo,
      });
      showToast('Retailer added', 'success');
      router.back();
    } catch (e: any) {
      showToast(e?.message || 'Could not add retailer', 'error');
    } finally {
      setSaving(false);
    }
  }, [saving, name, address, phone, gstNo, regionId, regionName, lat, lng, photo, router]);

  return (
    <SafeAreaView edges={['top']} style={styles.root}>
      <View style={styles.header}>
        <TouchableOpacity onPress={() => router.back()} style={styles.backBtn} testID="new-retailer-back">
          <Feather name="arrow-left" size={22} color={theme.colors.onSurface} />
        </TouchableOpacity>
        <View style={{ flex: 1 }}>
          <Text style={styles.title}>Add retailer</Text>
          <Text style={styles.subtitle}>Register a new retailer to your route</Text>
        </View>
      </View>

      <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
        {/* Photo (circular DP) */}
        <View style={styles.photoSection}>
          <TouchableOpacity
            style={styles.photoCircle}
            activeOpacity={0.85}
            onPress={takePhoto}
            disabled={capturing}
            testID="retailer-photo-btn"
          >
            {photo ? (
              <Image source={{ uri: photo }} style={styles.photoImg} />
            ) : (
              <View style={styles.photoPlaceholder}>
                {capturing ? (
                  <ActivityIndicator color={theme.colors.brandPrimary} />
                ) : (
                  <Feather name="camera" size={26} color={theme.colors.brandPrimary} />
                )}
              </View>
            )}
            <View style={styles.photoBadge}>
              <Feather name={photo ? 'refresh-cw' : 'plus'} size={12} color="#fff" />
            </View>
          </TouchableOpacity>
          <Text style={styles.photoHint}>{photo ? 'Tap to retake' : 'Add shop photo'}</Text>
        </View>

        <Text style={styles.label}>Retailer name *</Text>
        <TextInput
          style={styles.input}
          value={name}
          onChangeText={setName}
          placeholder="e.g. Ramesh General Store"
          placeholderTextColor={theme.colors.muted}
          testID="retailer-name-input"
        />

        <Text style={styles.label}>GST No.</Text>
        <TextInput
          style={styles.input}
          value={gstNo}
          onChangeText={(t) => setGstNo(t.toUpperCase())}
          placeholder="e.g. 27ABCDE1234F1Z5"
          placeholderTextColor={theme.colors.muted}
          autoCapitalize="characters"
          maxLength={15}
          testID="retailer-gst-input"
        />

        <RegionSelect
          cityId={userCityId}
          cityLabel={userCity}
          value={regionId}
          onChange={(r) => {
            setRegionId(r ? r.id : null);
            setRegionName(r ? r.name : '');
          }}
          allowAdd={canAddRegions}
          label="Region"
          placeholder="Pick a region"
          testID="retailer-region-select"
        />

        <Text style={styles.label}>Address</Text>
        <TextInput
          style={[styles.input, { height: 80, textAlignVertical: 'top' }]}
          value={address}
          onChangeText={setAddress}
          placeholder="Full address, area, city"
          placeholderTextColor={theme.colors.muted}
          multiline
          testID="retailer-address-input"
        />

        <Text style={styles.label}>Phone</Text>
        <TextInput
          style={styles.input}
          value={phone}
          onChangeText={setPhone}
          placeholder="e.g. 98765 43210"
          placeholderTextColor={theme.colors.muted}
          keyboardType="phone-pad"
          testID="retailer-phone-input"
        />

        <Text style={styles.label}>GPS coordinates</Text>
        <View style={styles.row}>
          <TextInput
            style={[styles.input, { flex: 1 }]}
            value={lat}
            onChangeText={setLat}
            placeholder="Latitude"
            placeholderTextColor={theme.colors.muted}
            keyboardType="numeric"
            testID="retailer-lat-input"
          />
          <TextInput
            style={[styles.input, { flex: 1 }]}
            value={lng}
            onChangeText={setLng}
            placeholder="Longitude"
            placeholderTextColor={theme.colors.muted}
            keyboardType="numeric"
            testID="retailer-lng-input"
          />
        </View>
        <TouchableOpacity
          style={styles.locBtn}
          onPress={useMyLocation}
          activeOpacity={0.85}
          disabled={locating}
          testID="retailer-use-my-location"
        >
          {locating ? (
            <ActivityIndicator color={theme.colors.brandPrimary} />
          ) : (
            <>
              <Feather name="crosshair" size={16} color={theme.colors.brandPrimary} />
              <Text style={styles.locBtnLabel}>Use my current location</Text>
            </>
          )}
        </TouchableOpacity>

        <View style={styles.addedByCard} testID="retailer-added-by">
          <Feather name="user" size={16} color={theme.colors.muted} />
          <View style={{ flex: 1 }}>
            <Text style={styles.addedByLabel}>Added by</Text>
            <Text style={styles.addedByName}>{user?.name || 'You'}</Text>
          </View>
        </View>

        <TouchableOpacity
          style={[styles.saveBtn, saving && { opacity: 0.6 }]}
          onPress={save}
          activeOpacity={0.9}
          disabled={saving}
          testID="retailer-save-button"
        >
          {saving ? (
            <ActivityIndicator color="#fff" />
          ) : (
            <>
              <Feather name="check" size={18} color="#fff" />
              <Text style={styles.saveBtnLabel}>Save retailer</Text>
            </>
          )}
        </TouchableOpacity>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: theme.colors.surfaceSecondary },
  header: {
    flexDirection: 'row', alignItems: 'center', paddingHorizontal: 12, paddingVertical: 10,
    backgroundColor: theme.colors.surface, borderBottomWidth: 1, borderBottomColor: theme.colors.divider,
  },
  backBtn: { padding: 8, marginRight: 4 },
  title: { fontSize: 16, fontWeight: '800', color: theme.colors.onSurface },
  subtitle: { fontSize: 12, color: theme.colors.muted, marginTop: 2 },
  content: { padding: 16, gap: 8, paddingBottom: 40 },
  photoSection: { alignItems: 'center', paddingVertical: 8 },
  photoCircle: {
    width: 108, height: 108, borderRadius: 54,
    backgroundColor: theme.colors.brandTertiary,
    borderWidth: 3, borderColor: theme.colors.surface,
    alignItems: 'center', justifyContent: 'center',
    ...theme.shadow.sm,
  },
  photoPlaceholder: {
    width: '100%', height: '100%', borderRadius: 54,
    alignItems: 'center', justifyContent: 'center',
  },
  photoImg: { width: '100%', height: '100%', borderRadius: 54 },
  photoBadge: {
    position: 'absolute', right: 2, bottom: 2,
    width: 30, height: 30, borderRadius: 15,
    backgroundColor: theme.colors.brandPrimary,
    borderWidth: 3, borderColor: theme.colors.surfaceSecondary,
    alignItems: 'center', justifyContent: 'center',
  },
  photoHint: { color: theme.colors.muted, fontSize: 12, marginTop: 8, fontWeight: '600' },
  label: {
    fontSize: 11, color: theme.colors.muted, fontWeight: '700', textTransform: 'uppercase',
    letterSpacing: 0.5, marginTop: 8,
  },
  input: {
    backgroundColor: theme.colors.surface, borderRadius: 12,
    borderWidth: 1, borderColor: theme.colors.divider,
    paddingHorizontal: 14, paddingVertical: 12,
    fontSize: 14, color: theme.colors.onSurface,
  },
  row: { flexDirection: 'row', gap: 8 },
  locBtn: {
    marginTop: 8, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8,
    paddingVertical: 12, paddingHorizontal: 14,
    borderRadius: 999, backgroundColor: theme.colors.brandTertiary,
  },
  locBtnLabel: { color: theme.colors.brandPrimary, fontSize: 13, fontWeight: '700' },
  addedByCard: {
    marginTop: 16, flexDirection: 'row', alignItems: 'center', gap: 10,
    paddingVertical: 12, paddingHorizontal: 14,
    borderRadius: 12, backgroundColor: theme.colors.surface,
    borderWidth: 1, borderColor: theme.colors.divider,
  },
  addedByLabel: { fontSize: 11, color: theme.colors.muted, fontWeight: '600', textTransform: 'uppercase', letterSpacing: 0.5 },
  addedByName: { fontSize: 14, color: theme.colors.onSurface, fontWeight: '700' },
  saveBtn: {
    marginTop: 20, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8,
    paddingVertical: 14, paddingHorizontal: 16,
    borderRadius: 12, backgroundColor: theme.colors.brandPrimary,
  },
  saveBtnLabel: { color: '#fff', fontSize: 15, fontWeight: '800' },
});

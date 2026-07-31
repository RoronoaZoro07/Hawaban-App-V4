/**
 * Salesman location tracking.
 *
 * How this works across environments:
 * - Web / Expo Go: uses foreground `watchPositionAsync` (or navigator.geolocation on web).
 *   Location is captured while the app is open; posted to the backend in small batches.
 * - Dev/production build: additionally registers a background task via expo-task-manager
 *   so pings keep flowing when the app is backgrounded or the screen is off.
 *
 * The manager/admin UI reads the same `/api/tracking/*` endpoints and shows the trail.
 */

import { Platform } from 'react-native';
import * as Location from 'expo-location';
import * as TaskManager from 'expo-task-manager';
import Constants from 'expo-constants';

import { api } from './api';

export const LOCATION_TASK = 'salesbeat-location-tracking';
const PING_INTERVAL_MS = 30_000; // 30s
const MIN_DISTANCE_M = 20;

let foregroundWatcher: Location.LocationSubscription | null = null;
let webWatcherId: number | null = null;
let pingTimer: any = null;
let buffer: { latitude: number; longitude: number; accuracy: number | null; ts: string }[] = [];
let lastPing: { lat: number; lng: number } | null = null;

const isExpoGo = Constants.appOwnership === 'expo';

// -------- Background task (only fires in dev/prod builds, not Expo Go) --------
if (Platform.OS !== 'web' && !TaskManager.isTaskDefined(LOCATION_TASK)) {
  TaskManager.defineTask(LOCATION_TASK, async ({ data, error }: any) => {
    if (error) {
      // Silently drop — the task runs headless
      return;
    }
    const locs: Location.LocationObject[] = data?.locations || [];
    if (!locs.length) return;
    try {
      const pings = locs.map((l) => ({
        latitude: l.coords.latitude,
        longitude: l.coords.longitude,
        accuracy: l.coords.accuracy ?? null,
        ts: new Date(l.timestamp).toISOString(),
      }));
      await api.trackingPing(pings);
    } catch {
      // Ignore — will retry on the next batch
    }
  });
}

function pushToBuffer(latitude: number, longitude: number, accuracy: number | null) {
  buffer.push({ latitude, longitude, accuracy, ts: new Date().toISOString() });
  lastPing = { lat: latitude, lng: longitude };
}

async function flushBuffer() {
  if (buffer.length === 0) return;
  const batch = buffer;
  buffer = [];
  try {
    await api.trackingPing(batch);
  } catch {
    // Re-queue on failure so we don't lose points
    buffer = batch.concat(buffer);
  }
}

async function startForegroundNative() {
  if (foregroundWatcher) return;
  foregroundWatcher = await Location.watchPositionAsync(
    {
      accuracy: Location.Accuracy.Balanced,
      distanceInterval: MIN_DISTANCE_M,
      timeInterval: PING_INTERVAL_MS,
    },
    (loc) => {
      pushToBuffer(loc.coords.latitude, loc.coords.longitude, loc.coords.accuracy ?? null);
    }
  );
}

function startForegroundWeb() {
  if (typeof navigator === 'undefined' || !navigator.geolocation) return;
  if (webWatcherId != null) return;
  webWatcherId = navigator.geolocation.watchPosition(
    (pos) => {
      pushToBuffer(pos.coords.latitude, pos.coords.longitude, pos.coords.accuracy ?? null);
    },
    () => {
      // Ignore transient errors
    },
    { enableHighAccuracy: true, maximumAge: 10_000, timeout: 30_000 }
  );
}

export async function startTracking(): Promise<void> {
  buffer = [];
  lastPing = null;
  if (pingTimer) {
    clearInterval(pingTimer);
    pingTimer = null;
  }

  if (Platform.OS === 'web') {
    startForegroundWeb();
  } else {
    await startForegroundNative();

    // Background task: only available outside Expo Go.
    if (!isExpoGo) {
      try {
        const { status } = await Location.requestBackgroundPermissionsAsync();
        if (status === 'granted') {
          const already = await Location.hasStartedLocationUpdatesAsync(LOCATION_TASK);
          if (!already) {
            await Location.startLocationUpdatesAsync(LOCATION_TASK, {
              accuracy: Location.Accuracy.Balanced,
              distanceInterval: MIN_DISTANCE_M,
              timeInterval: PING_INTERVAL_MS,
              showsBackgroundLocationIndicator: true,
              foregroundService: {
                notificationTitle: 'SalesBeat is tracking your route',
                notificationBody: 'Location updates will run until you clock out.',
                notificationColor: '#2F5233',
              },
              pausesUpdatesAutomatically: false,
            });
          }
        }
      } catch {
        // Non-fatal; foreground still works
      }
    }
  }

  pingTimer = setInterval(() => {
    flushBuffer();
  }, PING_INTERVAL_MS);
}

export async function stopTracking(): Promise<void> {
  if (foregroundWatcher) {
    try {
      foregroundWatcher.remove();
    } catch {}
    foregroundWatcher = null;
  }
  if (webWatcherId != null && typeof navigator !== 'undefined' && navigator.geolocation) {
    try {
      navigator.geolocation.clearWatch(webWatcherId);
    } catch {}
    webWatcherId = null;
  }
  if (pingTimer) {
    clearInterval(pingTimer);
    pingTimer = null;
  }
  await flushBuffer();

  if (Platform.OS !== 'web' && !isExpoGo) {
    try {
      const started = await Location.hasStartedLocationUpdatesAsync(LOCATION_TASK);
      if (started) await Location.stopLocationUpdatesAsync(LOCATION_TASK);
    } catch {}
  }
}

export function getLastPing() {
  return lastPing;
}

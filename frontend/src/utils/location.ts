import { Platform } from 'react-native';
import * as Location from 'expo-location';

export interface Coords {
  latitude: number;
  longitude: number;
}

/**
 * Request permission and return current coordinates.
 * Works cross-platform (native uses expo-location; web uses navigator.geolocation via expo-location's shim).
 * Throws a user-facing Error on failure or denial.
 */
export async function getCurrentCoords(): Promise<Coords> {
  // Web path — expo-location does wrap navigator.geolocation, but we go direct to
  // control the UX and get a clearer error message.
  if (Platform.OS === 'web') {
    return await new Promise<Coords>((resolve, reject) => {
      if (!('geolocation' in (globalThis.navigator || {}))) {
        reject(new Error('This browser does not support location. Please try another device.'));
        return;
      }
      navigator.geolocation.getCurrentPosition(
        (pos) =>
          resolve({
            latitude: pos.coords.latitude,
            longitude: pos.coords.longitude,
          }),
        (err) => {
          if (err.code === 1) reject(new Error('Location permission was denied. Please enable it in your browser settings.'));
          else if (err.code === 2) reject(new Error("Couldn't get a GPS fix. Try moving outdoors or wait a moment."));
          else if (err.code === 3) reject(new Error('Location request timed out. Please try again.'));
          else reject(new Error('Failed to read location.'));
        },
        { enableHighAccuracy: true, timeout: 15000, maximumAge: 5000 }
      );
    });
  }

  // Native path
  const { status, canAskAgain } = await Location.requestForegroundPermissionsAsync();
  if (status !== 'granted') {
    if (!canAskAgain) {
      throw new Error('Location permission is blocked. Please enable it in Settings and try again.');
    }
    throw new Error('Location permission is required to record your visit position.');
  }
  const pos = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced });
  return { latitude: pos.coords.latitude, longitude: pos.coords.longitude };
}

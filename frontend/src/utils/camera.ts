import { Platform } from 'react-native';
import * as ImagePicker from 'expo-image-picker';
import * as ImageManipulator from 'expo-image-manipulator';

export interface CapturedPhoto {
  base64: string; // data URL: `data:image/jpeg;base64,...`
  width: number;
  height: number;
}

async function fileToBase64(file: File): Promise<string> {
  return await new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result as string);
    reader.onerror = () => reject(new Error('Failed to read the photo file.'));
    reader.readAsDataURL(file);
  });
}

async function compressWebImage(dataUrl: string, maxDim = 1024, quality = 0.6): Promise<string> {
  return await new Promise((resolve) => {
    const img = new Image();
    img.onload = () => {
      let { width, height } = img;
      const scale = Math.min(1, maxDim / Math.max(width, height));
      width = Math.round(width * scale);
      height = Math.round(height * scale);
      const canvas = document.createElement('canvas');
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        resolve(dataUrl);
        return;
      }
      ctx.drawImage(img, 0, 0, width, height);
      resolve(canvas.toDataURL('image/jpeg', quality));
    };
    img.onerror = () => resolve(dataUrl);
    img.src = dataUrl;
  });
}

/**
 * Web-first camera capture using <input type="file" capture="environment"> — opens
 * the phone camera directly on Android Chrome and iOS Safari.
 */
async function captureWeb(): Promise<CapturedPhoto | null> {
  return await new Promise((resolve, reject) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = 'image/*';
    input.setAttribute('capture', 'environment');
    input.style.display = 'none';
    document.body.appendChild(input);

    let handled = false;
    input.onchange = async () => {
      handled = true;
      const file = input.files?.[0];
      document.body.removeChild(input);
      if (!file) {
        resolve(null);
        return;
      }
      try {
        const raw = await fileToBase64(file);
        const compressed = await compressWebImage(raw);
        const img = new Image();
        img.src = compressed;
        await new Promise((r) => {
          img.onload = () => r(null);
          img.onerror = () => r(null);
        });
        resolve({ base64: compressed, width: img.width || 0, height: img.height || 0 });
      } catch (e) {
        reject(e);
      }
    };
    // Fallback: cancel returns undefined
    setTimeout(() => {
      if (!handled) {
        // Chrome/Safari never fire 'cancel', so we rely on the user re-tapping.
      }
    }, 60000);
    input.click();
  });
}

/**
 * Cross-platform photo capture. On web uses camera-launch input; on native uses expo-image-picker's
 * launchCameraAsync. Returns null if the user cancels; throws with a user-friendly message on error.
 */
export async function capturePhoto(): Promise<CapturedPhoto | null> {
  if (Platform.OS === 'web') {
    return await captureWeb();
  }

  const perm = await ImagePicker.requestCameraPermissionsAsync();
  if (perm.status !== 'granted') {
    if (!perm.canAskAgain) {
      throw new Error('Camera permission is blocked. Please enable it in Settings.');
    }
    throw new Error('Camera permission is required to take a visit photo.');
  }

  const result = await ImagePicker.launchCameraAsync({
    mediaTypes: ImagePicker.MediaTypeOptions.Images,
    quality: 0.6,
    base64: false,
    allowsEditing: false,
    exif: false,
  });

  if (result.canceled || !result.assets?.length) return null;
  const asset = result.assets[0];

  // Compress via expo-image-manipulator
  const manipulated = await ImageManipulator.manipulateAsync(
    asset.uri,
    [{ resize: { width: 1024 } }],
    { compress: 0.6, format: ImageManipulator.SaveFormat.JPEG, base64: true }
  );

  const dataUrl = `data:image/jpeg;base64,${manipulated.base64 ?? ''}`;
  return { base64: dataUrl, width: manipulated.width, height: manipulated.height };
}

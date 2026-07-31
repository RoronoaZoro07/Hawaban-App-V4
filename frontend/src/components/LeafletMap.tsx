import React from 'react';
import { View, StyleSheet, ActivityIndicator, Text, Platform } from 'react-native';
import { WebView } from 'react-native-webview';
import { theme } from '@/src/theme';

export interface MapPoint {
  lat: number;
  lng: number;
  label?: string;
  color?: string;
}

interface Props {
  center?: { lat: number; lng: number };
  zoom?: number;
  markers?: MapPoint[];
  path?: { lat: number; lng: number }[];
  fit?: boolean;
  height?: number | string;
}

export default function LeafletMap({ center, zoom = 13, markers = [], path = [], fit = true, height = 320 }: Props) {
  // Compute a safe fallback center if nothing provided
  const fallback = center
    || (markers.length ? { lat: markers[0].lat, lng: markers[0].lng }
      : path.length ? { lat: path[0].lat, lng: path[0].lng }
        : { lat: 20.5937, lng: 78.9629 }); // Center of India

  const html = buildHtml(fallback, zoom, markers, path, fit);

  if (Platform.OS === 'web') {
    return (
      <View style={[styles.wrap, { height }]}>
        {/* On web we can embed the same document via an iframe-like approach */}
        {/* @ts-ignore -- iframe not typed in RN, but works on RN-Web */}
        <iframe
          srcDoc={html}
          style={{ width: '100%', height: '100%', border: 0, borderRadius: 16 }}
          testID="leaflet-map-iframe"
        />
      </View>
    );
  }

  return (
    <View style={[styles.wrap, { height }]} testID="leaflet-map-native">
      <WebView
        originWhitelist={['*']}
        source={{ html }}
        style={styles.web}
        javaScriptEnabled
        domStorageEnabled
        setSupportMultipleWindows={false}
        renderLoading={() => (
          <View style={styles.loading}>
            <ActivityIndicator color={theme.colors.brandPrimary} />
            <Text style={styles.loadingText}>Loading map…</Text>
          </View>
        )}
        startInLoadingState
      />
    </View>
  );
}

function buildHtml(center: { lat: number; lng: number }, zoom: number, markers: MapPoint[], path: { lat: number; lng: number }[], fit: boolean) {
  const data = {
    center: [center.lat, center.lng],
    zoom,
    markers,
    path: path.map((p) => [p.lat, p.lng]),
    fit,
  };
  return `<!DOCTYPE html>
<html>
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1, maximum-scale=1" />
<link rel="stylesheet" href="https://unpkg.com/leaflet@1.9.4/dist/leaflet.css" integrity="sha256-p4NxAoJBhIIN+hmNHrzRCf9tD/miZyoHS5obTRR9BMY=" crossorigin=""/>
<style>
  html, body, #map { margin: 0; padding: 0; height: 100%; width: 100%; background: #eef1f5; font-family: -apple-system, BlinkMacSystemFont, sans-serif; }
  .mk-label { background: #2F5233; color: #fff; border-radius: 10px; padding: 3px 8px; font-size: 11px; font-weight: 700; box-shadow: 0 2px 4px rgba(0,0,0,0.2); }
  .leaflet-container { background: #eef1f5; }
</style>
</head>
<body>
<div id="map"></div>
<script src="https://unpkg.com/leaflet@1.9.4/dist/leaflet.js" integrity="sha256-20nQCchB9co0qIjJZRGuk2/Z9VM+kNiyxNV1lvTlZBo=" crossorigin=""></script>
<script>
  var DATA = ${JSON.stringify(data)};
  var map = L.map('map', { zoomControl: true }).setView(DATA.center, DATA.zoom);
  L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
    maxZoom: 19,
    attribution: '© OpenStreetMap contributors'
  }).addTo(map);

  var bounds = [];
  DATA.markers.forEach(function(m) {
    var color = m.color || '#2F5233';
    var icon = L.divIcon({
      className: 'mk-icon',
      html: '<div style="width:22px;height:22px;background:' + color + ';border:4px solid #fff;border-radius:50%;box-shadow:0 3px 10px rgba(0,0,0,0.35)"></div>',
      iconSize: [22, 22],
      iconAnchor: [11, 11]
    });
    var mk = L.marker([m.lat, m.lng], { icon: icon }).addTo(map);
    if (m.label) mk.bindTooltip(m.label, { permanent: false, direction: 'top', offset: [0, -10], className: 'mk-label' });
    bounds.push([m.lat, m.lng]);
  });

  if (DATA.path && DATA.path.length > 1) {
    // Google-Maps-style trail: white outline + bold blue line
    L.polyline(DATA.path, { color: '#ffffff', weight: 9, opacity: 0.9, lineCap: 'round', lineJoin: 'round' }).addTo(map);
    L.polyline(DATA.path, { color: '#1E88E5', weight: 6, opacity: 1, lineCap: 'round', lineJoin: 'round' }).addTo(map);
    DATA.path.forEach(function(p) { bounds.push(p); });
  }

  if (DATA.fit && bounds.length > 0) {
    try { map.fitBounds(bounds, { padding: [24, 24], maxZoom: 17 }); } catch (e) {}
  }
</script>
</body>
</html>`;
}

const styles = StyleSheet.create({
  wrap: {
    width: '100%',
    borderRadius: 16,
    overflow: 'hidden',
    backgroundColor: theme.colors.surfaceSecondary,
    borderWidth: 1,
    borderColor: theme.colors.divider,
  },
  web: { flex: 1, backgroundColor: 'transparent' },
  loading: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  loadingText: { marginTop: 8, color: theme.colors.muted, fontSize: 12 },
});

import { useEffect, useRef } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import Buddy from './Buddy.jsx';
import markerIcon2x from 'leaflet/dist/images/marker-icon-2x.png';
import markerIcon from 'leaflet/dist/images/marker-icon.png';
import markerShadow from 'leaflet/dist/images/marker-shadow.png';

// Leaflet's default marker icon paths break under most bundlers unless
// patched like this — we don't actually use the default icon (see the
// custom divIcons below) but this keeps Leaflet's internals happy.
delete L.Icon.Default.prototype._getIconUrl;
L.Icon.Default.mergeOptions({
  iconRetinaUrl: markerIcon2x,
  iconUrl: markerIcon,
  shadowUrl: markerShadow,
});

// Kept as plain hex (not CSS vars) because Leaflet writes these straight
// into SVG presentation attributes, which don't reliably resolve var().
// Keep these in sync with the --color-trace / --color-klaxon tokens in
// index.css if you change the palette.
const TRACE = '#8fe3b0';
const KLAXON = '#ff5d4a';

const watcherIcon = L.divIcon({
  className: 'map-pin-wrapper',
  html: '<div class="map-pin map-pin-watcher">📍</div>',
  iconSize: [34, 34],
  iconAnchor: [17, 17],
});

const sharerIcon = L.divIcon({
  className: 'map-pin-wrapper',
  html: '<div class="map-pin map-pin-sharer">●</div>',
  iconSize: [34, 34],
  iconAnchor: [17, 17],
});

export default function MapView({
  watcherPos,
  sharerPos,
  radiusMeters,
  alertActive,
  watcherLabel = 'Receiver',
  sharerLabel = 'Sender',
}) {
  const containerRef = useRef(null);
  const mapRef = useRef(null);
  const watcherMarkerRef = useRef(null);
  const sharerMarkerRef = useRef(null);
  const circleRef = useRef(null);
  const fitSingleRef = useRef(false);
  const fitBothRef = useRef(false);

  // Create the map once.
  useEffect(() => {
    if (!containerRef.current || mapRef.current) return undefined;

    const map = L.map(containerRef.current, { zoomControl: true }).setView([20, 0], 2);
    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>',
      maxZoom: 19,
    }).addTo(map);

    mapRef.current = map;

    // Leaflet measures its container's size once, at creation time. If
    // that happens before the surrounding flex layout has finished
    // settling (a real, reproducible timing gap — not hypothetical: this
    // is exactly what was happening here, silently producing a
    // zero-height map), Leaflet caches the wrong size and never
    // corrects itself on its own. A ResizeObserver is the robust fix:
    // whenever the container's actual size changes for any reason
    // (initial settle, window resize, orientation change), tell Leaflet
    // to recheck.
    const resizeObserver = new ResizeObserver(() => {
      map.invalidateSize();
    });
    resizeObserver.observe(containerRef.current);

    return () => {
      resizeObserver.disconnect();
      mapRef.current = null;
    };
  }, []);

  // Watcher marker + geofence circle.
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !watcherPos) return;
    const latLng = [watcherPos.lat, watcherPos.lng];

    if (!watcherMarkerRef.current) {
      watcherMarkerRef.current = L.marker(latLng, { icon: watcherIcon }).addTo(map).bindTooltip(watcherLabel);
    } else {
      watcherMarkerRef.current.setLatLng(latLng);
    }

    const color = alertActive ? KLAXON : TRACE;
    if (!circleRef.current) {
      circleRef.current = L.circle(latLng, {
        radius: radiusMeters,
        color,
        fillColor: color,
        fillOpacity: 0.1,
        weight: 2,
      }).addTo(map);
    } else {
      circleRef.current.setLatLng(latLng);
      circleRef.current.setRadius(radiusMeters);
      circleRef.current.setStyle({ color, fillColor: color });
    }
  }, [watcherPos, radiusMeters, alertActive, watcherLabel]);

  // Sharer marker.
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !sharerPos) return;
    const latLng = [sharerPos.lat, sharerPos.lng];

    if (!sharerMarkerRef.current) {
      sharerMarkerRef.current = L.marker(latLng, { icon: sharerIcon }).addTo(map).bindTooltip(sharerLabel);
    } else {
      sharerMarkerRef.current.setLatLng(latLng);
    }
  }, [sharerPos, sharerLabel]);

  // Auto-frame the view exactly twice: once when the watcher's own first
  // fix arrives, and once more when the other person's marker first
  // appears. After that we leave the view alone so the person can freely
  // pan/zoom without the map fighting them on every GPS tick.
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    if (watcherPos && sharerPos && !fitBothRef.current) {
      map.fitBounds(
        [
          [watcherPos.lat, watcherPos.lng],
          [sharerPos.lat, sharerPos.lng],
        ],
        { padding: [56, 56], maxZoom: 16 }
      );
      fitBothRef.current = true;
    } else if (watcherPos && !sharerPos && !fitSingleRef.current) {
      map.setView([watcherPos.lat, watcherPos.lng], 15);
      fitSingleRef.current = true;
    }
  }, [watcherPos, sharerPos]);

  function recenter() {
    const map = mapRef.current;
    if (!map) return;
    const points = [];
    if (watcherPos) points.push([watcherPos.lat, watcherPos.lng]);
    if (sharerPos) points.push([sharerPos.lat, sharerPos.lng]);
    if (points.length === 2) map.fitBounds(points, { padding: [56, 56], maxZoom: 16 });
    else if (points.length === 1) map.setView(points[0], 15);
  }

  return (
    <div className="absolute inset-0 overflow-hidden rounded-[28px] border-4 border-panel-line">
      <div ref={containerRef} className="w-full h-full" />

      {!watcherPos && (
        <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 bg-abyss/90 text-dim text-sm font-bold px-6 text-center">
          <Buddy size={56} />
          Waiting for your location…
        </div>
      )}

      <button
        type="button"
        onClick={recenter}
        aria-label="Recenter map"
        className="toon-pill absolute bottom-3 right-3 z-1000 bg-white px-3.5 py-2 text-xs font-display font-bold text-paper"
      >
        🎯 Recenter
      </button>
    </div>
  );
}

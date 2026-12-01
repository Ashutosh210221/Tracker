/**
 * Great-circle distance between two lat/lng points, using the Haversine
 * formula. This treats the Earth as a sphere rather than the more accurate
 * oblate spheroid — the error that introduces is at most ~0.3%, which is
 * meaningless at the scale this app cares about (people walking around a
 * neighborhood), so the simpler formula is the right tool here.
 *
 * @param {{lat:number, lng:number}} a
 * @param {{lat:number, lng:number}} b
 * @returns {number} distance in meters
 */
export function haversineDistanceMeters(a, b) {
  if (!a || !b) return null;

  const EARTH_RADIUS_METERS = 6371000;
  const toRadians = (degrees) => (degrees * Math.PI) / 180;

  const dLat = toRadians(b.lat - a.lat);
  const dLng = toRadians(b.lng - a.lng);
  const lat1 = toRadians(a.lat);
  const lat2 = toRadians(b.lat);

  const sinDLat = Math.sin(dLat / 2);
  const sinDLng = Math.sin(dLng / 2);

  const h = sinDLat * sinDLat + Math.cos(lat1) * Math.cos(lat2) * sinDLng * sinDLng;
  const c = 2 * Math.atan2(Math.sqrt(h), Math.sqrt(1 - h));

  return EARTH_RADIUS_METERS * c;
}

import { useEffect, useRef, useState } from 'react';

/**
 * Watches the browser's geolocation while `enabled` is true. Returns the
 * latest position and any error, described in plain language.
 */
export function useGeolocation(enabled) {
  const [position, setPosition] = useState(null);
  const [error, setError] = useState(null);
  const watchIdRef = useRef(null);

  useEffect(() => {
    if (!enabled) return undefined;

    if (!('geolocation' in navigator)) {
      setError({ code: 'UNSUPPORTED', message: 'This browser does not support location access.' });
      return undefined;
    }

    watchIdRef.current = navigator.geolocation.watchPosition(
      (pos) => {
        setError(null);
        setPosition({
          lat: pos.coords.latitude,
          lng: pos.coords.longitude,
          accuracy: pos.coords.accuracy,
          timestamp: pos.timestamp,
        });
      },
      (err) => setError({ code: err.code, message: describeGeoError(err) }),
      { enableHighAccuracy: true, maximumAge: 5000, timeout: 20000 }
    );

    return () => {
      if (watchIdRef.current !== null) {
        navigator.geolocation.clearWatch(watchIdRef.current);
        watchIdRef.current = null;
      }
    };
  }, [enabled]);

  return { position, error };
}

function describeGeoError(err) {
  switch (err.code) {
    case err.PERMISSION_DENIED:
      return 'Location permission was denied. Enable location access for this site in your browser settings, then reload the page.';
    case err.POSITION_UNAVAILABLE:
      return 'Your location is temporarily unavailable. Make sure location services are turned on for your browser.';
    case err.TIMEOUT:
      return 'Getting your location is taking longer than expected. Try moving somewhere with a clearer GPS or network signal.';
    default:
      return 'Something went wrong while getting your location.';
  }
}

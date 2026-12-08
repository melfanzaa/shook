// Device motion: iOS needs a permission prompt from a tap; others just work
// (on a secure page).

export function needsMotionPermission() {
  return (
    typeof DeviceMotionEvent !== 'undefined' &&
    typeof DeviceMotionEvent.requestPermission === 'function'
  );
}

export async function requestMotionPermission() {
  try {
    return (await DeviceMotionEvent.requestPermission()) === 'granted';
  } catch {
    return false;
  }
}

// Calls back with linear acceleration (gravity removed) in screen axes:
// x to the right, y downward, in m/s².
export function listenToMotion(cb) {
  const handler = (e) => {
    const a = e.acceleration;
    if (!a || a.x == null) return;
    const deg = screen.orientation?.angle ?? window.orientation ?? 0;
    const t = (deg * Math.PI) / 180;
    const x = a.x * Math.cos(t) + a.y * Math.sin(t);
    const y = -a.x * Math.sin(t) + a.y * Math.cos(t);
    cb(x, -y);
  };
  window.addEventListener('devicemotion', handler);
  return () => window.removeEventListener('devicemotion', handler);
}

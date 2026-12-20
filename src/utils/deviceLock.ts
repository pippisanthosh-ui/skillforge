const DEVICE_ID_STORAGE_KEY = 'skillforge.deviceId.v1';

function detectDeviceLabel(): string {
  if (typeof navigator === 'undefined') return 'Web Browser';
  const ua = navigator.userAgent;

  let os = 'Device';
  if (/iPhone/i.test(ua)) os = 'iPhone';
  else if (/iPad/i.test(ua)) os = 'iPad';
  else if (/Android/i.test(ua)) os = 'Android';
  else if (/Windows/i.test(ua)) os = 'Windows PC';
  else if (/Macintosh|Mac OS X/i.test(ua)) os = 'Mac';
  else if (/Linux/i.test(ua)) os = 'Linux PC';

  let browser = 'Browser';
  if (/Edg\//i.test(ua)) browser = 'Edge';
  else if (/Chrome\//i.test(ua) && !/Edg\//i.test(ua)) browser = 'Chrome';
  else if (/Firefox\//i.test(ua)) browser = 'Firefox';
  else if (/Safari\//i.test(ua) && !/Chrome\//i.test(ua)) browser = 'Safari';

  return `${browser} on ${os}`;
}

let cachedFallbackDeviceId: string | null = null;

export function getDeviceIdentity(): {deviceId: string; deviceLabel: string} {
  let deviceId = '';
  try {
    const existing = window.localStorage.getItem(DEVICE_ID_STORAGE_KEY);
    if (existing && existing.length >= 8) {
      deviceId = existing;
    } else {
      const generated =
        typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
          ? `dev-${crypto.randomUUID()}`
          : `dev-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;
      window.localStorage.setItem(DEVICE_ID_STORAGE_KEY, generated);
      deviceId = generated;
    }
  } catch {
    if (!cachedFallbackDeviceId) {
      cachedFallbackDeviceId =
        typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
          ? `dev-${crypto.randomUUID()}`
          : `dev-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;
    }
    deviceId = cachedFallbackDeviceId;
  }

  return {
    deviceId,
    deviceLabel: detectDeviceLabel(),
  };
}


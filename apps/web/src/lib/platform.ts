import { Capacitor } from '@capacitor/core';

export function isNativeCapacitor(): boolean {
  return Capacitor.isNativePlatform();
}

export function isFileProtocol(): boolean {
  return typeof window !== 'undefined' && window.location.protocol === 'file:';
}

export function isNativeRuntime(): boolean {
  return isNativeCapacitor() || isFileProtocol();
}

export function shouldRegisterServiceWorker(): boolean {
  return (
    !isNativeRuntime() &&
    import.meta.env.PROD &&
    typeof navigator !== 'undefined' &&
    'serviceWorker' in navigator
  );
}

import type { MeetingConnectionStatus } from '../types/trading';

export type MicPermissionState =
  | 'prompt'
  | 'requesting'
  | 'granted'
  | 'denied'
  | 'unsupported'
  | 'unknown';

export type MicErrorCode =
  | 'NONE'
  | 'INSECURE_CONTEXT'
  | 'UNSUPPORTED_API'
  | 'PERMISSION_DENIED'
  | 'IFRAME_POLICY_BLOCKED'
  | 'NO_MICROPHONE_FOUND'
  | 'HARDWARE_IN_USE'
  | 'OVERCONSTRAINED'
  | 'UNKNOWN';

export interface MicDiagnostics {
  secureContext: boolean;
  mediaDevicesSupported: boolean;
  permissionState: MicPermissionState;
  audioInputCount: number;
  selectedDeviceLabel: string;
  errorCode: MicErrorCode;
  errorMessage: string;
  guidance: string;
  checkedAt: string;
}

export interface ClassifiedMicError {
  code: MicErrorCode;
  message: string;
  guidance: string;
}

export const ANDROID_CHROME_MIC_GUIDANCE =
  'On Chrome: tap the lock/tune icon beside the address bar -> Permissions -> Microphone -> Allow. On Android OS: also check Android Settings -> Apps -> Chrome -> Permissions -> Microphone -> Allow, then tap Retry Mic Permission.';

export function classifyMicAcquisitionError(
  err: unknown,
  ctx?: { isSecureContext?: boolean; frameBlocked?: boolean }
): ClassifiedMicError {
  const domErr = err as { name?: string; message?: string } | undefined;
  const errName = domErr?.name || '';
  const rawMsg = domErr?.message || (err instanceof Error ? err.message : '');
  const secure =
    ctx?.isSecureContext !== undefined
      ? ctx.isSecureContext
      : typeof window !== 'undefined'
      ? Boolean(window.isSecureContext)
      : true;
  const frameBlocked = Boolean(ctx?.frameBlocked);

  if (!secure || errName === 'SecurityError') {
    return {
      code: 'INSECURE_CONTEXT',
      message: 'Microphone blocked: this page is not running in a secure HTTPS/localhost context.',
      guidance: 'Open AH TRADING over a secure HTTPS URL (or localhost), then tap Retry Mic Permission.',
    };
  }

  if (frameBlocked || /permissions policy|feature policy|disallowed by feature/i.test(rawMsg)) {
    return {
      code: 'IFRAME_POLICY_BLOCKED',
      message: 'Microphone access is blocked by the embedding frame Permissions-Policy.',
      guidance:
        `Open AH TRADING directly in a top-level Chrome tab over HTTPS. ${ANDROID_CHROME_MIC_GUIDANCE}`,
    };
  }

  if (
    errName === 'NotAllowedError' ||
    errName === 'PermissionDeniedError' ||
    /permission denied|permission dismissed|not allowed|denied by system/i.test(rawMsg)
  ) {
    return {
      code: 'PERMISSION_DENIED',
      message: 'Microphone permission was denied or previously blocked in browser/device settings.',
      guidance: ANDROID_CHROME_MIC_GUIDANCE,
    };
  }

  if (errName === 'NotFoundError' || errName === 'DevicesNotFoundError') {
    return {
      code: 'NO_MICROPHONE_FOUND',
      message: 'Microphone unavailable: no microphone hardware was detected on this device.',
      guidance:
        'Connect or enable a microphone or headset on your device, check OS audio privacy settings, then tap Retry Mic Permission.',
    };
  }

  if (errName === 'NotReadableError' || errName === 'AbortError' || errName === 'TrackStartError') {
    return {
      code: 'HARDWARE_IN_USE',
      message: 'Microphone already in use or locked by another application, phone call, or OS privacy rule.',
      guidance:
        'Close other voice/recording apps or active phone calls using the microphone, then tap Retry Mic Permission.',
    };
  }

  if (errName === 'OverconstrainedError') {
    return {
      code: 'OVERCONSTRAINED',
      message: 'Selected microphone could not satisfy audio constraints.',
      guidance: 'Switch to System Default Microphone and tap Retry Mic Permission.',
    };
  }

  if (errName === 'TypeError' && /getusermedia|mediadevices/i.test(rawMsg)) {
    return {
      code: 'UNSUPPORTED_API',
      message: 'Browser or device does not support WebRTC microphone capture.',
      guidance: 'Use a modern version of Chrome, Edge, Firefox, or Safari over HTTPS.',
    };
  }

  return {
    code: 'UNKNOWN',
    message: rawMsg || 'Unable to access microphone.',
    guidance: `Check Chrome and device microphone permissions and tap Retry Mic Permission. ${ANDROID_CHROME_MIC_GUIDANCE}`,
  };
}

export function hasLiveAudioTrack(stream: MediaStream | null | undefined): boolean {
  if (!stream) return false;
  try {
    return stream.getAudioTracks().some((t) => t.readyState === 'live');
  } catch {
    return false;
  }
}

export function computeRoomConnectionStatus(params: {
  inMeeting: boolean;
  hasLiveLocalMic: boolean;
  micErrorCode: MicErrorCode;
  remotePeerCount: number;
  peerStates: Record<string, RTCPeerConnectionState>;
  remoteAudioBlocked: boolean;
}): MeetingConnectionStatus {
  if (!params.inMeeting) {
    return 'DISCONNECTED';
  }

  // Never falsely report CONNECTED when local mic capture failed or stopped
  if (!params.hasLiveLocalMic || params.micErrorCode !== 'NONE') {
    return 'FAILED';
  }

  const states = Object.values(params.peerStates);
  if (states.length === 0) {
    if (params.remotePeerCount > 0) {
      return 'CONNECTING';
    }
    return params.remoteAudioBlocked ? 'CONNECTING' : 'CONNECTED';
  }

  const hasConnected = states.some((s) => s === 'connected');
  const hasFailed = states.some((s) => s === 'failed' || s === 'closed');
  const hasDisconnected = states.some((s) => s === 'disconnected');
  const allConnected =
    states.length >= Math.max(1, params.remotePeerCount) && states.every((s) => s === 'connected');

  if (allConnected) {
    return params.remoteAudioBlocked ? 'RECONNECTING' : 'CONNECTED';
  }

  if (hasFailed && !hasConnected) {
    return 'FAILED';
  }

  if (hasDisconnected || hasFailed) {
    return 'RECONNECTING';
  }

  return 'CONNECTING';
}

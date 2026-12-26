import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { apiFetch } from '../lib/api';
import {
  ANDROID_CHROME_MIC_GUIDANCE,
  classifyMicAcquisitionError,
  computeRoomConnectionStatus,
  hasLiveAudioTrack,
  type MicDiagnostics,
  type MicErrorCode,
  type MicPermissionState,
} from '../lib/meetingAudioHelpers';
import type {
  GlobalMeetingState,
  MeetingConnectionStatus,
  MeetingType,
  MeetingUserAccessResult,
  UserProfileData,
} from '../types/trading';

export interface MeetingSlotsSummary {
  maxTotalSimultaneous: 2;
  activeTotalCount: number;
  VOICE: GlobalMeetingState;
  VIDEO: GlobalMeetingState;
}

export interface MeetingSfuStatus {
  mode: 'P2P_MESH' | 'SFU_LIVEKIT';
  sfuConfigured: boolean;
  sfuProvider: 'NONE' | 'LIVEKIT';
  turnConfigured: boolean;
  maxRecommendedMeshUsers: number;
  maxConfiguredParticipants: number;
  note: string;
}

export type { MicPermissionState, MicErrorCode, MicDiagnostics };

interface MeetingSessionInfo {
  sub: string;
  role: 'TRADER' | 'ADMIN';
  displayName: string;
}

export interface MeetingAudioDeviceOption {
  deviceId: string;
  label: string;
}

export type CameraPermissionState = 'unknown' | 'requesting' | 'granted' | 'denied' | 'unavailable';

export interface MeetingRtcTelemetry {
  peerCount: number;
  connectedPeers: number;
  avgRttMs: number | null;
  jitterMs: number | null;
  packetsLost: number;
  bitrateKbps: number | null;
  inboundAudioBytes: number;
  inboundVideoFrames: number;
  codec: string | null;
  candidateType: string | null;
  updatedAt: string;
}

interface MeetingContextValue {
  meeting: GlobalMeetingState | null;
  slots: MeetingSlotsSummary | null;
  sfuStatus: MeetingSfuStatus | null;
  activeMeetingType: MeetingType;
  access: MeetingUserAccessResult | null;
  accessByType: Record<MeetingType, MeetingUserAccessResult> | null;
  inMeeting: boolean;
  joining: boolean;
  isMuted: boolean;
  isVideoMuted: boolean;
  cameraPermissionState: CameraPermissionState;
  cameraError: string;
  localVideoStream: MediaStream | null;
  remoteVideoStreams: Record<string, MediaStream>;
  isSpeaking: boolean;
  micTrackReady: boolean;
  micActive: boolean;
  remoteAudioBlocked: boolean;
  micPermissionError: string;
  micDiagnostics: MicDiagnostics;
  speakerVolume: number;
  audioInputDevices: MeetingAudioDeviceOption[];
  audioOutputDevices: MeetingAudioDeviceOption[];
  selectedMicDeviceId: string;
  selectedSpeakerDeviceId: string;
  sinkIdSupported: boolean;
  roomConnectionStatus: MeetingConnectionStatus;
  rtcStats: MeetingRtcTelemetry;
  actionError: string;
  peerStates: Record<string, RTCPeerConnectionState>;
  startMeeting: (opts?: { title?: string; password?: string; meetingType?: MeetingType }) => Promise<boolean>;
  joinMeeting: (password?: string, meetingType?: MeetingType) => Promise<boolean>;
  leaveMeeting: () => Promise<void>;
  endMeeting: (meetingType?: MeetingType) => Promise<void>;
  toggleMute: () => Promise<void>;
  toggleCamera: () => Promise<void>;
  retryCameraPermission: () => Promise<boolean>;
  setSpeakerVolume: (volume: number) => void;
  selectMicDevice: (deviceId: string) => Promise<boolean>;
  selectSpeakerDevice: (deviceId: string) => Promise<void>;
  enableRemoteAudioPlayback: () => Promise<void>;
  retryMicrophonePermission: () => Promise<boolean>;
  refreshMicDiagnostics: () => Promise<MicDiagnostics>;
  refreshStatus: () => Promise<void>;
  clearErrors: () => void;
}

const MeetingContext = createContext<MeetingContextValue | null>(null);

interface MeetingProviderProps {
  session: MeetingSessionInfo | null;
  userProfile: UserProfileData | null;
  wsConnected: boolean;
  sendWsMessage: (msg: { type: string; payload?: unknown }) => boolean;
  children: React.ReactNode;
}

const SPEAKER_VOL_STORAGE_KEY = 'ah_meeting_speaker_volume_v1';
const MIC_DEVICE_STORAGE_KEY = 'ah_meeting_mic_device_v1';
const SPEAKER_DEVICE_STORAGE_KEY = 'ah_meeting_speaker_device_v1';

function loadSavedDeviceId(key: string): string {
  try {
    return localStorage.getItem(key) || '';
  } catch {
    return '';
  }
}

function emptyRtcTelemetry(): MeetingRtcTelemetry {
  return {
    peerCount: 0,
    connectedPeers: 0,
    avgRttMs: null,
    jitterMs: null,
    packetsLost: 0,
    bitrateKbps: null,
    inboundAudioBytes: 0,
    inboundVideoFrames: 0,
    codec: null,
    candidateType: null,
    updatedAt: '',
  };
}

function tuneOpusVoiceSdp(sdp?: string): string | undefined {
  if (!sdp || !/a=rtpmap:\d+\s+opus\//i.test(sdp)) return sdp;
  const opusMatch = sdp.match(/a=rtpmap:(\d+)\s+opus\/\d+(?:\/\d+)?/i);
  if (!opusMatch) return sdp;
  const pt = opusMatch[1];
  const fmtpRegex = new RegExp(`a=fmtp:${pt}\\s+([^\\r\\n]+)`, 'i');
  if (fmtpRegex.test(sdp)) {
    return sdp.replace(fmtpRegex, (_full, existing: string) => {
      const params = existing
        .split(';')
        .map((p) => p.trim())
        .filter(Boolean);
      const ensureParam = (k: string, v: string) => {
        if (!params.some((p) => p.toLowerCase().startsWith(`${k.toLowerCase()}=`))) {
          params.push(`${k}=${v}`);
        }
      };
      ensureParam('minptime', '10');
      ensureParam('useinbandfec', '1');
      ensureParam('stereo', '0');
      ensureParam('sprop-stereo', '0');
      return `a=fmtp:${pt} ${params.join(';')}`;
    });
  }
  return sdp.replace(
    new RegExp(`(a=rtpmap:${pt}\\s+opus\\/[^\\r\\n]+\\r?\\n)`, 'i'),
    `$1a=fmtp:${pt} minptime=10;useinbandfec=1;stereo=0;sprop-stereo=0\r\n`
  );
}

function loadSavedSpeakerVolume(): number {
  try {
    const raw = localStorage.getItem(SPEAKER_VOL_STORAGE_KEY);
    if (raw === null) return 0.9;
    const n = Number(raw);
    return Number.isFinite(n) ? Math.min(1, Math.max(0, n)) : 0.9;
  } catch {
    return 0.9;
  }
}

function isMicrophoneBlockedByFramePolicy(): boolean {
  try {
    const doc = document as Document & {
      permissionsPolicy?: { allowsFeature?: (feature: string) => boolean };
      featurePolicy?: { allowsFeature?: (feature: string) => boolean };
    };
    if (doc.permissionsPolicy?.allowsFeature) {
      return doc.permissionsPolicy.allowsFeature('microphone') === false;
    }
    if (doc.featurePolicy?.allowsFeature) {
      return doc.featurePolicy.allowsFeature('microphone') === false;
    }
  } catch {
    // Ignore featurePolicy read errors
  }
  return false;
}

function buildInitialMicDiagnostics(): MicDiagnostics {
  const secureContext = typeof window !== 'undefined' ? Boolean(window.isSecureContext) : true;
  const mediaDevicesSupported =
    typeof navigator !== 'undefined' &&
    Boolean(navigator.mediaDevices && typeof navigator.mediaDevices.getUserMedia === 'function');
  return {
    secureContext,
    mediaDevicesSupported,
    permissionState: mediaDevicesSupported ? 'unknown' : 'unsupported',
    audioInputCount: 0,
    selectedDeviceLabel: '',
    errorCode: !secureContext
      ? 'INSECURE_CONTEXT'
      : !mediaDevicesSupported
      ? 'UNSUPPORTED_API'
      : 'NONE',
    errorMessage: '',
    guidance: '',
    checkedAt: new Date().toISOString(),
  };
}

export function MeetingProvider({
  session,
  userProfile,
  wsConnected,
  sendWsMessage,
  children,
}: MeetingProviderProps) {
  const [meeting, setMeeting] = useState<GlobalMeetingState | null>(null);
  const [slots, setSlots] = useState<MeetingSlotsSummary | null>(null);
  const [sfuStatus, setSfuStatus] = useState<MeetingSfuStatus | null>(null);
  const [activeMeetingType, setActiveMeetingType] = useState<MeetingType>('VOICE');
  const [access, setAccess] = useState<MeetingUserAccessResult | null>(null);
  const [accessByType, setAccessByType] = useState<Record<MeetingType, MeetingUserAccessResult> | null>(null);
  const [iceServers, setIceServers] = useState<RTCIceServer[]>([
    { urls: 'stun:stun.l.google.com:19302' },
    { urls: 'stun:stun1.l.google.com:19302' },
  ]);
  const [inMeeting, setInMeeting] = useState(false);
  const [joining, setJoining] = useState(false);
  const [isMuted, setIsMuted] = useState(false);
  const [isVideoMuted, setIsVideoMuted] = useState(true);
  const [cameraPermissionState, setCameraPermissionState] = useState<CameraPermissionState>('unknown');
  const [cameraError, setCameraError] = useState('');
  const [localVideoStream, setLocalVideoStream] = useState<MediaStream | null>(null);
  const [remoteVideoStreams, setRemoteVideoStreams] = useState<Record<string, MediaStream>>({});
  const [isSpeaking, setIsSpeaking] = useState(false);
  const [hasLiveMicTrack, setHasLiveMicTrack] = useState(false);
  const [remoteAudioBlocked, setRemoteAudioBlocked] = useState(false);
  const [micPermissionError, setMicPermissionError] = useState('');
  const [micDiagnostics, setMicDiagnostics] = useState<MicDiagnostics>(() => buildInitialMicDiagnostics());
  const [speakerVolume, setSpeakerVolumeState] = useState<number>(() => loadSavedSpeakerVolume());
  const [audioInputDevices, setAudioInputDevices] = useState<MeetingAudioDeviceOption[]>([]);
  const [audioOutputDevices, setAudioOutputDevices] = useState<MeetingAudioDeviceOption[]>([]);
  const [selectedMicDeviceId, setSelectedMicDeviceId] = useState<string>(() =>
    loadSavedDeviceId(MIC_DEVICE_STORAGE_KEY)
  );
  const [selectedSpeakerDeviceId, setSelectedSpeakerDeviceId] = useState<string>(() =>
    loadSavedDeviceId(SPEAKER_DEVICE_STORAGE_KEY)
  );
  const sinkIdSupported =
    typeof HTMLMediaElement !== 'undefined' &&
    typeof (HTMLMediaElement.prototype as HTMLMediaElement & { setSinkId?: (id: string) => Promise<void> }).setSinkId === 'function';
  const [roomConnectionStatus, setRoomConnectionStatus] = useState<MeetingConnectionStatus>('DISCONNECTED');
  const [rtcStats, setRtcStats] = useState<MeetingRtcTelemetry>(() => emptyRtcTelemetry());
  const [actionError, setActionError] = useState('');
  const [peerStates, setPeerStates] = useState<Record<string, RTCPeerConnectionState>>({});

  const localStreamRef = useRef<MediaStream | null>(null);
  const localVideoStreamRef = useRef<MediaStream | null>(null);
  const activeMeetingTypeRef = useRef<MeetingType>('VOICE');
  activeMeetingTypeRef.current = activeMeetingType;
  const peersRef = useRef<Map<string, RTCPeerConnection>>(new Map());
  const pendingIceRef = useRef<Map<string, RTCIceCandidateInit[]>>(new Map());
  const reconnectTimersRef = useRef<Map<string, number>>(new Map());
  const statsPrevBytesRef = useRef<Map<string, { bytes: number; ts: number }>>(new Map());
  const audioContainerRef = useRef<HTMLDivElement | null>(null);
  const audioElementsRef = useRef<Map<string, HTMLAudioElement>>(new Map());
  const audioContextRef = useRef<AudioContext | null>(null);
  const speakingTimerRef = useRef<number | null>(null);
  const lastSpeakingSentRef = useRef<boolean>(false);
  const isMutedRef = useRef(isMuted);
  isMutedRef.current = isMuted;
  const isVideoMutedRef = useRef(isVideoMuted);
  isVideoMutedRef.current = isVideoMuted;
  const inMeetingRef = useRef(inMeeting);
  inMeetingRef.current = inMeeting;
  const meetingRef = useRef(meeting);
  meetingRef.current = meeting;
  const iceServersRef = useRef(iceServers);
  iceServersRef.current = iceServers;
  const speakerVolumeRef = useRef(speakerVolume);
  speakerVolumeRef.current = speakerVolume;
  const selectedMicDeviceIdRef = useRef(selectedMicDeviceId);
  selectedMicDeviceIdRef.current = selectedMicDeviceId;
  const selectedSpeakerDeviceIdRef = useRef(selectedSpeakerDeviceId);
  selectedSpeakerDeviceIdRef.current = selectedSpeakerDeviceId;
  const peerStatesRef = useRef(peerStates);
  peerStatesRef.current = peerStates;
  const remoteAudioBlockedRef = useRef(remoteAudioBlocked);
  remoteAudioBlockedRef.current = remoteAudioBlocked;
  const micErrorCodeRef = useRef<MicErrorCode>(micDiagnostics.errorCode);
  micErrorCodeRef.current = micDiagnostics.errorCode;

  const stopSpeakingMonitor = useCallback(() => {
    if (speakingTimerRef.current !== null) {
      window.clearInterval(speakingTimerRef.current);
      speakingTimerRef.current = null;
    }
    if (audioContextRef.current) {
      audioContextRef.current.close().catch(() => undefined);
      audioContextRef.current = null;
    }
    setIsSpeaking(false);
  }, []);

  const recomputeRoomConnectionStatus = useCallback(
    (
      nextPeerStates: Record<string, RTCPeerConnectionState>,
      overrides?: {
        inMeeting?: boolean;
        hasLiveMic?: boolean;
        micErrorCode?: MicErrorCode;
        remoteAudioBlocked?: boolean;
      }
    ): MeetingConnectionStatus => {
      const activeInMeeting = overrides?.inMeeting ?? inMeetingRef.current;
      const remoteCount = (meetingRef.current?.participants || []).filter(
        (p) => p.traderId && p.traderId !== session?.sub
      ).length;
      const status = computeRoomConnectionStatus({
        inMeeting: activeInMeeting,
        hasLiveLocalMic: overrides?.hasLiveMic ?? hasLiveAudioTrack(localStreamRef.current),
        micErrorCode: overrides?.micErrorCode ?? micErrorCodeRef.current,
        remotePeerCount: remoteCount,
        peerStates: nextPeerStates,
        remoteAudioBlocked: overrides?.remoteAudioBlocked ?? remoteAudioBlockedRef.current,
      });
      setRoomConnectionStatus(status);
      return status;
    },
    [session?.sub]
  );

  const cleanupPeer = useCallback(
    (remoteTraderId: string) => {
      const reconTimer = reconnectTimersRef.current.get(remoteTraderId);
      if (reconTimer !== undefined) {
        window.clearTimeout(reconTimer);
        reconnectTimersRef.current.delete(remoteTraderId);
      }
      statsPrevBytesRef.current.delete(remoteTraderId);
      const pc = peersRef.current.get(remoteTraderId);
      if (pc) {
        try {
          pc.onicecandidate = null;
          pc.ontrack = null;
          pc.onconnectionstatechange = null;
          pc.oniceconnectionstatechange = null;
          pc.close();
        } catch {
          // Ignore close errors
        }
        peersRef.current.delete(remoteTraderId);
      }
      pendingIceRef.current.delete(remoteTraderId);
      const audioEl = audioElementsRef.current.get(remoteTraderId);
      if (audioEl) {
        try {
          audioEl.pause();
          audioEl.srcObject = null;
          audioEl.remove();
        } catch {
          // Ignore DOM cleanup errors
        }
        audioElementsRef.current.delete(remoteTraderId);
      }
      if (audioElementsRef.current.size === 0 && remoteAudioBlockedRef.current) {
        remoteAudioBlockedRef.current = false;
        setRemoteAudioBlocked(false);
      }
      setRemoteVideoStreams((prev) => {
        if (!(remoteTraderId in prev)) return prev;
        const next = { ...prev };
        delete next[remoteTraderId];
        return next;
      });
      setPeerStates((prev) => {
        if (!(remoteTraderId in prev)) return prev;
        const next = { ...prev };
        delete next[remoteTraderId];
        peerStatesRef.current = next;
        recomputeRoomConnectionStatus(next);
        return next;
      });
    },
    [recomputeRoomConnectionStatus]
  );

  const cleanupAllMediaAndPeers = useCallback(() => {
    for (const remoteId of Array.from(peersRef.current.keys())) {
      cleanupPeer(remoteId);
    }
    for (const t of reconnectTimersRef.current.values()) {
      window.clearTimeout(t);
    }
    reconnectTimersRef.current.clear();
    statsPrevBytesRef.current.clear();
    stopSpeakingMonitor();
    if (localStreamRef.current) {
      for (const track of localStreamRef.current.getTracks()) {
        try {
          track.onended = null;
          track.stop();
        } catch {
          // Ignore track stop errors
        }
      }
      localStreamRef.current = null;
    }
    if (localVideoStreamRef.current) {
      for (const track of localVideoStreamRef.current.getTracks()) {
        try {
          track.onended = null;
          track.stop();
        } catch {
          // Ignore track stop errors
        }
      }
      localVideoStreamRef.current = null;
    }
    inMeetingRef.current = false;
    peerStatesRef.current = {};
    remoteAudioBlockedRef.current = false;
    setLocalVideoStream(null);
    setRemoteVideoStreams({});
    setIsVideoMuted(true);
    setCameraError('');
    setHasLiveMicTrack(false);
    setRemoteAudioBlocked(false);
    setInMeeting(false);
    setIsMuted(false);
    setPeerStates({});
    setRoomConnectionStatus('DISCONNECTED');
    setRtcStats(emptyRtcTelemetry());
  }, [cleanupPeer, stopSpeakingMonitor]);

  const applySinkIdToAudioEl = useCallback(async (audio: HTMLAudioElement, deviceId: string) => {
    const withSink = audio as HTMLAudioElement & { setSinkId?: (id: string) => Promise<void> };
    if (!deviceId || typeof withSink.setSinkId !== 'function') return;
    try {
      await withSink.setSinkId(deviceId);
    } catch {
      // Output sink may be unavailable or restricted in this browser
    }
  }, []);

  const unlockAudioPlaybackContext = useCallback(() => {
    try {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return;
      if (!audioContextRef.current) {
        audioContextRef.current = new AudioCtx();
      }
      if (audioContextRef.current.state === 'suspended') {
        void audioContextRef.current.resume().catch(() => undefined);
      }
    } catch {
      // Ignore AudioContext unlock errors on restricted browsers
    }
  }, []);

  const enableRemoteAudioPlayback = useCallback(async () => {
    unlockAudioPlaybackContext();
    let anyFailed = false;
    for (const el of audioElementsRef.current.values()) {
      try {
        el.volume = speakerVolumeRef.current;
        el.muted = speakerVolumeRef.current <= 0;
        await el.play();
      } catch {
        anyFailed = true;
      }
    }
    remoteAudioBlockedRef.current = anyFailed;
    setRemoteAudioBlocked(anyFailed);
    const nextStatus = recomputeRoomConnectionStatus(peerStatesRef.current, {
      remoteAudioBlocked: anyFailed,
    });
    if (inMeetingRef.current) {
      sendWsMessage({
        type: 'meeting:connection',
        payload: { meetingType: activeMeetingTypeRef.current, connectionStatus: nextStatus },
      });
    }
  }, [recomputeRoomConnectionStatus, sendWsMessage, unlockAudioPlaybackContext]);

  const attachRemoteAudio = useCallback(
    (remoteTraderId: string, audioTrack: MediaStreamTrack) => {
      let audio = audioElementsRef.current.get(remoteTraderId);
      if (!audio) {
        audio = document.createElement('audio');
        audio.autoplay = true;
        audio.setAttribute('playsinline', 'true');
        audio.setAttribute('webkit-playsinline', 'true');
        audio.dataset.remoteTraderId = remoteTraderId;
        audioElementsRef.current.set(remoteTraderId, audio);
        audioContainerRef.current?.appendChild(audio);
      }
      audio.volume = speakerVolumeRef.current;
      audio.muted = speakerVolumeRef.current <= 0;

      const existingStream = audio.srcObject instanceof MediaStream ? audio.srcObject : null;
      const existingTrack = existingStream?.getAudioTracks()[0] || null;
      if (!existingTrack || existingTrack.id !== audioTrack.id) {
        audio.srcObject = new MediaStream([audioTrack]);
      }
      if (selectedSpeakerDeviceIdRef.current) {
        void applySinkIdToAudioEl(audio, selectedSpeakerDeviceIdRef.current);
      }

      const attemptPlay = () => {
        if (!audio) return;
        audio
          .play()
          .then(() => {
            if (remoteAudioBlockedRef.current) {
              remoteAudioBlockedRef.current = false;
              setRemoteAudioBlocked(false);
              recomputeRoomConnectionStatus(peerStatesRef.current, { remoteAudioBlocked: false });
            }
          })
          .catch(() => {
            remoteAudioBlockedRef.current = true;
            setRemoteAudioBlocked(true);
            recomputeRoomConnectionStatus(peerStatesRef.current, { remoteAudioBlocked: true });
            const resume = () => {
              void enableRemoteAudioPlayback();
            };
            document.addEventListener('pointerdown', resume, { once: true });
            document.addEventListener('touchend', resume, { once: true });
          });
      };

      audioTrack.onunmute = () => {
        attemptPlay();
      };
      attemptPlay();
    },
    [applySinkIdToAudioEl, enableRemoteAudioPlayback, recomputeRoomConnectionStatus]
  );

  const setSpeakerVolume = useCallback((volume: number) => {
    const clean = Math.min(1, Math.max(0, Number(volume) || 0));
    setSpeakerVolumeState(clean);
    speakerVolumeRef.current = clean;
    try {
      localStorage.setItem(SPEAKER_VOL_STORAGE_KEY, String(clean));
    } catch {
      // Ignore storage error
    }
    for (const audio of audioElementsRef.current.values()) {
      audio.volume = clean;
      audio.muted = clean <= 0;
    }
  }, []);

  const selectSpeakerDevice = useCallback(
    async (deviceId: string) => {
      setSelectedSpeakerDeviceId(deviceId);
      selectedSpeakerDeviceIdRef.current = deviceId;
      try {
        if (deviceId) localStorage.setItem(SPEAKER_DEVICE_STORAGE_KEY, deviceId);
        else localStorage.removeItem(SPEAKER_DEVICE_STORAGE_KEY);
      } catch {
        // Ignore storage errors
      }
      for (const audio of audioElementsRef.current.values()) {
        await applySinkIdToAudioEl(audio, deviceId);
      }
    },
    [applySinkIdToAudioEl]
  );

  const startSpeakingMonitor = useCallback(
    (stream: MediaStream) => {
      stopSpeakingMonitor();
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return;
      try {
        const ctx = new AudioCtx();
        if (ctx.state === 'suspended') {
          ctx.resume().catch(() => undefined);
        }
        const source = ctx.createMediaStreamSource(stream);
        const analyser = ctx.createAnalyser();
        analyser.fftSize = 256;
        source.connect(analyser);
        audioContextRef.current = ctx;
        const data = new Uint8Array(analyser.frequencyBinCount);
        speakingTimerRef.current = window.setInterval(() => {
          if (!inMeetingRef.current || isMutedRef.current) {
            if (lastSpeakingSentRef.current) {
              lastSpeakingSentRef.current = false;
              setIsSpeaking(false);
              sendWsMessage({ type: 'meeting:mic', payload: { micState: 'MIC_MUTED', speaking: false } });
            }
            return;
          }
          analyser.getByteFrequencyData(data);
          let sum = 0;
          for (let i = 0; i < data.length; i++) sum += data[i];
          const avg = data.length > 0 ? sum / data.length : 0;
          const active = avg > 14;
          setIsSpeaking(active);
          if (active !== lastSpeakingSentRef.current) {
            lastSpeakingSentRef.current = active;
            sendWsMessage({
              type: 'meeting:mic',
              payload: { micState: 'MIC_ON', speaking: active },
            });
          }
        }, 320);
      } catch {
        // AudioContext optional for speaking highlight
      }
    },
    [sendWsMessage, stopSpeakingMonitor]
  );

  const configureVoiceSenderBitrate = useCallback(async (pc: RTCPeerConnection) => {
    try {
      for (const sender of pc.getSenders()) {
        if (sender.track?.kind !== 'audio' || typeof sender.getParameters !== 'function') continue;
        const params = sender.getParameters();
        if (!params.encodings || params.encodings.length === 0) {
          params.encodings = [{}];
        }
        params.encodings[0].maxBitrate = 48_000;
        await sender.setParameters(params).catch(() => undefined);
      }
    } catch {
      // Ignore sender parameter tuning unsupported errors
    }
  }, []);

  const triggerPeerIceRestart = useCallback(
    async (remoteTraderId: string, pc: RTCPeerConnection) => {
      try {
        pc.restartIce?.();
        if (pc.signalingState === 'stable') {
          const wantVideo = activeMeetingTypeRef.current === 'VIDEO';
          const offer = await pc.createOffer({
            offerToReceiveAudio: true,
            offerToReceiveVideo: wantVideo,
            iceRestart: true,
          });
          const tunedSdp = tuneOpusVoiceSdp(offer.sdp);
          await pc.setLocalDescription(tunedSdp ? { type: offer.type, sdp: tunedSdp } : offer);
          sendWsMessage({
            type: 'meeting:rtc_offer',
            payload: {
              targetTraderId: remoteTraderId,
              meetingType: activeMeetingTypeRef.current,
              sdp: pc.localDescription || offer,
              iceRestart: true,
            },
          });
        }
      } catch {
        // Ignore ICE restart failure if peer already closed
      }
    },
    [sendWsMessage]
  );

  const renegotiatePeer = useCallback(
    async (remoteTraderId: string, pc: RTCPeerConnection) => {
      if (pc.signalingState !== 'stable') return;
      try {
        const wantVideo = activeMeetingTypeRef.current === 'VIDEO';
        const offer = await pc.createOffer({
          offerToReceiveAudio: true,
          offerToReceiveVideo: wantVideo,
        });
        const tunedSdp = tuneOpusVoiceSdp(offer.sdp);
        await pc.setLocalDescription(tunedSdp ? { type: offer.type, sdp: tunedSdp } : offer);
        sendWsMessage({
          type: 'meeting:rtc_offer',
          payload: {
            targetTraderId: remoteTraderId,
            meetingType: activeMeetingTypeRef.current,
            sdp: pc.localDescription || offer,
          },
        });
      } catch {
        // Ignore renegotiation glare; remote peer will retry on ICE/state update
      }
    },
    [sendWsMessage]
  );

  const ensurePeerConnection = useCallback(
    (remoteTraderId: string): RTCPeerConnection => {
      const existing = peersRef.current.get(remoteTraderId);
      if (existing && existing.signalingState !== 'closed') {
        return existing;
      }

      const pc = new RTCPeerConnection({ iceServers: iceServersRef.current });
      peersRef.current.set(remoteTraderId, pc);

      if (localStreamRef.current) {
        for (const track of localStreamRef.current.getAudioTracks()) {
          pc.addTrack(track, localStreamRef.current);
        }
        void configureVoiceSenderBitrate(pc);
      }
      if (localVideoStreamRef.current) {
        for (const vTrack of localVideoStreamRef.current.getVideoTracks()) {
          pc.addTrack(vTrack, localVideoStreamRef.current);
        }
      }

      pc.onicecandidate = (evt) => {
        if (evt.candidate) {
          sendWsMessage({
            type: 'meeting:rtc_ice',
            payload: {
              targetTraderId: remoteTraderId,
              meetingType: activeMeetingTypeRef.current,
              candidate: evt.candidate.toJSON ? evt.candidate.toJSON() : evt.candidate,
            },
          });
        }
      };

      pc.ontrack = (evt) => {
        if (evt.track?.kind === 'audio') {
          attachRemoteAudio(remoteTraderId, evt.track);
          return;
        }
        if (evt.track?.kind === 'video') {
          const vStream = new MediaStream([evt.track]);
          setRemoteVideoStreams((prev) => ({ ...prev, [remoteTraderId]: vStream }));
          evt.track.onended = () => {
            setRemoteVideoStreams((prev) => {
              const cur = prev[remoteTraderId];
              if (!cur || cur.getVideoTracks()[0]?.id !== evt.track.id) return prev;
              const next = { ...prev };
              delete next[remoteTraderId];
              return next;
            });
          };
          return;
        }
        const stream = evt.streams?.[0] || null;
        if (!stream) return;
        const aTrack = stream.getAudioTracks()[0];
        if (aTrack) attachRemoteAudio(remoteTraderId, aTrack);
        const vTrack = stream.getVideoTracks()[0];
        if (vTrack) {
          setRemoteVideoStreams((prev) => ({ ...prev, [remoteTraderId]: new MediaStream([vTrack]) }));
        }
      };

      const handleConnTransition = () => {
        const state = pc.connectionState;
        const iceState = pc.iceConnectionState;
        const nextPeerStates: Record<string, RTCPeerConnectionState> = {
          ...peerStatesRef.current,
          [remoteTraderId]: state,
        };
        peerStatesRef.current = nextPeerStates;
        const roomStatusAfterTransition = recomputeRoomConnectionStatus(nextPeerStates);
        setPeerStates(nextPeerStates);

        const clearRecon = () => {
          const t = reconnectTimersRef.current.get(remoteTraderId);
          if (t !== undefined) {
            window.clearTimeout(t);
            reconnectTimersRef.current.delete(remoteTraderId);
          }
        };

        if (state === 'connected' || iceState === 'connected' || iceState === 'completed') {
          clearRecon();
          sendWsMessage({
            type: 'meeting:connection',
            payload: { meetingType: activeMeetingTypeRef.current, connectionStatus: roomStatusAfterTransition },
          });
        } else if (state === 'connecting' || state === 'new') {
          sendWsMessage({
            type: 'meeting:connection',
            payload: { meetingType: activeMeetingTypeRef.current, connectionStatus: roomStatusAfterTransition },
          });
        } else if (state === 'disconnected' || iceState === 'disconnected') {
          sendWsMessage({
            type: 'meeting:connection',
            payload: { meetingType: activeMeetingTypeRef.current, connectionStatus: 'RECONNECTING' },
          });
          if (!reconnectTimersRef.current.has(remoteTraderId)) {
            const timerId = window.setTimeout(() => {
              reconnectTimersRef.current.delete(remoteTraderId);
              if (pc.connectionState === 'disconnected' || pc.iceConnectionState === 'disconnected') {
                void triggerPeerIceRestart(remoteTraderId, pc);
              }
            }, 3500);
            reconnectTimersRef.current.set(remoteTraderId, timerId);
          }
        } else if (state === 'failed' || iceState === 'failed') {
          clearRecon();
          sendWsMessage({
            type: 'meeting:connection',
            payload: {
              meetingType: activeMeetingTypeRef.current,
              connectionStatus: roomStatusAfterTransition === 'FAILED' ? 'FAILED' : 'RECONNECTING',
            },
          });
          void triggerPeerIceRestart(remoteTraderId, pc);
        }
      };

      pc.onconnectionstatechange = handleConnTransition;
      pc.oniceconnectionstatechange = handleConnTransition;

      return pc;
    },
    [
      attachRemoteAudio,
      configureVoiceSenderBitrate,
      recomputeRoomConnectionStatus,
      sendWsMessage,
      triggerPeerIceRestart,
    ]
  );

  const syncPeersWithParticipants = useCallback(
    async (state: GlobalMeetingState) => {
      if (!session || !inMeetingRef.current || (state.status !== 'LIVE' && state.status !== 'LOCKED')) return;
      const myId = session.sub;
      const remoteIds = new Set(
        state.participants.map((p) => p.traderId).filter((id) => id && id !== myId)
      );

      for (const existingId of Array.from(peersRef.current.keys())) {
        if (!remoteIds.has(existingId)) {
          cleanupPeer(existingId);
        }
      }

      if (remoteIds.size === 0) {
        recomputeRoomConnectionStatus(peerStatesRef.current);
      }

      const wantVideo = (state.meetingType || activeMeetingTypeRef.current) === 'VIDEO';
      for (const remoteId of remoteIds) {
        const existingPc = peersRef.current.get(remoteId);
        if (!existingPc) {
          const pc = ensurePeerConnection(remoteId);
          // Deterministic tie-breaker avoids offer glare: lexicographically smaller ID initiates offer
          if (myId < remoteId) {
            try {
              const offer = await pc.createOffer({
                offerToReceiveAudio: true,
                offerToReceiveVideo: wantVideo,
              });
              const tunedSdp = tuneOpusVoiceSdp(offer.sdp);
              await pc.setLocalDescription(tunedSdp ? { type: offer.type, sdp: tunedSdp } : offer);
              sendWsMessage({
                type: 'meeting:rtc_offer',
                payload: {
                  targetTraderId: remoteId,
                  meetingType: activeMeetingTypeRef.current,
                  sdp: pc.localDescription || offer,
                },
              });
            } catch {
              // Ignore negotiation error; remote peer may retry
            }
          }
        }
      }

      recomputeRoomConnectionStatus(peerStatesRef.current);
    },
    [cleanupPeer, ensurePeerConnection, recomputeRoomConnectionStatus, sendWsMessage, session]
  );

  const refreshStatus = useCallback(async () => {
    if (!session) return;
    try {
      const [statusRes, iceRes] = await Promise.all([
        apiFetch<{
          meeting: GlobalMeetingState;
          slots?: MeetingSlotsSummary;
          sfuStatus?: MeetingSfuStatus;
          access: MeetingUserAccessResult;
          accessByType?: Record<MeetingType, MeetingUserAccessResult>;
        }>(`/api/meeting/status?meetingType=${activeMeetingTypeRef.current}`),
        apiFetch<{ iceServers: RTCIceServer[] }>('/api/meeting/ice-config').catch(() => null),
      ]);
      if (statusRes.slots) setSlots(statusRes.slots);
      if (statusRes.sfuStatus) setSfuStatus(statusRes.sfuStatus);
      if (statusRes.accessByType) setAccessByType(statusRes.accessByType);
      const targetMeeting = statusRes.slots?.[activeMeetingTypeRef.current] || statusRes.meeting;
      if (targetMeeting) {
        setMeeting(targetMeeting);
        const meJoined = targetMeeting.participants.some((p) => p.traderId === session.sub);
        if (inMeetingRef.current && (!meJoined || (targetMeeting.status !== 'LIVE' && targetMeeting.status !== 'LOCKED'))) {
          cleanupAllMediaAndPeers();
        }
      }
      if (statusRes.access) setAccess(statusRes.access);
      if (iceRes?.iceServers?.length) setIceServers(iceRes.iceServers);
    } catch {
      // Ignore transient status fetch failure
    }
  }, [cleanupAllMediaAndPeers, session]);

  useEffect(() => {
    if (!session) {
      cleanupAllMediaAndPeers();
      setMeeting(null);
      setSlots(null);
      setAccess(null);
      setAccessByType(null);
      return;
    }
    void refreshStatus();
  }, [cleanupAllMediaAndPeers, refreshStatus, session]);

  // Listen to Meeting WebSocket messages bridged from App.tsx
  useEffect(() => {
    const onWsPacket = async (evt: Event) => {
      const detail = (evt as CustomEvent<{ type: string; payload: any }>).detail;
      if (!detail) return;
      const { type, payload } = detail;

      if (type === 'vip:init') {
        if (payload?.slots) setSlots(payload.slots as MeetingSlotsSummary);
        if (payload?.sfuStatus) setSfuStatus(payload.sfuStatus as MeetingSfuStatus);
        const initMeeting = (payload?.slots?.[activeMeetingTypeRef.current] || payload?.meeting) as GlobalMeetingState | undefined;
        if (initMeeting) {
          setMeeting(initMeeting);
        }
        return;
      }

      if (type === 'meeting:slots' && payload) {
        const nextSlots = payload as MeetingSlotsSummary;
        setSlots(nextSlots);
        const mySlotState = nextSlots[activeMeetingTypeRef.current];
        if (mySlotState) {
          setMeeting(mySlotState);
          if (inMeetingRef.current && mySlotState.status !== 'LIVE' && mySlotState.status !== 'LOCKED') {
            cleanupAllMediaAndPeers();
          }
        }
        return;
      }

      if (type === 'meeting:state' && payload) {
        const next = payload as GlobalMeetingState;
        if (!next.meetingType || next.meetingType === activeMeetingTypeRef.current || !inMeetingRef.current) {
          setMeeting(next);
        }
        if (inMeetingRef.current && (!next.meetingType || next.meetingType === activeMeetingTypeRef.current)) {
          if (next.status !== 'LIVE' && next.status !== 'LOCKED') {
            cleanupAllMediaAndPeers();
          } else {
            void syncPeersWithParticipants(next);
          }
        }
        return;
      }

      if (type === 'meeting:ended') {
        if (!payload?.meetingType || payload.meetingType === activeMeetingTypeRef.current) {
          cleanupAllMediaAndPeers();
          setActionError(payload?.reason ? `Meeting ended: ${payload.reason}` : 'Meeting ended.');
        }
        void refreshStatus();
        return;
      }

      if (type === 'meeting:kicked') {
        if (!payload?.meetingType || payload.meetingType === activeMeetingTypeRef.current) {
          cleanupAllMediaAndPeers();
          setActionError(payload?.reason || 'Removed from the Meeting Room by administrator.');
        }
        void refreshStatus();
        return;
      }

      if (type === 'meeting:error' && payload?.error) {
        setActionError(String(payload.error));
        return;
      }

      if (type === 'meeting:rtc_offer' && payload?.fromTraderId && payload?.sdp && inMeetingRef.current) {
        if (payload.meetingType && payload.meetingType !== activeMeetingTypeRef.current) return;
        const fromId = String(payload.fromTraderId);
        const pc = ensurePeerConnection(fromId);
        try {
          await pc.setRemoteDescription(new RTCSessionDescription(payload.sdp));
          const queued = pendingIceRef.current.get(fromId) || [];
          pendingIceRef.current.delete(fromId);
          for (const cand of queued) {
            await pc.addIceCandidate(new RTCIceCandidate(cand)).catch(() => undefined);
          }
          const answer = await pc.createAnswer();
          const tunedSdp = tuneOpusVoiceSdp(answer.sdp);
          await pc.setLocalDescription(tunedSdp ? { type: answer.type, sdp: tunedSdp } : answer);
          sendWsMessage({
            type: 'meeting:rtc_answer',
            payload: {
              targetTraderId: fromId,
              meetingType: activeMeetingTypeRef.current,
              sdp: pc.localDescription || answer,
            },
          });
        } catch {
          // Ignore SDP timing error
        }
        return;
      }

      if (type === 'meeting:rtc_answer' && payload?.fromTraderId && payload?.sdp && inMeetingRef.current) {
        if (payload.meetingType && payload.meetingType !== activeMeetingTypeRef.current) return;
        const fromId = String(payload.fromTraderId);
        const pc = peersRef.current.get(fromId);
        if (pc && pc.signalingState !== 'stable') {
          try {
            await pc.setRemoteDescription(new RTCSessionDescription(payload.sdp));
            const queued = pendingIceRef.current.get(fromId) || [];
            pendingIceRef.current.delete(fromId);
            for (const cand of queued) {
              await pc.addIceCandidate(new RTCIceCandidate(cand)).catch(() => undefined);
            }
          } catch {
            // Ignore remote answer error
          }
        }
        return;
      }

      if (type === 'meeting:rtc_ice' && payload?.fromTraderId && payload?.candidate && inMeetingRef.current) {
        if (payload.meetingType && payload.meetingType !== activeMeetingTypeRef.current) return;
        const fromId = String(payload.fromTraderId);
        const pc = peersRef.current.get(fromId);
        if (pc && pc.remoteDescription) {
          try {
            await pc.addIceCandidate(new RTCIceCandidate(payload.candidate));
          } catch {
            // Ignore late ICE candidate
          }
        } else {
          // Queue early ICE candidates until remoteDescription is set
          const q = pendingIceRef.current.get(fromId) || [];
          q.push(payload.candidate as RTCIceCandidateInit);
          pendingIceRef.current.set(fromId, q.slice(-40));
        }
      }
    };

    window.addEventListener('ah-meeting-ws', onWsPacket);
    return () => window.removeEventListener('ah-meeting-ws', onWsPacket);
  }, [cleanupAllMediaAndPeers, ensurePeerConnection, refreshStatus, sendWsMessage, syncPeersWithParticipants]);

  // Re-sync WS meeting membership if WebSocket reconnects while user is inMeeting
  useEffect(() => {
    if (
      wsConnected &&
      inMeetingRef.current &&
      (meetingRef.current?.status === 'LIVE' || meetingRef.current?.status === 'LOCKED')
    ) {
      const liveMic = hasLiveAudioTrack(localStreamRef.current);
      const currentStatus = recomputeRoomConnectionStatus(peerStatesRef.current, { hasLiveMic: liveMic });
      sendWsMessage({
        type: 'meeting:join',
        payload: {
          meetingType: activeMeetingTypeRef.current,
          micState: liveMic && !isMutedRef.current ? 'MIC_ON' : 'MIC_MUTED',
          videoMuted: isVideoMutedRef.current,
          connectionStatus: currentStatus,
        },
      });
    }
  }, [recomputeRoomConnectionStatus, sendWsMessage, wsConnected]);

  const refreshMicDiagnostics = useCallback(async (): Promise<MicDiagnostics> => {
    const secureContext = typeof window !== 'undefined' ? Boolean(window.isSecureContext) : true;
    const mediaDevicesSupported =
      typeof navigator !== 'undefined' &&
      Boolean(navigator.mediaDevices && typeof navigator.mediaDevices.getUserMedia === 'function');

    let permissionState: MicPermissionState = mediaDevicesSupported ? 'unknown' : 'unsupported';
    let audioInputCount = 0;
    let selectedDeviceLabel = '';
    const framePolicyBlocked = isMicrophoneBlockedByFramePolicy();

    if (mediaDevicesSupported && navigator.permissions?.query) {
      try {
        const status = await navigator.permissions.query({ name: 'microphone' as PermissionName });
        if (status.state === 'granted' || status.state === 'denied' || status.state === 'prompt') {
          permissionState = status.state;
        }
      } catch {
        // Firefox/Safari may throw on permissions.query('microphone')
      }
    }

    if (mediaDevicesSupported && navigator.mediaDevices.enumerateDevices) {
      try {
        const devices = await navigator.mediaDevices.enumerateDevices();
        const inputs = devices.filter((d) => d.kind === 'audioinput');
        const outputs = devices.filter((d) => d.kind === 'audiooutput');
        audioInputCount = inputs.length;
        setAudioInputDevices(
          inputs.map((d, idx) => ({
            deviceId: d.deviceId,
            label: d.label || `Microphone ${idx + 1}`,
          }))
        );
        setAudioOutputDevices(
          outputs.map((d, idx) => ({
            deviceId: d.deviceId,
            label: d.label || `Speaker ${idx + 1}`,
          }))
        );
        const preferred =
          inputs.find((d) => d.deviceId && d.deviceId === selectedMicDeviceIdRef.current) ||
          inputs.find((d) => Boolean(d.label));
        if (preferred?.label) selectedDeviceLabel = preferred.label;
      } catch {
        // Ignore device enumeration failure
      }
    }

    let errorCode: MicErrorCode = 'NONE';
    let errorMessage = '';
    let guidance = '';

    if (!secureContext) {
      errorCode = 'INSECURE_CONTEXT';
      errorMessage = 'Microphone access requires a secure HTTPS or localhost origin.';
      guidance = 'Open AH TRADING over a secure HTTPS URL (or localhost) to allow browser microphone capture.';
    } else if (!mediaDevicesSupported) {
      errorCode = 'UNSUPPORTED_API';
      errorMessage = 'Browser or device does not support WebRTC microphone capture (MediaDevices API).';
      guidance = 'Use a modern version of Chrome, Edge, Firefox, or Safari over HTTPS.';
    } else if (framePolicyBlocked) {
      errorCode = 'IFRAME_POLICY_BLOCKED';
      errorMessage = 'Microphone access is blocked by the embedding frame Permissions-Policy.';
      guidance = `Open AH TRADING directly in a top-level Chrome tab over HTTPS. ${ANDROID_CHROME_MIC_GUIDANCE}`;
    } else if (permissionState === 'denied') {
      errorCode = 'PERMISSION_DENIED';
      errorMessage = 'Browser microphone permission was previously blocked.';
      guidance = ANDROID_CHROME_MIC_GUIDANCE;
    } else if (audioInputCount === 0 && permissionState === 'granted') {
      errorCode = 'NO_MICROPHONE_FOUND';
      errorMessage = 'Microphone unavailable: no microphone input hardware was detected on this device.';
      guidance = 'Connect or enable a microphone in device audio settings and tap Retry Mic Permission.';
    }

    const next: MicDiagnostics = {
      secureContext,
      mediaDevicesSupported,
      permissionState,
      audioInputCount,
      selectedDeviceLabel,
      errorCode,
      errorMessage,
      guidance,
      checkedAt: new Date().toISOString(),
    };
    micErrorCodeRef.current = errorCode;
    setMicDiagnostics(next);
    return next;
  }, []);

  useEffect(() => {
    void refreshMicDiagnostics();

    const devices = typeof navigator !== 'undefined' ? navigator.mediaDevices : undefined;
    const onDeviceChange = () => {
      void refreshMicDiagnostics();
    };
    devices?.addEventListener?.('devicechange', onDeviceChange);

    let permStatus: PermissionStatus | null = null;
    let onPermChange: (() => void) | null = null;
    let camPermStatus: PermissionStatus | null = null;
    let onCamPermChange: (() => void) | null = null;
    if (typeof navigator !== 'undefined' && navigator.permissions?.query) {
      navigator.permissions
        .query({ name: 'microphone' as PermissionName })
        .then((status) => {
          permStatus = status;
          onPermChange = () => {
            void refreshMicDiagnostics();
          };
          status.addEventListener?.('change', onPermChange);
        })
        .catch(() => undefined);

      navigator.permissions
        .query({ name: 'camera' as PermissionName })
        .then((status) => {
          camPermStatus = status;
          const syncCamState = () => {
            if (status.state === 'granted') {
              setCameraPermissionState('granted');
              setCameraError('');
            } else if (status.state === 'denied') {
              setCameraPermissionState('denied');
            } else {
              setCameraPermissionState('unknown');
            }
          };
          syncCamState();
          onCamPermChange = syncCamState;
          status.addEventListener?.('change', onCamPermChange);
        })
        .catch(() => undefined);
    }

    return () => {
      devices?.removeEventListener?.('devicechange', onDeviceChange);
      if (permStatus && onPermChange) {
        permStatus.removeEventListener?.('change', onPermChange);
      }
      if (camPermStatus && onCamPermChange) {
        camPermStatus.removeEventListener?.('change', onCamPermChange);
      }
    };
  }, [refreshMicDiagnostics]);

  const stopLocalMediaOnly = useCallback(() => {
    stopSpeakingMonitor();
    if (localStreamRef.current) {
      for (const track of localStreamRef.current.getTracks()) {
        try {
          track.onended = null;
          track.stop();
        } catch {
          // Ignore track stop errors
        }
      }
      localStreamRef.current = null;
    }
    setHasLiveMicTrack(false);
  }, [stopSpeakingMonitor]);

  const acquireLocalMicrophone = useCallback(async (overrideDeviceId?: string): Promise<MediaStream | null> => {
    setMicPermissionError('');
    stopLocalMediaOnly();

    if (typeof window !== 'undefined' && !window.isSecureContext) {
      const classified = classifyMicAcquisitionError(new Error('Insecure context'), { isSecureContext: false });
      setMicPermissionError(classified.message);
      micErrorCodeRef.current = classified.code;
      setMicDiagnostics((prev) => ({
        ...prev,
        secureContext: false,
        errorCode: classified.code,
        errorMessage: classified.message,
        guidance: classified.guidance,
        checkedAt: new Date().toISOString(),
      }));
      if (inMeetingRef.current) {
        recomputeRoomConnectionStatus(peerStatesRef.current, { hasLiveMic: false, micErrorCode: classified.code });
      }
      return null;
    }

    if (!navigator.mediaDevices || typeof navigator.mediaDevices.getUserMedia !== 'function') {
      const msg = 'Browser or device does not support WebRTC microphone capture.';
      setMicPermissionError(msg);
      micErrorCodeRef.current = 'UNSUPPORTED_API';
      setMicDiagnostics((prev) => ({
        ...prev,
        mediaDevicesSupported: false,
        permissionState: 'unsupported',
        errorCode: 'UNSUPPORTED_API',
        errorMessage: msg,
        guidance: 'Use a modern version of Chrome, Edge, Firefox, or Safari over HTTPS.',
        checkedAt: new Date().toISOString(),
      }));
      if (inMeetingRef.current) {
        recomputeRoomConnectionStatus(peerStatesRef.current, { hasLiveMic: false, micErrorCode: 'UNSUPPORTED_API' });
      }
      return null;
    }

    // Show active requesting state while awaiting user interaction in browser prompt
    micErrorCodeRef.current = 'NONE';
    setMicDiagnostics((prev) => ({
      ...prev,
      permissionState: 'requesting',
      errorCode: 'NONE',
      errorMessage: '',
      guidance: '',
      checkedAt: new Date().toISOString(),
    }));

    const targetDeviceId =
      overrideDeviceId !== undefined ? overrideDeviceId : selectedMicDeviceIdRef.current;

    const tryGetUserMedia = async (): Promise<MediaStream> => {
      try {
        return await navigator.mediaDevices.getUserMedia({
          audio: {
            echoCancellation: true,
            noiseSuppression: true,
            autoGainControl: true,
            ...(targetDeviceId ? { deviceId: { exact: targetDeviceId } } : {}),
          },
          video: false,
        });
      } catch (err1) {
        const name1 = (err1 as { name?: string })?.name || '';
        const isPermissionOrSecurity =
          name1 === 'NotAllowedError' ||
          name1 === 'PermissionDeniedError' ||
          name1 === 'SecurityError';
        if (isPermissionOrSecurity) throw err1;

        try {
          return await navigator.mediaDevices.getUserMedia({
            audio: {
              echoCancellation: true,
              noiseSuppression: true,
              autoGainControl: true,
            },
            video: false,
          });
        } catch (err2) {
          const name2 = (err2 as { name?: string })?.name || '';
          const isPermissionOrSecurity2 =
            name2 === 'NotAllowedError' ||
            name2 === 'PermissionDeniedError' ||
            name2 === 'SecurityError';
          if (isPermissionOrSecurity2) throw err2;
          // Final Android Chrome baseline voice-only fallback: strictly audio: true, video: false
          return await navigator.mediaDevices.getUserMedia({
            audio: true,
            video: false,
          });
        }
      }
    };

    try {
      const stream = await tryGetUserMedia();
      const audioTracks = stream.getAudioTracks();
      const primaryTrack = audioTracks[0];

      if (!primaryTrack || primaryTrack.readyState !== 'live') {
        for (const t of stream.getTracks()) {
          try {
            t.stop();
          } catch {
            // ignore
          }
        }
        throw Object.assign(new Error('No live audio input track returned by browser'), {
          name: 'NotFoundError',
        });
      }

      primaryTrack.onended = () => {
        if (localStreamRef.current !== stream) return;
        setHasLiveMicTrack(false);
        stopSpeakingMonitor();
        if (inMeetingRef.current) {
          const errMsg = 'Microphone stream ended or permission was revoked mid-meeting.';
          setMicPermissionError(errMsg);
          micErrorCodeRef.current = 'NO_MICROPHONE_FOUND';
          setMicDiagnostics((prev) => ({
            ...prev,
            errorCode: 'NO_MICROPHONE_FOUND',
            errorMessage: errMsg,
            guidance: `Reconnect your microphone/headset or re-allow permission, then tap Retry Mic Permission. ${ANDROID_CHROME_MIC_GUIDANCE}`,
            checkedAt: new Date().toISOString(),
          }));
          recomputeRoomConnectionStatus(peerStatesRef.current, {
            hasLiveMic: false,
            micErrorCode: 'NO_MICROPHONE_FOUND',
          });
          sendWsMessage({ type: 'meeting:mic', payload: { micState: 'MIC_MUTED', speaking: false } });
          sendWsMessage({ type: 'meeting:connection', payload: { connectionStatus: 'FAILED' } });
          void refreshMicDiagnostics();
        }
      };

      const deviceLabel = primaryTrack.label || 'Default Microphone';
      localStreamRef.current = stream;
      setHasLiveMicTrack(true);
      micErrorCodeRef.current = 'NONE';
      startSpeakingMonitor(stream);
      const updatedDiag = await refreshMicDiagnostics();
      setMicDiagnostics({
        ...updatedDiag,
        permissionState: 'granted',
        selectedDeviceLabel: deviceLabel,
        errorCode: 'NONE',
        errorMessage: '',
        guidance: '',
        checkedAt: new Date().toISOString(),
      });
      if (inMeetingRef.current) {
        const nextStatus = recomputeRoomConnectionStatus(peerStatesRef.current, {
          hasLiveMic: true,
          micErrorCode: 'NONE',
        });
        sendWsMessage({ type: 'meeting:connection', payload: { connectionStatus: nextStatus } });
      }
      return stream;
    } catch (err) {
      const classified = classifyMicAcquisitionError(err, {
        isSecureContext: typeof window !== 'undefined' ? Boolean(window.isSecureContext) : true,
        frameBlocked: isMicrophoneBlockedByFramePolicy(),
      });
      setHasLiveMicTrack(false);
      setMicPermissionError(classified.message);
      micErrorCodeRef.current = classified.code;
      const updatedDiag = await refreshMicDiagnostics();
      setMicDiagnostics({
        ...updatedDiag,
        permissionState:
          classified.code === 'PERMISSION_DENIED' || classified.code === 'IFRAME_POLICY_BLOCKED'
            ? 'denied'
            : classified.code === 'UNSUPPORTED_API'
            ? 'unsupported'
            : updatedDiag.permissionState === 'requesting'
            ? 'prompt'
            : updatedDiag.permissionState,
        errorCode: classified.code,
        errorMessage: classified.message,
        guidance: classified.guidance,
        checkedAt: new Date().toISOString(),
      });
      if (inMeetingRef.current) {
        recomputeRoomConnectionStatus(peerStatesRef.current, {
          hasLiveMic: false,
          micErrorCode: classified.code,
        });
        sendWsMessage({ type: 'meeting:connection', payload: { connectionStatus: 'FAILED' } });
      }
      return null;
    }
  }, [
    recomputeRoomConnectionStatus,
    refreshMicDiagnostics,
    sendWsMessage,
    startSpeakingMonitor,
    stopLocalMediaOnly,
    stopSpeakingMonitor,
  ]);

  const selectMicDevice = useCallback(
    async (deviceId: string): Promise<boolean> => {
      setSelectedMicDeviceId(deviceId);
      selectedMicDeviceIdRef.current = deviceId;
      try {
        if (deviceId) localStorage.setItem(MIC_DEVICE_STORAGE_KEY, deviceId);
        else localStorage.removeItem(MIC_DEVICE_STORAGE_KEY);
      } catch {
        // Ignore storage error
      }
      if (!inMeetingRef.current) {
        await refreshMicDiagnostics();
        return true;
      }
      const stream = await acquireLocalMicrophone(deviceId);
      if (!stream) return false;
      const newTrack = stream.getAudioTracks()[0] || null;
      if (newTrack) {
        newTrack.enabled = !isMutedRef.current;
        for (const pc of peersRef.current.values()) {
          const sender = pc.getSenders().find((s) => s.track?.kind === 'audio' || !s.track);
          if (sender && typeof sender.replaceTrack === 'function') {
            await sender.replaceTrack(newTrack).catch(() => undefined);
          }
          await configureVoiceSenderBitrate(pc);
        }
      }
      return true;
    },
    [acquireLocalMicrophone, configureVoiceSenderBitrate, refreshMicDiagnostics]
  );

  const retryMicrophonePermission = useCallback(async (): Promise<boolean> => {
    const stream = await acquireLocalMicrophone();
    if (!stream) return false;
    if (inMeetingRef.current) {
      const track = stream.getAudioTracks()[0] || null;
      if (track) {
        track.enabled = !isMutedRef.current;
        for (const pc of peersRef.current.values()) {
          const sender = pc.getSenders().find((s) => s.track?.kind === 'audio' || !s.track);
          if (sender && typeof sender.replaceTrack === 'function') {
            await sender.replaceTrack(track).catch(() => undefined);
          }
          await configureVoiceSenderBitrate(pc);
        }
      }
      sendWsMessage({
        type: 'meeting:mic',
        payload: { micState: isMutedRef.current ? 'MIC_MUTED' : 'MIC_ON', speaking: false },
      });
    } else {
      // Outside active meeting, release hardware handle cleanly after verifying permission
      stopLocalMediaOnly();
    }
    return true;
  }, [acquireLocalMicrophone, configureVoiceSenderBitrate, sendWsMessage, stopLocalMediaOnly]);

  const acquireLocalCamera = useCallback(async (): Promise<MediaStream | null> => {
    setCameraError('');
    setCameraPermissionState('requesting');
    if (typeof window !== 'undefined' && !window.isSecureContext) {
      setCameraPermissionState('denied');
      setCameraError('Camera access requires HTTPS secure context.');
      return null;
    }
    if (!navigator.mediaDevices || typeof navigator.mediaDevices.getUserMedia !== 'function') {
      setCameraPermissionState('unavailable');
      setCameraError('Camera API is unsupported on this browser or device.');
      return null;
    }
    try {
      const vStream = await navigator.mediaDevices.getUserMedia({
        video: { width: { ideal: 640 }, height: { ideal: 360 }, facingMode: 'user' },
        audio: false,
      });
      if (localVideoStreamRef.current) {
        for (const t of localVideoStreamRef.current.getTracks()) {
          try { t.stop(); } catch { /* ignore */ }
        }
      }
      localVideoStreamRef.current = vStream;
      setLocalVideoStream(vStream);
      setIsVideoMuted(false);
      setCameraPermissionState('granted');
      return vStream;
    } catch (err) {
      const name = err instanceof Error ? err.name : '';
      if (name === 'NotAllowedError' || name === 'PermissionDeniedError' || name === 'SecurityError') {
        setCameraPermissionState('denied');
        setCameraError('Camera permission denied. Enable Camera in browser site settings (Lock icon → Permissions → Camera → Allow) and click Retry.');
      } else if (name === 'NotFoundError' || name === 'DevicesNotFoundError') {
        setCameraPermissionState('unavailable');
        setCameraError('No camera device was detected on this device.');
      } else if (name === 'NotReadableError' || name === 'TrackStartError') {
        setCameraPermissionState('unavailable');
        setCameraError('Camera is currently in use by another application or browser tab.');
      } else {
        setCameraPermissionState('unavailable');
        setCameraError(`Unable to access camera (${name || 'UnknownError'}). Please check device permissions and retry.`);
      }
      return null;
    }
  }, []);

  // Strict pre-call Video Call permission gate: Video Call CANNOT open without granted camera + live video track.
  const acquireCombinedAudioVideo = useCallback(async (): Promise<{ audioStream: MediaStream | null; videoStream: MediaStream | null }> => {
    setMicPermissionError('');
    setCameraError('');

    if (typeof window !== 'undefined' && !window.isSecureContext) {
      const msg = 'Camera and microphone access require a secure HTTPS connection.';
      setCameraPermissionState('denied');
      setCameraError(msg);
      setActionError(msg);
      return { audioStream: null, videoStream: null };
    }

    if (!navigator.mediaDevices || typeof navigator.mediaDevices.getUserMedia !== 'function') {
      const msg = 'Camera and microphone capture is not supported by this browser or device.';
      setCameraPermissionState('unavailable');
      setCameraError(msg);
      setActionError(msg);
      return { audioStream: null, videoStream: null };
    }

    // Check browser camera permission first (respect existing denied / granted state cleanly)
    let queriedCameraState: PermissionState | 'unsupported' = 'unsupported';
    if (typeof navigator !== 'undefined' && navigator.permissions?.query) {
      try {
        const perm = await navigator.permissions.query({ name: 'camera' as PermissionName });
        queriedCameraState = perm.state;
        if (perm.state === 'denied') {
          const msg =
            'Camera permission is blocked in browser site settings. Open Site Settings (Lock/Tune icon next to the address bar) → Permissions → Camera → Allow, then click Retry.';
          setCameraPermissionState('denied');
          setCameraError(msg);
          setActionError(msg);
          return { audioStream: null, videoStream: null };
        }
      } catch {
        // Firefox/Safari may reject 'camera' permission query; fall through directly to native prompt.
      }
    }

    // Avoid redundant re-prompt when already holding live mic and camera tracks
    const existingAudio = localStreamRef.current;
    const existingVideo = localVideoStreamRef.current;
    if (
      existingAudio &&
      hasLiveAudioTrack(existingAudio) &&
      existingVideo &&
      existingVideo.getVideoTracks().some((t) => t.readyState === 'live')
    ) {
      setCameraPermissionState('granted');
      setIsVideoMuted(false);
      return { audioStream: existingAudio, videoStream: existingVideo };
    }

    if (queriedCameraState !== 'granted') {
      setCameraPermissionState('requesting');
    }

    try {
      const combined = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
          ...(selectedMicDeviceIdRef.current ? { deviceId: { ideal: selectedMicDeviceIdRef.current } } : {}),
        },
        video: { width: { ideal: 640 }, height: { ideal: 360 }, facingMode: 'user' },
      });

      const audioTracks = combined.getAudioTracks();
      const videoTracks = combined.getVideoTracks();

      if (videoTracks.length === 0 || videoTracks.every((t) => t.readyState !== 'live')) {
        for (const t of combined.getTracks()) {
          try { t.stop(); } catch { /* ignore */ }
        }
        const msg = 'No active camera video track was provided. Camera permission is required to open a Video Call.';
        setCameraPermissionState('unavailable');
        setCameraError(msg);
        setActionError(msg);
        return { audioStream: null, videoStream: null };
      }

      if (audioTracks.length === 0) {
        for (const t of combined.getTracks()) {
          try { t.stop(); } catch { /* ignore */ }
        }
        const msg = 'Microphone audio track is required alongside camera for Video Calls.';
        setCameraError(msg);
        setActionError(msg);
        return { audioStream: null, videoStream: null };
      }

      const audioOnly = new MediaStream(audioTracks);
      const videoOnly = new MediaStream(videoTracks);

      stopLocalMediaOnly();
      localStreamRef.current = audioOnly;
      setHasLiveMicTrack(true);
      setMicDiagnostics((prev) => ({
        ...prev,
        secureContext: true,
        mediaDevicesSupported: true,
        permissionState: 'granted',
        errorCode: 'NONE',
        errorMessage: '',
        guidance: '',
        checkedAt: new Date().toISOString(),
      }));
      startSpeakingMonitor(audioOnly);

      if (localVideoStreamRef.current) {
        for (const t of localVideoStreamRef.current.getTracks()) {
          try { t.stop(); } catch { /* ignore */ }
        }
      }
      localVideoStreamRef.current = videoOnly;
      setLocalVideoStream(videoOnly);
      setIsVideoMuted(false);
      setCameraPermissionState('granted');
      return { audioStream: audioOnly, videoStream: videoOnly };
    } catch (err) {
      const name = err instanceof Error ? err.name : '';
      let msg = '';
      if (name === 'NotAllowedError' || name === 'PermissionDeniedError' || name === 'SecurityError') {
        setCameraPermissionState('denied');
        msg =
          'Camera permission is required before opening a Video Call. Allow Camera & Microphone permission and click Retry, or enable Camera in your browser site settings (Lock/Tune icon → Permissions → Camera → Allow).';
      } else if (name === 'NotFoundError' || name === 'DevicesNotFoundError' || name === 'OverconstrainedError') {
        setCameraPermissionState('unavailable');
        msg = 'No working camera was found on this device. Connect or enable a camera and click Retry.';
      } else if (name === 'NotReadableError' || name === 'TrackStartError') {
        setCameraPermissionState('unavailable');
        msg = 'Camera is already in use by another app or browser tab. Close the other app and click Retry.';
      } else {
        setCameraPermissionState('unavailable');
        msg = `Unable to initialize camera (${name || 'MediaError'}). Camera permission is required to open Video Call.`;
      }
      setCameraError(msg);
      setActionError(msg);
      return { audioStream: null, videoStream: null };
    }
  }, [startSpeakingMonitor, stopLocalMediaOnly]);

  const retryCameraPermission = useCallback(async (): Promise<boolean> => {
    const stream = await acquireLocalCamera();
    return Boolean(stream);
  }, [acquireLocalCamera]);

  const stopLocalCamera = useCallback(() => {
    if (localVideoStreamRef.current) {
      for (const t of localVideoStreamRef.current.getTracks()) {
        try { t.stop(); } catch { /* ignore */ }
      }
      localVideoStreamRef.current = null;
    }
    setLocalVideoStream(null);
    setIsVideoMuted(true);
  }, []);

  const toggleCamera = useCallback(async () => {
    if (!inMeetingRef.current) return;
    if (isVideoMutedRef.current) {
      const vStream = await acquireLocalCamera();
      if (!vStream) return;
      const vTrack = vStream.getVideoTracks()[0];
      if (vTrack) {
        for (const [remoteId, pc] of peersRef.current.entries()) {
          const sender = pc.getSenders().find((s) => s.track?.kind === 'video');
          if (sender && typeof sender.replaceTrack === 'function') {
            await sender.replaceTrack(vTrack).catch(() => undefined);
          } else {
            pc.addTrack(vTrack, vStream);
            // Critical WebRTC fix: renegotiate SDP so remote peer actually receives newly added video track
            await renegotiatePeer(remoteId, pc);
          }
        }
      }
      sendWsMessage({ type: 'meeting:video', payload: { meetingType: activeMeetingTypeRef.current, videoMuted: false } });
      apiFetch('/api/meeting/mic', { method: 'POST', body: JSON.stringify({ meetingType: activeMeetingTypeRef.current, videoMuted: false }) }).catch(() => undefined);
    } else {
      for (const pc of peersRef.current.values()) {
        const sender = pc.getSenders().find((s) => s.track?.kind === 'video');
        if (sender && typeof sender.replaceTrack === 'function') {
          await sender.replaceTrack(null).catch(() => undefined);
        }
      }
      stopLocalCamera();
      sendWsMessage({ type: 'meeting:video', payload: { meetingType: activeMeetingTypeRef.current, videoMuted: true } });
      apiFetch('/api/meeting/mic', { method: 'POST', body: JSON.stringify({ meetingType: activeMeetingTypeRef.current, videoMuted: true }) }).catch(() => undefined);
    }
  }, [acquireLocalCamera, renegotiatePeer, sendWsMessage, stopLocalCamera]);

  const startMeeting = useCallback(
    async (opts?: { title?: string; password?: string; meetingType?: MeetingType }): Promise<boolean> => {
      if (!session) return false;
      const mType: MeetingType = opts?.meetingType === 'VIDEO' ? 'VIDEO' : 'VOICE';
      setJoining(true);
      setActionError('');
      setCameraError('');
      unlockAudioPlaybackContext();
      try {
        let stream: MediaStream | null = null;
        let videoStarted = false;
        if (mType === 'VIDEO') {
          const media = await acquireCombinedAudioVideo();
          stream = media.audioStream;
          videoStarted = Boolean(media.videoStream);
          if (!stream || !media.videoStream) {
            cleanupAllMediaAndPeers();
            return false;
          }
        } else {
          stream = await acquireLocalMicrophone();
          if (!stream) {
            cleanupAllMediaAndPeers();
            return false;
          }
        }

        const res = await apiFetch<{ meeting: GlobalMeetingState; slots?: MeetingSlotsSummary; sfuStatus?: MeetingSfuStatus }>('/api/meeting/start', {
          method: 'POST',
          body: JSON.stringify({
            meetingType: mType,
            title: opts?.title?.trim() || undefined,
            password: opts?.password?.trim() || undefined,
            displayName: userProfile?.displayName || session.displayName,
            avatarUrl: userProfile?.avatarUrl || undefined,
          }),
        });
        activeMeetingTypeRef.current = mType;
        setActiveMeetingType(mType);
        meetingRef.current = res.meeting;
        inMeetingRef.current = true;
        setMeeting(res.meeting);
        if (res.slots) setSlots(res.slots);
        if (res.sfuStatus) setSfuStatus(res.sfuStatus);
        setInMeeting(true);
        setIsMuted(false);
        setIsVideoMuted(!videoStarted);
        const initialStatus = recomputeRoomConnectionStatus(peerStatesRef.current, {
          inMeeting: true,
          hasLiveMic: hasLiveAudioTrack(stream),
          micErrorCode: 'NONE',
        });
        sendWsMessage({
          type: 'meeting:join',
          payload: { meetingType: mType, micState: 'MIC_ON', videoMuted: !videoStarted, connectionStatus: initialStatus },
        });
        await syncPeersWithParticipants(res.meeting);
        return true;
      } catch (err) {
        cleanupAllMediaAndPeers();
        setActionError(err instanceof Error ? err.message : 'Unable to start meeting');
        void refreshStatus();
        return false;
      } finally {
        setJoining(false);
      }
    },
    [
      acquireCombinedAudioVideo,
      acquireLocalMicrophone,
      cleanupAllMediaAndPeers,
      recomputeRoomConnectionStatus,
      refreshStatus,
      sendWsMessage,
      session,
      syncPeersWithParticipants,
      unlockAudioPlaybackContext,
      userProfile,
    ]
  );

  const joinMeeting = useCallback(
    async (password?: string, meetingType?: MeetingType): Promise<boolean> => {
      if (!session) return false;
      const mType: MeetingType = meetingType === 'VIDEO' ? 'VIDEO' : 'VOICE';
      setJoining(true);
      setActionError('');
      setCameraError('');
      unlockAudioPlaybackContext();
      try {
        let stream: MediaStream | null = null;
        let videoStarted = false;
        if (mType === 'VIDEO') {
          const media = await acquireCombinedAudioVideo();
          stream = media.audioStream;
          videoStarted = Boolean(media.videoStream);
          if (!stream || !media.videoStream) {
            cleanupAllMediaAndPeers();
            return false;
          }
        } else {
          stream = await acquireLocalMicrophone();
          if (!stream) {
            cleanupAllMediaAndPeers();
            return false;
          }
        }

        const res = await apiFetch<{ meeting: GlobalMeetingState; slots?: MeetingSlotsSummary; sfuStatus?: MeetingSfuStatus }>('/api/meeting/join', {
          method: 'POST',
          body: JSON.stringify({
            meetingType: mType,
            videoMuted: !videoStarted,
            password: password?.trim() || undefined,
            displayName: userProfile?.displayName || session.displayName,
            avatarUrl: userProfile?.avatarUrl || undefined,
          }),
        });
        activeMeetingTypeRef.current = mType;
        setActiveMeetingType(mType);
        meetingRef.current = res.meeting;
        inMeetingRef.current = true;
        setMeeting(res.meeting);
        if (res.slots) setSlots(res.slots);
        if (res.sfuStatus) setSfuStatus(res.sfuStatus);
        setInMeeting(true);
        setIsMuted(false);
        setIsVideoMuted(!videoStarted);
        const initialStatus = recomputeRoomConnectionStatus(peerStatesRef.current, {
          inMeeting: true,
          hasLiveMic: hasLiveAudioTrack(stream),
          micErrorCode: 'NONE',
        });
        sendWsMessage({
          type: 'meeting:join',
          payload: { meetingType: mType, micState: 'MIC_ON', videoMuted: !videoStarted, connectionStatus: initialStatus },
        });
        await syncPeersWithParticipants(res.meeting);
        return true;
      } catch (err) {
        cleanupAllMediaAndPeers();
        setActionError(err instanceof Error ? err.message : 'Unable to join meeting');
        void refreshStatus();
        return false;
      } finally {
        setJoining(false);
      }
    },
    [
      acquireCombinedAudioVideo,
      acquireLocalMicrophone,
      cleanupAllMediaAndPeers,
      recomputeRoomConnectionStatus,
      refreshStatus,
      sendWsMessage,
      session,
      syncPeersWithParticipants,
      unlockAudioPlaybackContext,
      userProfile,
    ]
  );

  const leaveMeeting = useCallback(async () => {
    const leavingType = activeMeetingTypeRef.current;
    cleanupAllMediaAndPeers();
    sendWsMessage({ type: 'meeting:leave', payload: { meetingType: leavingType } });
    try {
      const res = await apiFetch<{ meeting: GlobalMeetingState; slots?: MeetingSlotsSummary }>('/api/meeting/leave', {
        method: 'POST',
        body: JSON.stringify({ meetingType: leavingType }),
      });
      if (res.meeting) setMeeting(res.meeting);
      if (res.slots) setSlots(res.slots);
    } catch {
      void refreshStatus();
    }
  }, [cleanupAllMediaAndPeers, refreshStatus, sendWsMessage]);

  const endMeeting = useCallback(async (meetingType?: MeetingType) => {
    setActionError('');
    const targetType = meetingType || activeMeetingTypeRef.current;
    try {
      const res = await apiFetch<{ meeting: GlobalMeetingState; slots?: MeetingSlotsSummary }>('/api/meeting/end', {
        method: 'POST',
        body: JSON.stringify({ meetingType: targetType, reason: 'Ended by host or administrator' }),
      });
      if (targetType === activeMeetingTypeRef.current) {
        cleanupAllMediaAndPeers();
      }
      if (res.meeting) setMeeting(res.meeting);
      if (res.slots) setSlots(res.slots);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Unable to end meeting');
    }
  }, [cleanupAllMediaAndPeers]);

  const toggleMute = useCallback(async () => {
    const nextMuted = !isMutedRef.current;

    if (!nextMuted && !hasLiveAudioTrack(localStreamRef.current)) {
      const recovered = await acquireLocalMicrophone();
      if (!recovered) {
        setIsMuted(true);
        return;
      }
      const recoveredTrack = recovered.getAudioTracks()[0] || null;
      if (recoveredTrack) {
        recoveredTrack.enabled = true;
        for (const pc of peersRef.current.values()) {
          const sender = pc.getSenders().find((s) => s.track?.kind === 'audio' || !s.track);
          if (sender && typeof sender.replaceTrack === 'function') {
            await sender.replaceTrack(recoveredTrack).catch(() => undefined);
          }
          await configureVoiceSenderBitrate(pc);
        }
      }
    }

    setIsMuted(nextMuted);
    if (localStreamRef.current) {
      for (const track of localStreamRef.current.getAudioTracks()) {
        track.enabled = !nextMuted;
      }
    }
    if (nextMuted) setIsSpeaking(false);
    const micState = nextMuted ? 'MIC_MUTED' : 'MIC_ON';
    sendWsMessage({ type: 'meeting:mic', payload: { meetingType: activeMeetingTypeRef.current, micState, speaking: false } });
    try {
      const res = await apiFetch<{ meeting: GlobalMeetingState; slots?: MeetingSlotsSummary }>('/api/meeting/mic', {
        method: 'POST',
        body: JSON.stringify({ meetingType: activeMeetingTypeRef.current, micState }),
      });
      if (res.meeting) setMeeting(res.meeting);
      if (res.slots) setSlots(res.slots);
    } catch {
      // Non-fatal
    }
  }, [acquireLocalMicrophone, configureVoiceSenderBitrate, sendWsMessage]);

  const clearErrors = useCallback(() => {
    setActionError('');
    setMicPermissionError('');
    setCameraError('');
  }, []);

  // Real pc.getStats() voice telemetry polling (zero synthetic estimates)
  useEffect(() => {
    if (!inMeeting) {
      setRtcStats(emptyRtcTelemetry());
      return;
    }

    let cancelled = false;
    const sampleStats = async () => {
      const entries = Array.from(peersRef.current.entries());
      if (entries.length === 0) {
        if (!cancelled) setRtcStats(emptyRtcTelemetry());
        return;
      }

      let connectedPeers = 0;
      const rtts: number[] = [];
      const jitters: number[] = [];
      let totalLost = 0;
      let totalKbps = 0;
      let inboundAudioBytes = 0;
      let inboundVideoFrames = 0;
      let measuredBitrate = false;
      let detectedCodec: string | null = null;
      let detectedCandidateType: string | null = null;
      const nowMs = Date.now();

      for (const [peerId, pc] of entries) {
        if (pc.connectionState === 'connected') connectedPeers += 1;
        try {
          const report = await pc.getStats();
          const codecs = new Map<string, string>();
          const localCandidates = new Map<string, string>();
          let succeededLocalCandId: string | null = null;
          let pairRttSec: number | null = null;

          report.forEach((stat) => {
            if (stat.type === 'codec' && typeof stat.mimeType === 'string') {
              codecs.set(stat.id, stat.mimeType.replace(/^audio\//i, '').toUpperCase());
            } else if (stat.type === 'local-candidate' && typeof stat.candidateType === 'string') {
              localCandidates.set(stat.id, stat.candidateType);
            } else if (
              stat.type === 'candidate-pair' &&
              (stat.nominated || stat.state === 'succeeded')
            ) {
              if (typeof stat.currentRoundTripTime === 'number' && Number.isFinite(stat.currentRoundTripTime)) {
                pairRttSec = stat.currentRoundTripTime;
              }
              if (typeof stat.localCandidateId === 'string') {
                succeededLocalCandId = stat.localCandidateId;
              }
            }
          });

          if (pairRttSec !== null) rtts.push(pairRttSec * 1000);
          if (succeededLocalCandId && localCandidates.has(succeededLocalCandId)) {
            detectedCandidateType = localCandidates.get(succeededLocalCandId) || detectedCandidateType;
          }

          report.forEach((stat) => {
            if (stat.type === 'inbound-rtp' && stat.kind === 'audio') {
              if (typeof stat.jitter === 'number' && Number.isFinite(stat.jitter)) {
                jitters.push(stat.jitter * 1000);
              }
              if (typeof stat.packetsLost === 'number' && Number.isFinite(stat.packetsLost)) {
                totalLost += Math.max(0, stat.packetsLost);
              }
              if (typeof stat.codecId === 'string' && codecs.has(stat.codecId)) {
                detectedCodec = codecs.get(stat.codecId) || detectedCodec;
              }
              if (typeof stat.bytesReceived === 'number') {
                inboundAudioBytes += Math.max(0, stat.bytesReceived);
                const prev = statsPrevBytesRef.current.get(peerId);
                statsPrevBytesRef.current.set(peerId, { bytes: stat.bytesReceived, ts: nowMs });
                if (prev && nowMs > prev.ts && stat.bytesReceived >= prev.bytes) {
                  const dtSec = (nowMs - prev.ts) / 1000;
                  totalKbps += ((stat.bytesReceived - prev.bytes) * 8) / dtSec / 1000;
                  measuredBitrate = true;
                }
              }
            } else if (stat.type === 'inbound-rtp' && stat.kind === 'video') {
              if (typeof stat.framesDecoded === 'number' && Number.isFinite(stat.framesDecoded)) {
                inboundVideoFrames += Math.max(0, stat.framesDecoded);
              }
            } else if (
              stat.type === 'remote-inbound-rtp' &&
              stat.kind === 'audio' &&
              pairRttSec === null &&
              typeof stat.roundTripTime === 'number' &&
              Number.isFinite(stat.roundTripTime)
            ) {
              rtts.push(stat.roundTripTime * 1000);
            }
          });
        } catch {
          // Ignore getStats failures on closing peers
        }
      }

      if (cancelled) return;
      const avgRttMs = rtts.length > 0 ? Math.round((rtts.reduce((a, b) => a + b, 0) / rtts.length) * 10) / 10 : null;
      const jitterMs = jitters.length > 0 ? Math.round((jitters.reduce((a, b) => a + b, 0) / jitters.length) * 10) / 10 : null;
      setRtcStats({
        peerCount: entries.length,
        connectedPeers,
        avgRttMs,
        jitterMs,
        packetsLost: totalLost,
        bitrateKbps: measuredBitrate ? Math.round(totalKbps * 10) / 10 : null,
        inboundAudioBytes,
        inboundVideoFrames,
        codec: detectedCodec,
        candidateType: detectedCandidateType,
        updatedAt: new Date().toISOString(),
      });
    };

    void sampleStats();
    const id = window.setInterval(() => {
      void sampleStats();
    }, 2500);
    return () => {
      cancelled = true;
      window.clearInterval(id);
    };
  }, [inMeeting]);

  useEffect(() => {
    return () => {
      cleanupAllMediaAndPeers();
    };
  }, [cleanupAllMediaAndPeers]);

  return (
    <MeetingContext.Provider
      value={{
        meeting,
        slots,
        sfuStatus,
        activeMeetingType,
        access,
        accessByType,
        inMeeting,
        joining,
        isMuted,
        isVideoMuted,
        cameraPermissionState,
        cameraError,
        localVideoStream,
        remoteVideoStreams,
        isSpeaking,
        micTrackReady: hasLiveMicTrack,
        micActive: inMeeting && hasLiveMicTrack && !isMuted,
        remoteAudioBlocked,
        micPermissionError,
        micDiagnostics,
        speakerVolume,
        audioInputDevices,
        audioOutputDevices,
        selectedMicDeviceId,
        selectedSpeakerDeviceId,
        sinkIdSupported,
        roomConnectionStatus,
        rtcStats,
        actionError,
        peerStates,
        startMeeting,
        joinMeeting,
        leaveMeeting,
        endMeeting,
        toggleMute,
        toggleCamera,
        retryCameraPermission,
        setSpeakerVolume,
        selectMicDevice,
        selectSpeakerDevice,
        enableRemoteAudioPlayback,
        retryMicrophonePermission,
        refreshMicDiagnostics,
        refreshStatus,
        clearErrors,
      }}
    >
      {children}
      <div
        ref={audioContainerRef}
        className="fixed -left-[9999px] top-0 w-px h-px overflow-hidden opacity-0 pointer-events-none"
        aria-hidden="true"
      />
    </MeetingContext.Provider>
  );
}

export function useMeeting(): MeetingContextValue {
  const ctx = useContext(MeetingContext);
  if (!ctx) {
    throw new Error('useMeeting must be used inside MeetingProvider');
  }
  return ctx;
}

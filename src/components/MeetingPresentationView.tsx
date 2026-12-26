import React, { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  Camera,
  CameraOff,
  Grid,
  KeyRound,
  Maximize2,
  Mic,
  MicOff,
  Minimize2,
  PhoneOff,
  Radio,
  RefreshCw,
  Send,
  Shield,
  Users,
  Video,
  Volume2,
} from 'lucide-react';
import { useMeeting } from '../context/MeetingContext';
import { apiFetch } from '../lib/api';
import type { MeetingType } from '../types/trading';

function StreamVideo({
  stream,
  muted,
  className,
}: {
  stream: MediaStream | null;
  muted?: boolean;
  className?: string;
}) {
  const ref = useRef<HTMLVideoElement | null>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.srcObject = stream || null;
    if (stream) {
      el.play().catch(() => undefined);
    }
  }, [stream]);
  if (!stream) return null;
  return (
    <video
      ref={ref}
      autoPlay
      playsInline
      muted={muted}
      className={className}
    />
  );
}

interface MeetingPresentationViewProps {
  currentUserId: string;
  isAdmin: boolean;
}

export default function MeetingPresentationView({
  currentUserId,
  isAdmin,
}: MeetingPresentationViewProps) {
  const {
    meeting,
    slots,
    sfuStatus,
    activeMeetingType,
    accessByType,
    inMeeting,
    joining,
    isMuted,
    isVideoMuted,
    isSpeaking,
    cameraPermissionState,
    cameraError,
    micDiagnostics,
    remoteAudioBlocked,
    rtcStats,
    localVideoStream,
    remoteVideoStreams,
    startMeeting,
    joinMeeting,
    leaveMeeting,
    endMeeting,
    toggleMute,
    toggleCamera,
    retryCameraPermission,
    enableRemoteAudioPlayback,
    retryMicrophonePermission,
  } = useMeeting();

  const [layoutMode, setLayoutMode] = useState<'GALLERY' | 'SPEAKER'>('GALLERY');
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [inviteMsg, setInviteMsg] = useState('');
  const [retryingCamera, setRetryingCamera] = useState(false);
  const [slotPasswords, setSlotPasswords] = useState<Record<MeetingType, string>>({
    VOICE: '',
    VIDEO: '',
  });
  const containerRef = useRef<HTMLDivElement | null>(null);

  const isHost = Boolean(meeting && meeting.hostTraderId === currentUserId);
  const voiceSlot = slots?.VOICE;
  const videoSlot = slots?.VIDEO;

  const hasLocalLiveVideo = Boolean(
    localVideoStream && localVideoStream.getVideoTracks().some((t) => t.readyState === 'live' && t.enabled)
  );

  const toggleFullscreen = async () => {
    if (!containerRef.current) return;
    if (!document.fullscreenElement) {
      await containerRef.current.requestFullscreen?.().catch(() => undefined);
      setIsFullscreen(true);
    } else {
      await document.exitFullscreen?.().catch(() => undefined);
      setIsFullscreen(false);
    }
  };

  useEffect(() => {
    const onFs = () => setIsFullscreen(Boolean(document.fullscreenElement));
    document.addEventListener('fullscreenchange', onFs);
    return () => document.removeEventListener('fullscreenchange', onFs);
  }, []);

  const handleSendInvite = async (mType: MeetingType) => {
    setInviteMsg('');
    try {
      const res = await apiFetch<{ invitedCount: number }>('/api/meeting/invite', {
        method: 'POST',
        body: JSON.stringify({ meetingType: mType, audience: 'ALL' }),
      });
      setInviteMsg(`Sent in-app ${mType === 'VIDEO' ? 'Video Call' : 'Voice Call'} invite to ${res.invitedCount} trader(s).`);
    } catch (e) {
      setInviteMsg(e instanceof Error ? e.message : 'Unable to send invite.');
    }
  };

  const handleRetryCameraAndJoin = async () => {
    setRetryingCamera(true);
    try {
      const videoSlotLive = Boolean(videoSlot && (videoSlot.status === 'LIVE' || videoSlot.status === 'LOCKED'));
      const pw = slotPasswords.VIDEO?.trim() || undefined;
      if (!inMeeting) {
        if (videoSlotLive) {
          await joinMeeting(pw, 'VIDEO');
        } else {
          await startMeeting({ meetingType: 'VIDEO', password: pw });
        }
      } else {
        await retryCameraPermission();
      }
    } finally {
      setRetryingCamera(false);
    }
  };

  const remoteAudioLabel = remoteAudioBlocked
    ? 'BLOCKED — Tap Enable Audio'
    : rtcStats.inboundAudioBytes > 0
    ? `RECEIVING (${rtcStats.inboundAudioBytes} B)`
    : rtcStats.connectedPeers > 0
    ? 'NO INBOUND AUDIO PACKETS'
    : 'WAITING FOR PEER';

  const remoteAudioTone = remoteAudioBlocked
    ? 'text-[#F5D76E] border-[#F5D76E]/50 bg-[#1A1508]'
    : rtcStats.inboundAudioBytes > 0
    ? 'text-[#00D68F] border-[#00D68F]/40 bg-[#07140F]'
    : rtcStats.connectedPeers > 0
    ? 'text-[#FF4D5A] border-[#FF4D5A]/40 bg-[#1B0D10]'
    : 'text-[#A6A6A6] border-[#302719] bg-[#080808]';

  return (
    <div ref={containerRef} className="space-y-4">
      {/* Two Calling Options Only: Voice Call and Video Call */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
        {(['VOICE', 'VIDEO'] as MeetingType[]).map((slotType) => {
          const s = slotType === 'VOICE' ? voiceSlot : videoSlot;
          const isLive = s && (s.status === 'LIVE' || s.status === 'LOCKED');
          const isJoinedHere = inMeeting && activeMeetingType === slotType;
          const slotAccess = accessByType?.[slotType];
          const Icon = slotType === 'VIDEO' ? Video : Mic;
          const slotTitle = slotType === 'VIDEO' ? 'Video Call' : 'Voice Call';
          const slotPw = slotPasswords[slotType] || '';
          const requestingVideo = slotType === 'VIDEO' && cameraPermissionState === 'requesting';
          return (
            <div
              key={slotType}
              className={`rounded-lg border p-3.5 space-y-2.5 ${
                isJoinedHere
                  ? 'border-[#D4AF37] bg-[#14120B]'
                  : 'border-[#302719] bg-[#080808]'
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Icon className="w-4 h-4 text-[#D4AF37]" />
                  <span className="font-display font-bold text-sm text-[#F5F5F5]">
                    {slotTitle}
                  </span>
                </div>
                <span
                  className={`px-2 py-0.5 rounded border text-[10px] font-mono font-bold ${
                    s?.status === 'LOCKED'
                      ? 'border-[#F5D76E]/60 bg-[#F5D76E]/10 text-[#F5D76E]'
                      : isLive
                      ? 'border-[#00D68F]/50 bg-[#00D68F]/15 text-[#00D68F]'
                      : 'border-[#302719] bg-[#050505] text-[#A6A6A6]'
                  }`}
                >
                  {s?.status || 'OFFLINE'}
                </span>
              </div>
              <div className="text-[11px] font-mono text-[#A6A6A6]">
                {isLive
                  ? `${s?.totalActiveCount || 0}/${s?.maxParticipants || 50} participants · Host: ${s?.hostName || 'AH Host'}`
                  : slotType === 'VIDEO'
                  ? 'Camera permission is requested first before opening Video Call.'
                  : 'Voice-only call using microphone audio.'}
              </div>

              {!inMeeting && slotAccess?.requiresPassword && (
                <div className="relative">
                  <KeyRound className="w-3.5 h-3.5 text-[#D4AF37] absolute left-2.5 top-2" />
                  <input
                    type="password"
                    value={slotPw}
                    onChange={(e) =>
                      setSlotPasswords((prev) => ({ ...prev, [slotType]: e.target.value }))
                    }
                    placeholder={
                      slotAccess.passwordType === 'STAFF_PASSWORD'
                        ? `Enter ${slotTitle} Staff Password...`
                        : `Enter ${slotTitle} Room Password...`
                    }
                    className="w-full h-8 pl-8 pr-2.5 rounded border border-[#302719] bg-[#050505] text-[11px] font-mono text-[#F5F5F5] focus:outline-none focus:border-[#D4AF37]"
                  />
                </div>
              )}

              <div className="flex flex-wrap items-center gap-2">
                {!inMeeting &&
                  (isLive ? (
                    <button
                      type="button"
                      disabled={
                        joining ||
                        (slotAccess && !slotAccess.allowed) ||
                        (s?.status === 'LOCKED' && !isAdmin)
                      }
                      onClick={() => void joinMeeting(slotPw || undefined, slotType)}
                      className="h-8 px-3 rounded bg-[#D4AF37] hover:bg-[#F5D76E] text-[#050505] font-mono text-xs font-bold disabled:opacity-40 cursor-pointer inline-flex items-center gap-1.5"
                    >
                      <Icon className="w-3.5 h-3.5" />
                      <span>{requestingVideo ? 'Requesting Camera...' : `Join ${slotTitle}`}</span>
                    </button>
                  ) : (
                    <button
                      type="button"
                      disabled={joining || (slotAccess && !slotAccess.allowed)}
                      onClick={() =>
                        void startMeeting({
                          meetingType: slotType,
                          password: slotPw || undefined,
                        })
                      }
                      className="h-8 px-3 rounded border border-[#D4AF37]/60 bg-[#1A1710] hover:bg-[#D4AF37] hover:text-[#050505] text-[#F5D76E] font-mono text-xs font-bold disabled:opacity-40 cursor-pointer inline-flex items-center gap-1.5"
                    >
                      <Icon className="w-3.5 h-3.5" />
                      <span>{requestingVideo ? 'Requesting Camera...' : `Start ${slotTitle}`}</span>
                    </button>
                  ))}
                {isLive && (
                  <button
                    type="button"
                    onClick={() => void handleSendInvite(slotType)}
                    className="h-8 px-2.5 rounded border border-[#302719] bg-[#141414] hover:border-[#D4AF37] text-[#A6A6A6] hover:text-[#F5D76E] font-mono text-[11px] inline-flex items-center gap-1 cursor-pointer"
                  >
                    <Send className="w-3 h-3" />
                    Invite All
                  </button>
                )}
              </div>
            </div>
          );
        })}
      </div>

      {/* Camera Permission Required / Denied / Permanently Blocked Notice (Pre-Call & In-Call) */}
      {(cameraError || cameraPermissionState === 'denied' || cameraPermissionState === 'unavailable') && (
        <div className="rounded-lg border border-[#FF4D5A]/50 bg-[#1B0D10] p-3.5 text-xs font-mono space-y-2">
          <div className="flex items-start justify-between gap-2">
            <div className="space-y-1">
              <div className="font-bold text-[#FF4D5A] flex items-center gap-1.5">
                <CameraOff className="w-4 h-4 shrink-0" />
                <span>
                  {cameraPermissionState === 'denied'
                    ? 'CAMERA PERMISSION REQUIRED FOR VIDEO CALL'
                    : 'CAMERA UNAVAILABLE'}
                </span>
              </div>
              <p className="text-[#F5F5F5]/90 leading-relaxed">
                {cameraError ||
                  'Camera permission was denied or blocked. Enable Camera permission in your browser site settings before opening Video Call.'}
              </p>
              {cameraPermissionState === 'denied' && (
                <ul className="text-[11px] text-[#F5D76E]/90 list-disc list-inside space-y-0.5 pt-0.5">
                  <li>Browser Site Settings: Click the lock/tune icon next to the URL → Permissions → Camera → Allow.</li>
                  <li>Mobile / App Settings: Settings → Apps → Browser → Permissions → Camera → Allow.</li>
                </ul>
              )}
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2 pt-0.5">
            <button
              type="button"
              disabled={retryingCamera || joining}
              onClick={() => void handleRetryCameraAndJoin()}
              className="h-8 px-3 rounded bg-[#D4AF37] hover:bg-[#F5D76E] text-[#050505] text-[11px] font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${retryingCamera ? 'animate-spin' : ''}`} />
              <span>{inMeeting ? 'Retry Camera Permission' : 'Retry Video Call'}</span>
            </button>
            <span className="text-[10px] text-[#A6A6A6]">
              Voice Call remains available anytime without camera access.
            </span>
          </div>
        </div>
      )}

      {inviteMsg && (
        <div className="text-[11px] font-mono text-[#00D68F] bg-[#00D68F]/10 border border-[#00D68F]/30 rounded px-3 py-1.5">
          {inviteMsg}
        </div>
      )}

      {/* Honest SFU / TURN Capacity Notice */}
      {sfuStatus && (
        <div className="flex flex-wrap items-center gap-2 rounded border border-[#302719] bg-[#070707] px-3 py-2 text-[11px] font-mono text-[#A6A6A6]">
          <Shield className="w-3.5 h-3.5 text-[#D4AF37] shrink-0" />
          <span className="text-[#F5D76E] font-bold">{sfuStatus.mode}</span>
          <span>·</span>
          <span>TURN: {sfuStatus.turnConfigured ? 'CONFIGURED' : 'NOT CONFIGURED'}</span>
          <span>·</span>
          <span>{sfuStatus.note}</span>
        </div>
      )}

      {/* Explicit TURN / SFU Missing Warning for Cross-Network Mobile Calls */}
      {sfuStatus && !sfuStatus.turnConfigured && !sfuStatus.sfuConfigured && (
        <div className="flex items-start gap-2.5 rounded border border-[#FF4D5A]/50 bg-[#1B0D10] px-3 py-2.5 text-[11px] font-mono text-[#F5D76E]">
          <AlertTriangle className="w-4 h-4 text-[#FF4D5A] shrink-0 mt-0.5" />
          <div className="space-y-0.5">
            <div className="font-bold text-[#FF4D5A]">
              REAL-DEVICE CROSS-NETWORK WARNING: NO TURN / SFU RELAY CONFIGURED
            </div>
            <div className="text-[#D8C7C7]">
              STUN-only WebRTC P2P can fail across Wi-Fi ↔ 4G/5G or symmetric NAT firewalls. Configure server env vars{' '}
              <span className="text-[#F5D76E]">TURN_URL</span>,{' '}
              <span className="text-[#F5D76E]">TURN_USERNAME</span>,{' '}
              <span className="text-[#F5D76E]">TURN_CREDENTIAL</span> (or{' '}
              <span className="text-[#F5D76E]">LIVEKIT_*</span>) for production mobile delivery.
            </div>
          </div>
        </div>
      )}

      {/* Active Voice Call or Video Call Stage */}
      {inMeeting && meeting && (
        <div className="rounded-lg border border-[#D4AF37]/40 bg-[#050505] p-3.5 space-y-3">
          {/* Toolbar */}
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#302719] pb-2.5">
            <div className="flex flex-wrap items-center gap-2 text-xs font-mono">
              <span className="px-2 py-0.5 rounded bg-[#00D68F]/15 border border-[#00D68F]/40 text-[#00D68F] font-bold inline-flex items-center gap-1">
                <Radio className="w-3 h-3" />
                {activeMeetingType === 'VIDEO' ? 'VIDEO CALL LIVE' : 'VOICE CALL LIVE'}
              </span>
              <span className="text-[#A6A6A6] inline-flex items-center gap-1">
                <Users className="w-3 h-3 text-[#D4AF37]" />
                {meeting.totalActiveCount} active
              </span>
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                onClick={() => void toggleMute()}
                className={`h-8 px-2.5 rounded border text-[11px] font-mono inline-flex items-center gap-1 cursor-pointer ${
                  isMuted
                    ? 'border-[#FF4D5A]/60 text-[#FF4D5A]'
                    : 'border-[#00D68F]/60 text-[#00D68F]'
                }`}
              >
                {isMuted ? <MicOff className="w-3.5 h-3.5" /> : <Mic className="w-3.5 h-3.5" />}
                <span>{isMuted ? 'Unmute' : 'Mute'}</span>
              </button>

              {activeMeetingType === 'VIDEO' && (
                <button
                  type="button"
                  onClick={() => void toggleCamera()}
                  className={`h-8 px-2.5 rounded border text-[11px] font-mono inline-flex items-center gap-1 cursor-pointer ${
                    isVideoMuted
                      ? 'border-[#FF4D5A]/60 text-[#FF4D5A]'
                      : 'border-[#00D68F]/60 text-[#00D68F]'
                  }`}
                >
                  {isVideoMuted ? (
                    <CameraOff className="w-3.5 h-3.5" />
                  ) : (
                    <Camera className="w-3.5 h-3.5" />
                  )}
                  <span>{isVideoMuted ? 'Cam Off' : 'Cam On'}</span>
                </button>
              )}

              {activeMeetingType === 'VIDEO' && (
                <button
                  type="button"
                  onClick={() =>
                    setLayoutMode((m) => (m === 'GALLERY' ? 'SPEAKER' : 'GALLERY'))
                  }
                  className="h-8 px-2.5 rounded border border-[#302719] text-[#A6A6A6] hover:text-[#F5D76E] text-[11px] font-mono inline-flex items-center gap-1 cursor-pointer"
                >
                  <Grid className="w-3.5 h-3.5" />
                  <span>{layoutMode === 'GALLERY' ? 'Speaker View' : 'Gallery View'}</span>
                </button>
              )}

              <button
                type="button"
                onClick={() => void toggleFullscreen()}
                className="h-8 px-2 rounded border border-[#302719] text-[#A6A6A6] hover:text-[#F5D76E] cursor-pointer"
                title="Toggle fullscreen"
              >
                {isFullscreen ? (
                  <Minimize2 className="w-3.5 h-3.5" />
                ) : (
                  <Maximize2 className="w-3.5 h-3.5" />
                )}
              </button>

              <button
                type="button"
                onClick={() => void leaveMeeting()}
                className="h-8 px-2.5 rounded border border-[#FF4D5A]/60 bg-[#1B0D10] hover:bg-[#FF4D5A]/20 text-[#FF4D5A] text-[11px] font-mono font-bold inline-flex items-center gap-1 cursor-pointer"
              >
                <PhoneOff className="w-3.5 h-3.5" />
                <span>Leave Call</span>
              </button>

              {(isHost || isAdmin) && (
                <button
                  type="button"
                  onClick={() => void endMeeting()}
                  className="h-8 px-2.5 rounded bg-[#FF4D5A] hover:bg-[#FF6B76] text-[#050505] text-[11px] font-mono font-bold cursor-pointer"
                >
                  End Call
                </button>
              )}
            </div>
          </div>

          {/* Live Media Diagnostics Bar */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-2 text-[10px] font-mono">
            <div className="rounded border border-[#302719] bg-[#080808] px-2.5 py-2 space-y-1">
              <div className="text-[#8C836F]">CAMERA PERMISSION</div>
              <div className="flex items-center justify-between gap-1">
                <span
                  className={
                    cameraPermissionState === 'granted'
                      ? 'text-[#00D68F] font-bold'
                      : cameraPermissionState === 'denied' || cameraPermissionState === 'unavailable'
                      ? 'text-[#FF4D5A] font-bold'
                      : 'text-[#F5D76E]'
                  }
                >
                  {activeMeetingType === 'VOICE'
                    ? 'NOT REQUIRED (VOICE)'
                    : cameraPermissionState.toUpperCase()}
                </span>
                {activeMeetingType === 'VIDEO' &&
                  (cameraPermissionState === 'denied' ||
                    cameraPermissionState === 'unavailable') && (
                    <button
                      type="button"
                      onClick={() => void retryCameraPermission()}
                      className="px-1.5 py-0.5 rounded bg-[#D4AF37] text-[#050505] font-bold inline-flex items-center gap-0.5 cursor-pointer"
                    >
                      <RefreshCw className="w-2.5 h-2.5" />
                      Retry
                    </button>
                  )}
              </div>
            </div>

            <div className="rounded border border-[#302719] bg-[#080808] px-2.5 py-2 space-y-1">
              <div className="text-[#8C836F]">MIC PERMISSION</div>
              <div className="flex items-center justify-between gap-1">
                <span
                  className={
                    micDiagnostics.permissionState === 'granted'
                      ? 'text-[#00D68F] font-bold'
                      : micDiagnostics.permissionState === 'denied'
                      ? 'text-[#FF4D5A] font-bold'
                      : 'text-[#F5D76E]'
                  }
                >
                  {micDiagnostics.permissionState.toUpperCase()} ·{' '}
                  {isMuted ? 'MUTED' : isSpeaking ? 'SPEAKING' : 'OPEN'}
                </span>
                {micDiagnostics.permissionState !== 'granted' && (
                  <button
                    type="button"
                    onClick={() => void retryMicrophonePermission()}
                    className="px-1.5 py-0.5 rounded bg-[#D4AF37] text-[#050505] font-bold inline-flex items-center gap-0.5 cursor-pointer"
                  >
                    <RefreshCw className="w-2.5 h-2.5" />
                    Retry
                  </button>
                )}
              </div>
            </div>

            <div className={`rounded border px-2.5 py-2 space-y-1 ${remoteAudioTone}`}>
              <div className="text-[#8C836F]">REMOTE AUDIO</div>
              <div className="flex items-center justify-between gap-1">
                <span className="font-bold truncate">{remoteAudioLabel}</span>
                <button
                  type="button"
                  onClick={() => void enableRemoteAudioPlayback()}
                  className={`px-1.5 py-0.5 rounded font-bold inline-flex items-center gap-0.5 shrink-0 cursor-pointer ${
                    remoteAudioBlocked
                      ? 'bg-[#D4AF37] text-[#050505]'
                      : 'border border-[#302719] text-[#F5D76E] hover:border-[#D4AF37]'
                  }`}
                >
                  <Volume2 className="w-2.5 h-2.5" />
                  {remoteAudioBlocked ? 'ENABLE AUDIO' : 'Unlock'}
                </button>
              </div>
            </div>

            <div className="rounded border border-[#302719] bg-[#080808] px-2.5 py-2 space-y-1">
              <div className="text-[#8C836F]">VIDEO FRAMES / ICE</div>
              <div className="text-[#F5F5F5] font-bold truncate">
                {rtcStats.inboundVideoFrames} frames · {(rtcStats.candidateType || 'NONE').toUpperCase()} · {rtcStats.connectedPeers}/{rtcStats.peerCount} peers
              </div>
            </div>
          </div>

          {/* VIDEO CALL GALLERY / SPEAKER GRID */}
          {activeMeetingType === 'VIDEO' && (
            <div
              className={
                layoutMode === 'GALLERY'
                  ? 'grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3'
                  : 'grid grid-cols-1 gap-3'
              }
            >
              {meeting.participants.map((p) => {
                const isMe = p.traderId === currentUserId;
                const stream = isMe ? localVideoStream : remoteVideoStreams[p.traderId] || null;
                const showVideo = isMe
                  ? hasLocalLiveVideo
                  : Boolean(stream && !p.videoMuted);
                return (
                  <div
                    key={p.traderId}
                    className={`relative rounded-lg border overflow-hidden aspect-video bg-[#0B0B0B] flex items-center justify-center ${
                      p.speaking ? 'border-[#00D68F]' : 'border-[#302719]'
                    }`}
                  >
                    {showVideo ? (
                      <StreamVideo
                        stream={stream}
                        muted={isMe}
                        className="w-full h-full object-cover"
                      />
                    ) : (
                      <div className="flex flex-col items-center gap-1.5 text-[#A6A6A6]">
                        {p.avatarUrl ? (
                          <img
                            src={p.avatarUrl}
                            alt={p.displayName}
                            className="w-12 h-12 rounded-full object-cover border border-[#D4AF37]/60"
                          />
                        ) : (
                          <div className="w-12 h-12 rounded-full bg-[#1A1710] border border-[#D4AF37]/40 flex items-center justify-center font-display font-bold text-[#F5D76E]">
                            {(p.displayName || 'AH').slice(0, 2).toUpperCase()}
                          </div>
                        )}
                        <span className="text-[10px] font-mono">
                          {isMe && cameraPermissionState === 'denied'
                            ? 'Camera Permission Denied'
                            : 'Camera Off'}
                        </span>
                      </div>
                    )}
                    <div className="absolute top-2 left-2 right-2 flex items-center justify-between text-[9px] font-mono pointer-events-none">
                      <span className="px-1.5 py-0.5 rounded bg-[#050505]/75 text-[#D4AF37] border border-[#302719]">
                        {p.ahUid}
                      </span>
                      <span
                        className={`px-1.5 py-0.5 rounded bg-[#050505]/75 border border-[#302719] ${
                          p.connectionStatus === 'CONNECTED'
                            ? 'text-[#00D68F]'
                            : p.connectionStatus === 'FAILED'
                            ? 'text-[#FF4D5A]'
                            : 'text-[#F5D76E]'
                        }`}
                      >
                        {p.connectionStatus}
                      </span>
                    </div>
                    <div className="absolute bottom-2 left-2 right-2 flex items-center justify-between text-[10px] font-mono bg-[#050505]/75 rounded px-2 py-1">
                      <span className="text-[#F5F5F5] truncate">
                        {p.displayName} {isMe ? '(You)' : ''} {p.isHost ? '· HOST' : ''}
                      </span>
                      <span
                        className={
                          p.micState === 'MIC_ON' ? 'text-[#00D68F]' : 'text-[#FF4D5A]'
                        }
                      >
                        {p.micState === 'MIC_ON' ? 'MIC ON' : 'MUTED'}
                      </span>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

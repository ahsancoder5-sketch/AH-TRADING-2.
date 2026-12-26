import React from 'react';
import { Mic, MicOff, PhoneOff, Radio, Users, Volume2, VolumeX } from 'lucide-react';
import { useMeeting } from '../context/MeetingContext';

interface FloatingMeetingBarProps {
  currentUserId: string;
  isAdmin: boolean;
  onOpenMeeting: () => void;
}

export default function FloatingMeetingBar({
  currentUserId,
  isAdmin,
  onOpenMeeting,
}: FloatingMeetingBarProps) {
  const {
    meeting,
    activeMeetingType,
    inMeeting,
    isMuted,
    isSpeaking,
    micTrackReady,
    micActive,
    remoteAudioBlocked,
    roomConnectionStatus,
    speakerVolume,
    setSpeakerVolume,
    enableRemoteAudioPlayback,
    toggleMute,
    leaveMeeting,
    endMeeting,
  } = useMeeting();

  if (!inMeeting || !meeting || (meeting.status !== 'LIVE' && meeting.status !== 'LOCKED')) return null;

  const isHost = meeting.hostTraderId === currentUserId;
  const isAudioFailed = roomConnectionStatus === 'FAILED' || !micTrackReady;
  const isAudioConnecting =
    !isAudioFailed && (roomConnectionStatus === 'CONNECTING' || roomConnectionStatus === 'RECONNECTING');

  return (
    <div
      className={`fixed bottom-3 right-3 z-40 max-w-[calc(100vw-1.5rem)] rounded-lg border bg-[#0D0D0D]/95 backdrop-blur-md shadow-2xl px-3.5 py-2.5 flex flex-wrap items-center gap-3 text-xs font-mono ${
        isAudioFailed ? 'border-[#FF4D5A]' : 'border-[#D4AF37]'
      }`}
    >
      <button
        type="button"
        onClick={onOpenMeeting}
        className="flex items-center gap-2 text-left cursor-pointer hover:opacity-90"
      >
        <span className="relative flex h-2.5 w-2.5 shrink-0">
          {!isAudioFailed && (
            <span
              className={`animate-ping absolute inline-flex h-full w-full rounded-full opacity-75 ${
                isAudioConnecting ? 'bg-[#F5D76E]' : 'bg-[#00D68F]'
              }`}
            />
          )}
          <span
            className={`relative inline-flex rounded-full h-2.5 w-2.5 ${
              isAudioFailed
                ? 'bg-[#FF4D5A]'
                : isAudioConnecting
                ? 'bg-[#F5D76E]'
                : 'bg-[#00D68F]'
            }`}
          />
        </span>
        <div>
          <div className="flex items-center gap-1.5 text-[#F5D76E] font-bold">
            <Radio
              className={`w-3.5 h-3.5 ${
                isAudioFailed
                  ? 'text-[#FF4D5A]'
                  : isAudioConnecting
                  ? 'text-[#F5D76E]'
                  : 'text-[#00D68F]'
              }`}
            />
            <span>
              {isAudioFailed
                ? 'AUDIO FAILED'
                : isAudioConnecting
                ? `${activeMeetingType} ${roomConnectionStatus}`
                : `${activeMeetingType} LIVE`}
            </span>
            {!isAudioFailed && micActive && (
              <span className="text-[10px] text-[#00D68F]">
                · {isSpeaking ? 'SPEAKING' : 'MIC LIVE'}
              </span>
            )}
          </div>
          <div className="text-[10px] text-[#A6A6A6] flex items-center gap-1.5">
            <Users className="w-3 h-3 text-[#D4AF37]" />
            <span>{meeting.totalActiveCount} active</span>
            <span>·</span>
            <span className="truncate max-w-[140px]">Host: {meeting.hostName || 'AH Host'}</span>
          </div>
        </div>
      </button>

      <div className="flex items-center gap-1.5">
        {remoteAudioBlocked && (
          <button
            type="button"
            onClick={() => void enableRemoteAudioPlayback()}
            className="h-8 px-2.5 rounded bg-[#D4AF37] hover:bg-[#F5D76E] text-[#050505] font-bold inline-flex items-center gap-1 cursor-pointer"
          >
            <Volume2 className="w-3.5 h-3.5" />
            <span>Enable Audio</span>
          </button>
        )}

        <button
          type="button"
          onClick={() => void toggleMute()}
          className={`h-8 px-2.5 rounded border inline-flex items-center gap-1 cursor-pointer ${
            isMuted || !micTrackReady
              ? 'border-[#FF4D5A]/60 bg-[#FF4D5A]/15 text-[#FF4D5A]'
              : 'border-[#00D68F]/60 bg-[#00D68F]/15 text-[#00D68F]'
          }`}
        >
          {isMuted || !micTrackReady ? <MicOff className="w-3.5 h-3.5" /> : <Mic className="w-3.5 h-3.5" />}
          <span>{isMuted || !micTrackReady ? 'UNMUTE' : 'MUTE'}</span>
        </button>

        <button
          type="button"
          onClick={() => setSpeakerVolume(speakerVolume > 0 ? 0 : 0.9)}
          title={speakerVolume > 0 ? 'Mute speaker output' : 'Unmute speaker output'}
          className="h-8 px-2 rounded border border-[#302719] bg-[#141414] hover:border-[#D4AF37] text-[#F5D76E] inline-flex items-center cursor-pointer"
        >
          {speakerVolume <= 0 ? (
            <VolumeX className="w-3.5 h-3.5 text-[#FF4D5A]" />
          ) : (
            <Volume2 className="w-3.5 h-3.5 text-[#00D68F]" />
          )}
        </button>

        <button
          type="button"
          onClick={onOpenMeeting}
          className="h-8 px-2.5 rounded border border-[#302719] bg-[#141414] hover:border-[#D4AF37] text-[#F5F5F5] cursor-pointer"
        >
          Room
        </button>

        <button
          type="button"
          onClick={() => void leaveMeeting()}
          title="Leave Meeting"
          className="h-8 px-2.5 rounded border border-[#FF4D5A]/50 bg-[#1B0D10] hover:bg-[#FF4D5A]/20 text-[#FF4D5A] inline-flex items-center gap-1 cursor-pointer"
        >
          <PhoneOff className="w-3.5 h-3.5" />
          <span>Leave</span>
        </button>

        {(isHost || isAdmin) && (
          <button
            type="button"
            onClick={() => void endMeeting()}
            className="h-8 px-2.5 rounded bg-[#FF4D5A] hover:bg-[#FF6B76] text-[#050505] font-bold cursor-pointer"
          >
            End
          </button>
        )}
      </div>
    </div>
  );
}

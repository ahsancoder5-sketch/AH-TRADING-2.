import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  Bell,
  Camera,
  Check,
  CheckCircle2,
  Copy,
  KeyRound,
  Lock,
  Mail,
  MessageCircle,
  RefreshCw,
  ShieldCheck,
  User,
  X,
} from 'lucide-react';
import { getAuthHeaders, setSessionToken } from '../../lib/api';
import type { VipMember } from '../../types/trading';

interface WelcomeCandle {
  time: number;
  open: number;
  high: number;
  low: number;
  close: number;
}

interface AuthSessionUser {
  sub: string;
  role: 'TRADER' | 'ADMIN';
  displayName: string;
}

interface WelcomeAuthFlowProps {
  notice?: string;
  onAuthenticated: (session: AuthSessionUser, member?: VipMember, appAccessPasswordEnabled?: boolean) => void;
}

interface InAppSecurityNotification {
  id: string;
  otpId: string;
  purpose: string;
  purposeLabel: string;
  maskedEmail: string;
  code: string | null;
  format: 'ALPHA4' | 'NUMERIC6';
  status: 'ACTIVE' | 'VERIFIED' | 'EXPIRED' | 'INVALIDATED';
  createdAt: string;
  expiresAt: string;
  remainingSec: number;
  read: boolean;
}

type AuthScreen = 'WELCOME' | 'CHOOSE' | 'REGISTER' | 'LOGIN' | 'FORGOT' | 'RESET_TOKEN';
type AiTaskId =
  | 'welcome_assistant'
  | 'registration_guidance'
  | 'login_troubleshooting'
  | 'account_support'
  | 'account_recovery_assistance';

const WHATSAPP_URL =
  'https://wa.me/923354127737?text=Please%20help%20me%20recover%20my%20AH%20TRADING%20account.';
const GMAIL_SUPPORT_URL =
  'mailto:ahsanhayatbhadroo@gmail.com?subject=AH%20TRADING%20ACCOUNT%20RECOVERY';

function checkPasswordRules(pw: string) {
  const letters = (pw.match(/[a-zA-Z]/g) || []).length;
  const digits = (pw.match(/\d/g) || []).length;
  const special = /[^a-zA-Z0-9\s]/.test(pw);
  return {
    minLength: pw.length >= 10,
    minLetters: letters >= 6,
    minDigits: digits >= 3,
    hasSpecial: special,
    allOk: pw.length >= 10 && letters >= 6 && digits >= 3 && special,
  };
}

function buildIllustrativeCandles(count = 44): WelcomeCandle[] {
  const out: WelcomeCandle[] = [];
  let price = 2642;
  const nowSec = Math.floor(Date.now() / 1000);
  for (let i = 0; i < count; i += 1) {
    const wave = Math.sin(i * 0.42) * 5.2 + Math.cos(i * 0.19) * 3.1;
    const open = price;
    const close = Number((open + wave * 0.45 + (i % 3 === 0 ? 1.8 : -0.9)).toFixed(2));
    const high = Number((Math.max(open, close) + 1.8 + Math.abs(Math.sin(i * 1.1)) * 2.4).toFixed(2));
    const low = Number((Math.min(open, close) - 1.6 - Math.abs(Math.cos(i * 0.9)) * 2.2).toFixed(2));
    out.push({ time: nowSec - (count - i) * 900, open, high, low, close });
    price = close;
  }
  return out;
}

/**
 * Full-bleed golden animated candlestick visual matching AH TRADING's obsidian & gold aesthetic.
 * Every candle is strictly golden. Uses real live feed when authorized & available;
 * clearly discloses illustrative animation otherwise.
 */
function GoldenCandlestickBackdrop({ liveCandles, isLive }: { liveCandles: WelcomeCandle[]; isLive: boolean }) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const candles = useMemo(
    () => (isLive && liveCandles.length >= 16 ? liveCandles : buildIllustrativeCandles(48)),
    [isLive, liveCandles]
  );

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const prefersReduced =
      typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    let rafId = 0;
    let start = performance.now();

    const draw = (now: number) => {
      const rect = canvas.getBoundingClientRect();
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const w = Math.max(300, Math.floor(rect.width));
      const h = Math.max(240, Math.floor(rect.height));
      if (canvas.width !== w * dpr || canvas.height !== h * dpr) {
        canvas.width = w * dpr;
        canvas.height = h * dpr;
      }
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, w, h);

      // Subtle architectural grid
      ctx.strokeStyle = 'rgba(212, 175, 55, 0.08)';
      ctx.lineWidth = 1;
      for (let i = 1; i < 6; i += 1) {
        const y = Math.floor((h / 6) * i) + 0.5;
        ctx.beginPath();
        ctx.moveTo(0, y);
        ctx.lineTo(w, y);
        ctx.stroke();
      }
      for (let i = 1; i < 8; i += 1) {
        const x = Math.floor((w / 8) * i) + 0.5;
        ctx.beginPath();
        ctx.moveTo(x, 0);
        ctx.lineTo(x, h);
        ctx.stroke();
      }

      const elapsed = prefersReduced ? 0 : (now - start) / 1000;
      const count = candles.length;
      const step = w / (count + 2);
      const bodyWidth = Math.max(4, Math.min(18, step * 0.58));

      let minP = Infinity;
      let maxP = -Infinity;
      for (const c of candles) {
        if (c.low < minP) minP = c.low;
        if (c.high > maxP) maxP = c.high;
      }
      const pad = Math.max(0.5, (maxP - minP) * 0.14);
      minP -= pad;
      maxP += pad;
      const range = Math.max(1e-4, maxP - minP);
      const toY = (p: number) => h - 28 - ((p - minP) / range) * (h - 60);

      // Golden EMA-style ribbon line behind candles
      ctx.beginPath();
      ctx.strokeStyle = 'rgba(245, 215, 110, 0.28)';
      ctx.lineWidth = 1.5;
      candles.forEach((c, idx) => {
        const x = (idx + 1.5) * step;
        const drift = isLive ? 0 : Math.sin(elapsed * 0.7 + idx * 0.35) * 1.4;
        const y = toY(c.close + drift);
        if (idx === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      });
      ctx.stroke();

      // Draw ALL candles in golden shades (never red/green!)
      candles.forEach((c, idx) => {
        const x = (idx + 1.5) * step;
        const pulse = isLive ? 0 : Math.sin(elapsed * 1.2 + idx * 0.45) * 0.85;
        const o = c.open + pulse * 0.4;
        const cl = c.close + pulse;
        const hi = Math.max(c.high, o, cl) + Math.abs(pulse) * 0.3;
        const lo = Math.min(c.low, o, cl) - Math.abs(pulse) * 0.2;

        const yHi = toY(hi);
        const yLo = toY(lo);
        const yO = toY(o);
        const yC = toY(cl);
        const top = Math.min(yO, yC);
        const bodyH = Math.max(3, Math.abs(yC - yO));
        const bullish = cl >= o;

        // Golden wick
        ctx.strokeStyle = bullish ? 'rgba(245, 215, 110, 0.75)' : 'rgba(184, 146, 38, 0.65)';
        ctx.lineWidth = 1.4;
        ctx.beginPath();
        ctx.moveTo(x, yHi);
        ctx.lineTo(x, yLo);
        ctx.stroke();

        // Golden body
        if (bullish) {
          const grad = ctx.createLinearGradient(0, top, 0, top + bodyH);
          grad.addColorStop(0, '#F5D76E');
          grad.addColorStop(1, '#D4AF37');
          ctx.fillStyle = grad;
          ctx.fillRect(x - bodyWidth / 2, top, bodyWidth, bodyH);
        } else {
          ctx.fillStyle = 'rgba(166, 128, 30, 0.82)';
          ctx.fillRect(x - bodyWidth / 2, top, bodyWidth, bodyH);
          ctx.strokeStyle = '#D4AF37';
          ctx.lineWidth = 1;
          ctx.strokeRect(x - bodyWidth / 2, top, bodyWidth, bodyH);
        }

        // Subtle golden glow on latest candle
        if (idx === count - 1) {
          ctx.save();
          ctx.shadowColor = 'rgba(245, 215, 110, 0.65)';
          ctx.shadowBlur = 14;
          ctx.fillStyle = '#F5D76E';
          ctx.fillRect(x - bodyWidth / 2, top, bodyWidth, bodyH);
          ctx.restore();
        }
      });

      if (!prefersReduced) {
        rafId = requestAnimationFrame(draw);
      }
    };

    rafId = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(rafId);
  }, [candles, isLive]);

  return (
    <canvas
      ref={canvasRef}
      aria-label={isLive ? 'Live golden candlestick market chart' : 'Illustrative golden candlestick animation'}
      className="w-full h-full block"
    />
  );
}

export default function WelcomeAuthFlow({ notice, onAuthenticated }: WelcomeAuthFlowProps) {
  const [screen, setScreen] = useState<AuthScreen>('WELCOME');
  const [liveCandles, setLiveCandles] = useState<WelcomeCandle[]>([]);
  const [isLiveFeed, setIsLiveFeed] = useState(false);
  const [otpFormat, setOtpFormat] = useState<'ALPHA4' | 'NUMERIC6'>('ALPHA4');

  // In-app AH Security Notifications (channel ID kept strictly in memory only)
  const notifChannelRef = useRef<string>('');
  const [notifications, setNotifications] = useState<InAppSecurityNotification[]>([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [notifOpen, setNotifOpen] = useState(false);
  const [copiedNotifId, setCopiedNotifId] = useState<string | null>(null);

  // Shared UI messages
  const [error, setError] = useState<string | null>(notice || null);
  const [info, setInfo] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  // Registration 7-step state
  const [regStep, setRegStep] = useState(1);
  const [regEmail, setRegEmail] = useState('');
  const [regOtpId, setRegOtpId] = useState('');
  const [regOtpCode, setRegOtpCode] = useState('');
  const [regMaskedEmail, setRegMaskedEmail] = useState('');
  const [regDeliveryStatus, setRegDeliveryStatus] = useState('');
  const [regRemainingHour, setRegRemainingHour] = useState<number | null>(null);
  const [regGrantToken, setRegGrantToken] = useState('');
  const [regPassword, setRegPassword] = useState('');
  const [regConfirmPassword, setRegConfirmPassword] = useState('');
  const [regAvatarUrl, setRegAvatarUrl] = useState('');
  const [regAvatarMeta, setRegAvatarMeta] = useState<{ width: number; height: number; sizeBytes: number } | null>(null);
  const [regDisplayName, setRegDisplayName] = useState('');
  const [regAccessChoice, setRegAccessChoice] = useState<'NONE' | 'ENABLE'>('NONE');
  const [regAccessPassword, setRegAccessPassword] = useState('');
  const [regCreatedUid, setRegCreatedUid] = useState('');
  const [regCountdown, setRegCountdown] = useState(0);
  const fileRef = useRef<HTMLInputElement | null>(null);

  // Login state
  const [loginEmail, setLoginEmail] = useState('');
  const [loginPassword, setLoginPassword] = useState('');
  const [loginRememberMe, setLoginRememberMe] = useState(true);
  const [loginChallengeId, setLoginChallengeId] = useState('');
  const [loginOtpCode, setLoginOtpCode] = useState('');
  const [loginMaskedEmail, setLoginMaskedEmail] = useState('');
  const [loginDeliveryStatus, setLoginDeliveryStatus] = useState('');
  const [loginCountdown, setLoginCountdown] = useState(0);

  // Forgot / Recovery state
  const [recAhUid, setRecAhUid] = useState('');
  const [recEmail, setRecEmail] = useState('');
  const [recPhone, setRecPhone] = useState('');
  const [recDisplayName, setRecDisplayName] = useState('');
  const [recReason, setRecReason] = useState('');
  const [recNewEmail, setRecNewEmail] = useState('');
  const [recSubmittedId, setRecSubmittedId] = useState('');

  // Recovery token redemption state
  const [recoveryToken, setRecoveryToken] = useState('');
  const [recoveryMeta, setRecoveryMeta] = useState<{ ahUid?: string; displayName?: string } | null>(null);
  const [resetNewPw, setResetNewPw] = useState('');
  const [resetConfirmPw, setResetConfirmPw] = useState('');

  // LOGIN + SIGN-IN AI Assistant drawer
  const [assistantOpen, setAssistantOpen] = useState(false);
  const [assistantInput, setAssistantInput] = useState('');
  const [assistantReply, setAssistantReply] = useState('');
  const [assistantMeta, setAssistantMeta] = useState('');
  const [assistantBusy, setAssistantBusy] = useState(false);
  const [assistantError, setAssistantError] = useState('');

  const buildChannelHeaders = (extra?: Record<string, string>): Record<string, string> => {
    const headers: Record<string, string> = { ...(extra || {}) };
    if (notifChannelRef.current) {
      headers['X-AH-Notif-Channel'] = notifChannelRef.current;
    }
    return headers;
  };

  const refreshNotifications = async () => {
    try {
      const res = await fetch('/api/identity/notifications', {
        method: 'GET',
        credentials: 'same-origin',
        cache: 'no-store',
        headers: buildChannelHeaders({ Accept: 'application/json' }),
      });
      if (!res.ok) return;
      const data = (await res.json()) as {
        ok?: boolean;
        channelId?: string;
        unreadCount?: number;
        notifications?: InAppSecurityNotification[];
      };
      if (typeof data.channelId === 'string' && data.channelId) {
        notifChannelRef.current = data.channelId;
      }
      if (Array.isArray(data.notifications)) {
        setNotifications(data.notifications);
      }
      if (typeof data.unreadCount === 'number') {
        setUnreadCount(data.unreadCount);
      }
    } catch {
      // non-fatal background refresh
    }
  };

  const markNotificationsRead = async () => {
    try {
      await fetch('/api/identity/notifications/mark-read', {
        method: 'POST',
        credentials: 'same-origin',
        headers: buildChannelHeaders({ 'Content-Type': 'application/json' }),
      });
      setUnreadCount(0);
      setNotifications((prev) => prev.map((n) => ({ ...n, read: true })));
    } catch {
      // ignore
    }
  };

  const handleToggleNotifications = () => {
    setNotifOpen((prev) => {
      const next = !prev;
      if (next) {
        void (async () => {
          await refreshNotifications();
          await markNotificationsRead();
        })();
      }
      return next;
    });
  };

  const handleCopyCode = async (id: string, code: string) => {
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(code);
      } else {
        const el = document.createElement('textarea');
        el.value = code;
        el.style.position = 'fixed';
        el.style.opacity = '0';
        document.body.appendChild(el);
        el.select();
        document.execCommand('copy');
        document.body.removeChild(el);
      }
      setCopiedNotifId(id);
      setTimeout(() => setCopiedNotifId((cur) => (cur === id ? null : cur)), 1600);
    } catch {
      // ignore clipboard error
    }
  };

  useEffect(() => {
    fetch('/api/identity/public-config')
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (!d) return;
        if (d.otpFormat === 'ALPHA4' || d.otpFormat === 'NUMERIC6') setOtpFormat(d.otpFormat);
      })
      .catch(() => {});

    fetch('/api/identity/welcome-candles')
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (d?.live && Array.isArray(d.candles) && d.candles.length >= 16) {
          setLiveCandles(d.candles);
          setIsLiveFeed(true);
        } else {
          setIsLiveFeed(false);
        }
      })
      .catch(() => setIsLiveFeed(false));

    void refreshNotifications();

    // Check URL for recovery token
    const params = new URLSearchParams(window.location.search);
    const tok = params.get('recoveryToken');
    if (tok) {
      setRecoveryToken(tok);
      setScreen('RESET_TOKEN');
      fetch(`/api/identity/recovery/check-token?token=${encodeURIComponent(tok)}`)
        .then((r) => r.json())
        .then((d) => {
          if (d?.ok) {
            setRecoveryMeta({ ahUid: d.ahUid, displayName: d.displayName });
          } else {
            setError(d?.error || 'Recovery link is invalid or expired.');
          }
        })
        .catch(() => setError('Unable to verify recovery link.'));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Live 1-second countdown ticker for active in-app notifications
  const hasActiveNotif = notifications.some((n) => n.status === 'ACTIVE' && n.remainingSec > 0);
  useEffect(() => {
    if (!hasActiveNotif) return;
    const t = setInterval(() => {
      const now = Date.now();
      setNotifications((prev) =>
        prev.map((n) => {
          if (n.status !== 'ACTIVE') return n;
          const rem = Math.max(0, Math.ceil((Date.parse(n.expiresAt) - now) / 1000));
          if (rem <= 0) {
            return { ...n, remainingSec: 0, status: 'EXPIRED', code: null };
          }
          return { ...n, remainingSec: rem };
        })
      );
    }, 1000);
    return () => clearInterval(t);
  }, [hasActiveNotif]);

  // Background poll while popup open or an active notification exists
  useEffect(() => {
    if (!notifOpen && !hasActiveNotif) return;
    const t = setInterval(() => {
      void refreshNotifications();
    }, 5000);
    return () => clearInterval(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [notifOpen, hasActiveNotif]);

  // Countdown timers (119s OTP validity)
  useEffect(() => {
    if (regCountdown <= 0) return;
    const t = setTimeout(() => setRegCountdown((c) => Math.max(0, c - 1)), 1000);
    return () => clearTimeout(t);
  }, [regCountdown]);

  useEffect(() => {
    if (loginCountdown <= 0) return;
    const t = setTimeout(() => setLoginCountdown((c) => Math.max(0, c - 1)), 1000);
    return () => clearTimeout(t);
  }, [loginCountdown]);

  const clearAlerts = () => {
    setError(null);
    setInfo(null);
  };

  const activeAiTask: AiTaskId = useMemo(() => {
    if (screen === 'REGISTER') return 'registration_guidance';
    if (screen === 'LOGIN') return 'login_troubleshooting';
    if (screen === 'FORGOT' || screen === 'RESET_TOKEN') return 'account_recovery_assistance';
    return 'welcome_assistant';
  }, [screen]);

  const handleAskAssistant = async (e: React.FormEvent) => {
    e.preventDefault();
    const q = assistantInput.trim();
    if (!q) return;
    setAssistantBusy(true);
    setAssistantError('');
    setAssistantReply('');
    setAssistantMeta('');
    try {
      const res = await fetch('/api/identity/ai-assist', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ task: activeAiTask, message: q }),
      });
      const data = await res.json();
      if (!res.ok || !data?.ok) {
        setAssistantError(data?.error || 'LOGIN + SIGN-IN AI is currently unavailable.');
        return;
      }
      setAssistantReply(data.reply || '');
      if (data.actualProviderName || data.actualModelId) {
        setAssistantMeta(
          `${data.actualProviderName || ''}${data.actualModelId ? ` · ${data.actualModelId}` : ''}${data.latencyMs ? ` · ${data.latencyMs}ms` : ''}`
        );
      }
    } catch {
      setAssistantError('Unable to reach LOGIN + SIGN-IN AI right now.');
    } finally {
      setAssistantBusy(false);
    }
  };

  // --- REGISTRATION HANDLERS ---
  const requestRegOtp = async () => {
    clearAlerts();
    setBusy(true);
    try {
      const res = await fetch('/api/identity/register/otp/request', {
        method: 'POST',
        credentials: 'same-origin',
        headers: buildChannelHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({ email: regEmail }),
      });
      const data = await res.json();
      if (!res.ok || !data?.ok) {
        setError(data?.error || 'Could not request verification code.');
        return;
      }
      if (typeof data.channelId === 'string' && data.channelId) {
        notifChannelRef.current = data.channelId;
      }
      setRegOtpId(data.otpId);
      setRegMaskedEmail(data.maskedEmail);
      setRegDeliveryStatus(data.deliveryStatus);
      setRegRemainingHour(typeof data.remainingInWindow === 'number' ? data.remainingInWindow : null);
      setRegCountdown(data.expiresInSec || 119);
      setRegStep(2);
      await refreshNotifications();
      if (data.deliveryStatus === 'DELIVERED_IN_APP') {
        setInfo(
          'Your 4-letter verification code has been delivered to the AH Security Notifications bell at the top of this screen. (In-app delivery only — does not prove Gmail ownership.)'
        );
      } else {
        setError(`Could not deliver in-app OTP (${data.deliveryStatus || 'ERROR'}).`);
      }
    } catch {
      setError('Network error while requesting verification code.');
    } finally {
      setBusy(false);
    }
  };

  const verifyRegOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    clearAlerts();
    setBusy(true);
    try {
      const res = await fetch('/api/identity/register/otp/verify', {
        method: 'POST',
        credentials: 'same-origin',
        headers: buildChannelHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({ otpId: regOtpId, email: regEmail, code: regOtpCode }),
      });
      const data = await res.json();
      if (!res.ok || !data?.ok) {
        setError(data?.error || 'Invalid verification code.');
        return;
      }
      setRegGrantToken(data.verificationGrantToken);
      setInfo('In-app verification code confirmed.');
      setRegStep(3);
      await refreshNotifications();
    } catch {
      setError('Network error while verifying code.');
    } finally {
      setBusy(false);
    }
  };

  const handleAvatarUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    clearAlerts();
    if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type)) {
      setError('Only PNG, JPEG, or WEBP images are allowed.');
      return;
    }
    if (file.size > 5 * 1024 * 1024) {
      setError('Profile picture must be under 5 MB.');
      return;
    }
    setBusy(true);
    try {
      const fd = new FormData();
      fd.append('file', file);
      const res = await fetch('/api/identity/register/avatar', { method: 'POST', body: fd });
      const data = await res.json();
      if (!res.ok || !data?.ok) {
        setError(data?.error || 'Image upload failed.');
        return;
      }
      setRegAvatarUrl(data.avatarUrl);
      setRegAvatarMeta({ width: data.width, height: data.height, sizeBytes: data.sizeBytes });
      setInfo(`Profile picture validated (${data.width}×${data.height}px).`);
    } catch {
      setError('Network error uploading profile picture.');
    } finally {
      setBusy(false);
      if (fileRef.current) fileRef.current.value = '';
    }
  };

  const completeRegistration = async (enableAccessPassword: boolean) => {
    clearAlerts();
    setBusy(true);
    try {
      const res = await fetch('/api/identity/register/complete', {
        method: 'POST',
        credentials: 'same-origin',
        headers: buildChannelHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({
          verificationGrantToken: regGrantToken,
          email: regEmail,
          password: regPassword,
          confirmPassword: regConfirmPassword,
          displayName: regDisplayName.trim(),
          avatarUrl: regAvatarUrl,
          appAccessPasswordEnabled: enableAccessPassword,
          appAccessPassword: enableAccessPassword ? regAccessPassword : '',
          rememberMe: true,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data?.ok) {
        setError(data?.error || 'Could not create account.');
        return;
      }
      setRegCreatedUid(data.ahUid);
      setSessionToken(data.token);
      setNotifOpen(false);
      setRegStep(7);
      setTimeout(() => {
        onAuthenticated(data.session, data.member, Boolean(data.appAccessPasswordEnabled));
      }, 1400);
    } catch {
      setError('Network error completing account creation.');
    } finally {
      setBusy(false);
    }
  };

  // --- LOGIN HANDLERS ---
  const handleLoginCredentials = async (e: React.FormEvent) => {
    e.preventDefault();
    clearAlerts();
    setBusy(true);
    try {
      const res = await fetch('/api/identity/login/credentials', {
        method: 'POST',
        credentials: 'same-origin',
        headers: buildChannelHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({ email: loginEmail, password: loginPassword, rememberMe: loginRememberMe }),
      });
      const data = await res.json();
      if (!res.ok || !data?.ok) {
        setError(data?.error || 'Invalid email or password.');
        return;
      }
      if (typeof data.channelId === 'string' && data.channelId) {
        notifChannelRef.current = data.channelId;
      }
      setLoginChallengeId(data.loginChallengeId);
      setLoginMaskedEmail(data.maskedEmail);
      setLoginDeliveryStatus(data.deliveryStatus);
      setLoginCountdown(data.expiresInSec || 119);
      await refreshNotifications();
      if (data.deliveryStatus === 'DELIVERED_IN_APP') {
        setInfo(
          'Fresh login OTP delivered to the AH Security Notifications bell at the top of this screen. Expires in 119 seconds.'
        );
      } else {
        setError(`Credentials matched, but in-app OTP delivery failed (${data.deliveryStatus || 'ERROR'}).`);
      }
    } catch {
      setError('Network error during sign-in.');
    } finally {
      setBusy(false);
    }
  };

  const handleResendLoginOtp = async () => {
    clearAlerts();
    setBusy(true);
    try {
      const res = await fetch('/api/identity/login/otp/resend', {
        method: 'POST',
        credentials: 'same-origin',
        headers: buildChannelHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({ loginChallengeId }),
      });
      const data = await res.json();
      if (!res.ok || !data?.ok) {
        setError(data?.error || 'Could not resend OTP.');
        return;
      }
      setLoginDeliveryStatus(data.deliveryStatus);
      setLoginCountdown(data.expiresInSec || 119);
      await refreshNotifications();
      if (data.deliveryStatus === 'DELIVERED_IN_APP') {
        setInfo('A fresh login OTP is ready in the AH Security Notifications bell above.');
      } else {
        setError(`In-app OTP delivery failed (${data.deliveryStatus || 'ERROR'}).`);
      }
    } catch {
      setError('Network error resending OTP.');
    } finally {
      setBusy(false);
    }
  };

  const handleVerifyLoginOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    clearAlerts();
    setBusy(true);
    try {
      const res = await fetch('/api/identity/login/verify-otp', {
        method: 'POST',
        credentials: 'same-origin',
        headers: buildChannelHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({ loginChallengeId, code: loginOtpCode }),
      });
      const data = await res.json();
      if (!res.ok || !data?.ok) {
        setError(data?.error || 'Invalid login verification code.');
        return;
      }
      setSessionToken(data.token);
      setNotifOpen(false);
      onAuthenticated(data.session, data.member, Boolean(data.appAccessPasswordEnabled));
    } catch {
      setError('Network error verifying login OTP.');
    } finally {
      setBusy(false);
    }
  };

  // --- RECOVERY HANDLERS ---
  const handleSubmitRecovery = async (e: React.FormEvent) => {
    e.preventDefault();
    clearAlerts();
    setBusy(true);
    try {
      const res = await fetch('/api/identity/recovery/request', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ahUid: recAhUid,
          registeredEmail: recEmail,
          contactPhone: recPhone,
          displayName: recDisplayName,
          reason: recReason,
          newContactEmail: recNewEmail,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data?.ok) {
        setError(data?.error || 'Could not submit recovery request.');
        return;
      }
      setRecSubmittedId(data.requestId);
      setInfo(data.message);
    } catch {
      setError('Network error submitting recovery request.');
    } finally {
      setBusy(false);
    }
  };

  const handleCompleteResetToken = async (e: React.FormEvent) => {
    e.preventDefault();
    clearAlerts();
    setBusy(true);
    try {
      const res = await fetch('/api/identity/recovery/complete', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          token: recoveryToken,
          newPassword: resetNewPw,
          confirmPassword: resetConfirmPw,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data?.ok) {
        setError(data?.error || 'Could not reset password.');
        return;
      }
      window.history.replaceState({}, '', window.location.pathname);
      setInfo(data.message);
      setScreen('LOGIN');
    } catch {
      setError('Network error completing password reset.');
    } finally {
      setBusy(false);
    }
  };

  const regPwRules = checkPasswordRules(regPassword);
  const resetPwRules = checkPasswordRules(resetNewPw);

  return (
    <div className="min-h-screen w-full bg-[#050505] text-[#F5F5F5] flex flex-col relative overflow-x-hidden">
      {/* Clean 3-Zone Top Bar */}
      <header className="relative z-20 flex items-center justify-between gap-6 px-5 sm:px-8 py-4 border-b border-[#302719]/80 bg-[#050505]/90 backdrop-blur-sm">
        <button
          type="button"
          onClick={() => {
            clearAlerts();
            setScreen('WELCOME');
          }}
          className="flex items-center gap-2.5 text-left whitespace-nowrap shrink-0 cursor-pointer"
        >
          <img
            src="/icon.svg"
            alt="AH TRADING"
            referrerPolicy="no-referrer"
            className="w-8 h-8 rounded object-contain border border-[#D4AF37]/50 bg-[#0D0D0D]"
          />
          <span className="font-display text-base sm:text-lg font-bold tracking-[0.14em] text-[#F5D76E]">
            AH TRADING
          </span>
        </button>

        <nav className="hidden md:flex items-center gap-6 text-xs font-medium text-[#C8C8C8]">
          <button
            type="button"
            onClick={() => {
              clearAlerts();
              setScreen('WELCOME');
            }}
            className="hover:text-[#F5D76E] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            Overview
          </button>
          <button
            type="button"
            onClick={() => {
              clearAlerts();
              setScreen('REGISTER');
            }}
            className="hover:text-[#F5D76E] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            Create Account
          </button>
          <button
            type="button"
            onClick={() => {
              clearAlerts();
              setScreen('LOGIN');
            }}
            className="hover:text-[#F5D76E] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            Login
          </button>
          <button
            type="button"
            onClick={() => {
              clearAlerts();
              setScreen('FORGOT');
            }}
            className="hover:text-[#F5D76E] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            Recovery
          </button>
        </nav>

        <div className="flex items-center gap-2 shrink-0 relative">
          <button
            type="button"
            onClick={handleToggleNotifications}
            aria-label="AH Security Notifications"
            title="AH Security Notifications"
            className="relative w-9 h-9 rounded border border-[#302719] bg-[#0D0D0D] text-[#F5D76E] hover:border-[#D4AF37] inline-flex items-center justify-center shrink-0 cursor-pointer transition-colors"
          >
            <Bell className="w-4 h-4" />
            {unreadCount > 0 && (
              <span
                aria-label={`${unreadCount} unread security notifications`}
                className="absolute -top-1.5 -right-1.5 min-w-[18px] h-[18px] px-1 rounded-full bg-[#D4AF37] text-[#050505] text-[10px] font-bold leading-none inline-flex items-center justify-center tabular-nums border border-[#050505]"
              >
                {unreadCount > 9 ? '9+' : unreadCount}
              </span>
            )}
          </button>

          {notifOpen && (
            <div className="absolute right-0 top-12 z-50 w-[min(92vw,340px)] rounded-lg border border-[#D4AF37]/50 bg-[#0D0D0D] shadow-2xl p-3.5 space-y-3">
              <div className="flex items-start justify-between gap-2 border-b border-[#302719] pb-2">
                <div>
                  <div className="text-xs font-bold text-[#F5D76E] flex items-center gap-1.5">
                    <ShieldCheck className="w-3.5 h-3.5 text-[#D4AF37]" />
                    <span>AH Security Notifications</span>
                  </div>
                  <div className="text-[10px] text-[#A6A6A6]">
                    In-app verification codes · No external email sent
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setNotifOpen(false)}
                  aria-label="Close notifications"
                  className="text-[#A6A6A6] hover:text-[#F5F5F5] cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="text-[10px] leading-relaxed text-[#C8C8C8] bg-[#17140D] border border-[#302719] rounded p-2">
                In-app delivery only: confirms code delivery inside this AH TRADING session and does not prove Gmail ownership or act as independent second-factor authentication.
              </div>

              <div className="max-h-72 overflow-y-auto space-y-2 pr-0.5">
                {notifications.length === 0 ? (
                  <div className="py-6 text-center text-xs text-[#8C8C8C]">
                    No verification codes yet. Request an OTP to view it here.
                  </div>
                ) : (
                  notifications.map((n) => {
                    const isActive = n.status === 'ACTIVE' && Boolean(n.code);
                    return (
                      <div
                        key={n.id}
                        className={`rounded border p-2.5 space-y-1.5 ${
                          isActive
                            ? 'border-[#D4AF37]/50 bg-[#14110A]'
                            : 'border-[#241E14] bg-[#070707] opacity-75'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2 text-[11px]">
                          <span className="font-semibold text-[#F5F5F5] truncate">{n.purposeLabel}</span>
                          <span
                            className={`font-mono text-[10px] shrink-0 ${
                              isActive
                                ? 'text-[#F5D76E]'
                                : n.status === 'VERIFIED'
                                  ? 'text-[#00D68F]'
                                  : 'text-[#8C8C8C]'
                            }`}
                          >
                            {isActive ? `${n.remainingSec}s` : n.status}
                          </span>
                        </div>
                        <div className="text-[10px] font-mono text-[#A6A6A6]">{n.maskedEmail}</div>
                        {isActive && n.code ? (
                          <div className="flex items-center justify-between gap-2 pt-1">
                            <span className="font-mono text-lg font-bold tracking-[0.35em] text-[#F5D76E]">
                              {n.code}
                            </span>
                            <button
                              type="button"
                              onClick={() => void handleCopyCode(n.id, n.code!)}
                              className="px-2.5 py-1 rounded border border-[#D4AF37]/50 bg-[#050505] hover:bg-[#1E1910] text-[10px] font-mono text-[#F5D76E] inline-flex items-center gap-1 cursor-pointer"
                            >
                              {copiedNotifId === n.id ? (
                                <>
                                  <Check className="w-3 h-3 text-[#00D68F]" />
                                  <span>Copied</span>
                                </>
                              ) : (
                                <>
                                  <Copy className="w-3 h-3" />
                                  <span>Copy</span>
                                </>
                              )}
                            </button>
                          </div>
                        ) : (
                          <div className="text-[10px] text-[#8C8C8C]">
                            Code cleared ({n.status.toLowerCase()}).
                          </div>
                        )}
                      </div>
                    );
                  })
                )}
              </div>
            </div>
          )}

          <button
            type="button"
            onClick={() => setAssistantOpen((v) => !v)}
            className="px-3 py-2 text-xs font-medium rounded border border-[#302719] bg-[#0D0D0D] text-[#F5D76E] hover:border-[#D4AF37] whitespace-nowrap shrink-0 cursor-pointer"
          >
            Help Assistant
          </button>
        </div>
      </header>

      {/* Main Content */}
      <main className="flex-1 flex flex-col relative">
        {screen === 'WELCOME' ? (
          <section className="flex-1 grid grid-cols-1 lg:grid-cols-12 items-stretch min-h-[calc(100vh-73px)]">
            {/* Left focal column */}
            <div className="lg:col-span-5 flex flex-col justify-center px-6 sm:px-10 lg:px-14 py-12 lg:py-16 space-y-6 bg-[#050505] relative z-10">
              <div className="flex items-center gap-3">
                <img
                  src="/icon.svg"
                  alt="AH TRADING Logo"
                  referrerPolicy="no-referrer"
                  className="w-14 h-14 rounded-lg border border-[#D4AF37]/60 bg-[#0D0D0D] p-1"
                />
                <div className="text-xs text-[#A6A6A6]">
                  Institutional Trading Terminal · Verified Identity Access
                </div>
              </div>

              <h1 className="font-display text-3xl sm:text-4xl lg:text-5xl font-bold leading-[1.12] tracking-tight text-[#F5D76E] max-w-lg [text-wrap:balance]">
                Welcome to AH TRADING.
              </h1>

              <p className="text-sm sm:text-base text-[#C8C8C8] leading-relaxed max-w-md">
                Sign in with verified account protection or create your permanent trader ID to access live charts, institutional analysis, and trade execution.
              </p>

              <div className="flex flex-nowrap items-center gap-2.5 pt-2">
                <button
                  type="button"
                  onClick={() => {
                    clearAlerts();
                    setScreen('CHOOSE');
                  }}
                  className="min-h-[44px] px-7 py-3 rounded-md bg-[#D4AF37] hover:bg-[#F5D76E] text-[#050505] text-sm font-bold tracking-wide inline-flex items-center gap-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <span>GET ANALYSIS</span>
                  <ArrowRight className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  aria-label="AH"
                  onClick={() => {
                    void (async () => {
                      let target = '/admin';
                      try {
                        const resp = await fetch('/api/admin-panel/check-access', {
                          method: 'GET',
                          credentials: 'same-origin',
                          cache: 'no-store',
                          headers: { Accept: 'application/json' },
                        });
                        if (resp.ok) {
                          const data = (await resp.json()) as { target?: string };
                          if (typeof data.target === 'string' && data.target === '/admin') {
                            target = data.target;
                          }
                        }
                      } catch {
                        // Server-side /admin login page remains the enforced gate
                      }
                      window.location.assign(target);
                    })();
                  }}
                  className="w-7 h-7 p-0.5 rounded border border-[#302719]/80 bg-[#0D0D0D]/80 opacity-60 hover:opacity-100 hover:border-[#D4AF37]/70 transition-all shrink-0 inline-flex items-center justify-center cursor-pointer"
                >
                  <img
                    src="/icon.svg"
                    alt=""
                    aria-hidden="true"
                    referrerPolicy="no-referrer"
                    className="w-full h-full object-contain pointer-events-none select-none"
                  />
                </button>
              </div>

              <div className="pt-4 border-t border-[#302719]/80 text-xs text-[#8C8C8C] flex flex-wrap items-center gap-x-3 gap-y-1">
                <span>One-time OTP verification</span>
                <span aria-hidden="true">·</span>
                <span>Permanent AH UID</span>
                <span aria-hidden="true">·</span>
                <span>Encrypted credentials</span>
              </div>
            </div>

            {/* Right golden animated candlestick column */}
            <div className="lg:col-span-7 relative min-h-[300px] sm:min-h-[380px] lg:min-h-full bg-[#090806] border-t lg:border-t-0 lg:border-l border-[#302719] flex flex-col">
              <div className="flex items-center justify-between px-5 py-3 border-b border-[#302719]/70 text-xs text-[#A6A6A6]">
                <span className="font-mono text-[#F5D76E]">XAUUSD · Golden Market View</span>
                <span>{isLiveFeed ? 'Authorized Live Feed' : 'Illustrative Market Animation'}</span>
              </div>
              <div className="flex-1 min-h-[260px] p-2 sm:p-4">
                <GoldenCandlestickBackdrop liveCandles={liveCandles} isLive={isLiveFeed} />
              </div>
            </div>
          </section>
        ) : (
          <section className="flex-1 flex items-center justify-center p-4 sm:p-8 relative">
            {/* Subtle golden ambient backdrop */}
            <div className="absolute inset-0 opacity-20 pointer-events-none">
              <GoldenCandlestickBackdrop liveCandles={liveCandles} isLive={isLiveFeed} />
            </div>
            <div className="absolute inset-0 bg-gradient-to-b from-[#050505]/80 via-[#050505]/92 to-[#050505] pointer-events-none" />

            <div className="relative z-10 w-full max-w-lg border border-[#302719] bg-[#0D0D0D] rounded-lg p-6 sm:p-8 space-y-5">
              {error && (
                <div className="p-3 rounded-md border border-[#FF4D5A]/50 bg-[#FF4D5A]/10 text-xs text-[#FF8A92] flex items-start gap-2">
                  <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>{error}</span>
                </div>
              )}
              {info && (
                <div className="p-3 rounded-md border border-[#00D68F]/45 bg-[#00D68F]/10 text-xs text-[#00D68F] flex items-start gap-2">
                  <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>{info}</span>
                </div>
              )}

              {/* CHOOSE SCREEN */}
              {screen === 'CHOOSE' && (
                <div className="space-y-5">
                  <div className="space-y-1.5">
                    <h2 className="font-display text-2xl font-bold text-[#F5D76E]">Access AH TRADING</h2>
                    <p className="text-xs text-[#A6A6A6]">
                      Create a new verified trader account or sign in to restore your existing UID and trading records.
                    </p>
                  </div>
                  <div className="grid grid-cols-1 gap-3">
                    <button
                      type="button"
                      onClick={() => {
                        clearAlerts();
                        setRegStep(1);
                        setScreen('REGISTER');
                      }}
                      className="min-h-[48px] px-5 py-3 rounded-md bg-[#D4AF37] hover:bg-[#F5D76E] text-[#050505] text-sm font-bold flex items-center justify-between cursor-pointer"
                    >
                      <span>CREATE ACCOUNT</span>
                      <ArrowRight className="w-4 h-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        clearAlerts();
                        setLoginChallengeId('');
                        setScreen('LOGIN');
                      }}
                      className="min-h-[48px] px-5 py-3 rounded-md border border-[#D4AF37]/60 bg-[#050505] hover:bg-[#17140D] text-[#F5D76E] text-sm font-semibold flex items-center justify-between cursor-pointer"
                    >
                      <span>LOGIN ACCOUNT</span>
                      <ArrowRight className="w-4 h-4" />
                    </button>
                  </div>
                  <button
                    type="button"
                    onClick={() => setScreen('WELCOME')}
                    className="text-xs text-[#A6A6A6] hover:text-[#F5D76E] inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <ArrowLeft className="w-3.5 h-3.5" />
                    Back to welcome
                  </button>
                </div>
              )}

              {/* REGISTER 7-STEP WIZARD */}
              {screen === 'REGISTER' && (
                <div className="space-y-5">
                  <div className="flex items-center justify-between border-b border-[#302719] pb-3">
                    <div>
                      <h2 className="font-display text-xl font-bold text-[#F5D76E]">Create Account</h2>
                      <p className="text-xs text-[#A6A6A6]">Step {regStep} of 7</p>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        clearAlerts();
                        setScreen('CHOOSE');
                      }}
                      className="text-xs text-[#A6A6A6] hover:text-[#F5D76E] cursor-pointer"
                    >
                      Back
                    </button>
                  </div>

                  {regStep === 1 && (
                    <div className="space-y-4">
                      <div>
                        <label className="block text-xs text-[#C8C8C8] mb-1.5">Step 1 · Enter Email Address</label>
                        <input
                          type="email"
                          required
                          value={regEmail}
                          onChange={(e) => setRegEmail(e.target.value)}
                          placeholder="yourname@gmail.com"
                          className="w-full h-11 px-3.5 rounded bg-[#050505] border border-[#302719] text-sm text-[#F5F5F5] focus:outline-none focus:border-[#D4AF37]"
                        />
                      </div>
                      <p className="text-[11px] text-[#A6A6A6]">
                        Your 4-letter verification code will appear inside the{' '}
                        <span className="text-[#F5D76E]">AH Security Notifications</span> bell at the top of this screen (no external email is sent). In-app delivery does not prove Gmail ownership.
                      </p>
                      <button
                        type="button"
                        disabled={busy || !regEmail.trim()}
                        onClick={() => void requestRegOtp()}
                        className="w-full min-h-[44px] rounded bg-[#D4AF37] hover:bg-[#F5D76E] text-[#050505] text-sm font-bold disabled:opacity-45 cursor-pointer"
                      >
                        {busy ? 'Generating Code...' : 'Request In-App OTP'}
                      </button>
                    </div>
                  )}

                  {regStep === 2 && (
                    <form onSubmit={verifyRegOtp} className="space-y-4">
                      <div className="text-xs text-[#C8C8C8] space-y-1">
                        <div className="font-semibold text-[#F5D76E]">Step 2 · In-App Security OTP</div>
                        <div>
                          Account: {regMaskedEmail} · Delivery: {regDeliveryStatus || 'DELIVERED_IN_APP'}
                        </div>
                        <div className="font-mono text-[#A6A6A6]">
                          Format: {otpFormat === 'ALPHA4' ? '4 letters' : '6 digits'} · Expires in:{' '}
                          <span className={regCountdown > 0 ? 'text-[#F5D76E]' : 'text-[#FF8A92]'}>
                            {regCountdown}s
                          </span>
                          {regRemainingHour !== null ? ` · ${regRemainingHour} left this hour` : ''}
                        </div>
                        <div className="text-[11px] text-[#F5D76E]">
                          Open the notification bell at the top right to read and copy your code.
                        </div>
                      </div>
                      <input
                        type="text"
                        required
                        autoComplete="one-time-code"
                        autoCapitalize="characters"
                        spellCheck={false}
                        maxLength={otpFormat === 'ALPHA4' ? 4 : 6}
                        value={regOtpCode}
                        onChange={(e) => setRegOtpCode(e.target.value.toUpperCase())}
                        placeholder={otpFormat === 'ALPHA4' ? 'ABCD' : '123456'}
                        className="w-full h-12 px-4 rounded bg-[#050505] border border-[#302719] text-center font-mono text-xl uppercase tracking-[0.35em] text-[#F5D76E] focus:outline-none focus:border-[#D4AF37]"
                      />
                      <button
                        type="submit"
                        disabled={busy || !regOtpCode.trim()}
                        className="w-full min-h-[44px] rounded bg-[#D4AF37] hover:bg-[#F5D76E] text-[#050505] text-sm font-bold disabled:opacity-45 cursor-pointer"
                      >
                        {busy ? 'Verifying...' : 'Verify Code'}
                      </button>
                      <button
                        type="button"
                        disabled={busy || regCountdown > 0}
                        onClick={() => void requestRegOtp()}
                        className="w-full h-10 rounded border border-[#302719] text-xs text-[#C8C8C8] hover:border-[#D4AF37] disabled:opacity-40 inline-flex items-center justify-center gap-1.5 cursor-pointer"
                      >
                        <RefreshCw className="w-3.5 h-3.5" />
                        {regCountdown > 0 ? `Resend available in ${regCountdown}s` : 'Resend OTP'}
                      </button>
                    </form>
                  )}

                  {regStep === 3 && (
                    <div className="space-y-4">
                      <div className="text-xs font-semibold text-[#F5D76E]">Step 3 · Set AH TRADING Password</div>
                      <input
                        type="password"
                        value={regPassword}
                        onChange={(e) => setRegPassword(e.target.value)}
                        placeholder="Create strong password"
                        className="w-full h-11 px-3.5 rounded bg-[#050505] border border-[#302719] text-sm text-[#F5F5F5] focus:outline-none focus:border-[#D4AF37]"
                      />
                      <input
                        type="password"
                        value={regConfirmPassword}
                        onChange={(e) => setRegConfirmPassword(e.target.value)}
                        placeholder="Confirm password"
                        className="w-full h-11 px-3.5 rounded bg-[#050505] border border-[#302719] text-sm text-[#F5F5F5] focus:outline-none focus:border-[#D4AF37]"
                      />
                      <div className="grid grid-cols-2 gap-1.5 text-xs font-mono">
                        <span className={regPwRules.minLength ? 'text-[#00D68F]' : 'text-[#8C8C8C]'}>{regPwRules.minLength ? '✓' : '·'} 10+ characters</span>
                        <span className={regPwRules.minLetters ? 'text-[#00D68F]' : 'text-[#8C8C8C]'}>{regPwRules.minLetters ? '✓' : '·'} 6+ letters</span>
                        <span className={regPwRules.minDigits ? 'text-[#00D68F]' : 'text-[#8C8C8C]'}>{regPwRules.minDigits ? '✓' : '·'} 3+ digits</span>
                        <span className={regPwRules.hasSpecial ? 'text-[#00D68F]' : 'text-[#8C8C8C]'}>{regPwRules.hasSpecial ? '✓' : '·'} 1+ special char</span>
                      </div>
                      <button
                        type="button"
                        disabled={!regPwRules.allOk || regPassword !== regConfirmPassword}
                        onClick={() => {
                          clearAlerts();
                          setRegStep(4);
                        }}
                        className="w-full min-h-[44px] rounded bg-[#D4AF37] hover:bg-[#F5D76E] text-[#050505] text-sm font-bold disabled:opacity-40 cursor-pointer"
                      >
                        Next · Profile Picture
                      </button>
                    </div>
                  )}

                  {regStep === 4 && (
                    <div className="space-y-4">
                      <div className="text-xs font-semibold text-[#F5D76E]">Step 4 · Set Your Profile Picture (Mandatory)</div>
                      <div className="flex flex-col items-center gap-3 py-3">
                        {regAvatarUrl ? (
                          <img
                            src={regAvatarUrl}
                            alt="Selected profile picture"
                            className="w-24 h-24 rounded-full object-cover border-2 border-[#D4AF37]"
                          />
                        ) : (
                          <div className="w-24 h-24 rounded-full bg-[#050505] border border-dashed border-[#D4AF37]/60 flex items-center justify-center">
                            <User className="w-10 h-10 text-[#A6A6A6]" />
                          </div>
                        )}
                        <input
                          ref={fileRef}
                          type="file"
                          accept="image/png,image/jpeg,image/webp"
                          onChange={(e) => void handleAvatarUpload(e)}
                          className="hidden"
                        />
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => fileRef.current?.click()}
                          className="px-4 py-2 rounded border border-[#D4AF37]/60 bg-[#17140D] text-xs font-semibold text-[#F5D76E] inline-flex items-center gap-2 cursor-pointer"
                        >
                          <Camera className="w-4 h-4" />
                          {busy ? 'Uploading...' : regAvatarUrl ? 'Change Picture' : 'Choose Image (PNG/JPG/WEBP)'}
                        </button>
                        {regAvatarMeta && (
                          <div className="text-[11px] font-mono text-[#00D68F]">
                            Validated · {regAvatarMeta.width}×{regAvatarMeta.height}px · {Math.round(regAvatarMeta.sizeBytes / 1024)} KB
                          </div>
                        )}
                      </div>
                      <button
                        type="button"
                        disabled={!regAvatarUrl}
                        onClick={() => {
                          clearAlerts();
                          setRegStep(5);
                        }}
                        className="w-full min-h-[44px] rounded bg-[#D4AF37] hover:bg-[#F5D76E] text-[#050505] text-sm font-bold disabled:opacity-40 cursor-pointer"
                      >
                        Next · Display Name
                      </button>
                    </div>
                  )}

                  {regStep === 5 && (
                    <div className="space-y-4">
                      <div className="text-xs font-semibold text-[#F5D76E]">Step 5 · Set Your Name (Mandatory)</div>
                      <input
                        type="text"
                        required
                        maxLength={80}
                        value={regDisplayName}
                        onChange={(e) => setRegDisplayName(e.target.value)}
                        placeholder="Enter your trader display name"
                        className="w-full h-11 px-3.5 rounded bg-[#050505] border border-[#302719] text-sm text-[#F5F5F5] focus:outline-none focus:border-[#D4AF37]"
                      />
                      <button
                        type="button"
                        disabled={!regAvatarUrl || regDisplayName.trim().length < 2}
                        onClick={() => {
                          clearAlerts();
                          setRegStep(6);
                        }}
                        className="w-full min-h-[44px] rounded bg-[#D4AF37] hover:bg-[#F5D76E] text-[#050505] text-sm font-bold disabled:opacity-40 cursor-pointer"
                      >
                        Next · Optional Access Password
                      </button>
                    </div>
                  )}

                  {regStep === 6 && (
                    <div className="space-y-4">
                      <div className="text-xs font-semibold text-[#F5D76E]">Step 6 · Optional App Access Password</div>
                      <p className="text-xs text-[#A6A6A6]">
                        Choose whether to enable a separate app-open lock password when reopening AH TRADING, or skip to finish setup now.
                      </p>

                      {regAccessChoice === 'NONE' ? (
                        <div className="grid grid-cols-1 gap-2.5">
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => setRegAccessChoice('ENABLE')}
                            className="w-full min-h-[44px] rounded border border-[#D4AF37]/60 bg-[#17140D] hover:border-[#F5D76E] text-[#F5D76E] text-sm font-semibold cursor-pointer disabled:opacity-40"
                          >
                            Enable App Access Password
                          </button>
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => void completeRegistration(false)}
                            className="w-full min-h-[44px] rounded bg-[#D4AF37] hover:bg-[#F5D76E] text-[#050505] text-sm font-bold cursor-pointer disabled:opacity-40"
                          >
                            {busy ? 'Creating Account...' : 'Skip App Access Password & Finish'}
                          </button>
                        </div>
                      ) : (
                        <div className="space-y-3">
                          <input
                            type="password"
                            value={regAccessPassword}
                            onChange={(e) => setRegAccessPassword(e.target.value)}
                            placeholder="Set separate access password (4+ chars)"
                            className="w-full h-11 px-3.5 rounded bg-[#050505] border border-[#302719] text-sm text-[#F5F5F5] focus:outline-none focus:border-[#D4AF37]"
                          />
                          <button
                            type="button"
                            disabled={busy || regAccessPassword.length < 4}
                            onClick={() => void completeRegistration(true)}
                            className="w-full min-h-[44px] rounded bg-[#D4AF37] hover:bg-[#F5D76E] text-[#050505] text-sm font-bold disabled:opacity-40 cursor-pointer"
                          >
                            {busy ? 'Creating Account...' : 'Enable & Finish'}
                          </button>
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => {
                              setRegAccessPassword('');
                              setRegAccessChoice('NONE');
                            }}
                            className="w-full h-9 rounded border border-[#302719] text-xs text-[#C8C8C8] hover:border-[#D4AF37] cursor-pointer"
                          >
                            Back to choice
                          </button>
                        </div>
                      )}
                    </div>
                  )}

                  {regStep === 7 && (
                    <div className="py-6 text-center space-y-3">
                      <CheckCircle2 className="w-12 h-12 text-[#00D68F] mx-auto" />
                      <h3 className="font-display text-xl font-bold text-[#F5D76E]">Account Created</h3>
                      <div className="font-mono text-lg text-[#F5F5F5]">{regCreatedUid}</div>
                      <p className="text-xs text-[#A6A6A6]">Opening your AH TRADING dashboard...</p>
                    </div>
                  )}
                </div>
              )}

              {/* LOGIN SCREEN */}
              {screen === 'LOGIN' && (
                <div className="space-y-5">
                  <div className="flex items-center justify-between border-b border-[#302719] pb-3">
                    <div>
                      <h2 className="font-display text-xl font-bold text-[#F5D76E]">Login Account</h2>
                      <p className="text-xs text-[#A6A6A6]">
                        {loginChallengeId ? 'Step 2 · Enter fresh login OTP' : 'Enter your registered Gmail and password'}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        clearAlerts();
                        setScreen('CHOOSE');
                      }}
                      className="text-xs text-[#A6A6A6] hover:text-[#F5D76E] cursor-pointer"
                    >
                      Back
                    </button>
                  </div>

                  {!loginChallengeId ? (
                    <form onSubmit={handleLoginCredentials} className="space-y-4">
                      <div>
                        <label className="block text-xs text-[#C8C8C8] mb-1.5">Registered Gmail</label>
                        <input
                          type="email"
                          required
                          autoComplete="email"
                          value={loginEmail}
                          onChange={(e) => setLoginEmail(e.target.value)}
                          placeholder="yourname@gmail.com"
                          className="w-full h-11 px-3.5 rounded bg-[#050505] border border-[#302719] text-sm text-[#F5F5F5] focus:outline-none focus:border-[#D4AF37]"
                        />
                      </div>
                      <div>
                        <label className="block text-xs text-[#C8C8C8] mb-1.5">AH TRADING Password</label>
                        <input
                          type="password"
                          required
                          autoComplete="current-password"
                          value={loginPassword}
                          onChange={(e) => setLoginPassword(e.target.value)}
                          placeholder="Enter your password"
                          className="w-full h-11 px-3.5 rounded bg-[#050505] border border-[#302719] text-sm text-[#F5F5F5] focus:outline-none focus:border-[#D4AF37]"
                        />
                      </div>
                      <label className="flex items-center gap-2 text-xs text-[#C8C8C8] cursor-pointer">
                        <input
                          type="checkbox"
                          checked={loginRememberMe}
                          onChange={(e) => setLoginRememberMe(e.target.checked)}
                          className="accent-[#D4AF37]"
                        />
                        <span>Keep me signed in on this device</span>
                      </label>
                      <button
                        type="submit"
                        disabled={busy}
                        className="w-full min-h-[44px] rounded bg-[#D4AF37] hover:bg-[#F5D76E] text-[#050505] text-sm font-bold disabled:opacity-45 cursor-pointer"
                      >
                        {busy ? 'Checking Credentials...' : 'LOGIN'}
                      </button>
                      <div className="flex items-center justify-between text-xs pt-1">
                        <button
                          type="button"
                          onClick={() => {
                            clearAlerts();
                            setScreen('FORGOT');
                          }}
                          className="text-[#F5D76E] hover:underline cursor-pointer"
                        >
                          Forgot Account
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            clearAlerts();
                            setRegStep(1);
                            setScreen('REGISTER');
                          }}
                          className="text-[#C8C8C8] hover:text-[#F5D76E] cursor-pointer"
                        >
                          Create Account
                        </button>
                      </div>
                    </form>
                  ) : (
                    <form onSubmit={handleVerifyLoginOtp} className="space-y-4">
                      <div className="text-xs text-[#C8C8C8] space-y-1">
                        <div>
                          Account: {loginMaskedEmail} · Delivery: {loginDeliveryStatus || 'DELIVERED_IN_APP'}
                        </div>
                        <div className="font-mono text-[#A6A6A6]">
                          Expires in <span className={loginCountdown > 0 ? 'text-[#F5D76E]' : 'text-[#FF8A92]'}>{loginCountdown}s</span>
                        </div>
                        <div className="text-[11px] text-[#F5D76E]">
                          Open the notification bell at the top right to read your code (in-app delivery only — not independent 2FA).
                        </div>
                      </div>
                      <input
                        type="text"
                        required
                        autoComplete="one-time-code"
                        autoCapitalize="characters"
                        spellCheck={false}
                        maxLength={otpFormat === 'ALPHA4' ? 4 : 6}
                        value={loginOtpCode}
                        onChange={(e) => setLoginOtpCode(e.target.value.toUpperCase())}
                        placeholder={otpFormat === 'ALPHA4' ? 'ABCD' : '123456'}
                        className="w-full h-12 px-4 rounded bg-[#050505] border border-[#302719] text-center font-mono text-xl uppercase tracking-[0.35em] text-[#F5D76E] focus:outline-none focus:border-[#D4AF37]"
                      />
                      <button
                        type="submit"
                        disabled={busy || !loginOtpCode.trim()}
                        className="w-full min-h-[44px] rounded bg-[#D4AF37] hover:bg-[#F5D76E] text-[#050505] text-sm font-bold disabled:opacity-45 cursor-pointer"
                      >
                        {busy ? 'Verifying...' : 'Verify OTP & Open Dashboard'}
                      </button>
                      <button
                        type="button"
                        disabled={busy || loginCountdown > 0}
                        onClick={() => void handleResendLoginOtp()}
                        className="w-full h-10 rounded border border-[#302719] text-xs text-[#C8C8C8] disabled:opacity-40 cursor-pointer"
                      >
                        {loginCountdown > 0 ? `Resend in ${loginCountdown}s` : 'Resend Login OTP'}
                      </button>
                    </form>
                  )}
                </div>
              )}

              {/* FORGOT ACCOUNT & MANUAL RECOVERY */}
              {screen === 'FORGOT' && (
                <div className="space-y-5">
                  <div className="flex items-center justify-between border-b border-[#302719] pb-3">
                    <div>
                      <h2 className="font-display text-xl font-bold text-[#F5D76E]">Account Recovery</h2>
                      <p className="text-xs text-[#A6A6A6]">Manual ownership verification preserves your original UID</p>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        clearAlerts();
                        setScreen('LOGIN');
                      }}
                      className="text-xs text-[#A6A6A6] hover:text-[#F5D76E] cursor-pointer"
                    >
                      Back
                    </button>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    <a
                      href={WHATSAPP_URL}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="px-3.5 py-2.5 rounded border border-[#302719] bg-[#050505] hover:border-[#D4AF37] text-xs text-[#F5F5F5] inline-flex items-center gap-2"
                    >
                      <MessageCircle className="w-4 h-4 text-[#D4AF37]" />
                      <span>WhatsApp Support</span>
                    </a>
                    <a
                      href={GMAIL_SUPPORT_URL}
                      className="px-3.5 py-2.5 rounded border border-[#302719] bg-[#050505] hover:border-[#D4AF37] text-xs text-[#F5F5F5] inline-flex items-center gap-2"
                    >
                      <Mail className="w-4 h-4 text-[#D4AF37]" />
                      <span>Gmail Support</span>
                    </a>
                  </div>

                  {recSubmittedId ? (
                    <div className="py-4 space-y-2 text-center">
                      <CheckCircle2 className="w-10 h-10 text-[#00D68F] mx-auto" />
                      <div className="text-sm font-semibold text-[#F5D76E]">Request Submitted</div>
                      <div className="font-mono text-xs text-[#C8C8C8]">Ref: {recSubmittedId}</div>
                    </div>
                  ) : (
                    <form onSubmit={handleSubmitRecovery} className="space-y-3">
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        <input
                          type="text"
                          value={recAhUid}
                          onChange={(e) => setRecAhUid(e.target.value)}
                          placeholder="AH UID (optional)"
                          className="w-full h-10 px-3 rounded bg-[#050505] border border-[#302719] text-xs text-[#F5F5F5] font-mono focus:outline-none focus:border-[#D4AF37]"
                        />
                        <input
                          type="email"
                          value={recEmail}
                          onChange={(e) => setRecEmail(e.target.value)}
                          placeholder="Registered Gmail (optional)"
                          className="w-full h-10 px-3 rounded bg-[#050505] border border-[#302719] text-xs text-[#F5F5F5] focus:outline-none focus:border-[#D4AF37]"
                        />
                      </div>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        <input
                          type="text"
                          required
                          value={recDisplayName}
                          onChange={(e) => setRecDisplayName(e.target.value)}
                          placeholder="Display name *"
                          className="w-full h-10 px-3 rounded bg-[#050505] border border-[#302719] text-xs text-[#F5F5F5] focus:outline-none focus:border-[#D4AF37]"
                        />
                        <input
                          type="text"
                          value={recPhone}
                          onChange={(e) => setRecPhone(e.target.value)}
                          placeholder="Contact number"
                          className="w-full h-10 px-3 rounded bg-[#050505] border border-[#302719] text-xs text-[#F5F5F5] focus:outline-none focus:border-[#D4AF37]"
                        />
                      </div>
                      <input
                        type="email"
                        value={recNewEmail}
                        onChange={(e) => setRecNewEmail(e.target.value)}
                        placeholder="New contact email for reset link"
                        className="w-full h-10 px-3 rounded bg-[#050505] border border-[#302719] text-xs text-[#F5F5F5] focus:outline-none focus:border-[#D4AF37]"
                      />
                      <textarea
                        required
                        rows={3}
                        value={recReason}
                        onChange={(e) => setRecReason(e.target.value)}
                        placeholder="Explain your recovery request (never enter your old password)..."
                        className="w-full p-3 rounded bg-[#050505] border border-[#302719] text-xs text-[#F5F5F5] focus:outline-none focus:border-[#D4AF37]"
                      />
                      <button
                        type="submit"
                        disabled={busy}
                        className="w-full min-h-[44px] rounded bg-[#D4AF37] hover:bg-[#F5D76E] text-[#050505] text-sm font-bold disabled:opacity-45 cursor-pointer"
                      >
                        {busy ? 'Submitting...' : 'Submit Recovery Request'}
                      </button>
                    </form>
                  )}
                </div>
              )}

              {/* RECOVERY TOKEN PASSWORD RESET */}
              {screen === 'RESET_TOKEN' && (
                <form onSubmit={handleCompleteResetToken} className="space-y-4">
                  <div className="space-y-1">
                    <h2 className="font-display text-xl font-bold text-[#F5D76E] flex items-center gap-2">
                      <KeyRound className="w-5 h-5 text-[#D4AF37]" />
                      Reset Recovered Account
                    </h2>
                    {recoveryMeta?.ahUid && (
                      <p className="text-xs text-[#A6A6A6] font-mono">
                        Original UID preserved: {recoveryMeta.ahUid}
                      </p>
                    )}
                  </div>
                  <input
                    type="password"
                    required
                    value={resetNewPw}
                    onChange={(e) => setResetNewPw(e.target.value)}
                    placeholder="New strong password"
                    className="w-full h-11 px-3.5 rounded bg-[#050505] border border-[#302719] text-sm text-[#F5F5F5] focus:outline-none focus:border-[#D4AF37]"
                  />
                  <input
                    type="password"
                    required
                    value={resetConfirmPw}
                    onChange={(e) => setResetConfirmPw(e.target.value)}
                    placeholder="Confirm new password"
                    className="w-full h-11 px-3.5 rounded bg-[#050505] border border-[#302719] text-sm text-[#F5F5F5] focus:outline-none focus:border-[#D4AF37]"
                  />
                  <div className="grid grid-cols-2 gap-1 text-[11px] font-mono">
                    <span className={resetPwRules.minLength ? 'text-[#00D68F]' : 'text-[#8C8C8C]'}>{resetPwRules.minLength ? '✓' : '·'} 10+ chars</span>
                    <span className={resetPwRules.minLetters ? 'text-[#00D68F]' : 'text-[#8C8C8C]'}>{resetPwRules.minLetters ? '✓' : '·'} 6+ letters</span>
                    <span className={resetPwRules.minDigits ? 'text-[#00D68F]' : 'text-[#8C8C8C]'}>{resetPwRules.minDigits ? '✓' : '·'} 3+ digits</span>
                    <span className={resetPwRules.hasSpecial ? 'text-[#00D68F]' : 'text-[#8C8C8C]'}>{resetPwRules.hasSpecial ? '✓' : '·'} 1+ special</span>
                  </div>
                  <button
                    type="submit"
                    disabled={busy || !resetPwRules.allOk || resetNewPw !== resetConfirmPw}
                    className="w-full min-h-[44px] rounded bg-[#D4AF37] hover:bg-[#F5D76E] text-[#050505] text-sm font-bold disabled:opacity-40 cursor-pointer"
                  >
                    {busy ? 'Resetting...' : 'Set New Password'}
                  </button>
                </form>
              )}
            </div>
          </section>
        )}
      </main>

      {/* Optional LOGIN + SIGN-IN AI Help Drawer */}
      {assistantOpen && (
        <div className="fixed bottom-4 right-4 z-50 w-[min(92vw,360px)] border border-[#D4AF37]/50 bg-[#0D0D0D] rounded-lg shadow-2xl p-4 space-y-3">
          <div className="flex items-center justify-between border-b border-[#302719] pb-2">
            <div>
              <div className="text-xs font-bold text-[#F5D76E]">LOGIN + SIGN-IN AI</div>
              <div className="text-[11px] text-[#8C8C8C]">Guidance only · Never share passwords or OTPs</div>
            </div>
            <button
              type="button"
              onClick={() => setAssistantOpen(false)}
              className="text-[#A6A6A6] hover:text-[#F5F5F5] cursor-pointer"
              aria-label="Close assistant"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
          {assistantError && (
            <div className="text-xs text-[#FF8A92] bg-[#FF4D5A]/10 border border-[#FF4D5A]/40 rounded p-2">
              {assistantError}
            </div>
          )}
          {assistantReply && (
            <div className="text-xs text-[#E5E5E5] bg-[#050505] border border-[#302719] rounded p-2.5 whitespace-pre-wrap max-h-48 overflow-y-auto">
              {assistantReply}
              {assistantMeta && <div className="mt-2 text-[10px] font-mono text-[#8C8C8C]">{assistantMeta}</div>}
            </div>
          )}
          <form onSubmit={handleAskAssistant} className="flex gap-2">
            <input
              type="text"
              value={assistantInput}
              onChange={(e) => setAssistantInput(e.target.value)}
              placeholder="Ask about sign-in, OTP, or recovery..."
              className="flex-1 h-9 px-3 rounded bg-[#050505] border border-[#302719] text-xs text-[#F5F5F5] focus:outline-none focus:border-[#D4AF37]"
            />
            <button
              type="submit"
              disabled={assistantBusy}
              className="h-9 px-3 rounded bg-[#D4AF37] text-[#050505] text-xs font-bold cursor-pointer disabled:opacity-50"
            >
              {assistantBusy ? '...' : 'Ask'}
            </button>
          </form>
        </div>
      )}
    </div>
  );
}

/**
 * Shown strictly on app reopen when the user enabled the optional App Access Password.
 * Provides Forgot Access Password recovery through verified email OTP.
 */
export function AppAccessPasswordGate({
  ahUid,
  maskedEmail,
  onUnlocked,
  onSignOut,
}: {
  ahUid?: string;
  maskedEmail?: string;
  onUnlocked: (unlockedSession?: AuthSessionUser) => void;
  onSignOut: () => void;
}) {
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [info, setInfo] = useState('');
  const [busy, setBusy] = useState(false);
  const [forgotOtpId, setForgotOtpId] = useState('');
  const [forgotCode, setForgotCode] = useState('');
  const [newAccessPw, setNewAccessPw] = useState('');
  const [gateNotifs, setGateNotifs] = useState<InAppSecurityNotification[]>([]);
  const [gateNotifOpen, setGateNotifOpen] = useState(false);

  const loadGateNotifs = async () => {
    try {
      const res = await fetch('/api/identity/notifications', {
        credentials: 'same-origin',
        cache: 'no-store',
        headers: {
          ...getAuthHeaders(),
          'X-Requested-With': 'AH-Trading-Client',
        },
      });
      if (!res.ok) return;
      const d = (await res.json()) as { notifications?: InAppSecurityNotification[] };
      if (Array.isArray(d.notifications)) setGateNotifs(d.notifications);
    } catch {
      // ignore
    }
  };

  const handleUnlock = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      const res = await fetch('/api/identity/access-password/verify', {
        method: 'POST',
        credentials: 'same-origin',
        headers: {
          ...getAuthHeaders(),
          'Content-Type': 'application/json',
          'X-Requested-With': 'AH-Trading-Client',
        },
        body: JSON.stringify({ password }),
      });
      const data = await res.json();
      if (!res.ok || !data?.ok) {
        setError(data?.error || 'Incorrect app access password.');
        return;
      }
      if (typeof data?.token === 'string' && data.token) {
        setSessionToken(data.token);
      }
      onUnlocked(data?.session as AuthSessionUser | undefined);
    } catch {
      setError('Unable to verify access password.');
    } finally {
      setBusy(false);
    }
  };

  const handleRequestOtp = async () => {
    setBusy(true);
    setError('');
    try {
      const res = await fetch('/api/identity/access-password/forgot/request', {
        method: 'POST',
        credentials: 'same-origin',
        headers: {
          ...getAuthHeaders(),
          'X-Requested-With': 'AH-Trading-Client',
        },
      });
      const data = await res.json();
      if (!res.ok || !data?.ok) {
        setError(data?.error || 'Could not request reset OTP.');
        return;
      }
      setForgotOtpId(data.otpId);
      await loadGateNotifs();
      setGateNotifOpen(true);
      setInfo(
        data.deliveryStatus === 'DELIVERED_IN_APP'
          ? 'In-app reset code ready in AH Security Notifications.'
          : `Delivery status: ${data.deliveryStatus}.`
      );
    } catch {
      setError('Network error requesting OTP.');
    } finally {
      setBusy(false);
    }
  };

  const handleReset = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      const res = await fetch('/api/identity/access-password/forgot/reset', {
        method: 'POST',
        credentials: 'same-origin',
        headers: {
          ...getAuthHeaders(),
          'Content-Type': 'application/json',
          'X-Requested-With': 'AH-Trading-Client',
        },
        body: JSON.stringify({ otpId: forgotOtpId, code: forgotCode, newAccessPassword: newAccessPw }),
      });
      const data = await res.json();
      if (!res.ok || !data?.ok) {
        setError(data?.error || 'Could not reset access password.');
        return;
      }
      if (typeof data?.token === 'string' && data.token) {
        setSessionToken(data.token);
      }
      onUnlocked(data?.session as AuthSessionUser | undefined);
    } catch {
      setError('Network error resetting access password.');
    } finally {
      setBusy(false);
    }
  };

  const activeGateUnread = gateNotifs.filter((n) => n.status === 'ACTIVE' && !n.read).length;

  return (
    <div className="min-h-screen bg-[#050505] text-[#F5F5F5] flex items-center justify-center p-4">
      <div className="w-full max-w-sm border border-[#302719] bg-[#0D0D0D] rounded-lg p-6 space-y-4 relative">
        <div className="flex items-center justify-between gap-2 text-[#F5D76E]">
          <div className="flex items-center gap-2.5">
            <Lock className="w-5 h-5 text-[#D4AF37]" />
            <h2 className="font-display text-lg font-bold">App Access Password</h2>
          </div>
          {forgotOtpId && (
            <button
              type="button"
              onClick={() => {
                setGateNotifOpen((v) => !v);
                void loadGateNotifs();
              }}
              aria-label="AH Security Notifications"
              className="relative w-8 h-8 rounded border border-[#302719] bg-[#050505] text-[#F5D76E] inline-flex items-center justify-center cursor-pointer"
            >
              <Bell className="w-4 h-4" />
              {activeGateUnread > 0 && (
                <span className="absolute -top-1 -right-1 w-2.5 h-2.5 rounded-full bg-[#D4AF37]" />
              )}
            </button>
          )}
        </div>
        <p className="text-xs text-[#A6A6A6]">
          Session restored{ahUid ? ` · ${ahUid}` : ''}{maskedEmail ? ` (${maskedEmail})` : ''}. Enter only your App Access Password to open your dashboard.
        </p>
        {gateNotifOpen && forgotOtpId && (
          <div className="rounded border border-[#D4AF37]/45 bg-[#070707] p-3 space-y-1.5 text-xs">
            <div className="font-semibold text-[#F5D76E]">AH Security Notifications</div>
            <div className="text-[10px] text-[#A6A6A6]">In-app delivery only — not external email verification.</div>
            {gateNotifs.slice(0, 2).map((n) => (
              <div key={n.id} className="pt-1 border-t border-[#241E14] flex items-center justify-between">
                <span className="text-[11px] text-[#C8C8C8]">{n.purposeLabel}</span>
                <span className="font-mono font-bold text-[#F5D76E] tracking-[0.25em]">
                  {n.status === 'ACTIVE' && n.code ? n.code : n.status}
                </span>
              </div>
            ))}
          </div>
        )}
        {error && <div className="p-2.5 rounded border border-[#FF4D5A]/45 bg-[#FF4D5A]/10 text-xs text-[#FF8A92]">{error}</div>}
        {info && <div className="p-2.5 rounded border border-[#00D68F]/40 bg-[#00D68F]/10 text-xs text-[#00D68F]">{info}</div>}

        {!forgotOtpId ? (
          <form onSubmit={handleUnlock} className="space-y-3">
            <input
              type="password"
              required
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="Enter App Access Password"
              className="w-full h-11 px-3.5 rounded bg-[#050505] border border-[#302719] text-sm text-[#F5F5F5] focus:outline-none focus:border-[#D4AF37]"
            />
            <button
              type="submit"
              disabled={busy}
              className="w-full min-h-[42px] rounded bg-[#D4AF37] text-[#050505] text-sm font-bold cursor-pointer"
            >
              {busy ? 'Unlocking...' : 'Unlock AH TRADING'}
            </button>
            <div className="flex items-center justify-between text-xs pt-1">
              <button type="button" onClick={() => void handleRequestOtp()} className="text-[#F5D76E] hover:underline cursor-pointer">
                Forgot Access Password
              </button>
              <button type="button" onClick={onSignOut} className="text-[#A6A6A6] hover:text-[#F5F5F5] cursor-pointer">
                Sign Out
              </button>
            </div>
          </form>
        ) : (
          <form onSubmit={handleReset} className="space-y-3">
            <input
              type="text"
              required
              value={forgotCode}
              onChange={(e) => setForgotCode(e.target.value.toUpperCase())}
              placeholder="4-letter In-App OTP"
              className="w-full h-10 px-3 rounded bg-[#050505] border border-[#302719] text-sm font-mono uppercase tracking-widest text-[#F5D76E]"
            />
            <input
              type="password"
              required
              value={newAccessPw}
              onChange={(e) => setNewAccessPw(e.target.value)}
              placeholder="New App Access Password"
              className="w-full h-10 px-3 rounded bg-[#050505] border border-[#302719] text-sm text-[#F5F5F5]"
            />
            <button
              type="submit"
              disabled={busy}
              className="w-full min-h-[42px] rounded bg-[#D4AF37] text-[#050505] text-sm font-bold cursor-pointer"
            >
              Reset &amp; Unlock
            </button>
          </form>
        )}
      </div>
    </div>
  );
}

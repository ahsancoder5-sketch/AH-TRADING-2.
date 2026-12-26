import React, { useState } from 'react';
import { CheckCircle2, Lock, RefreshCw, TrendingDown, TrendingUp, X, Zap } from 'lucide-react';
import { apiFetch } from '../lib/api';
import type { TradingAccountType, TradingOverviewResponse } from '../types/mt5';

interface OnTapTradePanelProps {
  open: boolean;
  onClose: () => void;
  symbol: string;
  decimals: number;
  bidPrice: number;
  askPrice: number;
  activeTradingAccount: TradingAccountType;
  onActiveTradingAccountChange?: (mode: TradingAccountType) => void;
  tradingOverview?: TradingOverviewResponse | null;
  onOrderSuccess?: (overview: TradingOverviewResponse | null) => void;
}

const LOT_PRESETS = [0.01, 0.05, 0.1, 0.5, 1.0];

export default function OnTapTradePanel({
  open,
  onClose,
  symbol,
  decimals,
  bidPrice,
  askPrice,
  activeTradingAccount,
  onActiveTradingAccountChange,
  tradingOverview,
  onOrderSuccess,
}: OnTapTradePanelProps) {
  const [volumeInput, setVolumeInput] = useState('0.01');
  const [slInput, setSlInput] = useState('');
  const [tpInput, setTpInput] = useState('');
  const [submittingSide, setSubmittingSide] = useState<'BUY' | 'SELL' | null>(null);
  const [feedback, setFeedback] = useState<{ ok: boolean; text: string } | null>(null);

  if (!open) return null;

  const isReal = activeTradingAccount === 'REAL';
  const liveEnabled = Boolean(tradingOverview?.liveIntegrationEnabled);
  const realConnected = Boolean(tradingOverview?.real.connected);
  const realBlockedMessage = isReal
    ? !liveEnabled
      ? 'This feature is coming soon. Connect DEMO or ask Admin to enable Live Integration.'
      : !realConnected
      ? 'REAL Exness MT5 account is not connected. Connect your REAL account in Dashboard first (no silent Demo fallback).'
      : null
    : null;

  const executeTap = async (direction: 'BUY' | 'SELL') => {
    if (realBlockedMessage) {
      setFeedback({ ok: false, text: realBlockedMessage });
      return;
    }
    const vol = Number(volumeInput);
    if (!Number.isFinite(vol) || vol <= 0) {
      setFeedback({ ok: false, text: 'Enter a valid positive lot/volume size.' });
      return;
    }

    setSubmittingSide(direction);
    setFeedback(null);
    try {
      const slNum = slInput.trim() ? Number(slInput) : null;
      const tpNum = tpInput.trim() ? Number(tpInput) : null;
      const res = await apiFetch<{
        ok: boolean;
        position?: { ticket: string; entryPrice: number; volume: number };
        overview?: TradingOverviewResponse;
      }>('/api/trading/on-tap', {
        method: 'POST',
        body: JSON.stringify({
          accountType: activeTradingAccount,
          symbol,
          direction,
          volume: vol,
          stopLoss: Number.isFinite(slNum as number) ? slNum : null,
          takeProfit: Number.isFinite(tpNum as number) ? tpNum : null,
          idempotencyKey: `ontap_${activeTradingAccount}_${symbol}_${direction}_${Date.now()}`,
        }),
      });
      if (res.overview) {
        onOrderSuccess?.(res.overview);
      } else {
        onOrderSuccess?.(null);
      }
      setFeedback({
        ok: true,
        text: `${activeTradingAccount} ${direction} ${vol} ${symbol} filled @ ${
          res.position?.entryPrice?.toFixed(decimals) || (direction === 'BUY' ? askPrice : bidPrice).toFixed(decimals)
        }`,
      });
    } catch (err) {
      setFeedback({
        ok: false,
        text: err instanceof Error ? err.message : 'On Tap execution rejected.',
      });
    } finally {
      setSubmittingSide(null);
    }
  };

  return (
    <div
      onMouseDown={(e) => e.stopPropagation()}
      onClick={(e) => e.stopPropagation()}
      className="absolute right-3 top-3 z-30 w-80 max-w-[calc(100vw-24px)] rounded-xl border border-[#D4AF37]/60 bg-[#0D0D0D]/95 backdrop-blur-md p-3.5 shadow-2xl space-y-3"
    >
      <div className="flex items-center justify-between gap-2 border-b border-[#302719] pb-2">
        <div className="flex items-center gap-1.5">
          <Zap className="w-4 h-4 text-[#D4AF37]" />
          <span className="font-mono text-xs font-bold text-[#F5D76E]">ON TAP TRADE · {symbol}</span>
        </div>
        <button
          type="button"
          onClick={onClose}
          title="Close On Tap panel"
          className="h-6 w-6 rounded border border-[#302719] bg-[#141414] hover:border-[#D4AF37] text-[#A6A6A6] flex items-center justify-center cursor-pointer"
        >
          <X className="w-3.5 h-3.5" />
        </button>
      </div>

      {/* Account Mode Selector (Strict Isolation — never silently switches REAL to DEMO) */}
      <div className="flex items-center justify-between gap-2">
        <span className="text-[10px] font-mono uppercase text-[#A6A6A6]">Target Account</span>
        <div className="inline-flex rounded border border-[#302719] bg-[#050505] p-0.5 font-mono text-[10px]">
          <button
            type="button"
            onClick={() => {
              onActiveTradingAccountChange?.('DEMO');
              setFeedback(null);
            }}
            className={`px-2.5 py-1 rounded cursor-pointer font-bold ${
              activeTradingAccount === 'DEMO'
                ? 'bg-[#3B82F6] text-white'
                : 'text-[#A6A6A6] hover:text-[#F5F5F5]'
            }`}
          >
            DEMO
          </button>
          <button
            type="button"
            onClick={() => {
              onActiveTradingAccountChange?.('REAL');
              setFeedback(null);
            }}
            className={`px-2.5 py-1 rounded cursor-pointer font-bold inline-flex items-center gap-1 ${
              activeTradingAccount === 'REAL'
                ? realBlockedMessage
                  ? 'bg-[#FF4D5A]/20 text-[#FF4D5A] border border-[#FF4D5A]/50'
                  : 'bg-[#00D68F] text-[#050505]'
                : 'text-[#A6A6A6] hover:text-[#F5F5F5]'
            }`}
          >
            {(!liveEnabled || !realConnected) && <Lock className="w-2.5 h-2.5" />}
            <span>REAL</span>
          </button>
        </div>
      </div>

      {realBlockedMessage && (
        <div className="p-2 rounded border border-[#FF4D5A]/50 bg-[#1F0B0D] text-[11px] font-mono text-[#FF4D5A]">
          {realBlockedMessage}
        </div>
      )}

      {/* Lot Presets + Size */}
      <div className="space-y-1.5">
        <div className="flex items-center justify-between text-[10px] font-mono text-[#A6A6A6]">
          <span>Volume (Lots)</span>
          <span>
            {isReal && tradingOverview?.real.snapshot
              ? `Free: $${tradingOverview.real.snapshot.freeMargin.toFixed(2)}`
              : tradingOverview?.demo.snapshot
              ? `Free: $${tradingOverview.demo.snapshot.freeMargin.toFixed(2)}`
              : ''}
          </span>
        </div>
        <div className="grid grid-cols-5 gap-1">
          {LOT_PRESETS.map((lot) => (
            <button
              key={lot}
              type="button"
              onClick={() => setVolumeInput(String(lot))}
              className={`h-7 rounded border font-mono text-[10px] cursor-pointer ${
                Number(volumeInput) === lot
                  ? 'border-[#D4AF37] bg-[#1A1710] text-[#F5D76E] font-bold'
                  : 'border-[#302719] bg-[#050505] text-[#A6A6A6]'
              }`}
            >
              {lot}
            </button>
          ))}
        </div>
        <input
          type="number"
          step="0.01"
          min="0.01"
          value={volumeInput}
          onChange={(e) => setVolumeInput(e.target.value)}
          className="w-full h-8 px-2.5 rounded bg-[#050505] border border-[#302719] focus:border-[#D4AF37] font-mono text-xs text-[#F5F5F5]"
        />
      </div>

      {/* Optional SL / TP */}
      <div className="grid grid-cols-2 gap-2 text-[10px] font-mono">
        <label className="space-y-1">
          <span className="text-[#FF4D5A]">Stop Loss (optional)</span>
          <input
            type="number"
            step="any"
            value={slInput}
            onChange={(e) => setSlInput(e.target.value)}
            placeholder="None"
            className="w-full h-8 px-2 rounded bg-[#050505] border border-[#302719] focus:border-[#FF4D5A] text-xs text-[#F5F5F5]"
          />
        </label>
        <label className="space-y-1">
          <span className="text-[#00D68F]">Take Profit (optional)</span>
          <input
            type="number"
            step="any"
            value={tpInput}
            onChange={(e) => setTpInput(e.target.value)}
            placeholder="None"
            className="w-full h-8 px-2 rounded bg-[#050505] border border-[#302719] focus:border-[#00D68F] text-xs text-[#F5F5F5]"
          />
        </label>
      </div>

      {/* Instant SELL / BUY Action Buttons */}
      <div className="grid grid-cols-2 gap-2">
        <button
          type="button"
          disabled={Boolean(realBlockedMessage) || submittingSide !== null || bidPrice <= 0}
          onClick={() => void executeTap('SELL')}
          className="h-12 px-2 rounded-lg bg-[#FF4D5A] hover:bg-[#FF6470] text-white font-mono flex flex-col items-center justify-center cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed"
        >
          <span className="text-[10px] font-bold flex items-center gap-1">
            {submittingSide === 'SELL' ? (
              <RefreshCw className="w-3 h-3 animate-spin" />
            ) : (
              <TrendingDown className="w-3 h-3" />
            )}
            <span>SELL NOW</span>
          </span>
          <span className="text-xs font-extrabold tabular-nums">
            {bidPrice > 0 ? bidPrice.toFixed(decimals) : '—'}
          </span>
        </button>

        <button
          type="button"
          disabled={Boolean(realBlockedMessage) || submittingSide !== null || askPrice <= 0}
          onClick={() => void executeTap('BUY')}
          className="h-12 px-2 rounded-lg bg-[#00D68F] hover:bg-[#00F0A0] text-[#050505] font-mono flex flex-col items-center justify-center cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed"
        >
          <span className="text-[10px] font-bold flex items-center gap-1">
            {submittingSide === 'BUY' ? (
              <RefreshCw className="w-3 h-3 animate-spin" />
            ) : (
              <TrendingUp className="w-3 h-3" />
            )}
            <span>BUY NOW</span>
          </span>
          <span className="text-xs font-extrabold tabular-nums">
            {askPrice > 0 ? askPrice.toFixed(decimals) : '—'}
          </span>
        </button>
      </div>

      {feedback && (
        <div
          className={`p-2 rounded border text-[11px] font-mono flex items-start gap-1.5 ${
            feedback.ok
              ? 'border-[#00D68F]/50 bg-[#071D15] text-[#00D68F]'
              : 'border-[#FF4D5A]/50 bg-[#1F0B0D] text-[#FF4D5A]'
          }`}
        >
          {feedback.ok && <CheckCircle2 className="w-3.5 h-3.5 shrink-0 mt-0.5" />}
          <span>{feedback.text}</span>
        </div>
      )}
    </div>
  );
}

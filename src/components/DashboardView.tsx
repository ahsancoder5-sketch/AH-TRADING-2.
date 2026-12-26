import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowUpRight,
  Bot,
  Filter,
  History,
  LineChart,
  Lock,
  RefreshCw,
  RotateCcw,
  Settings,
  ShieldAlert,
  ShieldCheck,
  XCircle,
} from 'lucide-react';
import type {
  DemoBalanceActivityEntry,
  JournalEntry,
  MarketInstrument,
  MarketQuote,
  PaperClosedTrade,
  TradeSignal,
} from '../types/trading';
import type { TradingAccountType, TradingOverviewResponse } from '../types/mt5';
import { apiFetch } from '../lib/api';
import SignalCard from './SignalCard';
import AssetLogo from './AssetLogo';
import DemoAiJournalSection from './DemoAiJournalSection';

interface UnifiedAiSetupRow {
  setupId: string;
  signalId: string;
  tradeCode?: string;
  source: 'CHART_AI' | 'CHATBOX_AI';
  accountType: TradingAccountType;
  symbol: string;
  timeframe: string;
  direction: 'BUY' | 'SELL';
  entry: number;
  stopLoss: number;
  tp1: number;
  tp2: number;
  tp3: number;
  confidence: number;
  executionStatus:
    | 'ACTIVE_PENDING'
    | 'EXECUTED'
    | 'REJECTED'
    | 'CONFLICT_BLOCKED'
    | 'COMPLETED'
    | 'CANCELLED'
    | 'EXPIRED'
    | 'CLOSED';
  brokerOrderId?: string | null;
  statusNote?: string;
  createdAt: string;
  updatedAt: string;
}

interface OrderLifecycleEventRow {
  eventId: string;
  internalOrderId: string;
  brokerOrderId?: string | null;
  accountType: TradingAccountType;
  symbol: string;
  source: string;
  eventType: string;
  detail: string;
  timestamp: string;
}


interface DashboardViewProps {
  instruments: MarketInstrument[];
  quotes: MarketQuote[];
  signals: TradeSignal[];
  journal: JournalEntry[];
  exnessStatus: { configured: boolean; message: string };
  loadingQuotes: boolean;
  onRefreshQuotes: () => void;
  onOpenChart: (symbol: string) => void;
  onOpenAssistant: (symbol: string) => void;
  onViewSignalOnChart: (signal: TradeSignal) => void;
  onEvaluateSignal: (signalId: string) => Promise<void>;
  onOpenJournal?: () => void;
  tradingOverview?: TradingOverviewResponse | null;
  activeTradingAccount?: TradingAccountType;
  onActiveTradingAccountChange?: (mode: TradingAccountType) => void;
  onTradingOverviewChange?: (ov: TradingOverviewResponse) => void;
}

export default function DashboardView({
  instruments,
  quotes,
  signals,
  journal: _journal,
  exnessStatus: _exnessStatus,
  loadingQuotes,
  onRefreshQuotes,
  onOpenChart,
  onOpenAssistant,
  onViewSignalOnChart,
  onEvaluateSignal,
  onOpenJournal: _onOpenJournal,
  tradingOverview: externalTradingOverview,
  activeTradingAccount = 'DEMO',
  onActiveTradingAccountChange,
  onTradingOverviewChange,
}: DashboardViewProps) {
  const [localOverview, setLocalOverview] = useState<TradingOverviewResponse | null>(null);
  const [accountLoading, setAccountLoading] = useState(false);
  const [accountError, setAccountError] = useState<{
    message: string;
    romanUrdu?: string;
    suggestedFix?: string;
  } | null>(null);
  const [showConnectRealModal, setShowConnectRealModal] = useState(false);
  const [realLoginInput, setRealLoginInput] = useState('');
  const [realServerInput, setRealServerInput] = useState('Exness-MT5Real');
  const [realPasswordInput, setRealPasswordInput] = useState('');
  const [connectingReal, setConnectingReal] = useState(false);
  const [confirmDisconnectReal, setConfirmDisconnectReal] = useState(false);
  const [togglingAiFor, setTogglingAiFor] = useState<TradingAccountType | null>(null);
  const [syncingReal, setSyncingReal] = useState(false);
  const [syncTab, setSyncTab] = useState<
    'positions' | 'pending' | 'history' | 'tp_hit' | 'sl_hit' | 'ai_setups' | 'lifecycle'
  >('positions');
  const [aiSetups, setAiSetups] = useState<UnifiedAiSetupRow[]>([]);
  const [lifecycleEvents, setLifecycleEvents] = useState<OrderLifecycleEventRow[]>([]);
  const [demoClosedTrades, setDemoClosedTrades] = useState<PaperClosedTrade[]>([]);
  const [demoBalanceLog, setDemoBalanceLog] = useState<DemoBalanceActivityEntry[]>([]);
  const [demoStartingBalance, setDemoStartingBalance] = useState<number>(10000);
  const [cancellingSetupId, setCancellingSetupId] = useState<string | null>(null);
  const [cancellingPendingId, setCancellingPendingId] = useState<string | null>(null);

  // Demo RESET & SETTINGS (Deposit / Withdrawal) modal state
  const [showDemoResetModal, setShowDemoResetModal] = useState(false);
  const [demoResetting, setDemoResetting] = useState(false);
  const [demoActionMsg, setDemoActionMsg] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [showDemoSettingsModal, setShowDemoSettingsModal] = useState(false);
  const [adjustType, setAdjustType] = useState<'DEPOSIT' | 'WITHDRAWAL'>('DEPOSIT');
  const [adjustAmountInput, setAdjustAmountInput] = useState<string>('1000');
  const [adjustNoteInput, setAdjustNoteInput] = useState<string>('');
  const [adjustingDemo, setAdjustingDemo] = useState(false);

  // Unified Demo/Real history filter controls
  const [filterSymbol, setFilterSymbol] = useState<string>('');
  const [filterDate, setFilterDate] = useState<string>('');
  const [filterSide, setFilterSide] = useState<'ALL' | 'BUY' | 'SELL'>('ALL');
  const [filterSource, setFilterSource] = useState<
    'ALL' | 'MANUAL TRADE' | 'AI AUTO TRADE' | 'CHART AI' | 'CHATBOX AI'
  >('ALL');
  const [filterPnl, setFilterPnl] = useState<'ALL' | 'PROFIT' | 'LOSS' | 'BREAKEVEN'>('ALL');

  const overview = externalTradingOverview ?? localOverview;

  const loadAccountSummary = async () => {
    setAccountLoading(true);
    try {
      const res = await apiFetch<TradingOverviewResponse>('/api/trading/account-overview');
      setLocalOverview(res);
      onTradingOverviewChange?.(res);
      setAccountError(null);
    } catch {
      // Keep UI functional even if overview endpoint is temporarily unreachable
    } finally {
      setAccountLoading(false);
    }
  };

  const loadSynchronizedRecords = async (acct: TradingAccountType) => {
    try {
      const [setupRes, evRes] = await Promise.all([
        apiFetch<{ setups: UnifiedAiSetupRow[] }>(`/api/trading/ai-setups?accountType=${acct}`),
        apiFetch<{ events: OrderLifecycleEventRow[] }>(`/api/trading/lifecycle-events?accountType=${acct}`),
      ]);
      setAiSetups(Array.isArray(setupRes.setups) ? setupRes.setups : []);
      setLifecycleEvents(Array.isArray(evRes.events) ? evRes.events : []);
    } catch {
      // keep existing rows if temporarily unreachable
    }
    if (acct === 'DEMO') {
      try {
        const paperRes = await apiFetch<{
          state?: {
            closedTrades?: PaperClosedTrade[];
            balanceActivityLog?: DemoBalanceActivityEntry[];
            config?: { startingBalanceUsd?: number };
          };
          closedTrades?: PaperClosedTrade[];
        }>('/api/paper/state');
        const closed = Array.isArray(paperRes.state?.closedTrades)
          ? paperRes.state.closedTrades
          : Array.isArray(paperRes.closedTrades)
          ? paperRes.closedTrades
          : [];
        setDemoClosedTrades(closed);
        setDemoBalanceLog(
          Array.isArray(paperRes.state?.balanceActivityLog) ? paperRes.state.balanceActivityLog : []
        );
        if (typeof paperRes.state?.config?.startingBalanceUsd === 'number') {
          setDemoStartingBalance(paperRes.state.config.startingBalanceUsd);
        }
      } catch {
        // non-fatal
      }
    }
  };

  const handleConfirmDemoReset = async () => {
    setDemoResetting(true);
    setDemoActionMsg(null);
    try {
      const res = await apiFetch<{
        state?: {
          closedTrades?: PaperClosedTrade[];
          balanceActivityLog?: DemoBalanceActivityEntry[];
          config?: { startingBalanceUsd?: number };
        };
      }>('/api/paper/reset', {
        method: 'POST',
        body: JSON.stringify({ startingBalanceUsd: demoStartingBalance }),
      });
      if (res.state?.closedTrades) setDemoClosedTrades(res.state.closedTrades);
      if (res.state?.balanceActivityLog) setDemoBalanceLog(res.state.balanceActivityLog);
      setShowDemoResetModal(false);
      setDemoActionMsg({
        type: 'ok',
        text: `Demo balance reset to $${demoStartingBalance.toLocaleString('en-US')}. All trade history, AI Journal, TP HIT & SL HIT records preserved.`,
      });
      await loadAccountSummary();
      await loadSynchronizedRecords('DEMO');
    } catch (err) {
      setDemoActionMsg({
        type: 'err',
        text: err instanceof Error ? err.message : 'Unable to reset Demo Account.',
      });
      setShowDemoResetModal(false);
    } finally {
      setDemoResetting(false);
    }
  };

  const handleSubmitDemoBalanceAdjust = async (e: React.FormEvent) => {
    e.preventDefault();
    const amount = Number(adjustAmountInput);
    if (!Number.isFinite(amount) || amount <= 0) {
      setDemoActionMsg({ type: 'err', text: 'Enter a valid positive USD amount.' });
      return;
    }
    setAdjustingDemo(true);
    setDemoActionMsg(null);
    try {
      const res = await apiFetch<{
        state?: {
          balanceActivityLog?: DemoBalanceActivityEntry[];
        };
      }>('/api/paper/balance-adjust', {
        method: 'POST',
        body: JSON.stringify({
          action: adjustType,
          amountUsd: amount,
          note: adjustNoteInput.trim() || undefined,
        }),
      });
      if (res.state?.balanceActivityLog) setDemoBalanceLog(res.state.balanceActivityLog);
      setAdjustNoteInput('');
      setDemoActionMsg({
        type: 'ok',
        text: `Simulated ${adjustType === 'DEPOSIT' ? 'Deposit' : 'Withdrawal'} of $${amount.toLocaleString('en-US', { minimumFractionDigits: 2 })} saved (excluded from trading P/L).`,
      });
      await loadAccountSummary();
    } catch (err) {
      setDemoActionMsg({
        type: 'err',
        text: err instanceof Error ? err.message : 'Unable to adjust Demo balance.',
      });
    } finally {
      setAdjustingDemo(false);
    }
  };

  useEffect(() => {
    if (!externalTradingOverview) {
      void loadAccountSummary();
    }
    void loadSynchronizedRecords(activeTradingAccount);
    const onWsTradingUpdated = () => {
      void loadAccountSummary();
      void loadSynchronizedRecords(activeTradingAccount);
    };
    window.addEventListener('ah:trading-updated', onWsTradingUpdated);
    return () => window.removeEventListener('ah:trading-updated', onWsTradingUpdated);
  }, [activeTradingAccount]); // eslint-disable-line react-hooks/exhaustive-deps

  const handleCancelAiSetup = async (setupId: string) => {
    setCancellingSetupId(setupId);
    setAccountError(null);
    try {
      await apiFetch(`/api/trading/ai-setups/${encodeURIComponent(setupId)}/cancel`, {
        method: 'POST',
      });
      await loadSynchronizedRecords(activeTradingAccount);
    } catch (err) {
      setAccountError({
        message: err instanceof Error ? err.message : 'Unable to cancel pending AI setup.',
      });
    } finally {
      setCancellingSetupId(null);
    }
  };

  const handleCancelPendingOrder = async (orderId: string) => {
    setCancellingPendingId(orderId);
    setAccountError(null);
    try {
      const res = await apiFetch<{ ok: boolean; overview?: TradingOverviewResponse }>(
        `/api/trading/pending/${encodeURIComponent(orderId)}?accountType=${activeTradingAccount}`,
        { method: 'DELETE' }
      );
      if (res.overview) {
        setLocalOverview(res.overview);
        onTradingOverviewChange?.(res.overview);
      }
      await loadSynchronizedRecords(activeTradingAccount);
    } catch (err) {
      setAccountError({
        message: err instanceof Error ? err.message : 'Unable to cancel pending order.',
      });
    } finally {
      setCancellingPendingId(null);
    }
  };

  const handleToggleAiAutoTrade = async (accountType: TradingAccountType, nextEnabled: boolean) => {
    setTogglingAiFor(accountType);
    setAccountError(null);
    try {
      const res = await apiFetch<{ ok: boolean; overview: TradingOverviewResponse }>(
        '/api/trading/ai-auto-trade',
        {
          method: 'POST',
          body: JSON.stringify({ accountType, enabled: nextEnabled }),
        }
      );
      if (res.overview) {
        setLocalOverview(res.overview);
        onTradingOverviewChange?.(res.overview);
      }
    } catch (err) {
      setAccountError({
        message: err instanceof Error ? err.message : `Unable to update AI Auto Trade for ${accountType}.`,
      });
    } finally {
      setTogglingAiFor(null);
    }
  };

  const handleConnectRealAccount = async (e: React.FormEvent) => {
    e.preventDefault();
    setConnectingReal(true);
    setAccountError(null);
    try {
      const res = await apiFetch<{ ok: boolean; overview: TradingOverviewResponse }>(
        '/api/trading/real-account/connect',
        {
          method: 'POST',
          body: JSON.stringify({
            login: realLoginInput.trim(),
            server: realServerInput.trim(),
            password: realPasswordInput,
          }),
        }
      );
      if (res.overview) {
        setLocalOverview(res.overview);
        onTradingOverviewChange?.(res.overview);
      }
      setRealPasswordInput('');
      setShowConnectRealModal(false);
      onActiveTradingAccountChange?.('REAL');
    } catch (err) {
      const e2 = err as Error & { romanUrdu?: string; suggestedFix?: string };
      setAccountError({
        message: e2.message || 'Failed to connect Exness MT5 Real account.',
        romanUrdu: e2.romanUrdu,
        suggestedFix: e2.suggestedFix,
      });
      await loadAccountSummary();
    } finally {
      setConnectingReal(false);
    }
  };

  const handleSyncRealAccount = async () => {
    setSyncingReal(true);
    setAccountError(null);
    try {
      const res = await apiFetch<{ ok: boolean; overview: TradingOverviewResponse }>(
        '/api/trading/real-account/sync',
        { method: 'POST' }
      );
      if (res.overview) {
        setLocalOverview(res.overview);
        onTradingOverviewChange?.(res.overview);
      }
    } catch (err) {
      const e2 = err as Error & { romanUrdu?: string; suggestedFix?: string };
      setAccountError({
        message: e2.message || 'Failed to sync Exness MT5 Real account.',
        romanUrdu: e2.romanUrdu,
        suggestedFix: e2.suggestedFix,
      });
    } finally {
      setSyncingReal(false);
    }
  };

  const handleDisconnectRealAccount = async () => {
    setAccountLoading(true);
    setAccountError(null);
    try {
      const res = await apiFetch<{ ok: boolean; overview: TradingOverviewResponse }>(
        '/api/trading/real-account/disconnect',
        { method: 'POST' }
      );
      if (res.overview) {
        setLocalOverview(res.overview);
        onTradingOverviewChange?.(res.overview);
      }
      setConfirmDisconnectReal(false);
      if (activeTradingAccount === 'REAL') {
        onActiveTradingAccountChange?.('DEMO');
      }
    } catch (err) {
      setAccountError({
        message: err instanceof Error ? err.message : 'Unable to disconnect Exness MT5 Real account.',
      });
    } finally {
      setAccountLoading(false);
    }
  };

  const validSignals = useMemo(
    () => signals.filter((s): s is TradeSignal => Boolean(s && s.id)),
    [signals]
  );

  const quoteMap = useMemo(() => new Map(quotes.map((q) => [q.symbol, q])), [quotes]);
  const instMap = useMemo(() => new Map(instruments.map((i) => [i.symbol, i])), [instruments]);

  const connectedCount = quotes.filter((q) => q.connectionStatus === 'CONNECTED').length;

  return (
    <div className="space-y-6">
      {/* Top Overview Header */}
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-[#302719] pb-4">
        <div>
          <p className="text-xs font-mono text-[#D4AF37]">AH AI PROFIT · Institutional P&amp;L &amp; Auto-Journal Desk</p>
          <h1 className="mt-0.5 font-display text-xl sm:text-2xl font-bold tracking-tight text-[#F5F5F5]">
            Institutional Trading Desk
          </h1>
        </div>
        <div className="flex items-center gap-3">
          <div className="text-xs font-mono text-[#A6A6A6] flex items-center gap-2">
            <span
              className={`w-2 h-2 rounded-full ${
                connectedCount > 0 ? 'bg-[#00D68F]' : 'bg-[#FF4D5A]'
              }`}
            />
            <span>
              {connectedCount}/{instruments.length} Live Feeds Connected
            </span>
          </div>
          <button
            type="button"
            onClick={onRefreshQuotes}
            disabled={loadingQuotes}
            className="h-8 px-3 rounded border border-[#302719] bg-[#111111] hover:border-[#D4AF37] text-xs font-medium text-[#F5F5F5] inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
          >
            <RefreshCw className={`w-3.5 h-3.5 text-[#D4AF37] ${loadingQuotes ? 'animate-spin' : ''}`} />
            <span>Refresh Feeds</span>
          </button>
        </div>
      </div>

      {/* DEMO ACCOUNT + LIVE ACCOUNT (Exness MT5) Cards — Strict Account Isolation */}
      <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
        {/* DEMO ACCOUNT Card */}
        <div
          className={`rounded-lg border p-4 space-y-3 ${
            activeTradingAccount === 'DEMO'
              ? 'border-[#3B82F6]/60 bg-[#0D0D0D]'
              : 'border-[#302719] bg-[#0D0D0D]'
          }`}
        >
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#302719]/70 pb-2.5">
            <div className="flex items-center gap-2">
              <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded border border-[#3B82F6]/50 bg-[#0B1726] text-[#60A5FA] font-mono text-[11px] font-bold">
                <ShieldCheck className="w-3.5 h-3.5" />
                <span>DEMO ACCOUNT</span>
              </span>
              <span className="text-[11px] text-[#A6A6A6] font-mono">Simulated Funds</span>
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                disabled={togglingAiFor === 'DEMO'}
                onClick={() =>
                  void handleToggleAiAutoTrade('DEMO', !(overview?.demo.aiAutoTradeEnabled ?? false))
                }
                className={`h-7 px-2.5 rounded border font-mono text-[10px] font-bold inline-flex items-center gap-1 cursor-pointer ${
                  overview?.demo.aiAutoTradeEnabled
                    ? 'border-[#00D68F]/60 bg-[#00D68F] text-[#050505]'
                    : 'border-[#302719] bg-[#141414] text-[#A6A6A6] hover:text-[#F5F5F5]'
                }`}
              >
                <Bot className="w-3 h-3" />
                <span>AI AUTO TRADE {overview?.demo.aiAutoTradeEnabled ? 'ON' : 'OFF'}</span>
              </button>

              {onActiveTradingAccountChange && (
                <button
                  type="button"
                  onClick={() => onActiveTradingAccountChange('DEMO')}
                  className={`h-7 px-2.5 rounded border font-mono text-[10px] font-bold cursor-pointer ${
                    activeTradingAccount === 'DEMO'
                      ? 'border-[#3B82F6] bg-[#0B1726] text-[#60A5FA]'
                      : 'border-[#302719] bg-[#141414] text-[#A6A6A6]'
                  }`}
                >
                  {activeTradingAccount === 'DEMO' ? 'ACTIVE MODE' : 'Use DEMO'}
                </button>
              )}

              <button
                type="button"
                onClick={() => {
                  setDemoActionMsg(null);
                  setShowDemoResetModal(true);
                }}
                title="Reset Demo balance (preserves all trade history & AI Journal)"
                className="h-7 px-2 rounded border border-[#D4AF37]/50 bg-[#1A1710] hover:bg-[#D4AF37] hover:text-[#050505] text-[#F5D76E] font-mono text-[10px] font-bold inline-flex items-center gap-1 cursor-pointer"
              >
                <RotateCcw className="w-3 h-3" />
                <span>RESET</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  setDemoActionMsg(null);
                  setShowDemoSettingsModal(true);
                }}
                title="Demo Deposit / Withdrawal & Balance Activity Log"
                className="h-7 px-2 rounded border border-[#302719] bg-[#141414] hover:border-[#D4AF37] text-[#F5F5F5] hover:text-[#F5D76E] font-mono text-[10px] inline-flex items-center gap-1 cursor-pointer"
              >
                <Settings className="w-3 h-3" />
                <span>SETTINGS</span>
              </button>
            </div>
          </div>

          {demoActionMsg && (
            <div
              className={`px-2.5 py-1.5 rounded border font-mono text-[11px] flex items-center justify-between gap-2 ${
                demoActionMsg.type === 'ok'
                  ? 'border-[#00D68F]/50 bg-[#0B1C16] text-[#00D68F]'
                  : 'border-[#FF4D5A]/50 bg-[#1F0B0D] text-[#FF4D5A]'
              }`}
            >
              <span>{demoActionMsg.text}</span>
              <button
                type="button"
                onClick={() => setDemoActionMsg(null)}
                className="text-[10px] underline cursor-pointer shrink-0"
              >
                Dismiss
              </button>
            </div>
          )}

          {overview?.demo.snapshot ? (
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 font-mono text-xs">
              <div>
                <div className="text-[10px] text-[#A6A6A6]">Balance</div>
                <div className="font-bold text-[#60A5FA] tabular-nums">
                  ${overview.demo.snapshot.balance.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                </div>
              </div>
              <div>
                <div className="text-[10px] text-[#A6A6A6]">Equity</div>
                <div className="font-bold text-[#F5F5F5] tabular-nums">
                  ${overview.demo.snapshot.equity.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                </div>
              </div>
              <div>
                <div className="text-[10px] text-[#A6A6A6]">Free Margin</div>
                <div className="font-bold text-[#F5F5F5] tabular-nums">
                  ${overview.demo.snapshot.freeMargin.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                </div>
              </div>
              <div>
                <div className="text-[10px] text-[#A6A6A6]">Floating P/L</div>
                <div
                  className={`font-bold tabular-nums ${
                    overview.demo.snapshot.floatingPnl >= 0 ? 'text-[#00D68F]' : 'text-[#FF4D5A]'
                  }`}
                >
                  {overview.demo.snapshot.floatingPnl >= 0 ? '+' : ''}${overview.demo.snapshot.floatingPnl.toFixed(2)}
                </div>
              </div>
              <div>
                <div className="text-[10px] text-[#A6A6A6]">Used Margin</div>
                <div className="font-bold text-[#F5F5F5] tabular-nums">
                  ${overview.demo.snapshot.usedMargin.toFixed(2)}
                </div>
              </div>
              <div>
                <div className="text-[10px] text-[#A6A6A6]">Today&apos;s P/L</div>
                <div
                  className={`font-bold tabular-nums ${
                    overview.demo.snapshot.todaysPnl >= 0 ? 'text-[#00D68F]' : 'text-[#FF4D5A]'
                  }`}
                >
                  {overview.demo.snapshot.todaysPnl >= 0 ? '+' : ''}${overview.demo.snapshot.todaysPnl.toFixed(2)}
                </div>
              </div>
              <div>
                <div className="text-[10px] text-[#A6A6A6]">Today&apos;s Trades</div>
                <div className="font-bold text-[#F5F5F5] tabular-nums">
                  {overview.demo.snapshot.todaysTradesCount}
                </div>
              </div>
              <div>
                <div className="text-[10px] text-[#A6A6A6]">Open / Pending</div>
                <div className="font-bold text-[#F5D76E] tabular-nums">
                  {overview.demo.snapshot.openPositions.length} / {overview.demo.snapshot.pendingOrders.length}
                </div>
              </div>
            </div>
          ) : (
            <div className="text-xs font-mono text-[#A6A6A6] py-3">Loading Demo Account metrics...</div>
          )}
        </div>

        {/* LIVE ACCOUNT (EXNESS MT5 REAL) Card */}
        <div
          className={`rounded-lg border p-4 space-y-3 ${
            overview?.real.connected && activeTradingAccount === 'REAL'
              ? 'border-[#00D68F]/60 bg-[#071611]'
              : 'border-[#D4AF37]/40 bg-[#0D0D0D]'
          }`}
        >
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#302719]/70 pb-2.5">
            <div className="flex items-center gap-2">
              <span
                className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded border font-mono text-[11px] font-bold ${
                  overview?.real.connected
                    ? 'border-[#00D68F]/60 bg-[#00D68F]/15 text-[#00D68F]'
                    : 'border-[#D4AF37]/50 bg-[#1A1710] text-[#F5D76E]'
                }`}
              >
                {overview?.real.connected ? <ShieldAlert className="w-3.5 h-3.5" /> : <Lock className="w-3.5 h-3.5" />}
                <span>{overview?.real.connected ? 'MY REAL ACCOUNT · EXNESS MT5' : 'LIVE ACCOUNT'}</span>
              </span>
              {overview?.real.connected && overview.real.snapshot && (
                <span className="text-[11px] font-mono text-[#A6A6A6]">
                  {overview.real.snapshot.server} · {overview.real.snapshot.loginMasked}
                </span>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              {!overview?.liveIntegrationEnabled ? (
                <button
                  type="button"
                  disabled
                  title="This feature is coming soon."
                  className="h-7 px-3 rounded border border-[#302719] bg-[#141414] text-[#A6A6A6] font-mono text-[10px] font-bold inline-flex items-center gap-1.5 opacity-60 cursor-not-allowed"
                >
                  <Lock className="w-3 h-3" />
                  <span>ADD ACCOUNT — REAL</span>
                </button>
              ) : !overview.real.connected ? (
                <button
                  type="button"
                  onClick={() => {
                    setAccountError(null);
                    setShowConnectRealModal(true);
                  }}
                  className="h-7 px-3 rounded border border-[#00D68F]/60 bg-[#00D68F] hover:bg-[#00F0A0] text-[#050505] font-mono text-[10px] font-bold inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <span>ADD ACCOUNT — REAL</span>
                </button>
              ) : (
                <>
                  <button
                    type="button"
                    disabled={togglingAiFor === 'REAL'}
                    onClick={() =>
                      void handleToggleAiAutoTrade('REAL', !(overview.real.aiAutoTradeEnabled ?? false))
                    }
                    className={`h-7 px-2.5 rounded border font-mono text-[10px] font-bold inline-flex items-center gap-1 cursor-pointer ${
                      overview.real.aiAutoTradeEnabled
                        ? 'border-[#00D68F]/60 bg-[#00D68F] text-[#050505]'
                        : 'border-[#302719] bg-[#141414] text-[#A6A6A6] hover:text-[#F5F5F5]'
                    }`}
                  >
                    <Bot className="w-3 h-3" />
                    <span>AI AUTO TRADE {overview.real.aiAutoTradeEnabled ? 'ON' : 'OFF'}</span>
                  </button>

                  {onActiveTradingAccountChange && (
                    <button
                      type="button"
                      onClick={() => onActiveTradingAccountChange('REAL')}
                      className={`h-7 px-2.5 rounded border font-mono text-[10px] font-bold cursor-pointer ${
                        activeTradingAccount === 'REAL'
                          ? 'border-[#00D68F] bg-[#00D68F]/20 text-[#00D68F]'
                          : 'border-[#302719] bg-[#141414] text-[#A6A6A6]'
                      }`}
                    >
                      {activeTradingAccount === 'REAL' ? 'ACTIVE MODE' : 'Use REAL'}
                    </button>
                  )}

                  <button
                    type="button"
                    disabled={syncingReal}
                    onClick={() => void handleSyncRealAccount()}
                    title="Sync live MT5 balances and positions"
                    className="h-7 px-2 rounded border border-[#302719] bg-[#141414] hover:border-[#D4AF37] text-[#F5D76E] font-mono text-[10px] inline-flex items-center gap-1 cursor-pointer"
                  >
                    <RefreshCw className={`w-3 h-3 ${syncingReal ? 'animate-spin' : ''}`} />
                    <span>Sync</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => setConfirmDisconnectReal(true)}
                    className="h-7 px-2 rounded border border-[#FF4D5A]/50 bg-[#1F0B0D] hover:bg-[#FF4D5A]/20 text-[#FF4D5A] font-mono text-[10px] font-bold cursor-pointer"
                  >
                    Disconnect
                  </button>
                </>
              )}
            </div>
          </div>

          {accountError && (
            <div className="p-2.5 rounded border border-[#FF4D5A]/50 bg-[#1F0B0D] text-[#FF4D5A] text-xs font-mono space-y-1">
              <div>{accountError.message}</div>
              {accountError.romanUrdu && (
                <div className="text-[11px] opacity-90">Urdu: {accountError.romanUrdu}</div>
              )}
              {accountError.suggestedFix && (
                <div className="text-[11px] text-[#F5D76E]">Fix: {accountError.suggestedFix}</div>
              )}
            </div>
          )}

          {!overview?.liveIntegrationEnabled ? (
            <div className="p-3 rounded-lg border border-[#302719] bg-[#080808] flex items-center justify-between gap-3">
              <div className="space-y-0.5">
                <div className="text-xs font-semibold text-[#F5D76E]">This feature is coming soon.</div>
                <div className="text-[11px] text-[#A6A6A6]">
                  Live Exness MT5 account connection is currently disabled by Admin. Demo Trading remains fully active and completely isolated.
                </div>
              </div>
              <Lock className="w-5 h-5 text-[#D4AF37] shrink-0" />
            </div>
          ) : overview.real.connected && overview.real.snapshot ? (
            <div className="space-y-2.5">
              {confirmDisconnectReal && (
                <div className="p-2.5 rounded border border-[#FF4D5A]/50 bg-[#1F0B0D] flex flex-wrap items-center justify-between gap-2 text-xs">
                  <span className="text-[#F5F5F5]">
                    Disconnect Exness MT5 account? Your existing open broker positions remain untouched on MT5.
                  </span>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setConfirmDisconnectReal(false)}
                      className="h-7 px-2.5 rounded border border-[#302719] bg-[#141414] text-xs cursor-pointer"
                    >
                      Cancel
                    </button>
                    <button
                      type="button"
                      disabled={accountLoading}
                      onClick={() => void handleDisconnectRealAccount()}
                      className="h-7 px-3 rounded bg-[#FF4D5A] text-white text-xs font-bold cursor-pointer"
                    >
                      Confirm Disconnect
                    </button>
                  </div>
                </div>
              )}

              <div className="grid grid-cols-2 sm:grid-cols-5 gap-2.5 font-mono text-xs">
                <div>
                  <div className="text-[10px] text-[#A6A6A6]">Real Balance</div>
                  <div className="font-bold text-[#00D68F] tabular-nums">
                    {overview.real.snapshot.balance.toFixed(2)} {overview.real.snapshot.currency}
                  </div>
                </div>
                <div>
                  <div className="text-[10px] text-[#A6A6A6]">Real Equity</div>
                  <div className="font-bold text-[#F5F5F5] tabular-nums">
                    {overview.real.snapshot.equity.toFixed(2)} {overview.real.snapshot.currency}
                  </div>
                </div>
                <div>
                  <div className="text-[10px] text-[#A6A6A6]">Free Margin</div>
                  <div className="font-bold text-[#F5F5F5] tabular-nums">
                    {overview.real.snapshot.freeMargin.toFixed(2)}
                  </div>
                </div>
                <div>
                  <div className="text-[10px] text-[#A6A6A6]">Used Margin</div>
                  <div className="font-bold text-[#F5F5F5] tabular-nums">
                    {overview.real.snapshot.usedMargin.toFixed(2)}
                  </div>
                </div>
                <div>
                  <div className="text-[10px] text-[#A6A6A6]">Margin Level</div>
                  <div className="font-bold text-[#F5D76E] tabular-nums">
                    {overview.real.snapshot.marginLevelPct !== null
                      ? `${overview.real.snapshot.marginLevelPct.toFixed(1)}%`
                      : 'N/A'}
                  </div>
                </div>
                <div>
                  <div className="text-[10px] text-[#A6A6A6]">Floating P/L</div>
                  <div
                    className={`font-bold tabular-nums ${
                      overview.real.snapshot.floatingPnl >= 0 ? 'text-[#00D68F]' : 'text-[#FF4D5A]'
                    }`}
                  >
                    {overview.real.snapshot.floatingPnl >= 0 ? '+' : ''}
                    {overview.real.snapshot.floatingPnl.toFixed(2)}
                  </div>
                </div>
                <div>
                  <div className="text-[10px] text-[#A6A6A6]">Today&apos;s P/L</div>
                  <div
                    className={`font-bold tabular-nums ${
                      overview.real.snapshot.todaysPnl >= 0 ? 'text-[#00D68F]' : 'text-[#FF4D5A]'
                    }`}
                  >
                    {overview.real.snapshot.todaysPnl >= 0 ? '+' : ''}
                    {overview.real.snapshot.todaysPnl.toFixed(2)}
                  </div>
                </div>
                <div>
                  <div className="text-[10px] text-[#A6A6A6]">Today&apos;s Trades</div>
                  <div className="font-bold text-[#F5F5F5] tabular-nums">
                    {overview.real.snapshot.todaysTradesCount}
                  </div>
                </div>
                <div>
                  <div className="text-[10px] text-[#A6A6A6]">Open / Pending</div>
                  <div className="font-bold text-[#F5D76E] tabular-nums">
                    {overview.real.snapshot.openPositions.length} / {overview.real.snapshot.pendingOrders.length}
                  </div>
                </div>
                <div>
                  <div className="text-[10px] text-[#A6A6A6]">Last Sync</div>
                  <div className="text-[11px] text-[#A6A6A6] tabular-nums">
                    {overview.real.lastSyncAt ? new Date(overview.real.lastSyncAt).toLocaleTimeString() : '—'}
                  </div>
                </div>
              </div>
            </div>
          ) : (
            <div className="p-3 rounded-lg border border-[#302719] bg-[#080808] space-y-1.5 text-xs">
              <div className="flex items-center justify-between gap-2 font-mono">
                <span className="font-bold text-[#F5D76E]">Status: {overview.real.connectionState}</span>
                <span className="text-[10px] text-[#A6A6A6]">Zero Demo Fallback</span>
              </div>
              <div className="text-[#A6A6A6]">{overview.real.statusMessage}</div>
              {overview.real.romanUrduError && (
                <div className="text-[11px] text-[#FF4D5A]">Urdu: {overview.real.romanUrduError}</div>
              )}
              {overview.real.suggestedFix && (
                <div className="text-[11px] text-[#F5D76E]">Fix: {overview.real.suggestedFix}</div>
              )}
            </div>
          )}
        </div>
      </div>

      {/* Synchronized Positions, Pending Orders, Trade History, TP HIT, SL HIT, Active AI Setups & Lifecycle (Strict Account Isolation) */}
      {(() => {
        const formatSource = (raw: string): 'MANUAL TRADE' | 'AI AUTO TRADE' | 'CHART AI' | 'CHATBOX AI' => {
          const s = (raw || '').toUpperCase();
          if (s.includes('CHATBOX')) return 'CHATBOX AI';
          if (s.includes('CHART')) return 'CHART AI';
          if (s.includes('AI_AUTO') || s.includes('AI AUTO') || s.includes('SIGNAL')) return 'AI AUTO TRADE';
          return 'MANUAL TRADE';
        };
        const matchFilters = (row: {
          symbol: string;
          date?: string;
          side: 'BUY' | 'SELL';
          sourceLabel: string;
          pnl?: number;
        }) => {
          if (filterSymbol && !row.symbol.toUpperCase().includes(filterSymbol.trim().toUpperCase())) return false;
          if (filterDate && row.date && !row.date.startsWith(filterDate)) return false;
          if (filterSide !== 'ALL' && row.side !== filterSide) return false;
          if (filterSource !== 'ALL' && row.sourceLabel !== filterSource) return false;
          if (filterPnl !== 'ALL' && typeof row.pnl === 'number') {
            if (filterPnl === 'PROFIT' && row.pnl <= 0) return false;
            if (filterPnl === 'LOSS' && row.pnl >= 0) return false;
            if (filterPnl === 'BREAKEVEN' && Math.abs(row.pnl) > 0.01) return false;
          }
          return true;
        };

        const rawOpenPositions =
          activeTradingAccount === 'REAL'
            ? overview?.real.snapshot?.openPositions || []
            : overview?.demo.snapshot?.openPositions || [];
        const activePositionsList = rawOpenPositions.filter((p) =>
          matchFilters({
            symbol: p.symbol,
            date: p.openedAt?.slice(0, 10),
            side: p.direction === 'BUY' ? 'BUY' : 'SELL',
            sourceLabel: formatSource(p.comment || p.source),
            pnl: p.unrealizedPnl,
          })
        );
        const rawPendingOrders =
          activeTradingAccount === 'REAL'
            ? overview?.real.snapshot?.pendingOrders || []
            : overview?.demo.snapshot?.pendingOrders || [];
        const pendingOrdersList = rawPendingOrders.filter((o) =>
          matchFilters({
            symbol: o.symbol,
            side: o.orderKind.includes('BUY') ? 'BUY' : 'SELL',
            sourceLabel: formatSource(o.source),
          })
        );
        const filteredDemoHistory = (activeTradingAccount === 'DEMO' ? demoClosedTrades : []).filter((t) =>
          matchFilters({
            symbol: t.symbol,
            date: t.closedAt.slice(0, 10),
            side: t.direction === 'LONG' ? 'BUY' : 'SELL',
            sourceLabel: formatSource(t.entryReason || t.source),
            pnl: t.netPnlUsd,
          })
        );
        const tpHitTrades = filteredDemoHistory.filter(
          (t) => t.tp1Hit || t.tp2Hit || t.tp3Hit || /tp\d|target hit/i.test(t.exitReason || '')
        );
        const slHitTrades = filteredDemoHistory.filter(
          (t) => /stop loss|sl hit/i.test(t.exitReason || '') || (!t.tp1Hit && !t.tp2Hit && !t.tp3Hit && t.outcome === 'LOSS')
        );
        const filteredAiSetups = aiSetups.filter((s) =>
          matchFilters({
            symbol: s.symbol,
            date: s.createdAt.slice(0, 10),
            side: s.direction,
            sourceLabel: s.source === 'CHATBOX_AI' ? 'CHATBOX AI' : 'CHART AI',
          })
        );
        const activeAiSetupsCount = aiSetups.filter(
          (s) => s.executionStatus === 'ACTIVE_PENDING' || s.executionStatus === 'EXECUTED'
        ).length;
        const allTpCount = (activeTradingAccount === 'DEMO' ? demoClosedTrades : []).filter(
          (t) => t.tp1Hit || t.tp2Hit || t.tp3Hit || /tp\d|target hit/i.test(t.exitReason || '')
        ).length;
        const allSlCount = (activeTradingAccount === 'DEMO' ? demoClosedTrades : []).filter(
          (t) => /stop loss|sl hit/i.test(t.exitReason || '') || (!t.tp1Hit && !t.tp2Hit && !t.tp3Hit && t.outcome === 'LOSS')
        ).length;
        const hasActiveFilter = Boolean(
          filterSymbol || filterDate || filterSide !== 'ALL' || filterSource !== 'ALL' || filterPnl !== 'ALL'
        );

        return (
          <div className="border border-[#302719] bg-[#0D0D0D] rounded-lg overflow-hidden">
            <div className="px-4 py-3 border-b border-[#302719] flex flex-wrap items-center justify-between gap-2 bg-[#080808]">
              <div className="flex flex-wrap items-center gap-1.5">
                {(
                  [
                    ['positions', `ACTIVE POSITIONS (${rawOpenPositions.length})`],
                    ['pending', `PENDING ORDERS (${rawPendingOrders.length})`],
                    ['history', `TRADE HISTORY (${activeTradingAccount === 'DEMO' ? demoClosedTrades.length : 0})`],
                    ['tp_hit', `TP HIT (${allTpCount})`],
                    ['sl_hit', `SL HIT (${allSlCount})`],
                    ['ai_setups', `ACTIVE AI SETUPS (${activeAiSetupsCount})`],
                    ['lifecycle', `LIFECYCLE (${lifecycleEvents.length})`],
                  ] as const
                ).map(([id, label]) => (
                  <button
                    key={id}
                    type="button"
                    onClick={() => setSyncTab(id)}
                    className={`h-7 px-2.5 rounded text-[11px] font-mono cursor-pointer transition-colors ${
                      syncTab === id
                        ? 'bg-[#D4AF37] text-[#050505] font-bold'
                        : 'bg-[#111111] border border-[#302719] text-[#A6A6A6] hover:text-[#F5D76E]'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
              <div className="flex items-center gap-2 text-[11px] font-mono">
                <span
                  className={`px-2 py-0.5 rounded border font-bold ${
                    activeTradingAccount === 'REAL'
                      ? 'border-[#00D68F]/50 bg-[#00D68F]/10 text-[#00D68F]'
                      : 'border-[#3B82F6]/50 bg-[#0B1726] text-[#60A5FA]'
                  }`}
                >
                  {activeTradingAccount} ONLY
                </span>
                <button
                  type="button"
                  onClick={() => {
                    void loadAccountSummary();
                    void loadSynchronizedRecords(activeTradingAccount);
                  }}
                  className="h-7 px-2 rounded border border-[#302719] bg-[#141414] hover:border-[#D4AF37] text-[#F5D76E] inline-flex items-center gap-1 cursor-pointer"
                >
                  <RefreshCw className="w-3 h-3" />
                  <span>Sync</span>
                </button>
              </div>
            </div>

            {/* Filter Bar: Symbol, Date, BUY/SELL, Trade Source, Profit/Loss */}
            <div className="px-4 py-2 border-b border-[#302719]/60 bg-[#0A0A0A] flex flex-wrap items-center gap-2 text-[11px] font-mono">
              <Filter className="w-3.5 h-3.5 text-[#D4AF37] shrink-0" />
              <input
                type="text"
                value={filterSymbol}
                onChange={(e) => setFilterSymbol(e.target.value)}
                placeholder="Symbol (e.g. BTCUSD)"
                className="h-7 w-36 px-2 rounded bg-[#050505] border border-[#302719] text-[#F5F5F5] placeholder:text-[#666]"
              />
              <input
                type="date"
                value={filterDate}
                onChange={(e) => setFilterDate(e.target.value)}
                className="h-7 px-2 rounded bg-[#050505] border border-[#302719] text-[#F5F5F5]"
              />
              <select
                value={filterSide}
                onChange={(e) => setFilterSide(e.target.value as 'ALL' | 'BUY' | 'SELL')}
                className="h-7 px-2 rounded bg-[#050505] border border-[#302719] text-[#F5F5F5]"
              >
                <option value="ALL">All Sides</option>
                <option value="BUY">BUY</option>
                <option value="SELL">SELL</option>
              </select>
              <select
                value={filterSource}
                onChange={(e) =>
                  setFilterSource(
                    e.target.value as 'ALL' | 'MANUAL TRADE' | 'AI AUTO TRADE' | 'CHART AI' | 'CHATBOX AI'
                  )
                }
                className="h-7 px-2 rounded bg-[#050505] border border-[#302719] text-[#F5F5F5]"
              >
                <option value="ALL">All Sources</option>
                <option value="MANUAL TRADE">MANUAL TRADE</option>
                <option value="AI AUTO TRADE">AI AUTO TRADE</option>
                <option value="CHART AI">CHART AI</option>
                <option value="CHATBOX AI">CHATBOX AI</option>
              </select>
              <select
                value={filterPnl}
                onChange={(e) => setFilterPnl(e.target.value as 'ALL' | 'PROFIT' | 'LOSS' | 'BREAKEVEN')}
                className="h-7 px-2 rounded bg-[#050505] border border-[#302719] text-[#F5F5F5]"
              >
                <option value="ALL">All P/L</option>
                <option value="PROFIT">Profit</option>
                <option value="LOSS">Loss</option>
                <option value="BREAKEVEN">Breakeven</option>
              </select>
              {hasActiveFilter && (
                <button
                  type="button"
                  onClick={() => {
                    setFilterSymbol('');
                    setFilterDate('');
                    setFilterSide('ALL');
                    setFilterSource('ALL');
                    setFilterPnl('ALL');
                  }}
                  className="h-7 px-2 rounded border border-[#302719] bg-[#141414] text-[#D4AF37] hover:text-[#F5D76E] cursor-pointer"
                >
                  Clear
                </button>
              )}
              <span className="ml-auto text-[10px] text-[#A6A6A6]">
                Permanent records · Deletion disabled
              </span>
            </div>

            <div className="overflow-x-auto">
              {syncTab === 'positions' &&
                (activePositionsList.length === 0 ? (
                  <div className="p-5 text-center text-xs text-[#A6A6A6]">
                    No open {activeTradingAccount} positions right now. Executed Manual, On Tap, Chart AI, and Chatbox AI trades appear here immediately.
                  </div>
                ) : (
                  <table className="w-full text-left border-collapse text-xs font-mono">
                    <thead>
                      <tr className="border-b border-[#302719] text-[10px] text-[#A6A6A6]">
                        <th className="py-2 px-3">ID / Symbol</th>
                        <th className="py-2 px-3">Side / Lot</th>
                        <th className="py-2 px-3 text-right">Entry / Live</th>
                        <th className="py-2 px-3 text-right">SL / TP</th>
                        <th className="py-2 px-3 text-right">Floating P/L</th>
                        <th className="py-2 px-3">Source / Opened</th>
                        <th className="py-2 px-3 text-right">Chart</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#302719]/60">
                      {activePositionsList.map((p) => (
                        <tr key={p.id} className="hover:bg-[#111111]">
                          <td className="py-2 px-3">
                            <div className="text-[10px] text-[#A6A6A6]">#{p.ticket || p.id.slice(0, 8)}</div>
                            <div className="flex items-center gap-1.5 font-semibold text-[#F5F5F5]">
                              <AssetLogo symbol={p.symbol} instrument={instMap.get(p.symbol)} size="xs" />
                              <span>{p.symbol}</span>
                            </div>
                          </td>
                          <td className="py-2 px-3">
                            <span
                              className={`font-bold ${
                                p.direction === 'BUY' ? 'text-[#00D68F]' : 'text-[#FF4D5A]'
                              }`}
                            >
                              {p.direction}
                            </span>{' '}
                            <span className="text-[#F5F5F5] tabular-nums">{p.volume}</span>
                          </td>
                          <td className="py-2 px-3 text-right tabular-nums text-[#F5F5F5]">
                            <div>{p.entryPrice}</div>
                            <div className="text-[10px] text-[#A6A6A6]">{p.currentPrice}</div>
                          </td>
                          <td className="py-2 px-3 text-right tabular-nums">
                            <div className="text-[#FF4D5A]">{p.stopLoss ?? '—'}</div>
                            <div className="text-[#00D68F]">{p.takeProfit ?? p.tp1 ?? '—'}</div>
                          </td>
                          <td
                            className={`py-2 px-3 text-right tabular-nums font-bold ${
                              p.unrealizedPnl >= 0 ? 'text-[#00D68F]' : 'text-[#FF4D5A]'
                            }`}
                          >
                            {p.unrealizedPnl >= 0 ? '+' : ''}${p.unrealizedPnl.toFixed(2)}
                          </td>
                          <td className="py-2 px-3">
                            <span className="px-1.5 py-0.5 rounded border border-[#D4AF37]/40 bg-[#1A1710] text-[#F5D76E] text-[9px] font-bold">
                              {formatSource(p.comment || p.source)}
                            </span>
                            <div className="text-[10px] text-[#A6A6A6] mt-0.5">
                              {p.openedAt ? new Date(p.openedAt).toLocaleTimeString() : '—'}
                            </div>
                          </td>
                          <td className="py-2 px-3 text-right">
                            <button
                              type="button"
                              onClick={() => onOpenChart(p.symbol)}
                              className="h-6 px-2 rounded border border-[#302719] bg-[#141414] hover:border-[#D4AF37] text-[#F5F5F5] text-[10px] cursor-pointer"
                            >
                              Chart
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                ))}

              {syncTab === 'pending' &&
                (pendingOrdersList.length === 0 ? (
                  <div className="p-5 text-center text-xs text-[#A6A6A6]">
                    No pending {activeTradingAccount} orders.
                  </div>
                ) : (
                  <table className="w-full text-left border-collapse text-xs font-mono">
                    <thead>
                      <tr className="border-b border-[#302719] text-[10px] text-[#A6A6A6]">
                        <th className="py-2 px-3">ID / Symbol</th>
                        <th className="py-2 px-3">Order Type</th>
                        <th className="py-2 px-3 text-right">Volume</th>
                        <th className="py-2 px-3 text-right">Trigger Entry</th>
                        <th className="py-2 px-3 text-right">SL / TP</th>
                        <th className="py-2 px-3">Source</th>
                        <th className="py-2 px-3 text-right">Action</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#302719]/60">
                      {pendingOrdersList.map((o) => (
                        <tr key={o.id} className="hover:bg-[#111111]">
                          <td className="py-2 px-3">
                            <div className="text-[10px] text-[#A6A6A6]">#{o.ticket || o.id.slice(0, 8)}</div>
                            <div className="font-semibold text-[#F5F5F5]">{o.symbol}</div>
                          </td>
                          <td className="py-2 px-3 text-[#F5D76E]">{o.orderKind.replace('_', ' ')}</td>
                          <td className="py-2 px-3 text-right tabular-nums text-[#F5F5F5]">{o.volume}</td>
                          <td className="py-2 px-3 text-right tabular-nums text-[#F5F5F5]">{o.entryPrice}</td>
                          <td className="py-2 px-3 text-right tabular-nums">
                            <span className="text-[#FF4D5A]">{o.stopLoss ?? '—'}</span> /{' '}
                            <span className="text-[#00D68F]">{o.takeProfit ?? '—'}</span>
                          </td>
                          <td className="py-2 px-3 text-[#A6A6A6]">{formatSource(o.source)}</td>
                          <td className="py-2 px-3 text-right">
                            <button
                              type="button"
                              disabled={cancellingPendingId === o.id}
                              onClick={() => void handleCancelPendingOrder(o.id)}
                              className="h-6 px-2 rounded border border-[#FF4D5A]/50 bg-[#1F0B0D] text-[#FF4D5A] text-[10px] font-bold inline-flex items-center gap-1 cursor-pointer disabled:opacity-50"
                            >
                              <XCircle className="w-3 h-3" />
                              <span>{cancellingPendingId === o.id ? '...' : 'Cancel'}</span>
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                ))}

              {syncTab === 'history' &&
                (activeTradingAccount === 'REAL' ? (
                  <div className="p-5 text-center text-xs text-[#A6A6A6]">
                    Real Exness MT5 closed deal history displays only broker-verified deals when synced through the live MT5 bridge. Demo trades are never shown here.
                  </div>
                ) : filteredDemoHistory.length === 0 ? (
                  <div className="p-5 text-center text-xs text-[#A6A6A6]">
                    No closed Demo trades match the current filters. Completed or closed Demo positions are permanently archived here.
                  </div>
                ) : (
                  <table className="w-full text-left border-collapse text-xs font-mono">
                    <thead>
                      <tr className="border-b border-[#302719] text-[10px] text-[#A6A6A6]">
                        <th className="py-2 px-3">Closed / Symbol</th>
                        <th className="py-2 px-3">Side / Lot</th>
                        <th className="py-2 px-3 text-right">Entry → Exit</th>
                        <th className="py-2 px-3">Source / Status</th>
                        <th className="py-2 px-3 text-right">Net P/L</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#302719]/60">
                      {filteredDemoHistory.slice(0, 50).map((t) => (
                        <tr key={t.id} className="hover:bg-[#111111]">
                          <td className="py-2 px-3">
                            <div className="text-[10px] text-[#A6A6A6]">
                              {new Date(t.closedAt).toLocaleString()}
                            </div>
                            <div className="font-semibold text-[#F5F5F5]">{t.symbol}</div>
                          </td>
                          <td className="py-2 px-3">
                            <span className={t.direction === 'LONG' ? 'text-[#00D68F]' : 'text-[#FF4D5A]'}>
                              {t.direction === 'LONG' ? 'BUY' : 'SELL'}
                            </span>{' '}
                            <span className="text-[#F5F5F5]">{t.size}</span>
                          </td>
                          <td className="py-2 px-3 text-right tabular-nums text-[#F5F5F5]">
                            {t.entryPrice} → {t.exitPrice}
                          </td>
                          <td className="py-2 px-3 text-[#A6A6A6]">
                            <span className="px-1.5 py-0.5 rounded border border-[#D4AF37]/40 bg-[#1A1710] text-[#F5D76E] text-[9px] font-bold">
                              {formatSource(t.entryReason || t.source)}
                            </span>
                            <div className="text-[10px] truncate max-w-[240px] mt-0.5">{t.exitReason}</div>
                          </td>
                          <td
                            className={`py-2 px-3 text-right tabular-nums font-bold ${
                              t.netPnlUsd >= 0 ? 'text-[#00D68F]' : 'text-[#FF4D5A]'
                            }`}
                          >
                            {t.netPnlUsd >= 0 ? '+' : ''}${t.netPnlUsd.toFixed(2)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                ))}

              {syncTab === 'tp_hit' &&
                (activeTradingAccount === 'REAL' ? (
                  <div className="p-5 text-center text-xs text-[#A6A6A6]">
                    Real Exness MT5 TP HIT deals appear only from broker-verified live sync. Demo trades are isolated.
                  </div>
                ) : tpHitTrades.length === 0 ? (
                  <div className="p-5 text-center text-xs text-[#A6A6A6]">
                    No Demo TP HIT trades match the current filters.
                  </div>
                ) : (
                  <table className="w-full text-left border-collapse text-xs font-mono">
                    <thead>
                      <tr className="border-b border-[#302719] text-[10px] text-[#A6A6A6]">
                        <th className="py-2 px-3">Closed / Symbol</th>
                        <th className="py-2 px-3">Side</th>
                        <th className="py-2 px-3">TP Stage</th>
                        <th className="py-2 px-3 text-right">Entry → Exit</th>
                        <th className="py-2 px-3">Source</th>
                        <th className="py-2 px-3 text-right">Realized P/L</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#302719]/60">
                      {tpHitTrades.slice(0, 50).map((t) => (
                        <tr key={t.id} className="hover:bg-[#111111]">
                          <td className="py-2 px-3">
                            <div className="text-[10px] text-[#A6A6A6]">{new Date(t.closedAt).toLocaleString()}</div>
                            <div className="font-semibold text-[#F5F5F5]">{t.symbol}</div>
                          </td>
                          <td className={t.direction === 'LONG' ? 'py-2 px-3 text-[#00D68F] font-bold' : 'py-2 px-3 text-[#FF4D5A] font-bold'}>
                            {t.direction === 'LONG' ? 'BUY' : 'SELL'}
                          </td>
                          <td className="py-2 px-3 text-[#00D68F] font-semibold">
                            {t.tp3Hit ? 'TP3 HIT / CLOSED' : t.tp2Hit ? 'TP2 HIT (SL→TP1)' : 'TP1 HIT (SL→BE)'}
                          </td>
                          <td className="py-2 px-3 text-right tabular-nums">{t.entryPrice} → {t.exitPrice}</td>
                          <td className="py-2 px-3 text-[#F5D76E] text-[10px]">{formatSource(t.entryReason || t.source)}</td>
                          <td className={`py-2 px-3 text-right tabular-nums font-bold ${t.netPnlUsd >= 0 ? 'text-[#00D68F]' : 'text-[#FF4D5A]'}`}>
                            {t.netPnlUsd >= 0 ? '+' : ''}${t.netPnlUsd.toFixed(2)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                ))}

              {syncTab === 'sl_hit' &&
                (activeTradingAccount === 'REAL' ? (
                  <div className="p-5 text-center text-xs text-[#A6A6A6]">
                    Real Exness MT5 SL HIT deals appear only from broker-verified live sync. Demo trades are isolated.
                  </div>
                ) : slHitTrades.length === 0 ? (
                  <div className="p-5 text-center text-xs text-[#A6A6A6]">
                    No Demo SL HIT trades match the current filters.
                  </div>
                ) : (
                  <table className="w-full text-left border-collapse text-xs font-mono">
                    <thead>
                      <tr className="border-b border-[#302719] text-[10px] text-[#A6A6A6]">
                        <th className="py-2 px-3">Closed / Symbol</th>
                        <th className="py-2 px-3">Side</th>
                        <th className="py-2 px-3">Lifecycle Status</th>
                        <th className="py-2 px-3 text-right">Entry → Actual Exit</th>
                        <th className="py-2 px-3">Source</th>
                        <th className="py-2 px-3 text-right">Realized P/L</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#302719]/60">
                      {slHitTrades.slice(0, 50).map((t) => (
                        <tr key={t.id} className="hover:bg-[#111111]">
                          <td className="py-2 px-3">
                            <div className="text-[10px] text-[#A6A6A6]">{new Date(t.closedAt).toLocaleString()}</div>
                            <div className="font-semibold text-[#F5F5F5]">{t.symbol}</div>
                          </td>
                          <td className={t.direction === 'LONG' ? 'py-2 px-3 text-[#00D68F] font-bold' : 'py-2 px-3 text-[#FF4D5A] font-bold'}>
                            {t.direction === 'LONG' ? 'BUY' : 'SELL'}
                          </td>
                          <td className="py-2 px-3">
                            <span className="px-1.5 py-0.5 rounded border border-[#FF4D5A]/50 bg-[#1F0B0D] text-[#FF4D5A] text-[9px] font-bold">
                              CLOSED — SL HIT
                            </span>
                          </td>
                          <td className="py-2 px-3 text-right tabular-nums">{t.entryPrice} → {t.exitPrice}</td>
                          <td className="py-2 px-3 text-[#F5D76E] text-[10px]">{formatSource(t.entryReason || t.source)}</td>
                          <td className="py-2 px-3 text-right tabular-nums font-bold text-[#FF4D5A]">
                            {t.netPnlUsd >= 0 ? '+' : ''}${t.netPnlUsd.toFixed(2)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                ))}

              {syncTab === 'ai_setups' &&
                (filteredAiSetups.length === 0 ? (
                  <div className="p-5 text-center text-xs text-[#A6A6A6]">
                    No centralized {activeTradingAccount} AI setups match the current filters. Both Chart AI and Chatbox AI setups share this registry.
                  </div>
                ) : (
                  <table className="w-full text-left border-collapse text-xs font-mono">
                    <thead>
                      <tr className="border-b border-[#302719] text-[10px] text-[#A6A6A6]">
                        <th className="py-2 px-3">Setup ID / Source</th>
                        <th className="py-2 px-3">Symbol / Dir</th>
                        <th className="py-2 px-3 text-right">Entry / SL</th>
                        <th className="py-2 px-3 text-right">TP1 / TP2 / TP3</th>
                        <th className="py-2 px-3">Conf / Status</th>
                        <th className="py-2 px-3 text-right">Action</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#302719]/60">
                      {filteredAiSetups.slice(0, 25).map((s) => (
                        <tr key={s.setupId} className="hover:bg-[#111111]">
                          <td className="py-2 px-3">
                            <div className="text-[#D4AF37] font-semibold">
                              #{s.setupId.slice(0, 8)} {s.tradeCode ? `· ${s.tradeCode}` : ''}
                            </div>
                            <div className="text-[10px] text-[#A6A6A6]">
                              {s.source === 'CHATBOX_AI' ? 'CHATBOX AI' : 'CHART AI'} · {s.timeframe}
                            </div>
                          </td>
                          <td className="py-2 px-3">
                            <div className="font-semibold text-[#F5F5F5]">{s.symbol}</div>
                            <span
                              className={`text-[10px] font-bold ${
                                s.direction === 'BUY' ? 'text-[#00D68F]' : 'text-[#FF4D5A]'
                              }`}
                            >
                              {s.direction}
                            </span>
                          </td>
                          <td className="py-2 px-3 text-right tabular-nums">
                            <div className="text-[#F5D76E]">{s.entry}</div>
                            <div className="text-[#FF4D5A]">{s.stopLoss}</div>
                          </td>
                          <td className="py-2 px-3 text-right tabular-nums text-[#00D68F]">
                            {s.tp1} / {s.tp2} / {s.tp3}
                          </td>
                          <td className="py-2 px-3">
                            <span
                              className={`px-1.5 py-0.5 rounded border text-[9px] font-bold ${
                                s.executionStatus === 'EXECUTED'
                                  ? 'border-[#00D68F]/50 bg-[#00D68F]/10 text-[#00D68F]'
                                  : s.executionStatus === 'ACTIVE_PENDING'
                                  ? 'border-[#D4AF37]/50 bg-[#1A1710] text-[#F5D76E]'
                                  : s.executionStatus === 'CONFLICT_BLOCKED' || s.executionStatus === 'REJECTED'
                                  ? 'border-[#FF4D5A]/50 bg-[#1F0B0D] text-[#FF4D5A]'
                                  : 'border-[#302719] text-[#A6A6A6]'
                              }`}
                            >
                              {s.executionStatus}
                            </span>
                            <div className="text-[10px] text-[#A6A6A6] mt-0.5">{s.confidence}% conf</div>
                          </td>
                          <td className="py-2 px-3 text-right">
                            {s.executionStatus === 'ACTIVE_PENDING' ? (
                              <button
                                type="button"
                                disabled={cancellingSetupId === s.setupId}
                                onClick={() => void handleCancelAiSetup(s.setupId)}
                                className="h-6 px-2 rounded border border-[#FF4D5A]/50 bg-[#1F0B0D] text-[#FF4D5A] text-[10px] font-bold inline-flex items-center gap-1 cursor-pointer disabled:opacity-50"
                              >
                                <XCircle className="w-3 h-3" />
                                <span>{cancellingSetupId === s.setupId ? '...' : 'Cancel'}</span>
                              </button>
                            ) : (
                              <span className="text-[10px] text-[#A6A6A6]">
                                {s.brokerOrderId ? `Ord ${s.brokerOrderId}` : '—'}
                              </span>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                ))}

              {syncTab === 'lifecycle' &&
                (lifecycleEvents.length === 0 ? (
                  <div className="p-5 text-center text-xs text-[#A6A6A6]">
                    No order lifecycle events logged yet for {activeTradingAccount}.
                  </div>
                ) : (
                  <table className="w-full text-left border-collapse text-xs font-mono">
                    <thead>
                      <tr className="border-b border-[#302719] text-[10px] text-[#A6A6A6]">
                        <th className="py-2 px-3">Time</th>
                        <th className="py-2 px-3">Event</th>
                        <th className="py-2 px-3">Symbol / Source</th>
                        <th className="py-2 px-3">Order / Broker ID</th>
                        <th className="py-2 px-3">Detail</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#302719]/60">
                      {lifecycleEvents.slice(0, 30).map((ev) => (
                        <tr key={ev.eventId} className="hover:bg-[#111111]">
                          <td className="py-2 px-3 text-[10px] text-[#A6A6A6] whitespace-nowrap">
                            {new Date(ev.timestamp).toLocaleTimeString()}
                          </td>
                          <td className="py-2 px-3 text-[#F5D76E] font-semibold">{ev.eventType}</td>
                          <td className="py-2 px-3">
                            {ev.symbol} · <span className="text-[#A6A6A6]">{ev.source}</span>
                          </td>
                          <td className="py-2 px-3 text-[10px] text-[#A6A6A6]">
                            {ev.internalOrderId.slice(0, 10)}
                            {ev.brokerOrderId ? ` / #${ev.brokerOrderId}` : ''}
                          </td>
                          <td className="py-2 px-3 text-[11px] text-[#E5E5E5]">{ev.detail}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                ))}
            </div>
          </div>
        );
      })()}

      {/* CONNECT EXNESS MT5 REAL ACCOUNT Modal */}
      {showConnectRealModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4">
          <div className="w-full max-w-md rounded-xl border border-[#D4AF37]/60 bg-[#0D0D0D] p-5 space-y-4">
            <div className="flex items-start justify-between gap-2 border-b border-[#302719] pb-2.5">
              <div>
                <h2 className="font-display text-base font-bold text-[#F5D76E]">
                  CONNECT EXNESS MT5 REAL ACCOUNT
                </h2>
                <p className="text-xs text-[#A6A6A6] mt-0.5">
                  Verify directly through Admin-configured MT5 Bridge. Demo balances are never shown as Real.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowConnectRealModal(false)}
                className="h-7 px-2.5 rounded border border-[#302719] bg-[#141414] text-xs cursor-pointer"
              >
                Close
              </button>
            </div>

            {accountError && (
              <div className="p-2.5 rounded border border-[#FF4D5A]/50 bg-[#1F0B0D] text-[#FF4D5A] text-xs font-mono space-y-1">
                <div>{accountError.message}</div>
                {accountError.romanUrdu && <div className="text-[11px]">Urdu: {accountError.romanUrdu}</div>}
                {accountError.suggestedFix && <div className="text-[11px] text-[#F5D76E]">Fix: {accountError.suggestedFix}</div>}
              </div>
            )}

            <form onSubmit={handleConnectRealAccount} className="space-y-3 text-xs">
              <label className="block space-y-1">
                <span className="font-mono text-[11px] text-[#A6A6A6]">Exness MT5 Login ID</span>
                <input
                  required
                  value={realLoginInput}
                  onChange={(e) => setRealLoginInput(e.target.value)}
                  placeholder="e.g. 192837465"
                  className="w-full h-9 px-3 rounded bg-[#050505] border border-[#302719] focus:border-[#D4AF37] font-mono text-xs text-[#F5F5F5]"
                />
              </label>

              <label className="block space-y-1">
                <span className="font-mono text-[11px] text-[#A6A6A6]">Exness Server</span>
                <input
                  required
                  value={realServerInput}
                  onChange={(e) => setRealServerInput(e.target.value)}
                  placeholder="Exness-MT5Real"
                  list="exness-mt5-servers"
                  className="w-full h-9 px-3 rounded bg-[#050505] border border-[#302719] focus:border-[#D4AF37] font-mono text-xs text-[#F5F5F5]"
                />
                <datalist id="exness-mt5-servers">
                  <option value="Exness-MT5Real" />
                  <option value="Exness-MT5Real2" />
                  <option value="Exness-MT5Real3" />
                  <option value="Exness-MT5Real4" />
                  <option value="Exness-MT5Real5" />
                  <option value="Exness-MT5Real6" />
                  <option value="Exness-MT5Real7" />
                  <option value="Exness-MT5Real8" />
                </datalist>
              </label>

              <label className="block space-y-1">
                <span className="font-mono text-[11px] text-[#A6A6A6]">Trading Password (AES-256-GCM encrypted)</span>
                <input
                  required
                  type="password"
                  value={realPasswordInput}
                  onChange={(e) => setRealPasswordInput(e.target.value)}
                  placeholder="Enter MT5 trading password"
                  autoComplete="current-password"
                  className="w-full h-9 px-3 rounded bg-[#050505] border border-[#302719] focus:border-[#D4AF37] font-mono text-xs text-[#F5F5F5]"
                />
              </label>

              <div className="flex flex-wrap justify-end gap-2 pt-2 border-t border-[#302719]">
                <button
                  type="button"
                  onClick={() => setShowConnectRealModal(false)}
                  className="h-8 px-3 rounded border border-[#302719] bg-[#141414] text-xs cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={connectingReal}
                  className="h-8 px-4 rounded bg-[#00D68F] hover:bg-[#00F0A0] text-[#050505] text-xs font-bold cursor-pointer disabled:opacity-50"
                >
                  {connectingReal ? 'Verifying with MT5...' : 'Verify & Connect Real'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* DEMO RESET Confirmation Modal */}
      {showDemoResetModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4">
          <div className="w-full max-w-md rounded-xl border border-[#D4AF37]/60 bg-[#0D0D0D] p-5 space-y-4">
            <div className="border-b border-[#302719] pb-2.5">
              <h2 className="font-display text-base font-bold text-[#F5D76E]">Reset Demo Account Balance?</h2>
              <p className="text-xs text-[#A6A6A6] mt-1">
                Resets simulated Demo balance, equity, and free margin back to{' '}
                <span className="font-mono text-[#F5D76E]">${demoStartingBalance.toLocaleString('en-US')}</span>.
              </p>
            </div>
            <div className="p-3 rounded border border-[#00D68F]/40 bg-[#0B1C16] text-xs text-[#00D68F] space-y-1">
              <div className="font-semibold">Trade History Is Permanently Protected</div>
              <div className="text-[11px] opacity-90">
                Resetting will NEVER delete your Demo trade history, AI Trading Journal, TP HIT, SL HIT, or Balance Activity Log.
              </div>
            </div>
            {(overview?.demo.snapshot?.openPositions.length ?? 0) +
              (overview?.demo.snapshot?.pendingOrders.length ?? 0) >
              0 && (
              <div className="p-2.5 rounded border border-[#FF4D5A]/50 bg-[#1F0B0D] text-xs text-[#FF4D5A]">
                Close all open Demo positions and cancel pending orders before resetting.
              </div>
            )}
            <div className="flex justify-end gap-2 pt-2 border-t border-[#302719]">
              <button
                type="button"
                onClick={() => setShowDemoResetModal(false)}
                className="h-8 px-3 rounded border border-[#302719] bg-[#141414] text-xs cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={
                  demoResetting ||
                  (overview?.demo.snapshot?.openPositions.length ?? 0) +
                    (overview?.demo.snapshot?.pendingOrders.length ?? 0) >
                    0
                }
                onClick={() => void handleConfirmDemoReset()}
                className="h-8 px-4 rounded bg-[#D4AF37] hover:bg-[#F5D76E] text-[#050505] text-xs font-bold cursor-pointer disabled:opacity-40"
              >
                {demoResetting ? 'Resetting...' : 'Confirm Reset'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* DEMO SETTINGS: Deposit / Withdrawal & Activity Log Modal */}
      {showDemoSettingsModal && (() => {
        const curBal = overview?.demo.snapshot?.balance ?? 0;
        const amtNum = Number(adjustAmountInput);
        const validAmt = Number.isFinite(amtNum) && amtNum > 0 ? amtNum : 0;
        const previewBal = adjustType === 'DEPOSIT' ? curBal + validAmt : curBal - validAmt;
        return (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4">
            <div className="w-full max-w-lg rounded-xl border border-[#D4AF37]/60 bg-[#0D0D0D] p-5 space-y-4 max-h-[90vh] overflow-y-auto">
              <div className="flex items-start justify-between gap-2 border-b border-[#302719] pb-2.5">
                <div>
                  <h2 className="font-display text-base font-bold text-[#F5D76E]">
                    Demo Account Balance Settings
                  </h2>
                  <p className="text-xs text-[#A6A6A6] mt-0.5">
                    Simulated Deposit / Withdrawal · Always excluded from trading P/L and Win Rate.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setShowDemoSettingsModal(false)}
                  className="h-7 px-2.5 rounded border border-[#302719] bg-[#141414] text-xs cursor-pointer"
                >
                  Close
                </button>
              </div>

              <form onSubmit={handleSubmitDemoBalanceAdjust} className="space-y-3 text-xs font-mono">
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => setAdjustType('DEPOSIT')}
                    className={`h-8 rounded border font-bold cursor-pointer ${
                      adjustType === 'DEPOSIT'
                        ? 'border-[#00D68F] bg-[#00D68F]/15 text-[#00D68F]'
                        : 'border-[#302719] bg-[#111111] text-[#A6A6A6]'
                    }`}
                  >
                    DEPOSIT (+)
                  </button>
                  <button
                    type="button"
                    onClick={() => setAdjustType('WITHDRAWAL')}
                    className={`h-8 rounded border font-bold cursor-pointer ${
                      adjustType === 'WITHDRAWAL'
                        ? 'border-[#FF4D5A] bg-[#FF4D5A]/15 text-[#FF4D5A]'
                        : 'border-[#302719] bg-[#111111] text-[#A6A6A6]'
                    }`}
                  >
                    WITHDRAWAL (-)
                  </button>
                </div>

                <label className="block space-y-1">
                  <span className="text-[11px] text-[#A6A6A6]">Custom Amount (USD)</span>
                  <input
                    type="number"
                    min="0.01"
                    step="any"
                    required
                    value={adjustAmountInput}
                    onChange={(e) => setAdjustAmountInput(e.target.value)}
                    className="w-full h-9 px-3 rounded bg-[#050505] border border-[#302719] focus:border-[#D4AF37] text-[#F5F5F5]"
                  />
                </label>

                <label className="block space-y-1">
                  <span className="text-[11px] text-[#A6A6A6]">Note (optional)</span>
                  <input
                    type="text"
                    value={adjustNoteInput}
                    onChange={(e) => setAdjustNoteInput(e.target.value)}
                    placeholder={adjustType === 'DEPOSIT' ? 'Simulated top-up' : 'Simulated payout'}
                    className="w-full h-8 px-3 rounded bg-[#050505] border border-[#302719] focus:border-[#D4AF37] text-[#F5F5F5]"
                  />
                </label>

                <div className="p-3 rounded border border-[#302719] bg-[#080808] grid grid-cols-2 gap-2">
                  <div>
                    <div className="text-[10px] text-[#A6A6A6]">Current Balance</div>
                    <div className="font-bold text-[#60A5FA] tabular-nums">
                      ${curBal.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                    </div>
                  </div>
                  <div>
                    <div className="text-[10px] text-[#A6A6A6]">Resulting New Balance</div>
                    <div
                      className={`font-bold tabular-nums ${
                        previewBal < 0 ? 'text-[#FF4D5A]' : 'text-[#00D68F]'
                      }`}
                    >
                      ${previewBal.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                    </div>
                  </div>
                </div>

                <div className="flex justify-end gap-2">
                  <button
                    type="submit"
                    disabled={adjustingDemo || validAmt <= 0 || previewBal < 0}
                    className="h-8 px-4 rounded bg-[#D4AF37] hover:bg-[#F5D76E] text-[#050505] font-bold cursor-pointer disabled:opacity-40"
                  >
                    {adjustingDemo
                      ? 'Saving...'
                      : `Save ${adjustType === 'DEPOSIT' ? 'Deposit' : 'Withdrawal'}`}
                  </button>
                </div>
              </form>

              <div className="border-t border-[#302719] pt-3 space-y-2">
                <div className="flex items-center gap-1.5 text-xs font-mono font-bold text-[#F5D76E]">
                  <History className="w-3.5 h-3.5" />
                  <span>Demo Balance Activity Log (Excluded from Trading P/L)</span>
                </div>
                {demoBalanceLog.length === 0 ? (
                  <div className="text-[11px] text-[#A6A6A6]">No deposits, withdrawals, or resets logged yet.</div>
                ) : (
                  <div className="max-h-44 overflow-y-auto divide-y divide-[#302719]/60 border border-[#302719] rounded bg-[#050505]">
                    {demoBalanceLog.slice(0, 30).map((entry) => (
                      <div key={entry.id} className="px-3 py-2 text-[11px] font-mono flex items-center justify-between gap-2">
                        <div>
                          <span
                            className={`font-bold ${
                              entry.type === 'DEPOSIT'
                                ? 'text-[#00D68F]'
                                : entry.type === 'WITHDRAWAL'
                                ? 'text-[#FF4D5A]'
                                : 'text-[#F5D76E]'
                            }`}
                          >
                            {entry.type}
                          </span>{' '}
                          <span className="text-[#A6A6A6] text-[10px]">
                            {new Date(entry.createdAt).toLocaleString()}
                          </span>
                          <div className="text-[10px] text-[#A6A6A6]">
                            ${entry.previousBalanceUsd.toFixed(2)} → ${entry.newBalanceUsd.toFixed(2)}
                          </div>
                        </div>
                        <div className="font-bold tabular-nums text-[#F5F5F5]">
                          {entry.type === 'WITHDRAWAL' ? '-' : entry.type === 'DEPOSIT' ? '+' : ''}$
                          {Math.abs(entry.amountUsd).toFixed(2)}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </div>
        );
      })()}

      {/* Dedicated Automatic DEMO ACCOUNT AI Trade Journal (DEMO-only, permanent, zero mock data) */}
      <DemoAiJournalSection instruments={instruments} />

      {/* Live Watchlist Table */}
      <div className="border border-[#302719] bg-[#0D0D0D] rounded-lg overflow-hidden">
        <div className="px-4 py-3 border-b border-[#302719] flex flex-wrap items-center justify-between gap-2">
          <h2 className="font-display text-sm font-semibold text-[#F5D76E]">
            Verified Market Watchlist
          </h2>
          <span className="text-xs text-[#A6A6A6]">
            Gold · Forex · Crypto · US100 · US30 · NAS100
          </span>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-[#302719] text-[11px] font-mono text-[#A6A6A6]">
                <th className="py-3 px-5 font-medium">Symbol</th>
                <th className="py-3 px-4 font-medium">Category</th>
                <th className="py-3 px-4 font-medium text-right">Last Price</th>
                <th className="py-3 px-4 font-medium text-right">24h %</th>
                <th className="py-3 px-4 font-medium">Verified Source</th>
                <th className="py-3 px-5 font-medium text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#302719]/60 text-sm">
              {instruments.map((inst) => {
                const q = quoteMap.get(inst.symbol);
                const priceStr = q && q.price > 0 ? q.price.toFixed(inst.decimals) : '—';
                const chg = q ? q.change24hPct : 0;
                return (
                  <tr key={inst.symbol} className="hover:bg-[#111111] transition-colors">
                    <td className="py-3 px-5">
                      <div className="flex items-center gap-2.5">
                        <AssetLogo symbol={inst.symbol} instrument={inst} size="sm" />
                        <div>
                          <div className="font-mono font-semibold text-[#F5F5F5]">{inst.symbol}</div>
                          <div className="text-xs text-[#A6A6A6]">{inst.name}</div>
                        </div>
                      </div>
                    </td>
                    <td className="py-3 px-4 text-xs font-mono text-[#A6A6A6]">
                      {inst.category}
                    </td>
                    <td className="py-3 px-4 text-right font-mono font-semibold text-[#F5F5F5] tabular-nums">
                      {priceStr}
                    </td>
                    <td
                      className={`py-3 px-4 text-right font-mono text-xs tabular-nums ${
                        chg >= 0 ? 'text-[#00D68F]' : 'text-[#FF4D5A]'
                      }`}
                    >
                      {q && q.price > 0 ? `${chg >= 0 ? '+' : ''}${chg.toFixed(2)}%` : '—'}
                    </td>
                    <td className="py-3 px-4 text-xs text-[#A6A6A6]">
                      <div>{q?.source || inst.providerLabel}</div>
                      {q?.timestamp && (
                        <div className="text-[11px] font-mono text-[#A6A6A6]/70">
                          {new Date(q.timestamp).toLocaleTimeString()}
                        </div>
                      )}
                    </td>
                    <td className="py-3 px-5 text-right">
                      <div className="inline-flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => onOpenChart(inst.symbol)}
                          className="h-8 px-3 rounded border border-[#302719] bg-[#111111] hover:border-[#D4AF37] text-xs text-[#F5F5F5] inline-flex items-center gap-1 cursor-pointer whitespace-nowrap"
                        >
                          <LineChart className="w-3.5 h-3.5 text-[#D4AF37]" />
                          <span>Chart</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => onOpenAssistant(inst.symbol)}
                          className="h-8 px-3 rounded bg-[#D4AF37] hover:bg-[#F5D76E] text-xs font-semibold text-[#050505] inline-flex items-center gap-1 cursor-pointer whitespace-nowrap"
                        >
                          <Bot className="w-3.5 h-3.5" />
                          <span>Analyze</span>
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      {/* Recent Saved AI Setups */}
      <div className="space-y-4">
        <div className="flex items-center justify-between">
          <h2 className="font-display text-lg font-semibold text-[#F5D76E]">
            Recent AI Trade Setups
          </h2>
          <button
            type="button"
            onClick={() => onOpenAssistant(instruments[0]?.symbol || 'XAUUSD')}
            className="text-xs text-[#F5D76E] hover:text-[#FFD700] inline-flex items-center gap-1 cursor-pointer"
          >
            <span>Generate New Analysis</span>
            <ArrowUpRight className="w-3.5 h-3.5" />
          </button>
        </div>

        {validSignals.length === 0 ? (
          <div className="border border-[#302719] bg-[#0D0D0D] rounded-lg p-8 text-center">
            <p className="text-sm text-[#A6A6A6]">
              No AI trade setups recorded yet. Run a live technical analysis in AI Assistant or AI Analysis to plot verified Entry, SL, and TP levels on the chart.
            </p>
            <button
              type="button"
              onClick={() => onOpenAssistant('XAUUSD')}
              className="mt-4 h-9 px-4 rounded-md bg-[#D4AF37] hover:bg-[#F5D76E] text-[#050505] text-xs font-semibold cursor-pointer"
            >
              Open AI Assistant
            </button>
          </div>
        ) : (
          <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
            {validSignals.slice(0, 4).map((sig) => (
              <SignalCard
                key={sig.id}
                signal={sig}
                onViewOnChart={onViewSignalOnChart}
                onEvaluateSignal={onEvaluateSignal}
              />
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

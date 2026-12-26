import React, { useMemo, useState } from 'react';
import {
  Bell,
  Bot,
  Check,
  ChevronDown,
  ChevronUp,
  Edit3,
  LineChart,
  Lock,
  RefreshCw,
  Terminal,
  TrendingDown,
  TrendingUp,
  X,
  Zap,
} from 'lucide-react';
import type {
  JournalEntry,
  MarketInstrument,
  MarketQuote,
  PriceAlert,
  TerminalNotification,
  TradeSignal,
} from '../types/trading';
import type {
  OrderDirection,
  OrderExecutionKind,
  TradingAccountType,
  TradingOverviewResponse,
  UnifiedPosition,
} from '../types/mt5';
import { apiFetch } from '../lib/api';
import AssetLogo from './AssetLogo';

interface BottomTradeTerminalProps {
  signals: TradeSignal[];
  journal: JournalEntry[];
  alerts: PriceAlert[];
  notifications: TerminalNotification[];
  open: boolean;
  onToggleOpen: () => void;
  onViewSignalOnChart: (sig: TradeSignal) => void;
  onEvaluateSignal: (id: string) => Promise<void>;
  onOpenAlertsPage: () => void;
  instruments?: MarketInstrument[];
  quotes?: MarketQuote[];
  selectedSymbol?: string;
  activeTradingAccount?: TradingAccountType;
  onActiveTradingAccountChange?: (mode: TradingAccountType) => void;
  tradingOverview?: TradingOverviewResponse | null;
  onTradingOverviewChange?: (ov: TradingOverviewResponse | null) => void;
}

type BottomTab =
  | 'execute'
  | 'positions'
  | 'pending'
  | 'signals'
  | 'journal'
  | 'alerts'
  | 'notifications';

export default function BottomTradeTerminal({
  signals,
  journal,
  alerts,
  notifications,
  open,
  onToggleOpen,
  onViewSignalOnChart,
  onEvaluateSignal,
  onOpenAlertsPage,
  instruments = [],
  quotes = [],
  selectedSymbol = 'XAUUSD',
  activeTradingAccount = 'DEMO',
  onActiveTradingAccountChange,
  tradingOverview,
  onTradingOverviewChange,
}: BottomTradeTerminalProps) {
  const [tab, setTab] = useState<BottomTab>('positions');
  const [evaluatingId, setEvaluatingId] = useState<string | null>(null);

  // Manual trade ticket state
  const [orderSymbol, setOrderSymbol] = useState<string>(selectedSymbol || 'XAUUSD');
  const [orderKind, setOrderKind] = useState<OrderExecutionKind>('MARKET');
  const [volumeInput, setVolumeInput] = useState('0.05');
  const [entryInput, setEntryInput] = useState('');
  const [slInput, setSlInput] = useState('');
  const [tpInput, setTpInput] = useState('');
  const [expiryMinutes, setExpiryMinutes] = useState('');
  const [submittingSide, setSubmittingSide] = useState<OrderDirection | null>(null);
  const [togglingAi, setTogglingAi] = useState(false);
  const [ticketFeedback, setTicketFeedback] = useState<{ ok: boolean; text: string } | null>(null);

  // Inline SL/TP & Close confirmation
  const [editingPos, setEditingPos] = useState<UnifiedPosition | null>(null);
  const [partialPos, setPartialPos] = useState<UnifiedPosition | null>(null);
  const [partialVolInput, setPartialVolInput] = useState('');
  const [editSlInput, setEditSlInput] = useState('');
  const [editTpInput, setEditTpInput] = useState('');
  const [confirmCloseId, setConfirmCloseId] = useState<string | null>(null);
  const [busyRowId, setBusyRowId] = useState<string | null>(null);

  const validSignals = signals.filter((s): s is TradeSignal => Boolean(s && s.id));
  const activeAlerts = alerts.filter((a) => a.status === 'ACTIVE');

  const isReal = activeTradingAccount === 'REAL';
  const liveEnabled = Boolean(tradingOverview?.liveIntegrationEnabled);
  const realConnected = Boolean(tradingOverview?.real.connected);
  const realBlockedMsg = isReal
    ? !liveEnabled
      ? 'This feature is coming soon. Enable or switch to DEMO to place trades.'
      : !realConnected
      ? 'REAL Exness MT5 account not connected. Connect on Dashboard first (zero Demo fallback).'
      : null
    : null;

  const activeSnap = isReal
    ? realConnected
      ? tradingOverview?.real.snapshot
      : null
    : tradingOverview?.demo.snapshot;

  const openPositions = useMemo(() => activeSnap?.openPositions || [], [activeSnap]);
  const pendingOrders = useMemo(() => activeSnap?.pendingOrders || [], [activeSnap]);
  const aiAutoEnabled = isReal
    ? Boolean(tradingOverview?.real.aiAutoTradeEnabled)
    : Boolean(tradingOverview?.demo.aiAutoTradeEnabled);

  const currentQuote = useMemo(
    () => quotes.find((q) => q.symbol === orderSymbol),
    [quotes, orderSymbol]
  );

  const inferredDirection: OrderDirection | null = useMemo(() => {
    if (orderKind === 'BUY_LIMIT' || orderKind === 'BUY_STOP') return 'BUY';
    if (orderKind === 'SELL_LIMIT' || orderKind === 'SELL_STOP') return 'SELL';
    return null;
  }, [orderKind]);

  const handleToggleAiAuto = async () => {
    setTogglingAi(true);
    setTicketFeedback(null);
    try {
      const res = await apiFetch<{ ok: boolean; overview?: TradingOverviewResponse }>(
        '/api/trading/ai-auto-trade',
        {
          method: 'POST',
          body: JSON.stringify({
            accountType: activeTradingAccount,
            enabled: !aiAutoEnabled,
          }),
        }
      );
      if (res.overview) onTradingOverviewChange?.(res.overview);
      else onTradingOverviewChange?.(null);
    } catch (err) {
      setTicketFeedback({
        ok: false,
        text: err instanceof Error ? err.message : 'Unable to toggle AI Auto Trade.',
      });
    } finally {
      setTogglingAi(false);
    }
  };

  const handleSubmitOrder = async (dir: OrderDirection) => {
    if (realBlockedMsg) {
      setTicketFeedback({ ok: false, text: realBlockedMsg });
      return;
    }
    const vol = Number(volumeInput);
    if (!Number.isFinite(vol) || vol <= 0) {
      setTicketFeedback({ ok: false, text: 'Volume / lot size must be positive.' });
      return;
    }
    const effectiveDirection = inferredDirection || dir;
    const entryNum = orderKind !== 'MARKET' ? Number(entryInput) : undefined;
    if (orderKind !== 'MARKET' && (!Number.isFinite(entryNum as number) || (entryNum as number) <= 0)) {
      setTicketFeedback({ ok: false, text: `Trigger entry price is required for ${orderKind}.` });
      return;
    }

    setSubmittingSide(effectiveDirection);
    setTicketFeedback(null);
    try {
      const expiresAt =
        orderKind !== 'MARKET' && Number(expiryMinutes) > 0
          ? new Date(Date.now() + Number(expiryMinutes) * 60_000).toISOString()
          : null;
      const res = await apiFetch<{
        ok: boolean;
        overview?: TradingOverviewResponse;
      }>('/api/trading/order', {
        method: 'POST',
        body: JSON.stringify({
          accountType: activeTradingAccount,
          symbol: orderSymbol,
          orderKind,
          direction: effectiveDirection,
          volume: vol,
          ...(entryNum ? { entryPrice: entryNum } : {}),
          stopLoss: slInput.trim() ? Number(slInput) : null,
          takeProfit: tpInput.trim() ? Number(tpInput) : null,
          expiresAt,
          idempotencyKey: `term_${activeTradingAccount}_${orderSymbol}_${orderKind}_${effectiveDirection}_${Date.now()}`,
        }),
      });
      if (res.overview) onTradingOverviewChange?.(res.overview);
      else onTradingOverviewChange?.(null);
      setTicketFeedback({
        ok: true,
        text: `${activeTradingAccount} ${orderKind} ${effectiveDirection} ${vol} ${orderSymbol} submitted.`,
      });
      setTab(orderKind === 'MARKET' ? 'positions' : 'pending');
    } catch (err) {
      setTicketFeedback({
        ok: false,
        text: err instanceof Error ? err.message : 'Order rejected.',
      });
    } finally {
      setSubmittingSide(null);
    }
  };

  const handleSaveSlTp = async () => {
    if (!editingPos) return;
    setBusyRowId(editingPos.id);
    setTicketFeedback(null);
    try {
      const res = await apiFetch<{ ok: boolean; overview?: TradingOverviewResponse }>(
        `/api/trading/positions/${encodeURIComponent(editingPos.id)}/sl-tp`,
        {
          method: 'PATCH',
          body: JSON.stringify({
            accountType: editingPos.accountType,
            stopLoss: editSlInput.trim() === '' ? null : Number(editSlInput),
            takeProfit: editTpInput.trim() === '' ? null : Number(editTpInput),
          }),
        }
      );
      if (res.overview) onTradingOverviewChange?.(res.overview);
      else onTradingOverviewChange?.(null);
      setEditingPos(null);
    } catch (err) {
      setTicketFeedback({
        ok: false,
        text: err instanceof Error ? err.message : 'SL/TP update failed.',
      });
    } finally {
      setBusyRowId(null);
    }
  };

  const handleClosePosition = async (pos: UnifiedPosition) => {
    setBusyRowId(pos.id);
    setTicketFeedback(null);
    try {
      const res = await apiFetch<{ ok: boolean; overview?: TradingOverviewResponse }>(
        `/api/trading/positions/${encodeURIComponent(pos.id)}/close`,
        {
          method: 'POST',
          body: JSON.stringify({ accountType: pos.accountType }),
        }
      );
      if (res.overview) onTradingOverviewChange?.(res.overview);
      else onTradingOverviewChange?.(null);
      setConfirmCloseId(null);
      setTicketFeedback({ ok: true, text: `Closed ${pos.direction} ${pos.volume} ${pos.symbol}.` });
    } catch (err) {
      setTicketFeedback({
        ok: false,
        text: err instanceof Error ? err.message : 'Close position failed.',
      });
    } finally {
      setBusyRowId(null);
    }
  };

  const handlePartialCloseSubmit = async () => {
    if (!partialPos) return;
    const vol = Number(partialVolInput);
    if (!Number.isFinite(vol) || vol <= 0) {
      setTicketFeedback({ ok: false, text: 'Enter a valid partial close volume.' });
      return;
    }
    setBusyRowId(partialPos.id);
    setTicketFeedback(null);
    try {
      const res = await apiFetch<{
        ok: boolean;
        message?: string;
        overview?: TradingOverviewResponse;
      }>(`/api/trading/positions/${encodeURIComponent(partialPos.id)}/partial-close`, {
        method: 'POST',
        body: JSON.stringify({
          accountType: partialPos.accountType,
          volume: vol,
        }),
      });
      if (res.overview) onTradingOverviewChange?.(res.overview);
      else onTradingOverviewChange?.(null);
      setTicketFeedback({
        ok: true,
        text: res.message || `Partial close confirmed: ${vol} ${partialPos.symbol}.`,
      });
      setPartialPos(null);
      setPartialVolInput('');
    } catch (err) {
      setTicketFeedback({
        ok: false,
        text: err instanceof Error ? err.message : 'Partial close rejected by broker/server.',
      });
    } finally {
      setBusyRowId(null);
    }
  };

  const handleCancelPending = async (orderId: string, accountType: TradingAccountType) => {
    setBusyRowId(orderId);
    setTicketFeedback(null);
    try {
      const res = await apiFetch<{ ok: boolean; overview?: TradingOverviewResponse }>(
        `/api/trading/pending/${encodeURIComponent(orderId)}?accountType=${encodeURIComponent(accountType)}`,
        { method: 'DELETE' }
      );
      if (res.overview) onTradingOverviewChange?.(res.overview);
      else onTradingOverviewChange?.(null);
    } catch (err) {
      setTicketFeedback({
        ok: false,
        text: err instanceof Error ? err.message : 'Cancel pending order failed.',
      });
    } finally {
      setBusyRowId(null);
    }
  };

  return (
    <div className="bg-[#0D0D0D] border-t border-[#302719] shrink-0">
      {/* Terminal Header Strip */}
      <div className="min-h-8 px-2 sm:px-3 py-1 flex items-center justify-between gap-2 overflow-x-auto flex-nowrap md:flex-wrap md:overflow-visible [scrollbar-width:none] [&::-webkit-scrollbar]:hidden border-b border-[#302719]">
        <div className="flex items-center gap-1 overflow-x-auto shrink-0 md:shrink [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
          <Terminal className="w-3.5 h-3.5 text-[#D4AF37] mr-1 shrink-0" />
          {(
            [
              ['execute', 'EXECUTE TRADE'],
              ['positions', `Positions (${openPositions.length})`],
              ['pending', `Pending (${pendingOrders.length})`],
              ['signals', `Signals (${validSignals.length})`],
              ['journal', `Journal (${journal.length})`],
              ['alerts', `Alerts (${activeAlerts.length})`],
              ['notifications', `Alerts Log (${notifications.length})`],
            ] as Array<[BottomTab, string]>
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              onClick={() => {
                setTab(id);
                if (!open) onToggleOpen();
              }}
              className={`h-6 px-2.5 rounded text-[11px] font-mono whitespace-nowrap cursor-pointer ${
                tab === id && open
                  ? id === 'execute'
                    ? 'bg-[#D4AF37] text-[#050505] font-bold'
                    : 'bg-[#1A1710] text-[#F5D76E] border border-[#D4AF37]/60'
                  : 'text-[#A6A6A6] hover:text-[#F5F5F5]'
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {/* DEMO / REAL Switch */}
          <div className="inline-flex rounded border border-[#302719] bg-[#050505] p-0.5 font-mono text-[10px]">
            <button
              type="button"
              onClick={() => onActiveTradingAccountChange?.('DEMO')}
              className={`px-2 py-0.5 rounded cursor-pointer font-bold ${
                activeTradingAccount === 'DEMO'
                  ? 'bg-[#3B82F6] text-white'
                  : 'text-[#A6A6A6] hover:text-[#F5F5F5]'
              }`}
            >
              DEMO
            </button>
            <button
              type="button"
              onClick={() => onActiveTradingAccountChange?.('REAL')}
              className={`px-2 py-0.5 rounded cursor-pointer font-bold inline-flex items-center gap-1 ${
                activeTradingAccount === 'REAL'
                  ? realBlockedMsg
                    ? 'bg-[#FF4D5A]/20 text-[#FF4D5A]'
                    : 'bg-[#00D68F] text-[#050505]'
                  : 'text-[#A6A6A6] hover:text-[#F5F5F5]'
              }`}
            >
              {(!liveEnabled || !realConnected) && <Lock className="w-2.5 h-2.5" />}
              <span>REAL</span>
            </button>
          </div>

          <button
            type="button"
            disabled={togglingAi}
            onClick={() => void handleToggleAiAuto()}
            className={`h-6 px-2 rounded border font-mono text-[10px] font-bold inline-flex items-center gap-1 cursor-pointer ${
              aiAutoEnabled
                ? 'border-[#00D68F]/60 bg-[#00D68F] text-[#050505]'
                : 'border-[#302719] bg-[#141414] text-[#A6A6A6]'
            }`}
          >
            <Bot className="w-3 h-3" />
            <span>AI AUTO {aiAutoEnabled ? 'ON' : 'OFF'}</span>
          </button>

          <button
            type="button"
            onClick={onToggleOpen}
            title={open ? 'Collapse Trade Terminal' : 'Expand Trade Terminal'}
            className="h-6 px-2 rounded hover:bg-[#1A1710] text-[#A6A6A6] hover:text-[#F5D76E] flex items-center gap-1 text-[11px] font-mono cursor-pointer shrink-0"
          >
            <span>{open ? 'Hide' : 'Terminal'}</span>
            {open ? <ChevronDown className="w-3.5 h-3.5" /> : <ChevronUp className="w-3.5 h-3.5" />}
          </button>
        </div>
      </div>

      {/* Collapsible Body */}
      {open && (
        <div className="h-52 max-h-[38vh] overflow-auto bg-[#050505] text-xs">
          {ticketFeedback && (
            <div
              className={`mx-3 mt-2 px-3 py-1.5 rounded border font-mono text-[11px] flex items-center justify-between ${
                ticketFeedback.ok
                  ? 'border-[#00D68F]/50 bg-[#071D15] text-[#00D68F]'
                  : 'border-[#FF4D5A]/50 bg-[#1F0B0D] text-[#FF4D5A]'
              }`}
            >
              <span>{ticketFeedback.text}</span>
              <button type="button" onClick={() => setTicketFeedback(null)} className="cursor-pointer">
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          )}

          {tab === 'execute' && (
            <div className="p-3 space-y-2.5">
              {realBlockedMsg && (
                <div className="p-2 rounded border border-[#FF4D5A]/50 bg-[#1F0B0D] text-[#FF4D5A] font-mono text-[11px]">
                  {realBlockedMsg}
                </div>
              )}

              <div className="grid grid-cols-2 sm:grid-cols-6 lg:grid-cols-8 gap-2 font-mono text-[11px] items-end">
                <label className="space-y-1">
                  <span className="text-[10px] text-[#A6A6A6]">Symbol</span>
                  <select
                    value={orderSymbol}
                    onChange={(e) => setOrderSymbol(e.target.value)}
                    className="w-full h-8 px-2 rounded bg-[#0D0D0D] border border-[#302719] text-[#F5F5F5]"
                  >
                    {(instruments.length > 0
                      ? instruments
                      : [{ symbol: selectedSymbol || 'XAUUSD', name: 'Gold' } as MarketInstrument]
                    ).map((inst) => (
                      <option key={inst.symbol} value={inst.symbol}>
                        {inst.symbol}
                      </option>
                    ))}
                  </select>
                </label>

                <label className="space-y-1">
                  <span className="text-[10px] text-[#A6A6A6]">Order Type</span>
                  <select
                    value={orderKind}
                    onChange={(e) => setOrderKind(e.target.value as OrderExecutionKind)}
                    className="w-full h-8 px-2 rounded bg-[#0D0D0D] border border-[#302719] text-[#F5F5F5]"
                  >
                    <option value="MARKET">Market Execution</option>
                    <option value="BUY_LIMIT">Buy Limit</option>
                    <option value="SELL_LIMIT">Sell Limit</option>
                    <option value="BUY_STOP">Buy Stop</option>
                    <option value="SELL_STOP">Sell Stop</option>
                  </select>
                </label>

                <label className="space-y-1">
                  <span className="text-[10px] text-[#A6A6A6]">Lots / Vol</span>
                  <input
                    type="number"
                    min="0.01"
                    step="0.01"
                    value={volumeInput}
                    onChange={(e) => setVolumeInput(e.target.value)}
                    className="w-full h-8 px-2 rounded bg-[#0D0D0D] border border-[#302719] text-[#F5F5F5]"
                  />
                </label>

                {orderKind !== 'MARKET' && (
                  <label className="space-y-1">
                    <span className="text-[10px] text-[#F5D76E]">Trigger Price</span>
                    <input
                      type="number"
                      step="any"
                      value={entryInput}
                      onChange={(e) => setEntryInput(e.target.value)}
                      placeholder={currentQuote ? String(currentQuote.price) : 'Price'}
                      className="w-full h-8 px-2 rounded bg-[#0D0D0D] border border-[#D4AF37]/60 text-[#F5F5F5]"
                    />
                  </label>
                )}

                <label className="space-y-1">
                  <span className="text-[10px] text-[#FF4D5A]">Stop Loss</span>
                  <input
                    type="number"
                    step="any"
                    value={slInput}
                    onChange={(e) => setSlInput(e.target.value)}
                    placeholder="Optional"
                    className="w-full h-8 px-2 rounded bg-[#0D0D0D] border border-[#302719] text-[#F5F5F5]"
                  />
                </label>

                <label className="space-y-1">
                  <span className="text-[10px] text-[#00D68F]">Take Profit</span>
                  <input
                    type="number"
                    step="any"
                    value={tpInput}
                    onChange={(e) => setTpInput(e.target.value)}
                    placeholder="Optional"
                    className="w-full h-8 px-2 rounded bg-[#0D0D0D] border border-[#302719] text-[#F5F5F5]"
                  />
                </label>

                {orderKind !== 'MARKET' && (
                  <label className="space-y-1">
                    <span className="text-[10px] text-[#A6A6A6]">Expiry (min)</span>
                    <input
                      type="number"
                      min="1"
                      value={expiryMinutes}
                      onChange={(e) => setExpiryMinutes(e.target.value)}
                      placeholder="GTC"
                      className="w-full h-8 px-2 rounded bg-[#0D0D0D] border border-[#302719] text-[#F5F5F5]"
                    />
                  </label>
                )}

                <div className="col-span-2 flex items-center gap-2">
                  {inferredDirection === null || inferredDirection === 'SELL' ? (
                    <button
                      type="button"
                      disabled={Boolean(realBlockedMsg) || submittingSide !== null}
                      onClick={() => void handleSubmitOrder('SELL')}
                      className="flex-1 h-8 px-3 rounded bg-[#FF4D5A] hover:bg-[#FF6470] text-white font-bold inline-flex items-center justify-center gap-1 cursor-pointer disabled:opacity-45"
                    >
                      <TrendingDown className="w-3.5 h-3.5" />
                      <span>
                        {submittingSide === 'SELL'
                          ? 'Sending...'
                          : orderKind === 'MARKET'
                          ? `SELL ${currentQuote ? (currentQuote.bid || currentQuote.price) : ''}`
                          : orderKind}
                      </span>
                    </button>
                  ) : null}

                  {inferredDirection === null || inferredDirection === 'BUY' ? (
                    <button
                      type="button"
                      disabled={Boolean(realBlockedMsg) || submittingSide !== null}
                      onClick={() => void handleSubmitOrder('BUY')}
                      className="flex-1 h-8 px-3 rounded bg-[#00D68F] hover:bg-[#00F0A0] text-[#050505] font-bold inline-flex items-center justify-center gap-1 cursor-pointer disabled:opacity-45"
                    >
                      <TrendingUp className="w-3.5 h-3.5" />
                      <span>
                        {submittingSide === 'BUY'
                          ? 'Sending...'
                          : orderKind === 'MARKET'
                          ? `BUY ${currentQuote ? (currentQuote.ask || currentQuote.price) : ''}`
                          : orderKind}
                      </span>
                    </button>
                  ) : null}
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-4 text-[11px] font-mono text-[#A6A6A6]">
                <span>
                  Target: <strong className="text-[#F5D76E]">{activeTradingAccount}</strong>
                </span>
                {activeSnap && (
                  <>
                    <span>Balance: ${activeSnap.balance.toFixed(2)}</span>
                    <span>Equity: ${activeSnap.equity.toFixed(2)}</span>
                    <span>Free Margin: ${activeSnap.freeMargin.toFixed(2)}</span>
                  </>
                )}
              </div>
            </div>
          )}

          {tab === 'positions' && (
            <div className="space-y-2">
              {editingPos && (
                <div className="mx-3 mt-2 p-2.5 rounded border border-[#D4AF37] bg-[#0D0D0D] flex flex-wrap items-center gap-2 font-mono text-[11px]">
                  <span className="text-[#F5D76E] font-bold">
                    Edit SL/TP · {editingPos.symbol} #{editingPos.ticket.slice(-6)}
                  </span>
                  <input
                    type="number"
                    step="any"
                    value={editSlInput}
                    onChange={(e) => setEditSlInput(e.target.value)}
                    placeholder="Stop Loss (blank=remove)"
                    className="h-7 w-36 px-2 rounded bg-[#050505] border border-[#FF4D5A]/60 text-[#F5F5F5]"
                  />
                  <input
                    type="number"
                    step="any"
                    value={editTpInput}
                    onChange={(e) => setEditTpInput(e.target.value)}
                    placeholder="Take Profit (blank=remove)"
                    className="h-7 w-36 px-2 rounded bg-[#050505] border border-[#00D68F]/60 text-[#F5F5F5]"
                  />
                  <button
                    type="button"
                    disabled={busyRowId === editingPos.id}
                    onClick={() => void handleSaveSlTp()}
                    className="h-7 px-3 rounded bg-[#00D68F] text-[#050505] font-bold inline-flex items-center gap-1 cursor-pointer"
                  >
                    <Check className="w-3 h-3" />
                    <span>Save</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setEditingPos(null)}
                    className="h-7 px-2 rounded border border-[#302719] bg-[#141414] text-[#A6A6A6] cursor-pointer"
                  >
                    Cancel
                  </button>
                </div>
              )}

              {partialPos && (
                <div className="mx-3 mt-2 p-2.5 rounded border border-[#D4AF37] bg-[#0D0D0D] flex flex-wrap items-center gap-2 font-mono text-[11px]">
                  <span className="text-[#F5D76E] font-bold">
                    Partial Close · {partialPos.symbol} (Open: {partialPos.volume})
                  </span>
                  <input
                    type="number"
                    step="any"
                    min="0.0001"
                    max={partialPos.volume}
                    value={partialVolInput}
                    onChange={(e) => setPartialVolInput(e.target.value)}
                    placeholder="Volume to close"
                    className="h-7 w-32 px-2 rounded bg-[#050505] border border-[#D4AF37]/60 text-[#F5F5F5]"
                  />
                  <button
                    type="button"
                    onClick={() =>
                      setPartialVolInput(String(Number((partialPos.volume * 0.5).toFixed(4))))
                    }
                    className="h-7 px-2 rounded border border-[#302719] bg-[#141414] text-[#F5D76E] cursor-pointer"
                  >
                    50%
                  </button>
                  <button
                    type="button"
                    disabled={busyRowId === partialPos.id}
                    onClick={() => void handlePartialCloseSubmit()}
                    className="h-7 px-3 rounded bg-[#D4AF37] text-[#050505] font-bold cursor-pointer disabled:opacity-50"
                  >
                    Confirm Close
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setPartialPos(null);
                      setPartialVolInput('');
                    }}
                    className="h-7 px-2 rounded border border-[#302719] bg-[#141414] text-[#A6A6A6] cursor-pointer"
                  >
                    Cancel
                  </button>
                </div>
              )}

              <table className="w-full text-left border-collapse font-mono text-[11px]">
                <thead className="sticky top-0 bg-[#0D0D0D] border-b border-[#302719] text-[#A6A6A6]">
                  <tr>
                    <th className="py-1.5 px-3">Account</th>
                    <th className="py-1.5 px-2">Symbol</th>
                    <th className="py-1.5 px-2">Side</th>
                    <th className="py-1.5 px-2">Origin / AI</th>
                    <th className="py-1.5 px-2 text-right">Vol</th>
                    <th className="py-1.5 px-2 text-right">Entry</th>
                    <th className="py-1.5 px-2 text-right">Current</th>
                    <th className="py-1.5 px-2 text-right">SL</th>
                    <th className="py-1.5 px-2 text-right">TP</th>
                    <th className="py-1.5 px-2 text-right">P/L</th>
                    <th className="py-1.5 px-3 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#302719]/60">
                  {openPositions.length === 0 ? (
                    <tr>
                      <td colSpan={11} className="py-6 text-center text-[#A6A6A6] font-sans">
                        {realBlockedMsg
                          ? realBlockedMsg
                          : `No open positions in ${activeTradingAccount}. Use EXECUTE TRADE or ON TAP TRADE above the chart.`}
                      </td>
                    </tr>
                  ) : (
                    openPositions.map((p) => (
                      <tr key={p.id} className="hover:bg-[#111111]">
                        <td className="py-1.5 px-3">
                          <span
                            className={`px-1.5 py-0.5 rounded text-[9px] font-bold ${
                              p.accountType === 'REAL'
                                ? 'bg-[#00D68F]/20 text-[#00D68F]'
                                : 'bg-[#3B82F6]/20 text-[#60A5FA]'
                            }`}
                          >
                            {p.accountType}
                          </span>
                        </td>
                        <td className="py-1.5 px-2 font-semibold text-[#F5F5F5]">
                          <div className="inline-flex items-center gap-1.5">
                            <AssetLogo symbol={p.symbol} size="xs" />
                            <span>{p.symbol}</span>
                          </div>
                        </td>
                        <td className={`py-1.5 px-2 font-bold ${p.direction === 'BUY' ? 'text-[#00D68F]' : 'text-[#FF4D5A]'}`}>
                          {p.direction}
                        </td>
                        <td className="py-1.5 px-2 text-[#F5D76E]">
                          <div className="flex flex-wrap items-center gap-1">
                            <span className="inline-flex items-center gap-1">
                              {p.source === 'ON_TAP' && <Zap className="w-2.5 h-2.5" />}
                              {p.source === 'AI_AUTO' && <Bot className="w-2.5 h-2.5" />}
                              <span>{p.source}</span>
                            </span>
                            {p.aiManagement?.tp1Status === 'HIT' && (
                              <span className="px-1 rounded bg-[#00D68F]/15 text-[#00D68F] text-[9px] font-bold">
                                TP1
                              </span>
                            )}
                            {p.aiManagement?.tp2Status === 'HIT' && (
                              <span className="px-1 rounded bg-[#00D68F]/15 text-[#00D68F] text-[9px] font-bold">
                                TP2
                              </span>
                            )}
                            {p.aiManagement?.slStatus === 'MOVED_TO_BE' && (
                              <span className="px-1 rounded bg-[#D4AF37]/15 text-[#F5D76E] text-[9px] font-bold">
                                SL→BE
                              </span>
                            )}
                            {p.aiManagement?.slStatus === 'MOVED_TO_TP1' && (
                              <span className="px-1 rounded bg-[#D4AF37]/15 text-[#F5D76E] text-[9px] font-bold">
                                SL→TP1
                              </span>
                            )}
                            {p.aiManagement?.extendedProfitMode && (
                              <span className="px-1 rounded bg-[#00D68F]/20 text-[#00D68F] text-[9px] font-bold">
                                EXT
                              </span>
                            )}
                            {p.aiManagement?.trailingActive && (
                              <span className="px-1 rounded bg-[#D4AF37]/20 text-[#F5D76E] text-[9px] font-bold">
                                TRAIL
                              </span>
                            )}
                          </div>
                        </td>
                        <td className="py-1.5 px-2 text-right tabular-nums text-[#F5F5F5]">{p.volume}</td>
                        <td className="py-1.5 px-2 text-right tabular-nums text-[#F5D76E]">{p.entryPrice}</td>
                        <td className="py-1.5 px-2 text-right tabular-nums text-[#F5F5F5]">{p.currentPrice}</td>
                        <td className="py-1.5 px-2 text-right tabular-nums text-[#FF4D5A]">
                          {p.stopLoss ?? '—'}
                        </td>
                        <td className="py-1.5 px-2 text-right tabular-nums text-[#00D68F]">
                          {p.takeProfit ?? '—'}
                        </td>
                        <td
                          className={`py-1.5 px-2 text-right tabular-nums font-bold ${
                            p.unrealizedPnl >= 0 ? 'text-[#00D68F]' : 'text-[#FF4D5A]'
                          }`}
                        >
                          {p.unrealizedPnl >= 0 ? '+' : ''}${p.unrealizedPnl.toFixed(2)}
                        </td>
                        <td className="py-1.5 px-3 text-right">
                          <div className="inline-flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() => {
                                setPartialPos(null);
                                setEditingPos(p);
                                setEditSlInput(p.stopLoss !== null ? String(p.stopLoss) : '');
                                setEditTpInput(p.takeProfit !== null ? String(p.takeProfit) : '');
                              }}
                              className="px-2 py-0.5 rounded border border-[#302719] bg-[#141414] hover:border-[#D4AF37] text-[#F5D76E] inline-flex items-center gap-1 cursor-pointer"
                            >
                              <Edit3 className="w-3 h-3" />
                              <span>SL/TP</span>
                            </button>
                            {p.partialCloseSupported !== false && (
                              <button
                                type="button"
                                onClick={() => {
                                  setEditingPos(null);
                                  setPartialPos(p);
                                  setPartialVolInput(String(Number((p.volume * 0.5).toFixed(4))));
                                }}
                                className="px-2 py-0.5 rounded border border-[#D4AF37]/50 bg-[#1A1710] hover:bg-[#2A2315] text-[#F5D76E] cursor-pointer"
                                title="Partial Close Position"
                              >
                                Partial
                              </button>
                            )}
                            {confirmCloseId === p.id ? (
                              <>
                                <button
                                  type="button"
                                  disabled={busyRowId === p.id}
                                  onClick={() => void handleClosePosition(p)}
                                  className="px-2 py-0.5 rounded bg-[#FF4D5A] text-white font-bold cursor-pointer"
                                >
                                  Confirm
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setConfirmCloseId(null)}
                                  className="px-1.5 py-0.5 rounded border border-[#302719] bg-[#141414] text-[#A6A6A6] cursor-pointer"
                                >
                                  Cancel
                                </button>
                              </>
                            ) : (
                              <button
                                type="button"
                                onClick={() => setConfirmCloseId(p.id)}
                                className="px-2 py-0.5 rounded border border-[#FF4D5A]/50 bg-[#1F0B0D] text-[#FF4D5A] cursor-pointer"
                              >
                                Close
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          )}

          {tab === 'pending' && (
            <table className="w-full text-left border-collapse font-mono text-[11px]">
              <thead className="sticky top-0 bg-[#0D0D0D] border-b border-[#302719] text-[#A6A6A6]">
                <tr>
                  <th className="py-1.5 px-3">Account</th>
                  <th className="py-1.5 px-2">Symbol</th>
                  <th className="py-1.5 px-2">Type</th>
                  <th className="py-1.5 px-2 text-right">Vol</th>
                  <th className="py-1.5 px-2 text-right">Trigger</th>
                  <th className="py-1.5 px-2 text-right">Current</th>
                  <th className="py-1.5 px-2 text-right">SL</th>
                  <th className="py-1.5 px-2 text-right">TP</th>
                  <th className="py-1.5 px-3 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#302719]/60">
                {pendingOrders.length === 0 ? (
                  <tr>
                    <td colSpan={9} className="py-6 text-center text-[#A6A6A6] font-sans">
                      No pending Limit or Stop orders in {activeTradingAccount}.
                    </td>
                  </tr>
                ) : (
                  pendingOrders.map((o) => (
                    <tr key={o.id} className="hover:bg-[#111111]">
                      <td className="py-1.5 px-3 text-[#F5D76E]">{o.accountType}</td>
                      <td className="py-1.5 px-2 font-semibold text-[#F5F5F5]">{o.symbol}</td>
                      <td className={`py-1.5 px-2 font-bold ${o.direction === 'BUY' ? 'text-[#00D68F]' : 'text-[#FF4D5A]'}`}>
                        {o.orderKind}
                      </td>
                      <td className="py-1.5 px-2 text-right tabular-nums text-[#F5F5F5]">{o.volume}</td>
                      <td className="py-1.5 px-2 text-right tabular-nums text-[#F5D76E]">{o.entryPrice}</td>
                      <td className="py-1.5 px-2 text-right tabular-nums text-[#A6A6A6]">{o.currentPrice}</td>
                      <td className="py-1.5 px-2 text-right tabular-nums text-[#FF4D5A]">{o.stopLoss ?? '—'}</td>
                      <td className="py-1.5 px-2 text-right tabular-nums text-[#00D68F]">{o.takeProfit ?? '—'}</td>
                      <td className="py-1.5 px-3 text-right">
                        <button
                          type="button"
                          disabled={busyRowId === o.id}
                          onClick={() => void handleCancelPending(o.id, o.accountType)}
                          className="px-2 py-0.5 rounded border border-[#FF4D5A]/50 bg-[#1F0B0D] text-[#FF4D5A] cursor-pointer"
                        >
                          {busyRowId === o.id ? 'Cancelling...' : 'Cancel'}
                        </button>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          )}

          {tab === 'signals' && (
            <table className="w-full text-left border-collapse font-mono text-[11px]">
              <thead className="sticky top-0 bg-[#0D0D0D] border-b border-[#302719] text-[#A6A6A6]">
                <tr>
                  <th className="py-1.5 px-3">Code</th>
                  <th className="py-1.5 px-2">Symbol</th>
                  <th className="py-1.5 px-2">Confirmation</th>
                  <th className="py-1.5 px-2 text-right">Entry</th>
                  <th className="py-1.5 px-2 text-right">SL</th>
                  <th className="py-1.5 px-2 text-right">TP1</th>
                  <th className="py-1.5 px-2 text-right">TP2</th>
                  <th className="py-1.5 px-2 text-right">R:R</th>
                  <th className="py-1.5 px-2">Status</th>
                  <th className="py-1.5 px-3 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#302719]/60">
                {validSignals.length === 0 ? (
                  <tr>
                    <td colSpan={10} className="py-6 text-center text-[#A6A6A6] font-sans">
                      No AI signals yet. Click AI Analysis on the chart toolbar to generate a closed-candle setup.
                    </td>
                  </tr>
                ) : (
                  validSignals.slice(0, 12).map((s) => (
                    <tr key={s.id} className="hover:bg-[#111111]">
                      <td className="py-1.5 px-3 text-[#D4AF37] font-semibold">{s.tradeCode}</td>
                      <td className="py-1.5 px-2 font-semibold text-[#F5F5F5]">
                        <div className="inline-flex items-center gap-1.5">
                          <AssetLogo symbol={s.symbol} size="xs" />
                          <span>{s.symbol} · {s.timeframe}</span>
                        </div>
                      </td>
                      <td
                        className={`py-1.5 px-2 ${
                          s.confirmationStatus === 'CONFIRMED BUY'
                            ? 'text-[#00D68F]'
                            : s.confirmationStatus === 'CONFIRMED SELL'
                            ? 'text-[#FF4D5A]'
                            : 'text-[#F5D76E]'
                        }`}
                      >
                        {s.confirmationStatus === 'WAITING FOR CANDLE CLOSE' && (s.direction === 'LONG' || s.direction === 'SHORT')
                          ? `WAIT CLOSE ${s.direction === 'LONG' ? '≥' : '≤'} ${s.entry} → ${s.direction}`
                          : s.confirmationStatus || s.direction}
                      </td>
                      <td className="py-1.5 px-2 text-right tabular-nums text-[#F5F5F5]">{s.entry}</td>
                      <td className="py-1.5 px-2 text-right tabular-nums text-[#FF4D5A]">
                        {s.management?.effectiveStopLoss ?? s.stopLoss}
                      </td>
                      <td className="py-1.5 px-2 text-right tabular-nums text-[#00D68F]">{s.tp1}</td>
                      <td className="py-1.5 px-2 text-right tabular-nums text-[#00D68F]">{s.tp2}</td>
                      <td className="py-1.5 px-2 text-right tabular-nums text-[#F5F5F5]">1:{s.riskReward}</td>
                      <td
                        className={`py-1.5 px-2 ${
                          s.status === 'SL_HIT'
                            ? 'text-[#FF4D5A] font-semibold'
                            : s.status.startsWith('TP')
                            ? 'text-[#00D68F]'
                            : 'text-[#A6A6A6]'
                        }`}
                      >
                        {s.status}
                      </td>
                      <td className="py-1.5 px-3 text-right">
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => onViewSignalOnChart(s)}
                            className="px-2 py-0.5 rounded bg-[#111111] border border-[#302719] hover:border-[#D4AF37] text-[#F5F5F5] inline-flex items-center gap-1 cursor-pointer"
                          >
                            <LineChart className="w-3 h-3 text-[#D4AF37]" />
                            <span>Plot</span>
                          </button>
                          {s.direction !== 'NO_TRADE' && (
                            <button
                              type="button"
                              disabled={evaluatingId === s.id}
                              onClick={async () => {
                                setEvaluatingId(s.id);
                                try {
                                  await onEvaluateSignal(s.id);
                                } finally {
                                  setEvaluatingId(null);
                                }
                              }}
                              className="px-2 py-0.5 rounded bg-[#0D0D0D] border border-[#302719] hover:border-[#D4AF37] text-[#A6A6A6] hover:text-[#F5D76E] inline-flex items-center gap-1 cursor-pointer"
                            >
                              <RefreshCw className={`w-3 h-3 ${evaluatingId === s.id ? 'animate-spin' : ''}`} />
                              <span>Check</span>
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          )}

          {tab === 'journal' && (
            <table className="w-full text-left border-collapse font-mono text-[11px]">
              <thead className="sticky top-0 bg-[#0D0D0D] border-b border-[#302719] text-[#A6A6A6]">
                <tr>
                  <th className="py-1.5 px-3">Date</th>
                  <th className="py-1.5 px-2">Symbol</th>
                  <th className="py-1.5 px-2">Side</th>
                  <th className="py-1.5 px-2 text-right">Entry</th>
                  <th className="py-1.5 px-2 text-right">Exit</th>
                  <th className="py-1.5 px-2 text-right">Lots</th>
                  <th className="py-1.5 px-2 text-right">P&amp;L</th>
                  <th className="py-1.5 px-3">Outcome</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#302719]/60">
                {journal.length === 0 ? (
                  <tr>
                    <td colSpan={8} className="py-6 text-center text-[#A6A6A6] font-sans">
                      No journal trades logged yet.
                    </td>
                  </tr>
                ) : (
                  journal.slice(0, 15).map((j) => (
                    <tr key={j.id} className="hover:bg-[#111111]">
                      <td className="py-1.5 px-3 text-[#A6A6A6]">{j.tradeDate}</td>
                      <td className="py-1.5 px-2 text-[#F5F5F5] font-semibold">
                        <div className="inline-flex items-center gap-1.5">
                          <AssetLogo symbol={j.symbol} size="xs" />
                          <span>{j.symbol}</span>
                        </div>
                      </td>
                      <td className={`py-1.5 px-2 ${j.direction === 'LONG' ? 'text-[#00D68F]' : 'text-[#FF4D5A]'}`}>
                        {j.direction}
                      </td>
                      <td className="py-1.5 px-2 text-right tabular-nums text-[#F5F5F5]">{j.entryPrice}</td>
                      <td className="py-1.5 px-2 text-right tabular-nums text-[#F5F5F5]">{j.exitPrice || '—'}</td>
                      <td className="py-1.5 px-2 text-right tabular-nums text-[#A6A6A6]">{j.lotSize}</td>
                      <td
                        className={`py-1.5 px-2 text-right tabular-nums ${
                          j.pnl >= 0 ? 'text-[#00D68F]' : 'text-[#FF4D5A]'
                        }`}
                      >
                        ${j.pnl.toFixed(2)}
                      </td>
                      <td className="py-1.5 px-3 text-[#A6A6A6]">{j.outcome}</td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          )}

          {tab === 'alerts' && (
            <div className="p-3 space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-[#A6A6A6] font-mono text-[11px]">
                  Active Server-Monitored Price Alerts
                </span>
                <button
                  type="button"
                  onClick={onOpenAlertsPage}
                  className="text-[11px] text-[#D4AF37] hover:underline cursor-pointer"
                >
                  Manage Alerts in Journal
                </button>
              </div>
              {alerts.length === 0 ? (
                <div className="py-4 text-center text-[#A6A6A6]">No price alerts configured.</div>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
                  {alerts.map((a) => (
                    <div
                      key={a.id}
                      className="px-2.5 py-2 rounded border border-[#302719] bg-[#111111] flex items-center justify-between font-mono text-[11px]"
                    >
                      <div className="flex items-center gap-1.5">
                        <AssetLogo symbol={a.symbol} size="xs" />
                        <span className="text-[#F5F5F5] font-semibold">{a.symbol}</span>{' '}
                        <span className="text-[#A6A6A6]">{a.condition}</span>{' '}
                        <span className="text-[#F5D76E]">{a.targetPrice}</span>
                      </div>
                      <span className={a.status === 'TRIGGERED' ? 'text-[#00D68F]' : 'text-[#D4AF37]'}>
                        {a.status}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {tab === 'notifications' && (
            <div className="p-3 space-y-1.5">
              {notifications.length === 0 ? (
                <div className="py-5 text-center text-[#A6A6A6] flex items-center justify-center gap-1.5">
                  <Bell className="w-3.5 h-3.5" />
                  <span>No notifications yet.</span>
                </div>
              ) : (
                notifications.slice(0, 20).map((n) => (
                  <div
                    key={n.id}
                    className="px-2.5 py-1.5 rounded border border-[#302719] bg-[#111111] flex items-center justify-between gap-2 text-[11px]"
                  >
                    <div className="truncate">
                      <span className="font-semibold text-[#F5D76E]">{n.title}: </span>
                      <span className="text-[#A6A6A6]">{n.detail}</span>
                    </div>
                    <span className="font-mono text-[10px] text-[#A6A6A6] shrink-0">
                      {new Date(n.timestamp).toLocaleTimeString()}
                    </span>
                  </div>
                ))
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

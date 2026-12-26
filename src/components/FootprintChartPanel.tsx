import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  Maximize2,
  Minimize2,
  MousePointer2,
  RefreshCw,
  Square,
  Trash2,
  TrendingUp,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { apiFetch } from '../lib/api';
import type { FootprintAnalysisSummary, FootprintCandle } from '../types/institutionalLiquidity';

type FootprintTool = 'select' | 'rect' | 'trendline';

interface FootprintDrawing {
  id: string;
  type: 'rect' | 'trendline';
  // Stored in normalized [0..1] viewport coordinates relative to the scrollable chart canvas so user drawings never auto-resize or drift unpredictably
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  color: string;
  createdAt: number;
}

interface FootprintChartPanelProps {
  title?: string;
  initialSymbol: string;
  initialTimeframe?: string;
  symbols: string[];
  mode: 'CRYPTO' | 'FOREX';
  onSymbolChange?: (symbol: string) => void;
}

const TIMEFRAMES = ['1m', '5m', '15m', '30m', '1H', '4H', '1D'] as const;

function fmtVol(v: number): string {
  if (!Number.isFinite(v)) return '0';
  const abs = Math.abs(v);
  if (abs >= 1e6) return `${(v / 1e6).toFixed(2)}M`;
  if (abs >= 1e3) return `${(v / 1e3).toFixed(1)}K`;
  if (abs >= 10) return v.toFixed(1);
  return v.toFixed(2);
}

function fmtPrice(p: number, symbol: string): string {
  if (!Number.isFinite(p)) return '—';
  if (symbol.includes('JPY')) return p.toFixed(3);
  if (p >= 1000) return p.toFixed(2);
  if (p >= 10) return p.toFixed(3);
  if (p >= 1) return p.toFixed(5);
  return p.toFixed(6);
}

function drawingsStorageKey(symbol: string): string {
  return `ah_footprint_drawings_v1_${symbol.toUpperCase()}`;
}

function loadDrawings(symbol: string): FootprintDrawing[] {
  try {
    const raw = localStorage.getItem(drawingsStorageKey(symbol));
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (d): d is FootprintDrawing =>
        d &&
        (d.type === 'rect' || d.type === 'trendline') &&
        typeof d.id === 'string' &&
        typeof d.x1 === 'number' &&
        typeof d.y1 === 'number' &&
        typeof d.x2 === 'number' &&
        typeof d.y2 === 'number'
    );
  } catch {
    return [];
  }
}

export default function FootprintChartPanel({
  title,
  initialSymbol,
  initialTimeframe = '15m',
  symbols,
  mode,
  onSymbolChange,
}: FootprintChartPanelProps) {
  const [symbol, setSymbol] = useState(initialSymbol);
  const [timeframe, setTimeframe] = useState<string>(initialTimeframe);
  const [data, setData] = useState<FootprintAnalysisSummary | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState('');
  const [autoRefresh, setAutoRefresh] = useState(true);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [zoom, setZoom] = useState(1);
  const [activeTool, setActiveTool] = useState<FootprintTool>('select');
  const [drawings, setDrawings] = useState<FootprintDrawing[]>(() => loadDrawings(initialSymbol));
  const [selectedDrawingId, setSelectedDrawingId] = useState<string | null>(null);
  const [draftDrawing, setDraftDrawing] = useState<FootprintDrawing | null>(null);
  const scrollWrapRef = useRef<HTMLDivElement | null>(null);
  const overlayRef = useRef<SVGSVGElement | null>(null);

  useEffect(() => {
    setSymbol(initialSymbol);
  }, [initialSymbol]);

  useEffect(() => {
    setDrawings(loadDrawings(symbol));
    setSelectedDrawingId(null);
    setDraftDrawing(null);
  }, [symbol]);

  useEffect(() => {
    try {
      localStorage.setItem(drawingsStorageKey(symbol), JSON.stringify(drawings));
    } catch {
      // ignore storage quota
    }
  }, [symbol, drawings]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (draftDrawing) setDraftDrawing(null);
        else if (isFullscreen) setIsFullscreen(false);
        else setActiveTool('select');
      } else if ((e.key === 'Delete' || e.key === 'Backspace') && selectedDrawingId) {
        setDrawings((prev) => prev.filter((d) => d.id !== selectedDrawingId));
        setSelectedDrawingId(null);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [draftDrawing, isFullscreen, selectedDrawingId]);

  const fetchFootprint = useCallback(
    async (force = false) => {
      if (force) setRefreshing(true);
      else setLoading((prev) => (data ? prev : true));
      try {
        const res = await apiFetch<FootprintAnalysisSummary>(
          `/api/footprint?symbol=${encodeURIComponent(symbol)}&timeframe=${encodeURIComponent(timeframe)}&limit=28${
            force ? '&refresh=1' : ''
          }`
        );
        setData(res);
        setError(res.status === 'UNAVAILABLE' ? res.limitations?.[0] || 'Footprint data unavailable.' : '');
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Unable to fetch footprint data.');
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [symbol, timeframe] // eslint-disable-line react-hooks/exhaustive-deps
  );

  useEffect(() => {
    void fetchFootprint(false);
  }, [fetchFootprint]);

  useEffect(() => {
    if (!autoRefresh) return;
    const t = setInterval(() => {
      void fetchFootprint(true);
    }, 15000);
    return () => clearInterval(t);
  }, [autoRefresh, fetchFootprint]);

  // Scroll to newest candle on initial load for a symbol/timeframe
  useEffect(() => {
    const el = scrollWrapRef.current;
    if (el && data?.candles?.length) {
      el.scrollLeft = el.scrollWidth;
    }
  }, [data?.symbol, data?.timeframe, data?.candles?.length]);

  const maxLevelVol = useMemo(() => {
    let m = 1;
    for (const c of data?.candles || []) {
      for (const lv of c.price_levels) {
        if (lv.bid_volume > m) m = lv.bid_volume;
        if (lv.ask_volume > m) m = lv.ask_volume;
      }
    }
    return m;
  }, [data?.candles]);

  const handleSymbolPick = (next: string) => {
    setSymbol(next);
    onSymbolChange?.(next);
  };

  const getRelativePoint = (e: React.PointerEvent<SVGSVGElement>) => {
    const svg = overlayRef.current;
    if (!svg) return { x: 0, y: 0 };
    const r = svg.getBoundingClientRect();
    const x = Math.max(0, Math.min(1, (e.clientX - r.left) / Math.max(1, r.width)));
    const y = Math.max(0, Math.min(1, (e.clientY - r.top) / Math.max(1, r.height)));
    return { x, y };
  };

  const handlePointerDown = (e: React.PointerEvent<SVGSVGElement>) => {
    if (activeTool === 'select') return;
    e.preventDefault();
    (e.currentTarget as Element).setPointerCapture(e.pointerId);
    const pt = getRelativePoint(e);
    const next: FootprintDrawing = {
      id: `fp_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
      type: activeTool,
      x1: pt.x,
      y1: pt.y,
      x2: pt.x,
      y2: pt.y,
      color: activeTool === 'rect' ? '#D4AF37' : '#F5D76E',
      createdAt: Date.now(),
    };
    setDraftDrawing(next);
    setSelectedDrawingId(null);
  };

  const handlePointerMove = (e: React.PointerEvent<SVGSVGElement>) => {
    if (!draftDrawing) return;
    const pt = getRelativePoint(e);
    setDraftDrawing((prev) => (prev ? { ...prev, x2: pt.x, y2: pt.y } : null));
  };

  const handlePointerUp = () => {
    if (!draftDrawing) return;
    const dist = Math.hypot(draftDrawing.x2 - draftDrawing.x1, draftDrawing.y2 - draftDrawing.y1);
    if (dist > 0.008) {
      setDrawings((prev) => [...prev, draftDrawing]);
      setSelectedDrawingId(draftDrawing.id);
    }
    setDraftDrawing(null);
  };

  const colWidth = Math.round(168 * zoom);
  const allDrawings = draftDrawing ? [...drawings, draftDrawing] : drawings;

  const isEstimated = data ? data.isEstimated : mode === 'FOREX';
  const statusTone =
    data?.status === 'PASS'
      ? isEstimated
        ? 'border-[#D4AF37]/60 bg-[#1A1710] text-[#F5D76E]'
        : 'border-[#00D68F]/50 bg-[#0B1C16] text-[#00D68F]'
      : data?.status === 'STALE'
      ? 'border-[#D4AF37]/60 bg-[#1A1710] text-[#F5D76E]'
      : 'border-[#FF4D5A]/50 bg-[#1F0B0D] text-[#FF4D5A]';

  const biasTone =
    data?.entryEvidenceBias === 'BULLISH'
      ? 'text-[#00D68F]'
      : data?.entryEvidenceBias === 'BEARISH'
      ? 'text-[#FF4D5A]'
      : 'text-[#F5D76E]';

  return (
    <div
      className={
        isFullscreen
          ? 'fixed inset-0 z-[90] overflow-y-auto bg-[#050505] p-3 sm:p-4 space-y-3'
          : 'space-y-3'
      }
    >
      {/* Header & Controls */}
      <div className="rounded-lg border border-[#D4AF37]/45 bg-[#0D0D0D] p-3.5 space-y-3">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <Activity className="w-4 h-4 text-[#D4AF37]" />
              <h2 className="font-display text-base sm:text-lg font-bold text-[#F5D76E] tracking-tight">
                {title || (mode === 'FOREX' ? 'FOREX & METALS FOOTPRINT' : 'CRYPTO EXECUTED FOOTPRINT')}
              </h2>
              <span className={`px-2 py-0.5 rounded border font-mono text-[10px] font-semibold ${statusTone}`}>
                {isEstimated ? 'ESTIMATED TICK-VOL (OTC FX)' : 'BINANCE EXECUTED TRADES'}
              </span>
              {data?.freshness && (
                <span className="px-2 py-0.5 rounded border border-[#302719] bg-[#050505] font-mono text-[10px] text-[#A6A6A6]">
                  {data.freshness}
                </span>
              )}
            </div>
            <p className="text-[11px] text-[#A6A6A6]">
              {mode === 'FOREX'
                ? 'Decentralized OTC Forex has no centralized executed contracts. Bid/Ask volume cells below are explicitly marked tick-volume & candle-pressure estimates.'
                : 'Uses real executed Binance Spot aggTrades (exact aggressor side flag) for recent live coverage. Older candles outside the latest 1,000 trades are labeled estimated.'}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-1.5 font-mono text-[11px]">
            <button
              type="button"
              onClick={() => setAutoRefresh((v) => !v)}
              className={`h-7 px-2 rounded border text-[10px] cursor-pointer ${
                autoRefresh
                  ? 'border-[#00D68F]/50 bg-[#0B1C16] text-[#00D68F]'
                  : 'border-[#302719] bg-[#050505] text-[#A6A6A6]'
              }`}
            >
              Auto {autoRefresh ? '15s' : 'OFF'}
            </button>
            <button
              type="button"
              onClick={() => void fetchFootprint(true)}
              disabled={refreshing}
              className="h-7 px-2.5 rounded border border-[#302719] bg-[#050505] hover:border-[#D4AF37] text-[#F5F5F5] inline-flex items-center gap-1 cursor-pointer disabled:opacity-50"
            >
              <RefreshCw className={`w-3 h-3 text-[#D4AF37] ${refreshing ? 'animate-spin' : ''}`} />
              <span>Refresh</span>
            </button>
            <button
              type="button"
              onClick={() => setZoom((z) => Math.max(0.7, Number((z - 0.15).toFixed(2))))}
              title="Zoom Out"
              className="h-7 w-7 rounded border border-[#302719] bg-[#050505] hover:border-[#D4AF37] text-[#F5F5F5] flex items-center justify-center cursor-pointer"
            >
              <ZoomOut className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() => setZoom((z) => Math.min(1.6, Number((z + 0.15).toFixed(2))))}
              title="Zoom In"
              className="h-7 w-7 rounded border border-[#302719] bg-[#050505] hover:border-[#D4AF37] text-[#F5F5F5] flex items-center justify-center cursor-pointer"
            >
              <ZoomIn className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() => setIsFullscreen((v) => !v)}
              title={isFullscreen ? 'Exit Full Screen' : 'Full Screen'}
              className="h-7 w-7 rounded border border-[#302719] bg-[#050505] hover:border-[#D4AF37] text-[#F5D76E] flex items-center justify-center cursor-pointer"
            >
              {isFullscreen ? <Minimize2 className="w-3.5 h-3.5" /> : <Maximize2 className="w-3.5 h-3.5" />}
            </button>
          </div>
        </div>

        {/* Selector + ONLY TWO DRAWING TOOLS (Rectangle & Trend Line) */}
        <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-[#302719] font-mono text-xs">
          <div className="flex flex-wrap items-center gap-2">
            <select
              value={symbol}
              onChange={(e) => handleSymbolPick(e.target.value)}
              className="h-8 px-2 rounded bg-[#050505] border border-[#302719] focus:border-[#D4AF37] text-[#F5D76E] font-semibold focus:outline-none cursor-pointer"
            >
              {symbols.map((s) => (
                <option key={s} value={s}>
                  {s}
                </option>
              ))}
            </select>

            <div className="flex items-center gap-1">
              {TIMEFRAMES.map((tf) => (
                <button
                  key={tf}
                  type="button"
                  onClick={() => setTimeframe(tf)}
                  className={`h-8 px-2 rounded border text-[11px] font-semibold cursor-pointer ${
                    timeframe === tf
                      ? 'border-[#D4AF37] bg-[#D4AF37] text-[#050505]'
                      : 'border-[#302719] bg-[#050505] text-[#A6A6A6] hover:text-[#F5D76E]'
                  }`}
                >
                  {tf}
                </button>
              ))}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-[10px] text-[#A6A6A6] mr-1">DRAWING TOOLS:</span>
            <button
              type="button"
              onClick={() => setActiveTool('select')}
              title="Select / Scroll Mode"
              className={`h-7 px-2 rounded border inline-flex items-center gap-1 text-[10px] cursor-pointer ${
                activeTool === 'select'
                  ? 'border-[#D4AF37] bg-[#1A1710] text-[#F5D76E]'
                  : 'border-[#302719] bg-[#050505] text-[#A6A6A6] hover:text-[#F5F5F5]'
              }`}
            >
              <MousePointer2 className="w-3 h-3" />
              <span>Select</span>
            </button>
            <button
              type="button"
              onClick={() => setActiveTool('rect')}
              title="Rectangle Tool"
              className={`h-7 px-2 rounded border inline-flex items-center gap-1 text-[10px] cursor-pointer ${
                activeTool === 'rect'
                  ? 'border-[#D4AF37] bg-[#D4AF37] text-[#050505] font-bold'
                  : 'border-[#302719] bg-[#050505] text-[#A6A6A6] hover:text-[#F5D76E]'
              }`}
            >
              <Square className="w-3 h-3" />
              <span>Rectangle</span>
            </button>
            <button
              type="button"
              onClick={() => setActiveTool('trendline')}
              title="Trend Line Tool"
              className={`h-7 px-2 rounded border inline-flex items-center gap-1 text-[10px] cursor-pointer ${
                activeTool === 'trendline'
                  ? 'border-[#D4AF37] bg-[#D4AF37] text-[#050505] font-bold'
                  : 'border-[#302719] bg-[#050505] text-[#A6A6A6] hover:text-[#F5D76E]'
              }`}
            >
              <TrendingUp className="w-3 h-3" />
              <span>Trend Line</span>
            </button>
            {drawings.length > 0 && (
              <button
                type="button"
                onClick={() => {
                  setDrawings([]);
                  setSelectedDrawingId(null);
                }}
                title="Clear Footprint Drawings"
                className="h-7 px-2 rounded border border-[#FF4D5A]/40 bg-[#1F0B0D] text-[#FF4D5A] inline-flex items-center gap-1 text-[10px] cursor-pointer"
              >
                <Trash2 className="w-3 h-3" />
                <span>Clear ({drawings.length})</span>
              </button>
            )}
          </div>
        </div>

        {/* Summary KPI Strip */}
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2 font-mono text-xs">
          <div className="rounded border border-[#302719] bg-[#050505] p-2">
            <div className="text-[10px] text-[#A6A6A6]">Cumulative Delta</div>
            <div
              className={`font-semibold tabular-nums mt-0.5 ${
                (data?.cumulativeDelta || 0) >= 0 ? 'text-[#00D68F]' : 'text-[#FF4D5A]'
              }`}
            >
              {data ? `${data.cumulativeDelta >= 0 ? '+' : ''}${fmtVol(data.cumulativeDelta)}` : '—'}
            </div>
          </div>
          <div className="rounded border border-[#302719] bg-[#050505] p-2">
            <div className="text-[10px] text-[#A6A6A6]">Delta Divergence</div>
            <div className="font-semibold text-[#F5F5F5] mt-0.5 truncate">
              {data?.deltaDivergence?.replace('_', ' ') || 'NONE'}
            </div>
          </div>
          <div className="rounded border border-[#302719] bg-[#050505] p-2">
            <div className="text-[10px] text-[#A6A6A6]">Buyer / Seller Dom.</div>
            <div className="font-semibold mt-0.5 tabular-nums">
              <span className="text-[#00D68F]">{data?.buyerDominancePct ?? '—'}%</span>
              <span className="text-[#A6A6A6]"> / </span>
              <span className="text-[#FF4D5A]">{data?.sellerDominancePct ?? '—'}%</span>
            </div>
          </div>
          <div className="rounded border border-[#302719] bg-[#050505] p-2">
            <div className="text-[10px] text-[#A6A6A6]">POC &amp; Migration</div>
            <div className="font-semibold text-[#F5D76E] mt-0.5 tabular-nums truncate">
              {data?.pocPrice != null ? fmtPrice(data.pocPrice, symbol) : '—'} · {data?.pocMigration || 'UNKNOWN'}
            </div>
          </div>
          <div className="rounded border border-[#302719] bg-[#050505] p-2">
            <div className="text-[10px] text-[#A6A6A6]">AI Evidence Bias</div>
            <div className={`font-semibold mt-0.5 ${biasTone}`}>{data?.entryEvidenceBias || 'UNAVAILABLE'}</div>
          </div>
          <div className="rounded border border-[#302719] bg-[#050505] p-2">
            <div className="text-[10px] text-[#A6A6A6]">Source Attribution</div>
            <div className="font-semibold text-[#F5F5F5] mt-0.5 truncate" title={data?.dataSource || ''}>
              {data?.exchange || '—'}
            </div>
          </div>
        </div>
      </div>

      {/* Main Footprint Matrix */}
      {loading && !data ? (
        <div className="rounded-lg border border-[#302719] bg-[#0D0D0D] p-10 text-center text-xs font-mono text-[#A6A6A6]">
          <RefreshCw className="w-5 h-5 text-[#D4AF37] animate-spin mx-auto mb-2" />
          Building Footprint Matrix for {symbol} ({timeframe})…
        </div>
      ) : error && !data?.candles?.length ? (
        <div className="rounded-lg border border-[#FF4D5A]/50 bg-[#1F0B0D] p-4 flex items-center gap-2 text-xs text-[#FF4D5A]">
          <AlertTriangle className="w-4 h-4 shrink-0" />
          <span>{error}</span>
        </div>
      ) : (
        <div className="rounded-lg border border-[#302719] bg-[#050505] overflow-hidden">
          <div ref={scrollWrapRef} className="overflow-x-auto overflow-y-auto max-h-[620px]">
            <div
              className="relative inline-flex items-stretch gap-2 p-3 min-w-full"
              style={{ width: Math.max(920, (data?.candles?.length || 1) * (colWidth + 8) + 24) }}
            >
              {(data?.candles || []).map((candle: FootprintCandle) => {
                const stackedBuy = new Set(candle.stacked_buy_imbalances);
                const stackedSell = new Set(candle.stacked_sell_imbalances);
                const levelsDesc = [...candle.price_levels].sort((a, b) => b.price - a.price).slice(0, 26);
                const isBull = candle.close >= candle.open;
                return (
                  <div
                    key={candle.timestamp}
                    style={{ width: colWidth }}
                    className={`shrink-0 rounded border flex flex-col justify-between bg-[#0B0B0B] font-mono ${
                      candle.absorption !== 'NONE'
                        ? 'border-[#D4AF37]/80'
                        : isBull
                        ? 'border-[#00D68F]/25'
                        : 'border-[#FF4D5A]/25'
                    }`}
                  >
                    {/* Candle header */}
                    <div className="px-2 py-1 border-b border-[#302719]/70 flex items-center justify-between text-[9px] text-[#A6A6A6]">
                      <span>{new Date(candle.timestamp * 1000).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</span>
                      <span
                        className={`px-1 rounded text-[8px] font-semibold ${
                          candle.is_estimated
                            ? 'bg-[#1A1710] text-[#F5D76E]'
                            : 'bg-[#0B1C16] text-[#00D68F]'
                        }`}
                      >
                        {candle.is_estimated ? 'EST' : 'EXEC'}
                      </span>
                    </div>

                    {/* Price ladder rows: Bid | Price | Ask */}
                    <div className="p-1 space-y-[1px] flex-1">
                      {levelsDesc.map((lv) => {
                        const isPoc = Math.abs(lv.price - candle.poc_price) < 1e-9;
                        const isStackedBuy = stackedBuy.has(lv.price);
                        const isStackedSell = stackedSell.has(lv.price);
                        const bidWidth = Math.min(100, Math.round((lv.bid_volume / maxLevelVol) * 100));
                        const askWidth = Math.min(100, Math.round((lv.ask_volume / maxLevelVol) * 100));
                        return (
                          <div
                            key={lv.price}
                            className={`grid grid-cols-[1fr_auto_1fr] items-center gap-1 px-1 py-[1px] text-[9px] rounded-[2px] ${
                              isPoc
                                ? 'ring-1 ring-[#D4AF37] bg-[#1A1710]/90'
                                : isStackedBuy
                                ? 'bg-[#0B281E]'
                                : isStackedSell
                                ? 'bg-[#2A0E12]'
                                : ''
                            }`}
                          >
                            {/* Bid (aggressive sell hitting bid) */}
                            <div className="relative text-right overflow-hidden rounded-[1px]">
                              <div
                                className="absolute inset-y-0 right-0 bg-[#FF4D5A]/30"
                                style={{ width: `${bidWidth}%` }}
                              />
                              <span
                                className={`relative z-10 tabular-nums ${
                                  lv.sell_imbalance ? 'text-[#FF4D5A] font-bold' : 'text-[#D0D0D0]'
                                }`}
                              >
                                {fmtVol(lv.bid_volume)}
                              </span>
                            </div>

                            {/* Center price */}
                            <span
                              className={`tabular-nums px-0.5 text-[8.5px] ${
                                isPoc ? 'text-[#F5D76E] font-bold' : 'text-[#7F7F7F]'
                              }`}
                            >
                              {fmtPrice(lv.price, symbol)}
                            </span>

                            {/* Ask (aggressive buy lifting ask) */}
                            <div className="relative text-left overflow-hidden rounded-[1px]">
                              <div
                                className="absolute inset-y-0 left-0 bg-[#00D68F]/30"
                                style={{ width: `${askWidth}%` }}
                              />
                              <span
                                className={`relative z-10 tabular-nums ${
                                  lv.buy_imbalance ? 'text-[#00D68F] font-bold' : 'text-[#D0D0D0]'
                                }`}
                              >
                                {fmtVol(lv.ask_volume)}
                              </span>
                            </div>
                          </div>
                        );
                      })}
                    </div>

                    {/* Candle footer */}
                    <div className="px-1.5 py-1 border-t border-[#302719]/70 text-[9px] space-y-0.5 bg-[#080808]">
                      <div className="flex items-center justify-between tabular-nums">
                        <span className="text-[#A6A6A6]">Vol {fmtVol(candle.total_volume)}</span>
                        <span className={candle.total_delta >= 0 ? 'text-[#00D68F] font-semibold' : 'text-[#FF4D5A] font-semibold'}>
                          Δ {candle.total_delta >= 0 ? '+' : ''}
                          {fmtVol(candle.total_delta)}
                        </span>
                      </div>
                      <div className="flex flex-wrap items-center gap-1">
                        {candle.stacked_buy_imbalances.length > 0 && (
                          <span className="px-1 rounded bg-[#0B281E] text-[#00D68F] text-[8px] font-semibold">
                            STACK BUY
                          </span>
                        )}
                        {candle.stacked_sell_imbalances.length > 0 && (
                          <span className="px-1 rounded bg-[#2A0E12] text-[#FF4D5A] text-[8px] font-semibold">
                            STACK SELL
                          </span>
                        )}
                        {candle.absorption !== 'NONE' && (
                          <span className="px-1 rounded bg-[#1A1710] text-[#F5D76E] text-[8px] font-semibold">
                            ABS {candle.absorption === 'BULLISH' ? 'B' : 'S'}
                          </span>
                        )}
                        {candle.exhaustion !== 'NONE' && (
                          <span className="px-1 rounded bg-[#1E1E28] text-[#38BDF8] text-[8px] font-semibold">
                            EXH
                          </span>
                        )}
                      </div>
                    </div>
                  </div>
                );
              })}

              {/* SVG Overlay for ONLY Rectangle and Trend Line user drawings */}
              <svg
                ref={overlayRef}
                viewBox="0 0 1000 1000"
                preserveAspectRatio="none"
                onPointerDown={handlePointerDown}
                onPointerMove={handlePointerMove}
                onPointerUp={handlePointerUp}
                className={`absolute inset-0 w-full h-full z-20 ${
                  activeTool === 'select' ? 'pointer-events-none' : 'pointer-events-auto cursor-crosshair'
                }`}
              >
                {allDrawings.map((d) => {
                  const selected = d.id === selectedDrawingId;
                  if (d.type === 'rect') {
                    const x = Math.min(d.x1, d.x2) * 1000;
                    const y = Math.min(d.y1, d.y2) * 1000;
                    const w = Math.abs(d.x2 - d.x1) * 1000;
                    const h = Math.abs(d.y2 - d.y1) * 1000;
                    return (
                      <rect
                        key={d.id}
                        x={x}
                        y={y}
                        width={w}
                        height={h}
                        fill="rgba(212, 175, 55, 0.14)"
                        stroke={selected ? '#F5D76E' : d.color}
                        strokeWidth={selected ? 3 : 2}
                        vectorEffect="non-scaling-stroke"
                        style={{ pointerEvents: activeTool === 'select' ? 'visibleStroke' : 'none', cursor: 'pointer' }}
                        onClick={() => setSelectedDrawingId(d.id)}
                      />
                    );
                  }
                  return (
                    <line
                      key={d.id}
                      x1={d.x1 * 1000}
                      y1={d.y1 * 1000}
                      x2={d.x2 * 1000}
                      y2={d.y2 * 1000}
                      stroke={selected ? '#F5D76E' : d.color}
                      strokeWidth={selected ? 3.2 : 2.2}
                      vectorEffect="non-scaling-stroke"
                      style={{ pointerEvents: activeTool === 'select' ? 'visibleStroke' : 'none', cursor: 'pointer' }}
                      onClick={() => setSelectedDrawingId(d.id)}
                    />
                  );
                })}
              </svg>
            </div>
          </div>

          {/* Findings & Limitations Footer */}
          {data && (
            <div className="border-t border-[#302719] bg-[#0B0B0B] p-3 grid grid-cols-1 lg:grid-cols-2 gap-3 text-[11px]">
              <div>
                <div className="font-mono text-[10px] font-semibold text-[#F5D76E] uppercase mb-1">
                  Key Footprint Findings (Synced to AI Brain)
                </div>
                <ul className="space-y-0.5 text-[#D5D5D5]">
                  {data.findings.map((f, i) => (
                    <li key={i}>• {f}</li>
                  ))}
                </ul>
              </div>
              <div>
                <div className="font-mono text-[10px] font-semibold text-[#A6A6A6] uppercase mb-1">
                  Honest Data Source Notes &amp; Limitations
                </div>
                <ul className="space-y-0.5 text-[#A6A6A6]">
                  {data.limitations.map((l, i) => (
                    <li key={i}>• {l}</li>
                  ))}
                </ul>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

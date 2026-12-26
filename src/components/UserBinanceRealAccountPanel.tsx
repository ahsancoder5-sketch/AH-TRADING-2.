import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  KeyRound,
  RefreshCw,
  ShieldCheck,
  Trash2,
  Wallet,
} from 'lucide-react';
import { apiFetch } from '../lib/api';

interface BinanceAccountPublic {
  id: string;
  label: string;
  apiKeyMasked: string;
  testnet: boolean;
  status: 'CONNECTED' | 'ERROR' | 'DISCONNECTED';
  permissions: string[];
  canTrade: boolean;
  canWithdraw: boolean;
  accountType: string;
  balances: Array<{ asset: string; free: number; locked: number }>;
  lastVerifiedAt: string | null;
  lastError: string | null;
}

export default function UserBinanceRealAccountPanel() {
  const [accounts, setAccounts] = useState<BinanceAccountPublic[]>([]);
  const [adapterEnabled, setAdapterEnabled] = useState(true);
  const [allowOrderExecution, setAllowOrderExecution] = useState(false);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<{ ok: boolean; text: string } | null>(null);

  const [label, setLabel] = useState('Binance Spot');
  const [apiKey, setApiKey] = useState('');
  const [apiSecret, setApiSecret] = useState('');
  const [testnet, setTestnet] = useState(false);
  const [activeId, setActiveId] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const res = await apiFetch<{
        adapterEnabled: boolean;
        allowOrderExecution: boolean;
        accounts: BinanceAccountPublic[];
      }>('/api/trading/binance/accounts');
      setAdapterEnabled(res.adapterEnabled);
      setAllowOrderExecution(res.allowOrderExecution);
      setAccounts(res.accounts || []);
      if (!activeId && res.accounts?.length > 0) setActiveId(res.accounts[0].id);
    } catch (err) {
      setNotice({ ok: false, text: err instanceof Error ? err.message : 'Unable to load Binance accounts.' });
    } finally {
      setLoading(false);
    }
  }, [activeId]);

  useEffect(() => {
    void load();
  }, [load]);

  const handleConnect = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setNotice(null);
    try {
      const res = await apiFetch<{
        ok: boolean;
        warning?: string;
        account: BinanceAccountPublic;
      }>('/api/trading/binance/connect', {
        method: 'POST',
        body: JSON.stringify({
          label: label.trim() || 'Binance Spot',
          apiKey: apiKey.trim(),
          apiSecret: apiSecret.trim(),
          testnet,
        }),
      });
      setApiKey('');
      setApiSecret('');
      setActiveId(res.account.id);
      setNotice({
        ok: true,
        text: res.warning || `Verified & connected "${res.account.label}" (${res.account.testnet ? 'TESTNET' : 'LIVE SPOT'}).`,
      });
      await load();
    } catch (err) {
      setNotice({ ok: false, text: err instanceof Error ? err.message : 'Connection failed.' });
    } finally {
      setBusy(false);
    }
  };

  const handleSync = async (id: string) => {
    setBusy(true);
    setNotice(null);
    try {
      await apiFetch(`/api/trading/binance/${encodeURIComponent(id)}/sync`, { method: 'POST' });
      setNotice({ ok: true, text: 'Synced live balances and permissions from Binance API.' });
      await load();
    } catch (err) {
      setNotice({ ok: false, text: err instanceof Error ? err.message : 'Sync failed.' });
    } finally {
      setBusy(false);
    }
  };

  const handleDisconnect = async (id: string) => {
    setBusy(true);
    setNotice(null);
    try {
      await apiFetch(`/api/trading/binance/${encodeURIComponent(id)}`, { method: 'DELETE' });
      if (activeId === id) setActiveId(null);
      setNotice({ ok: true, text: 'Binance API credentials revoked and deleted from server storage.' });
      await load();
    } catch (err) {
      setNotice({ ok: false, text: err instanceof Error ? err.message : 'Disconnect failed.' });
    } finally {
      setBusy(false);
    }
  };

  const selected = accounts.find((a) => a.id === activeId) || accounts[0] || null;

  return (
    <div className="border border-[#302719] bg-[#0D0D0D] rounded-lg p-5 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#302719] pb-3">
        <div>
          <h3 className="font-display text-sm font-bold text-[#F5D76E] flex items-center gap-2">
            <Wallet className="w-4 h-4 text-[#D4AF37]" />
            <span>Binance Spot Real Account (Official HMAC-SHA256 API)</span>
          </h3>
          <p className="text-[11px] text-[#A6A6A6]">
            AES-256-GCM encrypted on server. Secrets are never returned or stored in your browser.
          </p>
        </div>
        <span className="px-2 py-0.5 rounded border border-[#302719] bg-[#050505] font-mono text-[10px] text-[#A6A6A6]">
          {adapterEnabled ? (allowOrderExecution ? 'SPOT TRADE ENABLED' : 'READ-ONLY MODE') : 'DISABLED BY ADMIN'}
        </span>
      </div>

      <div className="p-2.5 rounded border border-[#D4AF37]/30 bg-[#1A1710]/60 text-[11px] text-[#F5D76E] flex items-start gap-2">
        <ShieldCheck className="w-4 h-4 shrink-0 mt-0.5 text-[#D4AF37]" />
        <span>
          Security rule: Never enable <strong>Withdrawals</strong> on your API key. Start with a <strong>Read-Only</strong> Spot API key for balance verification.
        </span>
      </div>

      {notice && (
        <div
          className={`p-2.5 rounded border text-xs flex items-start gap-2 ${
            notice.ok
              ? 'border-[#00D68F]/40 bg-[#00D68F]/10 text-[#00D68F]'
              : 'border-[#FF4D5A]/40 bg-[#FF4D5A]/10 text-[#FF4D5A]'
          }`}
        >
          {notice.ok ? <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" /> : <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />}
          <span>{notice.text}</span>
        </div>
      )}

      {accounts.length > 0 && (
        <div className="space-y-3">
          <div className="flex flex-wrap gap-2">
            {accounts.map((acc) => (
              <button
                key={acc.id}
                type="button"
                onClick={() => setActiveId(acc.id)}
                className={`h-8 px-3 rounded border text-xs font-mono cursor-pointer ${
                  selected?.id === acc.id
                    ? 'bg-[#D4AF37] text-[#050505] border-[#D4AF37] font-bold'
                    : 'bg-[#050505] border-[#302719] text-[#A6A6A6] hover:text-[#F5D76E]'
                }`}
              >
                {acc.label} ({acc.testnet ? 'TESTNET' : 'LIVE'})
              </button>
            ))}
          </div>

          {selected && (
            <div className="rounded-lg border border-[#302719] bg-[#050505] p-3.5 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs font-mono">
                <div>
                  <span className="text-[#F5D76E] font-bold">{selected.label}</span>
                  <span className="ml-2 text-[#A6A6A6]">{selected.apiKeyMasked}</span>
                  <span className={`ml-2 font-bold ${selected.status === 'CONNECTED' ? 'text-[#00D68F]' : 'text-[#FF4D5A]'}`}>
                    {selected.status}
                  </span>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void handleSync(selected.id)}
                    className="h-7 px-2.5 rounded border border-[#302719] bg-[#111111] hover:border-[#D4AF37] text-[11px] text-[#F5D76E] inline-flex items-center gap-1 cursor-pointer"
                  >
                    <RefreshCw className={`w-3 h-3 ${busy ? 'animate-spin' : ''}`} />
                    <span>Sync</span>
                  </button>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void handleDisconnect(selected.id)}
                    className="h-7 px-2.5 rounded border border-[#FF4D5A]/40 bg-[#FF4D5A]/10 text-[11px] text-[#FF4D5A] inline-flex items-center gap-1 cursor-pointer"
                  >
                    <Trash2 className="w-3 h-3" />
                    <span>Revoke</span>
                  </button>
                </div>
              </div>

              {selected.canWithdraw && (
                <div className="text-[11px] text-[#FF4D5A] font-semibold">
                  Warning: Withdrawal permission is active on this key. Please disable it inside Binance immediately.
                </div>
              )}

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs font-mono">
                {selected.balances.length === 0 ? (
                  <div className="col-span-full text-[#A6A6A6] text-[11px]">No non-zero Spot balances returned.</div>
                ) : (
                  selected.balances.slice(0, 12).map((b) => (
                    <div key={b.asset} className="p-2 rounded border border-[#302719] bg-[#0D0D0D]">
                      <div className="text-[10px] text-[#A6A6A6]">{b.asset}</div>
                      <div className="text-[#F5F5F5] font-bold tabular-nums">{b.free.toFixed(6).replace(/\.?0+$/, '')}</div>
                      {b.locked > 0 && <div className="text-[10px] text-[#D4AF37]">Locked: {b.locked}</div>}
                    </div>
                  ))
                )}
              </div>
            </div>
          )}
        </div>
      )}

      {!loading && adapterEnabled && (
        <form onSubmit={handleConnect} className="pt-3 border-t border-[#302719] space-y-2.5">
          <div className="text-xs font-mono font-bold text-[#F5D76E] flex items-center gap-1.5">
            <KeyRound className="w-3.5 h-3.5 text-[#D4AF37]" />
            <span>Connect New Binance Spot API Key</span>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
            <input
              type="text"
              value={label}
              onChange={(e) => setLabel(e.target.value)}
              placeholder="Account label (e.g. Main Spot)"
              className="h-9 px-2.5 rounded bg-[#050505] border border-[#302719] text-xs text-[#F5F5F5]"
            />
            <input
              type="text"
              required
              autoComplete="off"
              value={apiKey}
              onChange={(e) => setApiKey(e.target.value)}
              placeholder="Binance API Key"
              className="h-9 px-2.5 rounded bg-[#050505] border border-[#302719] text-xs font-mono text-[#F5F5F5]"
            />
            <input
              type="password"
              required
              autoComplete="new-password"
              value={apiSecret}
              onChange={(e) => setApiSecret(e.target.value)}
              placeholder="Binance API Secret"
              className="h-9 px-2.5 rounded bg-[#050505] border border-[#302719] text-xs font-mono text-[#F5F5F5]"
            />
          </div>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <label className="flex items-center gap-2 text-xs text-[#A6A6A6] cursor-pointer">
              <input type="checkbox" checked={testnet} onChange={(e) => setTestnet(e.target.checked)} className="accent-[#D4AF37]" />
              <span>Use Binance Spot Testnet (testnet.binance.vision)</span>
            </label>
            <button
              type="submit"
              disabled={busy}
              className="h-9 px-4 rounded bg-[#D4AF37] hover:bg-[#F5D76E] text-[#050505] text-xs font-bold cursor-pointer disabled:opacity-50"
            >
              {busy ? 'Verifying with Binance...' : 'Verify & Connect Binance'}
            </button>
          </div>
        </form>
      )}
    </div>
  );
}

import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import type { Express } from 'express';
import { type AuthedRequest, requireAdminSession, requireSession } from './auth.ts';

export interface BinanceAccountPublic {
  id: string;
  traderId: string;
  label: string;
  apiKeyMasked: string;
  testnet: boolean;
  status: 'CONNECTED' | 'ERROR' | 'DISCONNECTED';
  permissions: string[];
  canTrade: boolean;
  canWithdraw: boolean;
  canDeposit: boolean;
  accountType: string;
  balances: Array<{ asset: string; free: number; locked: number }>;
  lastVerifiedAt: string | null;
  lastError: string | null;
  createdAt: string;
}

interface BinanceAccountInternal extends BinanceAccountPublic {
  apiKeyEnc: string;
  apiSecretEnc: string;
}

interface BinanceAdapterConfig {
  enabled: boolean;
  allowTestnet: boolean;
  allowLiveSpot: boolean;
  allowOrderExecution: boolean;
  maxAccountsPerUser: number;
  baseUrlLive: string;
  baseUrlTestnet: string;
  updatedAt: string;
}

interface BinanceStoreState {
  config: BinanceAdapterConfig;
  accounts: BinanceAccountInternal[];
  auditLogs: Array<{ id: string; actor: string; action: string; detail: string; at: string }>;
}

const DATA_DIR = path.resolve(process.cwd(), '.data');
const STORE_PATH = path.join(DATA_DIR, 'binance_accounts.json');
const SECRET_PATH = path.join(DATA_DIR, '.session_secret');

function getEncryptionKey(): Buffer {
  const envKey = process.env.AH_CREDENTIAL_KEY || process.env.SESSION_SECRET || '';
  if (envKey.length >= 16) {
    return crypto.createHash('sha256').update(envKey).digest();
  }
  try {
    if (fs.existsSync(SECRET_PATH)) {
      const s = fs.readFileSync(SECRET_PATH, 'utf8').trim();
      if (s.length >= 16) {
        return crypto.createHash('sha256').update(`ah-binance-enc:${s}`).digest();
      }
    }
  } catch {
    // ignore
  }
  const generated = crypto.randomBytes(32).toString('hex');
  try {
    if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });
    fs.writeFileSync(path.join(DATA_DIR, '.binance_fallback_key'), generated, { mode: 0o600 });
  } catch {
    // ignore
  }
  return crypto.createHash('sha256').update(generated).digest();
}

export function encryptSecret(plaintext: string): string {
  const key = getEncryptionKey();
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const enc = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `${iv.toString('hex')}:${tag.toString('hex')}:${enc.toString('hex')}`;
}

export function decryptSecret(encoded: string): string {
  const parts = String(encoded || '').split(':');
  if (parts.length !== 3) throw new Error('Invalid encrypted credential envelope.');
  const [ivHex, tagHex, dataHex] = parts;
  const key = getEncryptionKey();
  const decipher = crypto.createDecipheriv('aes-256-gcm', key, Buffer.from(ivHex, 'hex'));
  decipher.setAuthTag(Buffer.from(tagHex, 'hex'));
  const dec = Buffer.concat([decipher.update(Buffer.from(dataHex, 'hex')), decipher.final()]);
  return dec.toString('utf8');
}

export function maskApiKey(apiKey: string): string {
  const k = apiKey.trim();
  if (k.length <= 8) return '****';
  return `${k.slice(0, 4)}****${k.slice(-4)}`;
}

export function signBinanceQuery(queryString: string, apiSecret: string): string {
  return crypto.createHmac('sha256', apiSecret).update(queryString).digest('hex');
}

const DEFAULT_STATE: BinanceStoreState = {
  config: {
    enabled: true,
    allowTestnet: true,
    allowLiveSpot: true,
    allowOrderExecution: false,
    maxAccountsPerUser: 3,
    baseUrlLive: 'https://api.binance.com',
    baseUrlTestnet: 'https://testnet.binance.vision',
    updatedAt: new Date().toISOString(),
  },
  accounts: [],
  auditLogs: [],
};

let cache: BinanceStoreState | null = null;

function loadState(): BinanceStoreState {
  if (cache) return cache;
  try {
    if (fs.existsSync(STORE_PATH)) {
      const parsed = JSON.parse(fs.readFileSync(STORE_PATH, 'utf8')) as Partial<BinanceStoreState>;
      cache = {
        config: { ...DEFAULT_STATE.config, ...(parsed.config || {}) },
        accounts: Array.isArray(parsed.accounts) ? parsed.accounts : [],
        auditLogs: Array.isArray(parsed.auditLogs) ? parsed.auditLogs : [],
      };
      return cache;
    }
  } catch {
    // ignore corrupt store
  }
  cache = { ...DEFAULT_STATE, config: { ...DEFAULT_STATE.config }, accounts: [], auditLogs: [] };
  return cache;
}

function saveState(): void {
  try {
    if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });
    fs.writeFileSync(STORE_PATH, JSON.stringify(loadState(), null, 2), { mode: 0o600 });
  } catch {
    // ignore
  }
}

function addAudit(actor: string, action: string, detail: string): void {
  const st = loadState();
  st.auditLogs.unshift({
    id: `bin_log_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    actor,
    action,
    detail,
    at: new Date().toISOString(),
  });
  st.auditLogs = st.auditLogs.slice(0, 120);
  saveState();
}

function toPublic(rec: BinanceAccountInternal): BinanceAccountPublic {
  const { apiKeyEnc: _k, apiSecretEnc: _s, ...pub } = rec;
  return pub;
}

async function signedBinanceFetch<T>(params: {
  baseUrl: string;
  endpoint: string;
  method?: 'GET' | 'POST' | 'DELETE';
  query?: Record<string, string | number>;
  apiKey: string;
  apiSecret: string;
}): Promise<{ ok: true; data: T } | { ok: false; status: number; code?: number; error: string }> {
  const qsParams = new URLSearchParams();
  if (params.query) {
    for (const [k, v] of Object.entries(params.query)) {
      if (v !== undefined && v !== null && String(v) !== '') {
        qsParams.set(k, String(v));
      }
    }
  }
  qsParams.set('recvWindow', '5000');
  qsParams.set('timestamp', String(Date.now()));
  const qs = qsParams.toString();
  const signature = signBinanceQuery(qs, params.apiSecret);
  const url = `${params.baseUrl}${params.endpoint}?${qs}&signature=${signature}`;

  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 9000);
    const res = await fetch(url, {
      method: params.method || 'GET',
      headers: {
        'X-MBX-APIKEY': params.apiKey,
        Accept: 'application/json',
      },
      signal: controller.signal,
    });
    clearTimeout(timer);

    const text = await res.text();
    let json: Record<string, unknown> = {};
    try {
      json = text ? JSON.parse(text) : {};
    } catch {
      return { ok: false, status: res.status, error: `Unexpected non-JSON response from Binance (HTTP ${res.status}).` };
    }
    if (!res.ok) {
      const code = typeof json.code === 'number' ? json.code : undefined;
      const msg = typeof json.msg === 'string' ? json.msg : `Binance API rejected request (HTTP ${res.status}).`;
      if (res.status === 429) {
        return { ok: false, status: 429, code, error: 'Binance rate limit exceeded. Please wait before retrying.' };
      }
      return { ok: false, status: res.status, code, error: msg };
    }
    return { ok: true, data: json as T };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    return { ok: false, status: 502, error: `Unable to reach Binance API: ${msg}` };
  }
}

export function registerBinanceAccountRoutes(app: Express): void {
  // ---------------- ADMIN: BINANCE ADAPTER CONFIG & READ-ONLY MONITOR ----------------
  app.get('/api/admin/binance/overview', requireAdminSession, (_req: AuthedRequest, res) => {
    const st = loadState();
    res.json({
      config: st.config,
      totals: {
        totalAccounts: st.accounts.length,
        connected: st.accounts.filter((a) => a.status === 'CONNECTED').length,
        errors: st.accounts.filter((a) => a.status === 'ERROR').length,
        testnet: st.accounts.filter((a) => a.testnet).length,
        liveSpot: st.accounts.filter((a) => !a.testnet).length,
      },
      accounts: st.accounts.map((a) => toPublic(a)),
      auditLogs: st.auditLogs.slice(0, 40),
    });
  });

  app.patch('/api/admin/binance/config', requireAdminSession, (req: AuthedRequest, res) => {
    const st = loadState();
    const b = req.body || {};
    if (typeof b.enabled === 'boolean') st.config.enabled = b.enabled;
    if (typeof b.allowTestnet === 'boolean') st.config.allowTestnet = b.allowTestnet;
    if (typeof b.allowLiveSpot === 'boolean') st.config.allowLiveSpot = b.allowLiveSpot;
    if (typeof b.allowOrderExecution === 'boolean') st.config.allowOrderExecution = b.allowOrderExecution;
    if (b.maxAccountsPerUser !== undefined) {
      const m = Math.max(1, Math.min(10, Math.floor(Number(b.maxAccountsPerUser) || 3)));
      st.config.maxAccountsPerUser = m;
    }
    st.config.updatedAt = new Date().toISOString();
    addAudit(req.session!.adminUserId || req.session!.sub, 'BINANCE_CONFIG_UPDATED', `enabled=${st.config.enabled}, live=${st.config.allowLiveSpot}, trade=${st.config.allowOrderExecution}`);
    res.json({ ok: true, config: st.config });
  });

  // ---------------- USER: BINANCE SPOT REAL / TESTNET ACCOUNTS ----------------
  app.get('/api/trading/binance/accounts', requireSession, (req: AuthedRequest, res) => {
    const st = loadState();
    const mine = st.accounts.filter((a) => a.traderId === req.session!.sub).map(toPublic);
    res.json({
      ok: true,
      adapterEnabled: st.config.enabled,
      allowTestnet: st.config.allowTestnet,
      allowLiveSpot: st.config.allowLiveSpot,
      allowOrderExecution: st.config.allowOrderExecution,
      accounts: mine,
    });
  });

  app.post('/api/trading/binance/connect', requireSession, async (req: AuthedRequest, res) => {
    const st = loadState();
    if (!st.config.enabled) {
      res.status(403).json({ error: 'Binance Real Account integration is disabled by Administrator.' });
      return;
    }
    const traderId = req.session!.sub;
    const apiKey = String(req.body?.apiKey || '').trim();
    const apiSecret = String(req.body?.apiSecret || '').trim();
    const label = String(req.body?.label || 'Binance Spot').trim().slice(0, 40) || 'Binance Spot';
    const testnet = Boolean(req.body?.testnet);

    if (testnet && !st.config.allowTestnet) {
      res.status(403).json({ error: 'Binance Testnet connections are disabled by Administrator.' });
      return;
    }
    if (!testnet && !st.config.allowLiveSpot) {
      res.status(403).json({ error: 'Binance Live Spot connections are disabled by Administrator.' });
      return;
    }
    if (apiKey.length < 16 || apiSecret.length < 16) {
      res.status(400).json({ error: 'Valid Binance API Key and API Secret are required (never share withdrawal permissions).' });
      return;
    }

    const existingMine = st.accounts.filter((a) => a.traderId === traderId);
    if (existingMine.length >= st.config.maxAccountsPerUser) {
      res.status(400).json({ error: `Maximum of ${st.config.maxAccountsPerUser} Binance accounts allowed per user.` });
      return;
    }

    const baseUrl = testnet ? st.config.baseUrlTestnet : st.config.baseUrlLive;
    const verifyRes = await signedBinanceFetch<{
      accountType?: string;
      canTrade?: boolean;
      canWithdraw?: boolean;
      canDeposit?: boolean;
      permissions?: string[];
      balances?: Array<{ asset: string; free: string; locked: string }>;
    }>({
      baseUrl,
      endpoint: '/api/v3/account',
      apiKey,
      apiSecret,
    });

    if (!verifyRes.ok) {
      addAudit(traderId, 'BINANCE_CONNECT_FAILED', `${label} (${testnet ? 'TESTNET' : 'LIVE'}): ${verifyRes.error}`);
      res.status(verifyRes.status >= 400 && verifyRes.status < 600 ? verifyRes.status : 502).json({
        ok: false,
        error: verifyRes.error,
        code: verifyRes.code,
      });
      return;
    }

    const data = verifyRes.data;
    const nonZeroBalances = (data.balances || [])
      .map((b) => ({
        asset: String(b.asset || ''),
        free: Number(b.free) || 0,
        locked: Number(b.locked) || 0,
      }))
      .filter((b) => b.free > 0 || b.locked > 0)
      .slice(0, 60);

    const record: BinanceAccountInternal = {
      id: `bin_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`,
      traderId,
      label,
      apiKeyMasked: maskApiKey(apiKey),
      apiKeyEnc: encryptSecret(apiKey),
      apiSecretEnc: encryptSecret(apiSecret),
      testnet,
      status: 'CONNECTED',
      permissions: Array.isArray(data.permissions) ? data.permissions : ['SPOT'],
      canTrade: Boolean(data.canTrade),
      canWithdraw: Boolean(data.canWithdraw),
      canDeposit: Boolean(data.canDeposit),
      accountType: String(data.accountType || 'SPOT'),
      balances: nonZeroBalances,
      lastVerifiedAt: new Date().toISOString(),
      lastError: null,
      createdAt: new Date().toISOString(),
    };

    st.accounts.push(record);
    addAudit(traderId, 'BINANCE_CONNECTED', `${record.label} (${record.testnet ? 'TESTNET' : 'LIVE'}) masked=${record.apiKeyMasked}`);
    res.status(201).json({
      ok: true,
      warning: record.canWithdraw
        ? 'Security Warning: This API key has Withdrawal permission enabled. Disable withdrawals in Binance API Management immediately.'
        : undefined,
      account: toPublic(record),
    });
  });

  app.post('/api/trading/binance/:id/sync', requireSession, async (req: AuthedRequest, res) => {
    const st = loadState();
    const rec = st.accounts.find((a) => a.id === req.params.id && a.traderId === req.session!.sub);
    if (!rec) {
      res.status(404).json({ error: 'Binance account not found.' });
      return;
    }
    try {
      const apiKey = decryptSecret(rec.apiKeyEnc);
      const apiSecret = decryptSecret(rec.apiSecretEnc);
      const baseUrl = rec.testnet ? st.config.baseUrlTestnet : st.config.baseUrlLive;
      const syncRes = await signedBinanceFetch<{
        canTrade?: boolean;
        canWithdraw?: boolean;
        canDeposit?: boolean;
        permissions?: string[];
        balances?: Array<{ asset: string; free: string; locked: string }>;
      }>({ baseUrl, endpoint: '/api/v3/account', apiKey, apiSecret });

      if (!syncRes.ok) {
        rec.status = 'ERROR';
        rec.lastError = syncRes.error;
        saveState();
        res.status(syncRes.status >= 400 && syncRes.status < 600 ? syncRes.status : 502).json({ ok: false, error: syncRes.error });
        return;
      }
      rec.status = 'CONNECTED';
      rec.lastError = null;
      rec.canTrade = Boolean(syncRes.data.canTrade);
      rec.canWithdraw = Boolean(syncRes.data.canWithdraw);
      rec.canDeposit = Boolean(syncRes.data.canDeposit);
      rec.permissions = Array.isArray(syncRes.data.permissions) ? syncRes.data.permissions : rec.permissions;
      rec.balances = (syncRes.data.balances || [])
        .map((b) => ({ asset: String(b.asset || ''), free: Number(b.free) || 0, locked: Number(b.locked) || 0 }))
        .filter((b) => b.free > 0 || b.locked > 0)
        .slice(0, 60);
      rec.lastVerifiedAt = new Date().toISOString();
      saveState();
      res.json({ ok: true, account: toPublic(rec) });
    } catch (err) {
      rec.status = 'ERROR';
      rec.lastError = err instanceof Error ? err.message : 'Decryption/sync failed.';
      saveState();
      res.status(500).json({ error: rec.lastError });
    }
  });

  app.get('/api/trading/binance/:id/open-orders', requireSession, async (req: AuthedRequest, res) => {
    const st = loadState();
    const rec = st.accounts.find((a) => a.id === req.params.id && a.traderId === req.session!.sub);
    if (!rec) {
      res.status(404).json({ error: 'Binance account not found.' });
      return;
    }
    const symbol = typeof req.query.symbol === 'string' && /^[A-Z0-9]{4,20}$/.test(req.query.symbol.toUpperCase())
      ? req.query.symbol.toUpperCase()
      : undefined;
    const apiKey = decryptSecret(rec.apiKeyEnc);
    const apiSecret = decryptSecret(rec.apiSecretEnc);
    const baseUrl = rec.testnet ? st.config.baseUrlTestnet : st.config.baseUrlLive;
    const result = await signedBinanceFetch<unknown[]>({
      baseUrl,
      endpoint: '/api/v3/openOrders',
      query: symbol ? { symbol } : undefined,
      apiKey,
      apiSecret,
    });
    if (!result.ok) {
      res.status(result.status >= 400 && result.status < 600 ? result.status : 502).json({ ok: false, error: result.error });
      return;
    }
    res.json({ ok: true, orders: result.data });
  });

  app.get('/api/trading/binance/:id/trades', requireSession, async (req: AuthedRequest, res) => {
    const st = loadState();
    const rec = st.accounts.find((a) => a.id === req.params.id && a.traderId === req.session!.sub);
    if (!rec) {
      res.status(404).json({ error: 'Binance account not found.' });
      return;
    }
    const symbol = String(req.query.symbol || '').trim().toUpperCase();
    if (!/^[A-Z0-9]{4,20}$/.test(symbol)) {
      res.status(400).json({ error: 'Valid Spot symbol (e.g. BTCUSDT) is required for trade history.' });
      return;
    }
    const apiKey = decryptSecret(rec.apiKeyEnc);
    const apiSecret = decryptSecret(rec.apiSecretEnc);
    const baseUrl = rec.testnet ? st.config.baseUrlTestnet : st.config.baseUrlLive;
    const result = await signedBinanceFetch<unknown[]>({
      baseUrl,
      endpoint: '/api/v3/myTrades',
      query: { symbol, limit: 50 },
      apiKey,
      apiSecret,
    });
    if (!result.ok) {
      res.status(result.status >= 400 && result.status < 600 ? result.status : 502).json({ ok: false, error: result.error });
      return;
    }
    res.json({ ok: true, trades: result.data });
  });

  app.post('/api/trading/binance/:id/order', requireSession, async (req: AuthedRequest, res) => {
    const st = loadState();
    if (!st.config.allowOrderExecution) {
      res.status(403).json({ error: 'Binance Spot order execution is disabled by Administrator policy (read-only mode active).' });
      return;
    }
    const rec = st.accounts.find((a) => a.id === req.params.id && a.traderId === req.session!.sub);
    if (!rec) {
      res.status(404).json({ error: 'Binance account not found.' });
      return;
    }
    if (!rec.canTrade) {
      res.status(403).json({ error: 'This Binance API key does not have Spot Trading permission.' });
      return;
    }
    const symbol = String(req.body?.symbol || '').trim().toUpperCase();
    const side = String(req.body?.side || '').toUpperCase() === 'SELL' ? 'SELL' : 'BUY';
    const type = String(req.body?.type || 'MARKET').toUpperCase() === 'LIMIT' ? 'LIMIT' : 'MARKET';
    const quantity = Number(req.body?.quantity);
    const price = req.body?.price !== undefined ? Number(req.body.price) : undefined;
    if (!/^[A-Z0-9]{4,20}$/.test(symbol) || !Number.isFinite(quantity) || quantity <= 0) {
      res.status(400).json({ error: 'Valid symbol and positive quantity are required.' });
      return;
    }
    if (type === 'LIMIT' && (!price || !Number.isFinite(price) || price <= 0)) {
      res.status(400).json({ error: 'Valid limit price is required for LIMIT orders.' });
      return;
    }
    const apiKey = decryptSecret(rec.apiKeyEnc);
    const apiSecret = decryptSecret(rec.apiSecretEnc);
    const baseUrl = rec.testnet ? st.config.baseUrlTestnet : st.config.baseUrlLive;
    const query: Record<string, string | number> = {
      symbol,
      side,
      type,
      quantity: String(quantity),
    };
    if (type === 'LIMIT' && price) {
      query.price = String(price);
      query.timeInForce = 'GTC';
    }
    const result = await signedBinanceFetch<Record<string, unknown>>({
      baseUrl,
      endpoint: '/api/v3/order',
      method: 'POST',
      query,
      apiKey,
      apiSecret,
    });
    if (!result.ok) {
      res.status(result.status >= 400 && result.status < 600 ? result.status : 502).json({ ok: false, error: result.error });
      return;
    }
    addAudit(req.session!.sub, 'BINANCE_ORDER_PLACED', `${rec.label} ${side} ${quantity} ${symbol} (${type})`);
    res.status(201).json({ ok: true, order: result.data });
  });

  app.delete('/api/trading/binance/:id/order', requireSession, async (req: AuthedRequest, res) => {
    const st = loadState();
    if (!st.config.allowOrderExecution) {
      res.status(403).json({ error: 'Binance Spot order cancellation is disabled by Administrator policy.' });
      return;
    }
    const rec = st.accounts.find((a) => a.id === req.params.id && a.traderId === req.session!.sub);
    if (!rec) {
      res.status(404).json({ error: 'Binance account not found.' });
      return;
    }
    const symbol = String(req.query.symbol || req.body?.symbol || '').trim().toUpperCase();
    const orderId = String(req.query.orderId || req.body?.orderId || '').trim();
    if (!/^[A-Z0-9]{4,20}$/.test(symbol) || !/^\d+$/.test(orderId)) {
      res.status(400).json({ error: 'Valid symbol and numeric orderId are required.' });
      return;
    }
    const apiKey = decryptSecret(rec.apiKeyEnc);
    const apiSecret = decryptSecret(rec.apiSecretEnc);
    const baseUrl = rec.testnet ? st.config.baseUrlTestnet : st.config.baseUrlLive;
    const result = await signedBinanceFetch<Record<string, unknown>>({
      baseUrl,
      endpoint: '/api/v3/order',
      method: 'DELETE',
      query: { symbol, orderId },
      apiKey,
      apiSecret,
    });
    if (!result.ok) {
      res.status(result.status >= 400 && result.status < 600 ? result.status : 502).json({ ok: false, error: result.error });
      return;
    }
    addAudit(req.session!.sub, 'BINANCE_ORDER_CANCELED', `${rec.label} ${symbol} orderId=${orderId}`);
    res.json({ ok: true, result: result.data });
  });

  app.delete('/api/trading/binance/:id', requireSession, (req: AuthedRequest, res) => {
    const st = loadState();
    const idx = st.accounts.findIndex((a) => a.id === req.params.id && a.traderId === req.session!.sub);
    if (idx === -1) {
      res.status(404).json({ error: 'Binance account not found.' });
      return;
    }
    const removed = st.accounts.splice(idx, 1)[0];
    addAudit(req.session!.sub, 'BINANCE_DISCONNECTED', `${removed.label} masked=${removed.apiKeyMasked}`);
    res.json({ ok: true });
  });
}

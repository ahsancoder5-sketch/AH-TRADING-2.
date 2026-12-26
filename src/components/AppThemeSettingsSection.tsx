import React, { useEffect, useState } from 'react';
import {
  Check,
  Copy,
  RotateCcw,
  Save,
  Sparkles,
  Trash2,
} from 'lucide-react';
import {
  applyUserAppTheme,
  BUILT_IN_USER_THEMES,
  getAutoContrastText,
  getContrastRatio,
  isDarkBackground,
  loadActiveUserThemeId,
  loadSavedCustomThemes,
  resolveUserThemeById,
  saveCustomThemesLocal,
  type AppThemeTokens,
  type BuiltInUserThemeId,
  type UserAppThemePreset,
} from '../lib/appTheme';
import { apiFetch } from '../lib/api';

const APP_TOKEN_FIELDS: Array<{ key: keyof AppThemeTokens; label: string }> = [
  { key: 'bgPrimary', label: 'Main Background' },
  { key: 'bgSecondary', label: 'Secondary Panel' },
  { key: 'bgSidebar', label: 'Sidebar' },
  { key: 'bgHeader', label: 'Top Header' },
  { key: 'bgCard', label: 'Cards & Modals' },
  { key: 'bgInput', label: 'Inputs & Fields' },
  { key: 'borderColor', label: 'Borders & Dividers' },
  { key: 'accentPrimary', label: 'Primary Accent' },
  { key: 'accentSecondary', label: 'Secondary Accent' },
  { key: 'textPrimary', label: 'Main Text' },
  { key: 'textSecondary', label: 'Muted Text' },
  { key: 'headingColor', label: 'Headings' },
  { key: 'buttonPrimaryBg', label: 'Primary Button BG' },
  { key: 'buttonPrimaryText', label: 'Primary Button Text' },
  { key: 'successColor', label: 'Success State' },
  { key: 'warningColor', label: 'Warning State' },
  { key: 'errorColor', label: 'Error State' },
];

const HEX_FULL_RE = /^#[0-9A-Fa-f]{6}$/;

const THEME_ORDER: BuiltInUserThemeId[] = [
  'dark',
  'black',
  'light',
  'pink',
  'blue',
  'green',
  'purple',
];

const SHORT_LABELS: Record<BuiltInUserThemeId, string> = {
  dark: 'Dark',
  black: 'Black',
  light: 'Light',
  pink: 'Pink',
  blue: 'Blue',
  green: 'Green',
  purple: 'Purple',
};

interface AppThemeSettingsSectionProps {
  compact?: boolean;
  onStatus?: (msg: string) => void;
  className?: string;
}

export default function AppThemeSettingsSection({
  compact = false,
  onStatus,
  className = '',
}: AppThemeSettingsSectionProps) {
  const [activeAppThemeId, setActiveAppThemeId] = useState<string>(() => loadActiveUserThemeId());
  const [customThemes, setCustomThemes] = useState<UserAppThemePreset[]>(() => loadSavedCustomThemes());
  const [draftTokens, setDraftTokens] = useState<AppThemeTokens>(() =>
    resolveUserThemeById(loadActiveUserThemeId(), loadSavedCustomThemes()).tokens
  );
  const [hexDrafts, setHexDrafts] = useState<Partial<Record<keyof AppThemeTokens, string>>>({});
  const [customName, setCustomName] = useState('My Custom Theme');
  const [localStatus, setLocalStatus] = useState('');
  const [saving, setSaving] = useState(false);
  const [showBuilder, setShowBuilder] = useState(true);

  const reportStatus = (msg: string) => {
    setLocalStatus(msg);
    onStatus?.(msg);
    window.setTimeout(() => {
      setLocalStatus((cur) => (cur === msg ? '' : cur));
    }, 3000);
  };

  // Hydrate user's saved theme from backend preferences
  useEffect(() => {
    let alive = true;
    apiFetch<{
      ok: boolean;
      preferences: {
        appThemeId: string;
        customThemes: UserAppThemePreset[];
      };
    }>('/api/user/preferences/visual')
      .then((res) => {
        if (!alive || !res?.preferences) return;
        const serverCustom = Array.isArray(res.preferences.customThemes)
          ? res.preferences.customThemes
          : [];
        setCustomThemes(serverCustom);
        saveCustomThemesLocal(serverCustom);
        if (res.preferences.appThemeId) {
          const resolved = resolveUserThemeById(res.preferences.appThemeId, serverCustom);
          setActiveAppThemeId(resolved.id);
          setDraftTokens({ ...resolved.tokens });
          setHexDrafts({});
        }
      })
      .catch(() => {
        // Offline or guest preview keeps localStorage state gracefully
      });
    return () => {
      alive = false;
    };
  }, []);

  // Stay in sync if theme is changed from another view (e.g. Chart modal vs Chart Settings page)
  useEffect(() => {
    const onApplied = (ev: Event) => {
      const detail = (ev as CustomEvent<UserAppThemePreset>).detail;
      if (!detail || detail.id === 'preview') return;
      setActiveAppThemeId(detail.id);
      setDraftTokens({ ...detail.tokens });
      setHexDrafts({});
    };
    window.addEventListener('ah-user-theme-applied', onApplied);
    return () => window.removeEventListener('ah-user-theme-applied', onApplied);
  }, []);

  const syncToServer = async (payload: Record<string, unknown>, msg: string) => {
    setSaving(true);
    try {
      await apiFetch('/api/user/preferences/visual', {
        method: 'PATCH',
        body: JSON.stringify(payload),
      });
      reportStatus(msg);
    } catch {
      reportStatus(`${msg} (saved locally)`);
    } finally {
      setSaving(false);
    }
  };

  const buildSafeTokens = (raw: AppThemeTokens): AppThemeTokens => {
    const autoText =
      getContrastRatio(raw.bgPrimary, raw.textPrimary) >= 4.0
        ? raw.textPrimary
        : getAutoContrastText(raw.bgPrimary);
    const autoBtnText =
      getContrastRatio(raw.buttonPrimaryBg, raw.buttonPrimaryText) >= 4.0
        ? raw.buttonPrimaryText
        : getAutoContrastText(raw.buttonPrimaryBg);
    return {
      ...raw,
      textPrimary: autoText,
      buttonPrimaryText: autoBtnText,
    };
  };

  const handleSelectTheme = (tid: string) => {
    const preset = resolveUserThemeById(tid, customThemes);
    setActiveAppThemeId(preset.id);
    setDraftTokens({ ...preset.tokens });
    setHexDrafts({});
    applyUserAppTheme(preset, true);
    void syncToServer({ appThemeId: preset.id }, `Applied "${preset.name}" theme.`);
  };

  const handleLivePreview = () => {
    const finalTokens = buildSafeTokens(draftTokens);
    applyUserAppTheme(
      {
        id: 'preview',
        name: customName.trim() || 'Preview',
        isDark: isDarkBackground(finalTokens.bgPrimary),
        tokens: finalTokens,
      },
      false
    );
    reportStatus('Live preview active — click Save to persist.');
  };

  const handleApplyDraft = () => {
    const finalTokens = buildSafeTokens(draftTokens);
    const currentPreset = resolveUserThemeById(activeAppThemeId, customThemes);
    if (currentPreset.isCustom) {
      const updatedPreset: UserAppThemePreset = {
        ...currentPreset,
        isDark: isDarkBackground(finalTokens.bgPrimary),
        tokens: finalTokens,
      };
      const nextList = customThemes.map((t) => (t.id === updatedPreset.id ? updatedPreset : t));
      setCustomThemes(nextList);
      setDraftTokens(finalTokens);
      saveCustomThemesLocal(nextList);
      applyUserAppTheme(updatedPreset, true);
      void syncToServer(
        { appThemeId: updatedPreset.id, customThemes: nextList },
        `Applied changes to "${updatedPreset.name}".`
      );
      return;
    }
    applyUserAppTheme(currentPreset, true);
    void syncToServer({ appThemeId: currentPreset.id }, `Applied "${currentPreset.name}" theme.`);
  };

  const handleSaveCustomTheme = () => {
    const safeName = customName.trim() || 'Custom Theme';
    const finalTokens = buildSafeTokens(draftTokens);
    const newTheme: UserAppThemePreset = {
      id: `custom_${Date.now().toString(36)}`,
      name: safeName,
      isDark: isDarkBackground(finalTokens.bgPrimary),
      isCustom: true,
      tokens: finalTokens,
    };
    const nextList = [...customThemes, newTheme].slice(-12);
    setCustomThemes(nextList);
    setActiveAppThemeId(newTheme.id);
    setDraftTokens(finalTokens);
    setHexDrafts({});
    saveCustomThemesLocal(nextList);
    applyUserAppTheme(newTheme, true);
    void syncToServer(
      { appThemeId: newTheme.id, customThemes: nextList },
      `Saved "${safeName}" theme.`
    );
  };

  const handleDeleteCustomTheme = (id: string) => {
    const nextList = customThemes.filter((t) => t.id !== id);
    setCustomThemes(nextList);
    saveCustomThemesLocal(nextList);
    const fallback = activeAppThemeId === id ? 'dark' : activeAppThemeId;
    setActiveAppThemeId(fallback);
    if (activeAppThemeId === id) {
      applyUserAppTheme(BUILT_IN_USER_THEMES.dark, true);
      setDraftTokens({ ...BUILT_IN_USER_THEMES.dark.tokens });
      setHexDrafts({});
    }
    void syncToServer({ appThemeId: fallback, customThemes: nextList }, 'Deleted custom theme.');
  };

  const handleDuplicateTheme = (preset: UserAppThemePreset) => {
    const copy: UserAppThemePreset = {
      ...preset,
      id: `custom_${Date.now().toString(36)}`,
      name: `${preset.name.slice(0, 32)} Copy`,
      isCustom: true,
      tokens: { ...preset.tokens },
    };
    const nextList = [...customThemes, copy].slice(-12);
    setCustomThemes(nextList);
    saveCustomThemesLocal(nextList);
    void syncToServer({ customThemes: nextList }, `Duplicated "${preset.name}".`);
  };

  const handleResetDefault = () => {
    setActiveAppThemeId('dark');
    setDraftTokens({ ...BUILT_IN_USER_THEMES.dark.tokens });
    setHexDrafts({});
    applyUserAppTheme(BUILT_IN_USER_THEMES.dark, true);
    void syncToServer({ appThemeId: 'dark' }, 'Reset to default Dark theme.');
  };

  const updateTokenColor = (key: keyof AppThemeTokens, value: string) => {
    const upper = value.toUpperCase();
    setHexDrafts((prev) => ({ ...prev, [key]: upper }));
    if (HEX_FULL_RE.test(upper)) {
      setDraftTokens((prev) => ({ ...prev, [key]: upper }));
    }
  };

  const contrastRatio = getContrastRatio(draftTokens.bgPrimary, draftTokens.textPrimary);
  const activePreset = resolveUserThemeById(activeAppThemeId, customThemes);

  return (
    <section
      id="ah-app-theme-section"
      aria-label="App Theme"
      className={`${
        compact
          ? 'space-y-4'
          : 'bg-[#0D0D0D] border border-[#302719] rounded-lg p-5 space-y-4'
      } ${className}`}
    >
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#302719] pb-3">
        <div className="flex items-center gap-2.5">
          <Sparkles className="w-4 h-4 text-[#D4AF37] shrink-0" />
          <div>
            <h2 className="font-display text-sm sm:text-base font-bold text-[#F5D76E]">
              APP THEME
            </h2>
            <p className="text-[11px] text-[#A6A6A6]">
              Applies immediately across your User Terminal (never changes Admin Panel) and saves to your account.
            </p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          {localStatus && (
            <span className="text-[11px] font-mono text-[#00D68F] inline-flex items-center gap-1">
              <Check className="w-3.5 h-3.5" />
              <span>{localStatus}</span>
            </span>
          )}
          <span className="px-2 py-0.5 rounded border border-[#302719] bg-[#050505] text-[10px] font-mono text-[#F5D76E]">
            Active: {activePreset.name}
          </span>
        </div>
      </div>

      {/* 7 Built-in App Themes */}
      <div>
        <div className="text-[11px] font-mono text-[#A6A6A6] mb-2">
          Choose a Built-in Theme (7 Themes)
        </div>
        <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-2">
          {THEME_ORDER.map((tid) => {
            const preset = BUILT_IN_USER_THEMES[tid];
            const active = activeAppThemeId === tid;
            const readableText =
              getContrastRatio(preset.tokens.bgCard, preset.tokens.textPrimary) >= 4.0
                ? preset.tokens.textPrimary
                : getAutoContrastText(preset.tokens.bgCard);
            return (
              <button
                key={tid}
                type="button"
                data-theme-option={tid}
                aria-pressed={active}
                onClick={() => handleSelectTheme(tid)}
                className={`p-2.5 rounded-lg border text-left transition cursor-pointer relative ${
                  active
                    ? 'border-[#D4AF37] ring-2 ring-[#D4AF37]/70'
                    : 'border-[#302719] hover:border-[#D4AF37]/70'
                }`}
                style={{
                  backgroundColor: preset.tokens.bgCard,
                  color: readableText,
                }}
              >
                <div className="flex items-center justify-between gap-1">
                  <span className="text-xs font-bold truncate" style={{ color: readableText }}>
                    {SHORT_LABELS[tid]}
                  </span>
                  {active && (
                    <Check
                      className="w-3.5 h-3.5 shrink-0"
                      style={{ color: preset.tokens.accentPrimary }}
                    />
                  )}
                </div>
                <div className="flex items-center gap-1 mt-2">
                  <span
                    className="h-2.5 w-4 rounded-sm border border-black/15"
                    style={{ backgroundColor: preset.tokens.bgPrimary }}
                  />
                  <span
                    className="h-2.5 w-4 rounded-sm border border-black/15"
                    style={{ backgroundColor: preset.tokens.accentPrimary }}
                  />
                  <span
                    className="h-2.5 w-4 rounded-sm border border-black/15"
                    style={{ backgroundColor: preset.tokens.buttonPrimaryBg }}
                  />
                </div>
              </button>
            );
          })}
        </div>
      </div>

      {/* Saved Custom Themes */}
      {customThemes.length > 0 && (
        <div>
          <div className="text-[11px] font-mono text-[#A6A6A6] mb-2">
            Saved Custom Themes ({customThemes.length})
          </div>
          <div className="flex flex-wrap gap-2">
            {customThemes.map((ct) => (
              <div
                key={ct.id}
                className={`px-2.5 py-1.5 rounded-lg border flex items-center gap-2 text-xs ${
                  activeAppThemeId === ct.id
                    ? 'border-[#D4AF37] bg-[#1A1710]'
                    : 'border-[#302719] bg-[#080808]'
                }`}
              >
                <span
                  className="w-3 h-3 rounded-full border border-white/20 shrink-0"
                  style={{ backgroundColor: ct.tokens.accentPrimary }}
                />
                <button
                  type="button"
                  onClick={() => handleSelectTheme(ct.id)}
                  className="text-[#F5F5F5] font-medium cursor-pointer"
                >
                  {ct.name}
                </button>
                <button
                  type="button"
                  title="Duplicate theme"
                  onClick={() => handleDuplicateTheme(ct)}
                  className="text-[#A6A6A6] hover:text-[#F5D76E] cursor-pointer"
                >
                  <Copy className="w-3 h-3" />
                </button>
                <button
                  type="button"
                  title="Delete theme"
                  onClick={() => handleDeleteCustomTheme(ct.id)}
                  className="text-[#A6A6A6] hover:text-[#FF4D5A] cursor-pointer"
                >
                  <Trash2 className="w-3 h-3" />
                </button>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Custom HEX Color Picker & Live Preview */}
      <div className="p-3.5 rounded-lg border border-[#302719] bg-[#080808] space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <button
            type="button"
            onClick={() => setShowBuilder((v) => !v)}
            className="text-xs font-mono font-bold text-[#F5D76E] hover:underline cursor-pointer"
          >
            CUSTOM HEX COLOR PICKER &amp; LIVE PREVIEW {showBuilder ? '▾' : '▸'}
          </button>
          <span
            className={`px-2 py-0.5 rounded font-mono text-[10px] ${
              contrastRatio >= 4.5
                ? 'bg-[#00D68F]/15 text-[#00D68F]'
                : 'bg-[#F59E0B]/15 text-[#F59E0B]'
            }`}
          >
            Contrast {contrastRatio.toFixed(1)}:1{' '}
            {contrastRatio >= 4.5 ? '(AA PASS)' : '(AUTO-FIX ON SAVE)'}
          </span>
        </div>

        {/* Live Theme Preview */}
        <div
          className="p-3 rounded-lg border flex flex-wrap items-center justify-between gap-2"
          style={{
            backgroundColor: draftTokens.bgPrimary,
            borderColor: draftTokens.borderColor,
            color:
              getContrastRatio(draftTokens.bgPrimary, draftTokens.textPrimary) >= 4.0
                ? draftTokens.textPrimary
                : getAutoContrastText(draftTokens.bgPrimary),
          }}
        >
          <div>
            <div className="text-xs font-bold" style={{ color: draftTokens.headingColor }}>
              Live Theme Preview
            </div>
            <div className="text-[11px]" style={{ color: draftTokens.textSecondary }}>
              Cards, menus, buttons, and panels update together. BUY/SELL remain distinct.
            </div>
          </div>
          <div className="flex items-center gap-2">
            <span
              className="px-2.5 py-1 rounded text-[11px] font-bold"
              style={{
                backgroundColor: draftTokens.buttonPrimaryBg,
                color: getAutoContrastText(draftTokens.buttonPrimaryBg),
              }}
            >
              Primary Button
            </span>
            <span className="px-2 py-1 rounded text-[10px] font-mono font-bold bg-[#00D68F]/20 text-[#00D68F]">
              BUY
            </span>
            <span className="px-2 py-1 rounded text-[10px] font-mono font-bold bg-[#FF4D5A]/20 text-[#FF4D5A]">
              SELL
            </span>
          </div>
        </div>

        {showBuilder && (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
            {APP_TOKEN_FIELDS.map(({ key, label }) => {
              const displayHex = hexDrafts[key] ?? draftTokens[key];
              const pickerValue = HEX_FULL_RE.test(draftTokens[key])
                ? draftTokens[key]
                : '#050505';
              return (
                <div
                  key={key}
                  className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded border border-[#302719] bg-[#050505] text-[11px] text-[#F5F5F5]"
                >
                  <span className="truncate">{label}</span>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <input
                      type="text"
                      aria-label={`${label} HEX`}
                      maxLength={7}
                      value={displayHex}
                      onChange={(e) => updateTokenColor(key, e.target.value)}
                      className="w-[68px] h-6 px-1.5 rounded border border-[#302719] bg-[#0D0D0D] text-[10px] font-mono text-[#F5F5F5] uppercase focus:outline-none focus:border-[#D4AF37]"
                    />
                    <input
                      type="color"
                      aria-label={`${label} picker`}
                      value={pickerValue}
                      onChange={(e) => updateTokenColor(key, e.target.value)}
                      className="w-6 h-6 bg-transparent border-0 p-0 cursor-pointer shrink-0"
                    />
                  </div>
                </div>
              );
            })}
          </div>
        )}

        {/* Controls: Name + Live Preview + Apply + Save + Reset */}
        <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-[#302719]">
          <input
            type="text"
            value={customName}
            onChange={(e) => setCustomName(e.target.value)}
            placeholder="Custom theme name..."
            className="flex-1 min-w-[160px] h-9 px-3 rounded bg-[#050505] border border-[#302719] text-xs text-[#F5F5F5] focus:outline-none focus:border-[#D4AF37]"
          />
          <button
            type="button"
            disabled={saving}
            onClick={handleLivePreview}
            className="h-9 px-3 rounded border border-[#302719] bg-[#141414] hover:border-[#D4AF37] text-xs text-[#F5D76E] cursor-pointer"
          >
            Live Preview
          </button>
          <button
            type="button"
            disabled={saving}
            onClick={handleApplyDraft}
            className="h-9 px-3.5 rounded border border-[#D4AF37] bg-[#1A1710] hover:bg-[#D4AF37] hover:text-[#050505] text-xs font-semibold text-[#F5D76E] cursor-pointer"
          >
            Apply
          </button>
          <button
            type="button"
            disabled={saving}
            onClick={handleSaveCustomTheme}
            className="h-9 px-4 rounded bg-[#D4AF37] hover:bg-[#F5D76E] text-[#050505] text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
          >
            <Save className="w-3.5 h-3.5" />
            <span>Save</span>
          </button>
          <button
            type="button"
            disabled={saving}
            onClick={handleResetDefault}
            className="h-9 px-3 rounded border border-[#302719] bg-[#050505] text-xs text-[#A6A6A6] hover:text-[#F5F5F5] inline-flex items-center gap-1.5 cursor-pointer"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>Reset</span>
          </button>
        </div>
      </div>
    </section>
  );
}

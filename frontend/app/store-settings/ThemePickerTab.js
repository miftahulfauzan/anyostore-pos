'use client';

import { THEME_OPTIONS, normalizeFontScale, normalizeSidebarStyle } from '../lib/themes.cjs';

export default function ThemePickerTab({
  form,
  store,
  saving,
  currentCustomTheme,
  selectSidebarStylePreview,
  selectFontScalePreview,
  selectThemePreview,
  copyPresetToCustom,
  updateCustomColor,
  saveTheme,
}) {
  const activeTheme = form.theme || 'blue';
  const sidebarStyle = normalizeSidebarStyle(form.theme_sidebar_style);
  const fontScale = normalizeFontScale(form.theme_font_scale);
  const custom = currentCustomTheme();
  return (
    <form className="panel" onSubmit={(event) => { event.preventDefault(); saveTheme(); }}>
      <h2>Tema &amp; tampilan</h2>
      <p className="muted" style={{ marginTop: 0 }}>
        Atur gaya sidebar (gradasi atau solid), pilih dari 14 tema siap pakai, atau buat warna kustom sendiri. Klik opsi apa saja untuk melihat pratinjau langsung, lalu simpan.
      </p>
      <div className="theme-sidebar-style-row">
        <div className="theme-sidebar-style-copy">
          <strong>Gaya latar sidebar</strong>
          <small>Berlaku untuk semua pilihan tema preset maupun kustom.</small>
        </div>
        <div className="theme-sidebar-style-switch" role="group" aria-label="Gaya latar sidebar">
          {[['gradient', 'Gradasi'], ['solid', 'Solid']].map(([value, label]) => (
            <button
              key={value}
              type="button"
              aria-pressed={sidebarStyle === value}
              className={`theme-sidebar-style-btn${sidebarStyle === value ? ' is-active' : ''}`}
              onClick={() => selectSidebarStylePreview(value)}
            >
              {label}
            </button>
          ))}
        </div>
      </div>
      <div className="theme-sidebar-style-row">
        <div className="theme-sidebar-style-copy">
          <strong>Ukuran font</strong>
          <small>Perbesar atau perkecil teks antarmuka web (85% sampai 125%).</small>
        </div>
        <div className="theme-font-scale-controls" role="group" aria-label="Pengaturan ukuran font">
          <button
            type="button"
            className="theme-sidebar-style-btn"
            aria-label="Perkecil ukuran font"
            disabled={fontScale <= 85}
            onClick={() => selectFontScalePreview(fontScale - 5)}
          >
            A-
          </button>
          <button
            type="button"
            className={`theme-sidebar-style-btn${fontScale === 100 ? ' is-active' : ''}`}
            aria-label={`Ukuran font ${fontScale}%, klik untuk reset ke 100%`}
            onClick={() => selectFontScalePreview(100)}
          >
            {fontScale}%
          </button>
          <button
            type="button"
            className="theme-sidebar-style-btn"
            aria-label="Perbesar ukuran font"
            disabled={fontScale >= 125}
            onClick={() => selectFontScalePreview(fontScale + 5)}
          >
            A+
          </button>
        </div>
      </div>
      <div className="theme-picker-grid" role="radiogroup" aria-label="Pilihan tema tampilan">
        {THEME_OPTIONS.map((option) => {
          const selected = activeTheme === option.id;
          const sidebarBackground = sidebarStyle === 'solid'
            ? option.sidebarTop
            : `linear-gradient(180deg, ${option.sidebarTop} 0%, ${option.sidebarBottom} 100%)`;
          return (
            <button
              key={option.id}
              type="button"
              role="radio"
              aria-checked={selected}
              className={`theme-picker-card${selected ? ' is-selected' : ''}`}
              onClick={() => selectThemePreview(option.id)}
            >
              <span className="theme-picker-preview" aria-hidden="true">
                <span className="theme-picker-sidebar-swatch" style={{ background: sidebarBackground }} />
                <span className="theme-picker-surface-swatch">
                  <span className="theme-picker-button-swatch" style={{ background: option.button }}>Tombol</span>
                </span>
              </span>
              <span className="theme-picker-meta">
                <strong>{option.label}</strong>
                <small>{option.description}</small>
              </span>
            </button>
          );
        })}
        <button
          type="button"
          role="radio"
          aria-checked={activeTheme === 'custom'}
          className={`theme-picker-card${activeTheme === 'custom' ? ' is-selected' : ''}`}
          onClick={() => selectThemePreview('custom')}
        >
          <span className="theme-picker-preview" aria-hidden="true">
            <span
              className="theme-picker-sidebar-swatch"
              style={{
                background: sidebarStyle === 'solid'
                  ? custom.sidebarTop
                  : `linear-gradient(180deg, ${custom.sidebarTop} 0%, ${custom.sidebarBottom} 100%)`,
              }}
            />
            <span className="theme-picker-surface-swatch">
              <span className="theme-picker-button-swatch" style={{ background: custom.button }}>Kustom</span>
            </span>
          </span>
          <span className="theme-picker-meta">
            <strong>Kustom (Pilih Sendiri)</strong>
            <small>Atur warna tombol dan sidebar sesuka Anda.</small>
          </span>
        </button>
      </div>

      {activeTheme === 'custom' && (
        <div className="theme-custom-panel">
          <div className="theme-custom-head">
            <h3>Kustomisasi warna</h3>
            <button type="button" className="secondary" onClick={() => copyPresetToCustom('blue')}>
              Reset ke Denim
            </button>
          </div>
          <div className="theme-custom-grid">
            <label className="theme-color-field">
              <span>Warna tombol utama</span>
              <span className="theme-color-inputs">
                <input
                  type="color"
                  value={custom.button}
                  aria-label="Pilih warna tombol utama"
                  onChange={(event) => updateCustomColor('theme_custom_button', event.target.value)}
                />
                <input
                  type="text"
                  value={form.theme_custom_button ?? custom.button}
                  maxLength={7}
                  placeholder="#1e3a5f"
                  onChange={(event) => updateCustomColor('theme_custom_button', event.target.value)}
                />
              </span>
            </label>
            <label className="theme-color-field">
              <span>{sidebarStyle === 'solid' ? 'Warna sidebar (solid)' : 'Warna sidebar atas'}</span>
              <span className="theme-color-inputs">
                <input
                  type="color"
                  value={custom.sidebarTop}
                  aria-label="Pilih warna sidebar atas"
                  onChange={(event) => updateCustomColor('theme_custom_sidebar_top', event.target.value)}
                />
                <input
                  type="text"
                  value={form.theme_custom_sidebar_top ?? custom.sidebarTop}
                  maxLength={7}
                  placeholder="#22456e"
                  onChange={(event) => updateCustomColor('theme_custom_sidebar_top', event.target.value)}
                />
              </span>
            </label>
            {sidebarStyle === 'gradient' && (
              <label className="theme-color-field">
                <span>Warna sidebar bawah (gradasi)</span>
                <span className="theme-color-inputs">
                  <input
                    type="color"
                    value={custom.sidebarBottom}
                    aria-label="Pilih warna sidebar bawah"
                    onChange={(event) => updateCustomColor('theme_custom_sidebar_bottom', event.target.value)}
                  />
                  <input
                    type="text"
                    value={form.theme_custom_sidebar_bottom ?? custom.sidebarBottom}
                    maxLength={7}
                    placeholder="#182c49"
                    onChange={(event) => updateCustomColor('theme_custom_sidebar_bottom', event.target.value)}
                  />
                </span>
              </label>
            )}
          </div>
        </div>
      )}

      <div className="form-actions">
        <button type="submit" disabled={saving}>{saving ? 'Menyimpan…' : `Simpan tema untuk ${store.name || 'toko ini'}`}</button>
      </div>
    </form>
  );
}

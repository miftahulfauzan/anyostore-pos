import 'package:flutter/material.dart';
import 'package:shared_preferences/shared_preferences.dart';

class BrandThemePreset {
  const BrandThemePreset({
    required this.id,
    required this.label,
    required this.primary,
    required this.darkPrimary,
    required this.sidebarTop,
    required this.sidebarBottom,
    required this.darkSidebarTop,
    required this.darkSidebarBottom,
  });

  final String id;
  final String label;
  final Color primary;
  final Color darkPrimary;
  final Color sidebarTop;
  final Color sidebarBottom;
  final Color darkSidebarTop;
  final Color darkSidebarBottom;

  Color get sidebarMid => Color.lerp(sidebarTop, sidebarBottom, 0.48)!;
  Color get darkSidebarMid =>
      Color.lerp(darkSidebarTop, darkSidebarBottom, 0.48)!;
}

const List<BrandThemePreset> kBrandThemePresets = [
  BrandThemePreset(
    id: 'blue',
    label: 'Biru Denim',
    primary: Color(0xFF1E3A5F),
    darkPrimary: Color(0xFF2E5D8F),
    sidebarTop: Color(0xFF22456E),
    sidebarBottom: Color(0xFF182C49),
    darkSidebarTop: Color(0xFF1B3556),
    darkSidebarBottom: Color(0xFF101F33),
  ),
  BrandThemePreset(
    id: 'ocean',
    label: 'Biru Laut',
    primary: Color(0xFF0369A1),
    darkPrimary: Color(0xFF0284C7),
    sidebarTop: Color(0xFF075985),
    sidebarBottom: Color(0xFF0C4A6E),
    darkSidebarTop: Color(0xFF0C4A6E),
    darkSidebarBottom: Color(0xFF082F49),
  ),
  BrandThemePreset(
    id: 'cyan',
    label: 'Cyan Segar',
    primary: Color(0xFF0E7490),
    darkPrimary: Color(0xFF0891B2),
    sidebarTop: Color(0xFF155E75),
    sidebarBottom: Color(0xFF164E63),
    darkSidebarTop: Color(0xFF164E63),
    darkSidebarBottom: Color(0xFF083344),
  ),
  BrandThemePreset(
    id: 'teal',
    label: 'Toska Laut',
    primary: Color(0xFF0F766E),
    darkPrimary: Color(0xFF0D9488),
    sidebarTop: Color(0xFF115E59),
    sidebarBottom: Color(0xFF0A3B38),
    darkSidebarTop: Color(0xFF134E4A),
    darkSidebarBottom: Color(0xFF092E2C),
  ),
  BrandThemePreset(
    id: 'green',
    label: 'Hijau Zamrud',
    primary: Color(0xFF15803D),
    darkPrimary: Color(0xFF16A34A),
    sidebarTop: Color(0xFF166534),
    sidebarBottom: Color(0xFF0F3D21),
    darkSidebarTop: Color(0xFF14532D),
    darkSidebarBottom: Color(0xFF0A2E18),
  ),
  BrandThemePreset(
    id: 'olive',
    label: 'Hijau Zaitun',
    primary: Color(0xFF4D7C0F),
    darkPrimary: Color(0xFF65A30D),
    sidebarTop: Color(0xFF3F6212),
    sidebarBottom: Color(0xFF263A0B),
    darkSidebarTop: Color(0xFF365314),
    darkSidebarBottom: Color(0xFF1A2E05),
  ),
  BrandThemePreset(
    id: 'indigo',
    label: 'Indigo Malam',
    primary: Color(0xFF4338CA),
    darkPrimary: Color(0xFF4F46E5),
    sidebarTop: Color(0xFF312E81),
    sidebarBottom: Color(0xFF1E1B4B),
    darkSidebarTop: Color(0xFF28256B),
    darkSidebarBottom: Color(0xFF16143B),
  ),
  BrandThemePreset(
    id: 'purple',
    label: 'Ungu Plum',
    primary: Color(0xFF6D28D9),
    darkPrimary: Color(0xFF7C3AED),
    sidebarTop: Color(0xFF581C87),
    sidebarBottom: Color(0xFF3B0764),
    darkSidebarTop: Color(0xFF4C1D95),
    darkSidebarBottom: Color(0xFF2E1065),
  ),
  BrandThemePreset(
    id: 'rose',
    label: 'Merah Muda Rose',
    primary: Color(0xFFBE123C),
    darkPrimary: Color(0xFFE11D48),
    sidebarTop: Color(0xFF881337),
    sidebarBottom: Color(0xFF5B0B24),
    darkSidebarTop: Color(0xFF70102D),
    darkSidebarBottom: Color(0xFF47081C),
  ),
  BrandThemePreset(
    id: 'crimson',
    label: 'Merah Rubi',
    primary: Color(0xFFB91C1C),
    darkPrimary: Color(0xFFDC2626),
    sidebarTop: Color(0xFF7F1D1D),
    sidebarBottom: Color(0xFF450A0A),
    darkSidebarTop: Color(0xFF691414),
    darkSidebarBottom: Color(0xFF3B0707),
  ),
  BrandThemePreset(
    id: 'sunset',
    label: 'Oranye Senja',
    primary: Color(0xFFC2410C),
    darkPrimary: Color(0xFFEA580C),
    sidebarTop: Color(0xFF9A3412),
    sidebarBottom: Color(0xFF5C1D09),
    darkSidebarTop: Color(0xFF7C2D12),
    darkSidebarBottom: Color(0xFF431407),
  ),
  BrandThemePreset(
    id: 'amber',
    label: 'Cokelat Hangat',
    primary: Color(0xFF92400E),
    darkPrimary: Color(0xFFB45309),
    sidebarTop: Color(0xFF78350F),
    sidebarBottom: Color(0xFF451A03),
    darkSidebarTop: Color(0xFF5C280B),
    darkSidebarBottom: Color(0xFF381604),
  ),
  BrandThemePreset(
    id: 'mocha',
    label: 'Kopi Gelap',
    primary: Color(0xFF57534E),
    darkPrimary: Color(0xFF78716C),
    sidebarTop: Color(0xFF44403C),
    sidebarBottom: Color(0xFF1C1917),
    darkSidebarTop: Color(0xFF292524),
    darkSidebarBottom: Color(0xFF12100E),
  ),
  BrandThemePreset(
    id: 'slate',
    label: 'Arang Klasik',
    primary: Color(0xFF334155),
    darkPrimary: Color(0xFF475569),
    sidebarTop: Color(0xFF1E293B),
    sidebarBottom: Color(0xFF0F172A),
    darkSidebarTop: Color(0xFF172030),
    darkSidebarBottom: Color(0xFF090E1A),
  ),
];

/// Pengatur tema aplikasi (mode, warna tema, dan gaya sidebar) yang disimpan
/// khusus di perangkat ini (lokal), tidak disinkronkan ke server/perangkat lain.
class ThemeController {
  static const _key = 'pos_theme_mode';
  static const _brandKey = 'pos_brand_theme_local';
  static const _sidebarStyleKey = 'pos_sidebar_style_local';

  static final ValueNotifier<ThemeMode> mode = ValueNotifier(ThemeMode.light);
  static final ValueNotifier<String> brandId = ValueNotifier('blue');
  static final ValueNotifier<String> sidebarStyle = ValueNotifier('gradient');

  static BrandThemePreset get currentBrand => kBrandThemePresets.firstWhere(
        (preset) => preset.id == brandId.value,
        orElse: () => kBrandThemePresets.first,
      );

  /// Gradien hero (Total Tagihan, Total Stok, Dashboard) mengikuti tema aktif.
  static List<Color> heroGradient({required bool dark}) {
    final brand = currentBrand;
    if (brand.id == 'blue') {
      return dark
          ? const [Color(0xFF1B3556), Color(0xFF2E5D8F)]
          : const [Color(0xFF1E3A5F), Color(0xFF2E5D8F)];
    }
    return dark
        ? [brand.darkSidebarTop, brand.darkPrimary]
        : [brand.primary, brand.sidebarTop];
  }

  /// Warna solid utama mengikuti tema aktif (default tetap denim).
  static Color heroSolid({required bool dark}) {
    final brand = currentBrand;
    if (brand.id == 'blue') {
      return dark ? const Color(0xFF2E5D8F) : const Color(0xFF1E3A5F);
    }
    return dark ? brand.darkPrimary : brand.primary;
  }

  static Future<void> load() async {
    final prefs = await SharedPreferences.getInstance();
    // The app can be resumed after Android restores the activity while the
    // SharedPreferences singleton still holds an older in-memory value.
    // Always refresh from disk so the selected theme survives a relaunch.
    await prefs.reload();
    final v = prefs.getString(_key);
    mode.value = switch (v) {
      'dark' => ThemeMode.dark,
      'system' => ThemeMode.system,
      _ => ThemeMode.light,
    };
    final savedBrand = prefs.getString(_brandKey);
    brandId.value = kBrandThemePresets.any((preset) => preset.id == savedBrand)
        ? savedBrand!
        : 'blue';
    final savedStyle = prefs.getString(_sidebarStyleKey);
    sidebarStyle.value = savedStyle == 'solid' ? 'solid' : 'gradient';
  }

  static Future<void> set(ThemeMode m) async {
    mode.value = m;
    final prefs = await SharedPreferences.getInstance();
    await prefs.setString(
        _key,
        switch (m) {
          ThemeMode.dark => 'dark',
          ThemeMode.system => 'system',
          _ => 'light',
        });
    await prefs.reload();
  }

  static Future<void> setBrand(String id) async {
    final normalized =
        kBrandThemePresets.any((preset) => preset.id == id) ? id : 'blue';
    brandId.value = normalized;
    final prefs = await SharedPreferences.getInstance();
    await prefs.setString(_brandKey, normalized);
    await prefs.reload();
  }

  static Future<void> setSidebarStyle(String style) async {
    final normalized = style == 'solid' ? 'solid' : 'gradient';
    sidebarStyle.value = normalized;
    final prefs = await SharedPreferences.getInstance();
    await prefs.setString(_sidebarStyleKey, normalized);
    await prefs.reload();
  }
}

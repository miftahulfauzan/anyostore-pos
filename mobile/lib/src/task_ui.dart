import 'dart:async' show Timer;
import 'dart:ui' show ImageFilter;

import 'package:flutter/material.dart';
import 'package:shared_preferences/shared_preferences.dart';

import 'api_client.dart';

// Anyostore Denim Clean palette; status colors stay semantic.
const kTaskBg = Color(0xffF7F9FC);
const kTaskDarkBg = Color(0xff10151D);
const kTaskDarkSurface = Color(0xff18212C);
const kTaskDarkInk = Color(0xffF1F5F9);
const kTaskDarkSecondary = Color(0xffC1CFDF);
const kTaskSurface = Color(0xffffffff);
const kTaskSurfaceMuted = Color(0xffEEF2F6);
const kTaskInk = Color(0xff151821);
const kTaskDark = Color(0xff1E3A5F);
const kTaskSecondary = Color(0xff5D6878);
const kTaskAccent = Color(0xff2563EB);
const kTaskAccentDark = Color(0xff60A5FA);
const kTaskBlueLight = Color(0xffDBEAFE);
const kTaskTeal = Color(0xff16A34A);
const kTaskTerracotta = Color(0xffEA580C);
const kTaskPurple = Color(0xff7C3AED);
const kTaskPurpleLight = Color(0xffEDE9FE);
const kTaskWarning = Color(0xffF59E0B);
const kTaskSand = kTaskSurfaceMuted;
const kTaskGray = kTaskSecondary;
const kTaskBorder = Color(0xffD9E0E8);
const kTaskDarkBorder = Color(0xff334155);

// Light Indigo drawer palette. These tokens are limited to the sidebar so
// the rest of the app keeps the existing surface hierarchy.
const kTaskSidebarBg = Color(0xffFBFCFF);
const kTaskSidebarIconBg = Color(0xffE8F1FC);
const kTaskSidebarActive = Color(0xffDCEBFC);
const kTaskSidebarLine = Color(0xffD4DFEE);
const kTaskSidebarMuted = Color(0xff60738A);
const kTaskSidebarDarkIconBg = Color(0xff243B53);

// ==== Drawer Android disamakan dengan sidebar web (denim gelap) ====
const kDrawerTop = Color(0xff22456E);
const kDrawerMid = Color(0xff1B3355);
const kDrawerBottom = Color(0xff182C49);
const kDrawerTopDark = Color(0xff1B3556);
const kDrawerMidDark = Color(0xff142945);
const kDrawerBottomDark = Color(0xff101F33);
const kDrawerText = Color(0xDBFFFFFF); // putih 86%
const kDrawerIcon = Color(0x8CFFFFFF); // putih 55%
const kDrawerLabel = Color(0xA6FFFFFF); // putih 65% (AA di atas denim)
const kDrawerBorder = Color(0x1AFFFFFF); // putih 10%
const kDrawerDivider = Color(0x12FFFFFF); // putih 7%
const kDrawerActiveBg = Color(0x24FFFFFF); // putih 14%
const kDrawerActiveBar = Color(0xFF93C5FD);
const kDrawerActiveIcon = Color(0xFFBFDBFE);

// Status stok mengikuti mockup mobile: tersedia (teal), menipis (oranye),
// dan habis (merah). Teks status tetap ditampilkan sehingga warna bukan satu-
// satunya penanda kondisi.
const kTaskStockGood = Color(0xff15803D);
const kTaskStockGoodSurface = Color(0xffDCFCE7);
const kTaskStockLow = Color(0xff92400E);
const kTaskStockLowSurface = Color(0xffFEF3C7);
const kTaskStockEmpty = Color(0xffB42318);
const kTaskStockEmptySurface = Color(0xffFBE4E4);

// Compatibility aliases for feature pages that still use the old semantic
// names. New UI should prefer the explicit tokens above.
const kTaskOrange = kTaskTerracotta;
const kTaskOrangeLight = Color(0xffFFEDD5);

/// Shared mobile type scale.
///
/// Keep normal UI text at readable sizes while allowing intentionally smaller
/// values only for dense metadata, badges, and chart axes. Print/PDF/thermal
/// layouts use their own independent styles and are not governed by these
/// tokens.
class TaskTypography {
  TaskTypography._();

  static const double display = 32;
  static const double displayCompact = 28;
  static const double largeBody = 16;
  static const double pageTitle = 22;
  static const double appBarTitle = 19;
  static const double sectionTitle = 18;
  static const double cardTitle = 15;
  static const double button = 15;
  static const double body = 14;
  static const double quantity = 14;
  static const double label = 13;
  static const double secondary = 12;
  static const double micro = 11;
  static const double chartAxis = 11;
  static const double badge = 11;
}

/// Warna latar halaman yang ikut mode terang/gelap.
Color pageBg(BuildContext context) =>
    Theme.of(context).brightness == Brightness.dark ? kTaskDarkBg : kTaskBg;

/// Warna teks/ikon utama yang ikut mode terang/gelap.
Color ink(BuildContext context) =>
    Theme.of(context).brightness == Brightness.dark ? kTaskDarkInk : kTaskInk;

Color taskSurface(BuildContext context) =>
    Theme.of(context).brightness == Brightness.dark
        ? kTaskDarkSurface
        : kTaskSurface;

Color taskMuted(BuildContext context) =>
    Theme.of(context).brightness == Brightness.dark
        ? kTaskDarkSecondary
        : kTaskSecondary;

Color taskBorder(BuildContext context) =>
    Theme.of(context).brightness == Brightness.dark
        ? kTaskDarkBorder
        : kTaskBorder;

// Motion tokens: ease-out, durasi 200-300 ms, press 0.96 + spring.
const kMotionFast = Duration(milliseconds: 140);
const kMotionBase = Duration(milliseconds: 220);
const kMotionSlow = Duration(milliseconds: 300);
const Curve kMotionEaseOut = Curves.easeOutCubic;
const Curve kMotionSpring = Curves.easeOutBack;

/// Entrance: fade + slide-up halus (ease-out). Delay untuk stagger (mis. 50 ms/item).
class Entrance extends StatefulWidget {
  const Entrance(
      {super.key,
      required this.child,
      this.delay = Duration.zero,
      this.duration = kMotionBase,
      this.offset = 10});
  final Widget child;
  final Duration delay;
  final Duration duration;
  final double offset;

  @override
  State<Entrance> createState() => _EntranceState();
}

class _EntranceState extends State<Entrance>
    with SingleTickerProviderStateMixin {
  late final AnimationController _controller;
  late final Animation<double> _curved;
  Timer? _timer;

  @override
  void initState() {
    super.initState();
    _controller = AnimationController(vsync: this, duration: widget.duration);
    _curved = CurvedAnimation(parent: _controller, curve: kMotionEaseOut);
    if (widget.delay <= Duration.zero) {
      _controller.forward();
    } else {
      _timer = Timer(widget.delay, () {
        if (mounted) _controller.forward();
      });
    }
  }

  @override
  void dispose() {
    _timer?.cancel();
    _controller.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    if (MediaQuery.disableAnimationsOf(context)) return widget.child;
    return AnimatedBuilder(
      animation: _curved,
      builder: (context, child) {
        final t = _curved.value;
        return Opacity(
          opacity: t.clamp(0.0, 1.0),
          child: Transform.translate(
            offset: Offset(0, widget.offset * (1 - t)),
            child: child,
          ),
        );
      },
      child: widget.child,
    );
  }
}

/// PressScale: efek tekan 0.96 + spring saat dilepas tanpa mengganggu gesture InkWell/scroll.
class PressScale extends StatefulWidget {
  const PressScale({
    super.key,
    required this.child,
    this.enabled = true,
    this.pressedScale = 0.96,
  });

  final Widget child;
  final bool enabled;
  final double pressedScale;

  @override
  State<PressScale> createState() => _PressScaleState();
}

class _PressScaleState extends State<PressScale>
    with SingleTickerProviderStateMixin {
  late final AnimationController _controller;
  late final Animation<double> _scale;

  @override
  void initState() {
    super.initState();
    _controller = AnimationController(
      vsync: this,
      duration: const Duration(milliseconds: 90),
      reverseDuration: kMotionBase,
    );
    _scale = Tween<double>(begin: 1.0, end: widget.pressedScale).animate(
      CurvedAnimation(
        parent: _controller,
        curve: kMotionEaseOut,
        reverseCurve: kMotionSpring,
      ),
    );
  }

  @override
  void dispose() {
    _controller.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    if (!widget.enabled || MediaQuery.disableAnimationsOf(context)) {
      return widget.child;
    }
    return Listener(
      behavior: HitTestBehavior.translucent,
      onPointerDown: (_) => _controller.forward(),
      onPointerUp: (_) => _controller.reverse(),
      onPointerCancel: (_) => _controller.reverse(),
      child: AnimatedBuilder(
        animation: _scale,
        builder: (context, child) => Transform.scale(
          scale: _scale.value,
          child: child,
        ),
        child: widget.child,
      ),
    );
  }
}

class DashboardCountUp extends StatelessWidget {
  const DashboardCountUp({
    super.key,
    required this.value,
    required this.format,
    this.style,
    this.maxLines = 1,
    this.overflow = TextOverflow.ellipsis,
  });

  final double value;
  final String Function(double) format;
  final TextStyle? style;
  final int maxLines;
  final TextOverflow overflow;

  @override
  Widget build(BuildContext context) {
    return TweenAnimationBuilder<double>(
      tween: Tween(begin: 0, end: value),
      duration: MediaQuery.of(context).disableAnimations
          ? Duration.zero
          : const Duration(milliseconds: 520),
      curve: Curves.easeOutCubic,
      builder: (context, current, _) => Text(
        format(current),
        style: style,
        maxLines: maxLines,
        overflow: overflow,
      ),
    );
  }
}

/// Tab pil: aktif denim, nonaktif surface netral.
class PillTabs extends StatelessWidget {
  const PillTabs(
      {super.key,
      required this.tabs,
      required this.selected,
      required this.onChanged});
  final List<({String value, IconData icon, String label})> tabs;
  final String selected;
  final ValueChanged<String> onChanged;

  @override
  Widget build(BuildContext context) {
    if (tabs.length <= 3) {
      // 2-3 menu: satu baris, lebar dibagi rata.
      return SizedBox(
        height: 48,
        child: Padding(
          padding: const EdgeInsets.symmetric(horizontal: 12),
          child: Row(
            children: [
              for (var i = 0; i < tabs.length; i++) ...[
                if (i > 0) const SizedBox(width: 8),
                Expanded(child: _pill(context, tabs[i], true)),
              ],
            ],
          ),
        ),
      );
    }
    // 4+ menu: tetap bisa di-slide ke samping.
    return SizedBox(
      height: 48,
      child: ListView.separated(
        scrollDirection: Axis.horizontal,
        padding: const EdgeInsets.symmetric(horizontal: 12),
        itemCount: tabs.length,
        separatorBuilder: (_, __) => const SizedBox(width: 8),
        itemBuilder: (_, i) => _pill(context, tabs[i], false),
      ),
    );
  }

  Widget _pill(BuildContext context,
      ({String value, IconData icon, String label}) t, bool centered) {
    final active = t.value == selected;
    return PressScale(
      child: AnimatedContainer(
        duration: const Duration(milliseconds: 180),
        curve: Curves.easeInOutCubic,
        decoration: BoxDecoration(
          color: active
              ? Theme.of(context).colorScheme.primary
              : taskSurface(context),
          borderRadius: BorderRadius.circular(12),
          border: Border.all(
              color: active
                  ? Theme.of(context).colorScheme.primary
                  : taskBorder(context)),
        ),
        child: Material(
          color: Colors.transparent,
          child: InkWell(
            borderRadius: BorderRadius.circular(12),
            onTap: () => onChanged(t.value),
            child: Padding(
              padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 8),
              child: Center(
                child: Row(
                  mainAxisSize: MainAxisSize.min,
                  children: [
                    Icon(t.icon,
                        size: 16,
                        color: active
                            ? Theme.of(context).colorScheme.onPrimary
                            : taskMuted(context)),
                    const SizedBox(width: 6),
                    Flexible(
                      child: Text(t.label,
                          maxLines: 1,
                          overflow: TextOverflow.ellipsis,
                          textAlign: TextAlign.center,
                          style: TextStyle(
                              fontSize: TaskTypography.label,
                              fontWeight: FontWeight.w600,
                              color: active
                                  ? Theme.of(context).colorScheme.onPrimary
                                  : taskMuted(context))),
                    ),
                  ],
                ),
              ),
            ),
          ),
        ),
      ),
    );
  }
}

/// Blob dekoratif sangat lembut agar halaman tetap fokus pada data.
class SoftBlobs extends StatefulWidget {
  const SoftBlobs({super.key});

  @override
  State<SoftBlobs> createState() => _SoftBlobsState();
}

class _SoftBlobsState extends State<SoftBlobs> {
  @override
  Widget build(BuildContext context) {
    return const SizedBox.shrink();
  }
}

class BrandLogo extends StatefulWidget {
  const BrandLogo({super.key, this.api, this.size = 44, this.radius = 14});
  final ApiClient? api;
  final double size;
  final double radius;

  @override
  State<BrandLogo> createState() => _BrandLogoState();
}

class _BrandLogoState extends State<BrandLogo> {
  static String? _cached;
  String? _path;

  static Future<String?> _readCache() async {
    final prefs = await SharedPreferences.getInstance();
    return prefs.getString('pos_store_logo');
  }

  static Future<void> _writeCache(String path) async {
    final prefs = await SharedPreferences.getInstance();
    await prefs.setString('pos_store_logo', path);
  }

  @override
  void initState() {
    super.initState();
    _load();
  }

  Future<void> _load() async {
    _path = _cached ?? await _readCache();
    if (mounted) setState(() {});
    final api = widget.api;
    if (api == null) return;
    try {
      final settings = await api.storeSettings();
      final p = settings['store_logo']?.toString() ?? '';
      if (p.isNotEmpty && p != _path) {
        _cached = p;
        await _writeCache(p);
        if (mounted) setState(() => _path = p);
      }
    } catch (_) {}
  }

  @override
  Widget build(BuildContext context) {
    final size = widget.size;
    final path = _path ?? '';
    Widget fallback = Container(
      width: size,
      height: size,
      decoration: BoxDecoration(
        color: kTaskSand,
        borderRadius: BorderRadius.circular(widget.radius),
        border: Border.all(color: taskBorder(context)),
      ),
      child: Icon(Icons.shopping_bag_outlined,
          size: size * 0.52, color: kTaskDark),
    );
    if (path.isEmpty) return fallback;
    final base = (widget.api?.baseUrl ?? '').split('/api').first;
    final url = path.startsWith('http') ? path : base + path;
    return ClipRRect(
      borderRadius: BorderRadius.circular(widget.radius),
      child: Image.network(
        url,
        width: size,
        height: size,
        fit: BoxFit.cover,
        cacheWidth: 200,
        errorBuilder: (_, __, ___) => fallback,
      ),
    );
  }
}

/// Kartu data solid dengan border; elevation disimpan untuk lapisan overlay.
class GlassCard extends StatelessWidget {
  const GlassCard(
      {super.key,
      required this.child,
      this.radius = 16,
      this.padding = const EdgeInsets.all(16),
      this.height,
      this.dark = false,
      this.onTap,
      // Default TANPA blur: BackdropFilter per kartu mahal di device lama.
      // Nyalakan eksplisit (frosted: true) hanya untuk kartu hero tunggal.
      this.frosted = false});
  final Widget child;
  final double radius;
  final EdgeInsets padding;
  final double? height;
  final bool dark;
  final VoidCallback? onTap;

  /// true = aktifkan BackdropFilter (blur). Default false: blur per kartu
  /// mahal banget di device lama & bikin scroll berat. Efek kaca tetap ada
  /// lewat gradien + border tipis tanpa blur.
  final bool frosted;

  @override
  Widget build(BuildContext context) {
    final isDark = dark || Theme.of(context).brightness == Brightness.dark;
    final inner = Material(
      color: Colors.transparent,
      child: InkWell(
        onTap: onTap,
        borderRadius: BorderRadius.circular(radius),
        child: Padding(padding: padding, child: child),
      ),
    );
    final card = Container(
      decoration: BoxDecoration(
        borderRadius: BorderRadius.circular(radius),
        color: isDark ? kTaskDarkSurface : kTaskSurface,
        border: Border.all(color: isDark ? kTaskDarkBorder : kTaskBorder),
      ),
      child: height == null ? inner : SizedBox(height: height, child: inner),
    );
    if (!frosted) {
      return PressScale(
        enabled: onTap != null,
        child: ClipRRect(
          borderRadius: BorderRadius.circular(radius),
          child: card,
        ),
      );
    }
    return PressScale(
      enabled: onTap != null,
      child: ClipRRect(
        borderRadius: BorderRadius.circular(radius),
        child: BackdropFilter(
          filter: ImageFilter.blur(sigmaX: 18, sigmaY: 18),
          child: card,
        ),
      ),
    );
  }
}

/// Bottom nav melayang (statis): panel solid yang mudah dibaca
/// dengan 5 item sebaris — POS (keranjang) paling kiri, lalu
/// Riwayat, Stok, Laporan, Lainnya. Kontras teks dinaikkan supaya jelas.
class GlassNavBar extends StatelessWidget {
  const GlassNavBar(
      {super.key,
      required this.current,
      required this.onSelect,
      required this.items});
  final int current;
  final ValueChanged<int> onSelect;
  final List<({IconData icon, IconData activeIcon, String label})> items;

  @override
  Widget build(BuildContext context) {
    final dark = Theme.of(context).brightness == Brightness.dark;
    final bottomPad = MediaQuery.of(context).padding.bottom;
    final labelSize = MediaQuery.textScalerOf(context).scale(11);
    final barHeight = labelSize > 15 ? 100.0 : 72.0;
    return SizedBox(
      height: barHeight + 16 + bottomPad,
      child: Stack(
        clipBehavior: Clip.none,
        alignment: Alignment.bottomCenter,
        children: [
          Positioned(
            left: 14,
            right: 14,
            bottom: 14 + bottomPad,
            child: Container(
              height: barHeight,
              padding: const EdgeInsets.symmetric(horizontal: 4, vertical: 4),
              decoration: BoxDecoration(
                color: dark ? kTaskDarkSurface : kTaskSurface,
                borderRadius: BorderRadius.circular(28),
                border: Border.all(color: dark ? kTaskDarkBorder : kTaskBorder),
                boxShadow: const [
                  BoxShadow(
                      color: Color(0x1A0F172A),
                      blurRadius: 16,
                      offset: Offset(0, 6)),
                ],
              ),
              child: Row(
                mainAxisAlignment: MainAxisAlignment.spaceBetween,
                children: [
                  for (var i = 0; i < items.length; i++)
                    Expanded(child: _navIcon(context, i, dark: dark)),
                ],
              ),
            ),
          ),
        ],
      ),
    );
  }

  Widget _navIcon(BuildContext context, int i, {required bool dark}) {
    final item = items[i];
    final active = current == i;
    final idleColor = dark ? const Color(0xffE2E8F0) : kTaskSecondary;
    final activeColor = Theme.of(context).colorScheme.onPrimary;
    return PressScale(
      child: Semantics(
        label: item.label,
        button: true,
        selected: active,
        child: InkWell(
          onTap: () => onSelect(i),
          borderRadius: BorderRadius.circular(14),
          child: Container(
            constraints: const BoxConstraints(minHeight: 48),
            padding: const EdgeInsets.symmetric(horizontal: 2, vertical: 4),
            decoration: BoxDecoration(
              color: active
                  ? Theme.of(context).colorScheme.primary
                  : Colors.transparent,
              borderRadius: BorderRadius.circular(14),
            ),
            child: Column(
              mainAxisAlignment: MainAxisAlignment.center,
              mainAxisSize: MainAxisSize.min,
              children: [
                Icon(active ? item.activeIcon : item.icon,
                    size: 20, color: active ? activeColor : idleColor),
                const SizedBox(height: 1),
                Text(item.label,
                    textAlign: TextAlign.center,
                    maxLines: 2,
                    overflow: TextOverflow.ellipsis,
                    style: TextStyle(
                        fontSize: TaskTypography.micro,
                        height: 1.15,
                        fontWeight: active ? FontWeight.w800 : FontWeight.w700,
                        color: active ? activeColor : idleColor)),
              ],
            ),
          ),
        ),
      ),
    );
  }
}

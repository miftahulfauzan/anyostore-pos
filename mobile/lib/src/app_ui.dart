// ignore_for_file: prefer_const_constructors

import 'dart:ui' as ui;

import 'package:flutter/material.dart';
import 'package:flutter/services.dart';

import 'task_ui.dart';

/// Dekorasi field standar Batch 1: rounded, filled, ikon abu.
/// Warna permukaan menu dropdown yang konsisten di mode terang/gelap.
Color appDropdownColor(BuildContext context) =>
    Theme.of(context).brightness == Brightness.dark
        ? const Color(0xFF162132)
        : Colors.white;

InputDecoration appFieldDecoration(
  BuildContext context, {
  String? label,
  String? hint,
  IconData? icon,
  String? helper,
  Widget? suffix,
}) {
  final dark = Theme.of(context).brightness == Brightness.dark;
  final border = OutlineInputBorder(
    borderRadius: BorderRadius.circular(12),
    borderSide: BorderSide(color: taskBorder(context)),
  );
  return InputDecoration(
    labelText: label,
    hintText: hint,
    helperText: helper,
    isDense: true,
    filled: true,
    fillColor: dark ? const Color(0xFF162132) : const Color(0xFFFBFCFE),
    prefixIcon:
        icon == null ? null : Icon(icon, size: 18, color: taskMuted(context)),
    suffixIcon: suffix,
    contentPadding: const EdgeInsets.symmetric(horizontal: 12, vertical: 13),
    border: border,
    enabledBorder: border,
    focusedBorder: border.copyWith(
        borderSide: BorderSide(
            color: Theme.of(context).colorScheme.primary, width: 1.6)),
    labelStyle: TextStyle(fontSize: 12, color: taskMuted(context)),
    hintStyle: TextStyle(
        fontSize: 12, color: taskMuted(context).withValues(alpha: .72)),
    helperStyle:
        TextStyle(fontSize: TaskTypography.micro, color: taskMuted(context)),
  );
}

class AppField extends StatelessWidget {
  const AppField({
    super.key,
    required this.controller,
    required this.label,
    this.hint,
    this.icon,
    this.maxLines = 1,
    this.keyboard,
    this.formatters,
    this.helper,
    this.onChanged,
    this.obscure = false,
    this.suffix,
    this.textInputAction,
    this.hairline = false,
  });

  final TextEditingController controller;
  final String label;
  final String? hint;
  final IconData? icon;
  final int maxLines;
  final TextInputType? keyboard;
  final List<TextInputFormatter>? formatters;
  final String? helper;
  final ValueChanged<String>? onChanged;
  final bool obscure;
  final Widget? suffix;
  final TextInputAction? textInputAction;
  final bool hairline;

  @override
  Widget build(BuildContext context) {
    if (hairline) {
      return _AppHairlineTextField(
        controller: controller,
        label: label,
        hint: hint,
        icon: icon,
        maxLines: maxLines,
        keyboard: keyboard,
        formatters: formatters,
        helper: helper,
        onChanged: onChanged,
        obscure: obscure,
        suffix: suffix,
        textInputAction: textInputAction,
      );
    }
    return TextField(
      controller: controller,
      minLines: 1,
      maxLines: maxLines,
      keyboardType: keyboard,
      inputFormatters: formatters,
      onChanged: onChanged,
      obscureText: obscure,
      textInputAction: textInputAction,
      style: TextStyle(fontSize: 13.5, color: ink(context)),
      decoration: appFieldDecoration(context,
          label: label,
          hint: hint,
          icon: icon,
          helper: helper,
          suffix: suffix),
    );
  }
}

/// Dekorasi input borderless dengan garis bawah tipis mengikuti PWA (71ec0607).
InputDecoration appHairlineFieldDecoration(
  BuildContext context, {
  String? hint,
  String? helper,
  Widget? suffix,
}) {
  return InputDecoration(
    hintText: hint,
    helperText: helper,
    isDense: true,
    filled: false,
    fillColor: Colors.transparent,
    suffixIcon: suffix,
    suffixIconConstraints: const BoxConstraints(minWidth: 0, minHeight: 0),
    contentPadding: const EdgeInsets.symmetric(vertical: 3),
    border: InputBorder.none,
    enabledBorder: InputBorder.none,
    focusedBorder: InputBorder.none,
    disabledBorder: InputBorder.none,
    errorBorder: InputBorder.none,
    focusedErrorBorder: InputBorder.none,
    hintStyle: TextStyle(
      fontSize: 14,
      fontWeight: FontWeight.w400,
      color: Theme.of(context).brightness == Brightness.dark
          ? const Color(0xFF64748B)
          : const Color(0xFF94A3B8),
    ),
    helperStyle:
        TextStyle(fontSize: TaskTypography.micro, color: taskMuted(context)),
  );
}

class _AppHairlineTextField extends StatefulWidget {
  const _AppHairlineTextField({
    required this.controller,
    required this.label,
    this.hint,
    this.icon,
    this.maxLines = 1,
    this.keyboard,
    this.formatters,
    this.helper,
    this.onChanged,
    this.obscure = false,
    this.suffix,
    this.textInputAction,
  });

  final TextEditingController controller;
  final String label;
  final String? hint;
  final IconData? icon;
  final int maxLines;
  final TextInputType? keyboard;
  final List<TextInputFormatter>? formatters;
  final String? helper;
  final ValueChanged<String>? onChanged;
  final bool obscure;
  final Widget? suffix;
  final TextInputAction? textInputAction;

  @override
  State<_AppHairlineTextField> createState() => _AppHairlineTextFieldState();
}

class _AppHairlineTextFieldState extends State<_AppHairlineTextField> {
  final _focusNode = FocusNode();
  bool _focused = false;

  @override
  void initState() {
    super.initState();
    _focusNode.addListener(_onFocusChange);
  }

  void _onFocusChange() {
    if (mounted) setState(() => _focused = _focusNode.hasFocus);
  }

  @override
  void dispose() {
    _focusNode.removeListener(_onFocusChange);
    _focusNode.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final dark = Theme.of(context).brightness == Brightness.dark;
    final dividerColor = _focused
        ? (dark ? kTaskAccentDark : kTaskDark)
        : (dark ? const Color(0xFF293548) : const Color(0xFFEEF2F6));
    final labelColor =
        dark ? const Color(0xFF94A3B8) : const Color(0xFF64748B);
    return AnimatedContainer(
      duration: kMotionFast,
      padding: const EdgeInsets.symmetric(vertical: 11),
      decoration: BoxDecoration(
        border: Border(
          bottom: BorderSide(color: dividerColor, width: _focused ? 1.5 : 1),
        ),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        mainAxisSize: MainAxisSize.min,
        children: [
          Row(
            children: [
              if (widget.icon != null) ...[
                Icon(widget.icon, size: 13, color: labelColor),
                const SizedBox(width: 5),
              ],
              Expanded(
                child: Text(
                  widget.label.toUpperCase(),
                  maxLines: 1,
                  overflow: TextOverflow.ellipsis,
                  style: TextStyle(
                    fontSize: TaskTypography.micro,
                    fontWeight: FontWeight.w700,
                    letterSpacing: 0.66,
                    color: labelColor,
                  ),
                ),
              ),
            ],
          ),
          const SizedBox(height: 3),
          TextField(
            focusNode: _focusNode,
            controller: widget.controller,
            minLines: 1,
            maxLines: widget.maxLines,
            keyboardType: widget.keyboard,
            inputFormatters: widget.formatters,
            onChanged: widget.onChanged,
            obscureText: widget.obscure,
            textInputAction: widget.textInputAction,
            style: TextStyle(
              fontSize: 14,
              fontWeight: FontWeight.w600,
              color: ink(context),
            ),
            decoration: appHairlineFieldDecoration(
              context,
              hint: widget.hint,
              helper: widget.helper,
              suffix: widget.suffix,
            ),
          ),
        ],
      ),
    );
  }
}

/// Wadah kartu untuk baris form borderless bergaya hairline-divider PWA.
class AppHairlineFormGroup extends StatelessWidget {
  const AppHairlineFormGroup({
    super.key,
    required this.children,
    this.padding = const EdgeInsets.symmetric(horizontal: 14, vertical: 2),
  });

  final List<Widget> children;
  final EdgeInsetsGeometry padding;

  @override
  Widget build(BuildContext context) {
    return GlassCard(
      radius: 16,
      padding: EdgeInsets.zero,
      child: Padding(
        padding: padding,
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          mainAxisSize: MainAxisSize.min,
          children: children,
        ),
      ),
    );
  }
}

class AppSearchField extends StatelessWidget {
  const AppSearchField({
    super.key,
    required this.controller,
    required this.hint,
    this.onSubmitted,
    this.onClear,
    this.textInputAction = TextInputAction.search,
  });

  final TextEditingController controller;
  final String hint;
  final ValueChanged<String>? onSubmitted;
  final VoidCallback? onClear;
  final TextInputAction textInputAction;

  @override
  Widget build(BuildContext context) =>
      ValueListenableBuilder<TextEditingValue>(
        valueListenable: controller,
        builder: (context, value, _) => TextField(
          controller: controller,
          textInputAction: textInputAction,
          onSubmitted: onSubmitted,
          style: TextStyle(fontSize: 13, color: ink(context)),
          decoration: appFieldDecoration(context,
              hint: hint,
              icon: Icons.search_rounded,
              suffix: value.text.isEmpty
                  ? null
                  : IconButton(
                      onPressed: () {
                        controller.clear();
                        onClear?.call();
                      },
                      icon: const Icon(Icons.close_rounded, size: 18),
                      tooltip: 'Hapus pencarian',
                    )),
        ),
      );
}

class AppSectionCard extends StatelessWidget {
  const AppSectionCard({
    super.key,
    required this.icon,
    required this.color,
    required this.title,
    this.hint,
    required this.children,
  });

  final IconData icon;
  final Color color;
  final String title;
  final String? hint;
  final List<Widget> children;

  @override
  Widget build(BuildContext context) => GlassCard(
        child: Padding(
          padding: const EdgeInsets.all(13),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              Row(
                children: [
                  Container(
                    width: 26,
                    height: 26,
                    decoration: BoxDecoration(
                      color: color.withValues(alpha: .12),
                      borderRadius: BorderRadius.circular(8),
                    ),
                    child: Icon(icon, size: 14, color: color),
                  ),
                  const SizedBox(width: 8),
                  Expanded(
                    child: Text(title,
                        maxLines: 1,
                        overflow: TextOverflow.ellipsis,
                        style: TextStyle(
                            fontSize: 12.5,
                            fontWeight: FontWeight.w800,
                            color: ink(context))),
                  ),
                  if (hint != null)
                    Flexible(
                      child: Text(hint!,
                          maxLines: 1,
                          overflow: TextOverflow.ellipsis,
                          style: TextStyle(
                              fontSize: TaskTypography.micro,
                              fontWeight: FontWeight.w600,
                              color: taskMuted(context))),
                    ),
                ],
              ),
              const SizedBox(height: 10),
              ...children,
            ],
          ),
        ),
      );
}

/// Satu pilihan untuk [AppSelectField].
class AppSelectField<T> extends StatefulWidget {
  const AppSelectField({
    super.key,
    required this.value,
    required this.items,
    required this.onChanged,
    this.decoration,
    this.enabled = true,
    this.fieldChild,
    this.itemBuilder,
    this.darkMenu = false,
    this.transparentField = false,
    this.showChevron = true,
    this.maxMenuHeight = 340,
    this.style,
    this.labelBuilder,
  });

  final T? value;
  final List<DropdownMenuItem<T>> items;
  final ValueChanged<T?>? onChanged;
  final InputDecoration? decoration;
  final bool enabled;
  final Widget? fieldChild;
  final Widget Function(BuildContext, DropdownMenuItem<T>, bool)? itemBuilder;
  final bool darkMenu;
  final bool transparentField;
  final bool showChevron;
  final double maxMenuHeight;
  final TextStyle? style;
  final String Function(DropdownMenuItem<T>)? labelBuilder;

  @override
  State<AppSelectField<T>> createState() => _AppSelectFieldState<T>();
}

class _AppSelectFieldState<T> extends State<AppSelectField<T>> {
  String _labelOf(DropdownMenuItem<T> item) {
    if (widget.labelBuilder != null) return widget.labelBuilder!(item);
    final child = item.child;
    if (child is Text) return child.data ?? '';
    return item.value?.toString() ?? '';
  }

  DropdownMenuItem<T>? get _selected {
    for (final item in widget.items) {
      if (item.value == widget.value) return item;
    }
    return null;
  }

  bool get _isDark => Theme.of(context).brightness == Brightness.dark;

  Future<void> _open() async {
    if (!widget.enabled || widget.onChanged == null || widget.items.isEmpty) {
      return;
    }
    final box = context.findRenderObject() as RenderBox?;
    if (box == null || !box.hasSize) return;
    final overlay =
        Overlay.of(context).context.findRenderObject() as RenderBox?;
    if (overlay == null) return;
    final origin = box.localToGlobal(Offset.zero, ancestor: overlay);
    final screen = overlay.size;
    final insets = MediaQuery.viewInsetsOf(context).bottom;
    final visibleBottom = screen.height - insets - 10;
    final maxWidth = screen.width - 24;
    final width =
        (box.size.width < 240 ? 240.0 : box.size.width).clamp(180.0, maxWidth);
    final left = origin.dx.clamp(12.0, screen.width - width - 12);
    const rowHeight = 48.0;
    final contentHeight = widget.items.length * rowHeight + 8;
    final maxHeight = widget.maxMenuHeight.clamp(160.0, screen.height * .64);
    final menuHeight = contentHeight < maxHeight ? contentHeight : maxHeight;
    const gap = 6.0;
    final below = origin.dy + box.size.height + gap;
    final above = origin.dy - menuHeight - gap;
    final openAbove = below + menuHeight > visibleBottom && above > 12;
    final top = openAbove ? above : below;

    final selectedValue = widget.value;
    await showDialog<void>(
      context: context,
      barrierColor: Colors.transparent,
      barrierDismissible: true,
      useSafeArea: false,
      builder: (dialogContext) => _AppSelectOverlay<T>(
        left: left,
        top: top,
        width: width,
        height: menuHeight,
        openAbove: openAbove,
        items: widget.items,
        selectedValue: selectedValue,
        darkMenu: widget.darkMenu,
        itemBuilder: widget.itemBuilder,
        labelOf: _labelOf,
        onPick: (value) {
          Navigator.of(dialogContext).pop();
          widget.onChanged?.call(value);
        },
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    final selected = _selected;
    final disabled = !widget.enabled || widget.onChanged == null;
    final base = widget.decoration;
    final rounded = OutlineInputBorder(
      borderRadius: BorderRadius.circular(12),
      borderSide: BorderSide(color: taskBorder(context)),
    );
    final decoration = (base ?? const InputDecoration()).copyWith(
      isDense: true,
      filled: true,
      fillColor: _isDark ? const Color(0xFF162132) : const Color(0xFFFBFCFE),
      contentPadding: base?.contentPadding ??
          const EdgeInsets.symmetric(horizontal: 12, vertical: 13),
      border: rounded,
      enabledBorder: rounded,
      disabledBorder: rounded,
      focusedBorder: rounded.copyWith(
        borderSide: BorderSide(
            color: Theme.of(context).colorScheme.primary, width: 1.6),
      ),
      suffixIcon: Row(
        mainAxisSize: MainAxisSize.min,
        children: [
          if (base?.suffixIcon != null) base!.suffixIcon!,
          if (widget.showChevron) ...[
            Icon(Icons.keyboard_arrow_down_rounded,
                size: 20,
                color: disabled
                    ? taskMuted(context).withValues(alpha: .5)
                    : taskMuted(context)),
            const SizedBox(width: 6),
          ],
        ],
      ),
      suffixIconConstraints: const BoxConstraints(minWidth: 0, minHeight: 0),
    );

    final label = selected == null ? '' : _labelOf(selected);
    Widget field = InputDecorator(
      decoration: decoration,
      isEmpty: false,
      child: widget.fieldChild ??
          Text(
            label.isEmpty ? (widget.decoration?.hintText ?? '') : label,
            maxLines: 1,
            overflow: TextOverflow.ellipsis,
            style: widget.style ??
                TextStyle(
                  fontSize: 13,
                  fontWeight: FontWeight.w600,
                  color: label.isEmpty
                      ? taskMuted(context).withValues(alpha: .72)
                      : ink(context),
                ),
          ),
    );
    if (widget.transparentField) {
      field = Row(
        children: [
          Expanded(child: widget.fieldChild ?? field),
          if (widget.showChevron)
            Icon(Icons.keyboard_arrow_down_rounded,
                size: 20,
                color: disabled
                    ? taskMuted(context).withValues(alpha: .5)
                    : taskMuted(context)),
        ],
      );
    }

    return PressScale(
      enabled: !disabled,
      child: Semantics(
        button: true,
        enabled: !disabled,
        label: widget.decoration?.labelText,
        child: Opacity(
          opacity: disabled ? .6 : 1,
          child: Material(
            color: Colors.transparent,
            child: InkWell(
              onTap: disabled ? null : _open,
              borderRadius: BorderRadius.circular(12),
              child: field,
            ),
          ),
        ),
      ),
    );
  }
}

class _AppSelectOverlay<T> extends StatelessWidget {
  const _AppSelectOverlay({
    required this.left,
    required this.top,
    required this.width,
    required this.height,
    required this.openAbove,
    required this.items,
    required this.selectedValue,
    required this.darkMenu,
    required this.itemBuilder,
    required this.labelOf,
    required this.onPick,
  });

  final double left;
  final double top;
  final double width;
  final double height;
  final bool openAbove;
  final List<DropdownMenuItem<T>> items;
  final T? selectedValue;
  final bool darkMenu;
  final Widget Function(BuildContext, DropdownMenuItem<T>, bool)? itemBuilder;
  final String Function(DropdownMenuItem<T>) labelOf;
  final ValueChanged<T?> onPick;

  @override
  Widget build(BuildContext context) {
    final dark = darkMenu || Theme.of(context).brightness == Brightness.dark;
    final surface = dark ? const Color(0xFF162132) : Colors.white;
    final accent = dark ? const Color(0xFF5EEAD4) : const Color(0xFF0F766E);
    final fg = dark ? Colors.white : const Color(0xFF0F172A);
    final sub = dark ? const Color(0xB3FFFFFF) : const Color(0xFF64748B);
    final border = dark ? const Color(0x24FFFFFF) : const Color(0xE6FFFFFF);
    final screen = MediaQuery.sizeOf(context);
    final animate = !MediaQuery.disableAnimationsOf(context);

    Widget content = ClipRRect(
      borderRadius: BorderRadius.circular(20),
      child: BackdropFilter(
        filter: ui.ImageFilter.blur(sigmaX: 10, sigmaY: 10),
        child: Container(
          decoration: BoxDecoration(
            color: surface.withValues(alpha: .95),
            borderRadius: BorderRadius.circular(20),
            border: Border.all(color: border, width: 1),
            boxShadow: [
              BoxShadow(
                color: dark ? const Color(0x66000000) : const Color(0x2E1E3A5F),
                blurRadius: 28,
                offset: const Offset(0, 12),
              ),
            ],
          ),
          child: Scrollbar(
            child: SingleChildScrollView(
              padding: const EdgeInsets.symmetric(vertical: 4),
              child: Column(
                mainAxisSize: MainAxisSize.min,
                children: [
                  for (final item in items)
                    _row(context, item, accent, fg, sub),
                ],
              ),
            ),
          ),
        ),
      ),
    );

    if (animate) {
      content = TweenAnimationBuilder<double>(
        tween: Tween(begin: 0, end: 1),
        duration: kMotionBase,
        curve: kMotionEaseOut,
        builder: (context, value, child) => Opacity(
          opacity: value.clamp(0.0, 1.0),
          child: Transform.scale(
            scale: 0.92 + (0.08 * value),
            alignment: openAbove ? Alignment.bottomCenter : Alignment.topCenter,
            child: child,
          ),
        ),
        child: content,
      );
    }

    return SizedBox(
      width: screen.width,
      height: screen.height,
      child: Stack(
        children: [
          Positioned(
            left: left,
            top: top,
            width: width,
            height: height,
            child: content,
          ),
        ],
      ),
    );
  }

  Widget _row(BuildContext context, DropdownMenuItem<T> item, Color accent,
      Color fg, Color sub) {
    final selected = item.value == selectedValue;
    final enabled = item.enabled;
    final custom = itemBuilder?.call(context, item, selected);
    final Widget child = custom ??
        (item.child is Text
            ? Text(
                labelOf(item),
                maxLines: 1,
                overflow: TextOverflow.ellipsis,
                style: TextStyle(
                  fontSize: 12.5,
                  fontWeight: selected ? FontWeight.w800 : FontWeight.w600,
                  color: enabled ? fg : sub,
                ),
              )
            : item.child);
    return Padding(
      padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 2),
      child: Material(
        color: selected ? accent.withValues(alpha: .10) : Colors.transparent,
        borderRadius: BorderRadius.circular(13),
        child: InkWell(
          onTap: enabled ? () => onPick(item.value) : null,
          borderRadius: BorderRadius.circular(13),
          child: Container(
            height: 44,
            padding: const EdgeInsets.symmetric(horizontal: 10),
            decoration: BoxDecoration(
              borderRadius: BorderRadius.circular(13),
              border: Border.all(
                color: selected
                    ? accent.withValues(alpha: .32)
                    : Colors.transparent,
              ),
            ),
            child: Row(
              children: [
                Expanded(child: child),
                if (selected)
                  Container(
                    width: 22,
                    height: 22,
                    decoration:
                        BoxDecoration(color: accent, shape: BoxShape.circle),
                    child: Icon(Icons.check_rounded,
                        size: 14,
                        color: accent == const Color(0xFF5EEAD4)
                            ? const Color(0xFF0F3B2E)
                            : Colors.white),
                  ),
              ],
            ),
          ),
        ),
      ),
    );
  }
}

class AppStatusPill extends StatelessWidget {
  const AppStatusPill({
    super.key,
    required this.label,
    required this.fg,
    required this.bg,
    this.icon,
  });

  final String label;
  final Color fg;
  final Color bg;
  final IconData? icon;

  @override
  Widget build(BuildContext context) => Container(
        padding: const EdgeInsets.symmetric(horizontal: 7, vertical: 3),
        decoration: BoxDecoration(
          color: bg,
          borderRadius: BorderRadius.circular(99),
        ),
        child: Row(
          mainAxisSize: MainAxisSize.min,
          children: [
            if (icon != null) ...[
              Icon(icon, size: 10, color: fg),
              const SizedBox(width: 3),
            ],
            // Label dipagari: pill dipakai di ruang sempit (kartu grid stok)
            // dan teks panjang tidak boleh meluber keluar kartu.
            Flexible(
              child: Text(label,
                  maxLines: 1,
                  overflow: TextOverflow.ellipsis,
                  style: TextStyle(
                      fontSize: TaskTypography.micro,
                      fontWeight: FontWeight.w800,
                      letterSpacing: .02,
                      color: fg)),
            ),
          ],
        ),
      );
}

class AppAvatar extends StatelessWidget {
  const AppAvatar({
    super.key,
    required this.text,
    required this.fg,
    required this.bg,
    this.size = 38,
    this.radius = 11,
  });

  final String text;
  final Color fg;
  final Color bg;
  final double size;
  final double radius;

  @override
  Widget build(BuildContext context) => Container(
        width: size,
        height: size,
        alignment: Alignment.center,
        decoration: BoxDecoration(
          color: bg,
          borderRadius: BorderRadius.circular(radius),
        ),
        child: Text(text,
            style: TextStyle(
                fontSize: size * .36, fontWeight: FontWeight.w800, color: fg)),
      );
}

class AppListCard extends StatelessWidget {
  const AppListCard({
    super.key,
    required this.child,
    this.onTap,
    this.tint,
    this.margin = const EdgeInsets.only(bottom: 8),
  });

  final Widget child;
  final VoidCallback? onTap;
  final Color? tint;
  final EdgeInsets margin;

  @override
  Widget build(BuildContext context) => Padding(
        padding: margin,
        child: PressScale(
          enabled: onTap != null,
          child: Material(
            color: tint ?? taskSurface(context),
            borderRadius: BorderRadius.circular(12),
            child: InkWell(
              onTap: onTap,
              borderRadius: BorderRadius.circular(12),
              child: Container(
                padding: const EdgeInsets.fromLTRB(9, 8, 6, 8),
                decoration: BoxDecoration(
                  border: Border.all(color: taskBorder(context)),
                  borderRadius: BorderRadius.circular(12),
                  color: tint,
                ),
                child: child,
              ),
            ),
          ),
        ),
      );
}

class AppEmptyState extends StatelessWidget {
  const AppEmptyState({
    super.key,
    required this.icon,
    required this.title,
    this.message,
    this.actionLabel,
    this.onAction,
  });

  final IconData icon;
  final String title;
  final String? message;
  final String? actionLabel;
  final VoidCallback? onAction;

  @override
  Widget build(BuildContext context) {
    final primary = Theme.of(context).colorScheme.primary;
    return Center(
      child: Padding(
        padding: const EdgeInsets.all(24),
        child: GlassCard(
          radius: 16,
          padding: const EdgeInsets.fromLTRB(20, 22, 20, 20),
          child: Column(
            mainAxisSize: MainAxisSize.min,
            children: [
              Container(
                width: 48,
                height: 48,
                decoration: BoxDecoration(
                  color: primary.withValues(alpha: .1),
                  borderRadius: BorderRadius.circular(14),
                ),
                child: Icon(icon, size: 24, color: primary),
              ),
              const SizedBox(height: 10),
              Text(title,
                  textAlign: TextAlign.center,
                  style: TextStyle(
                      fontSize: 13,
                      fontWeight: FontWeight.w800,
                      color: ink(context))),
              if (message != null) ...[
                const SizedBox(height: 4),
                Text(message!,
                    textAlign: TextAlign.center,
                    style: TextStyle(
                        fontSize: 11, height: 1.45, color: taskMuted(context))),
              ],
              if (actionLabel != null && onAction != null) ...[
                const SizedBox(height: 12),
                FilledButton.icon(
                  onPressed: onAction,
                  icon: const Icon(Icons.add, size: 18),
                  label: Text(actionLabel!),
                  style: FilledButton.styleFrom(
                    minimumSize: const Size(0, 42),
                    shape: RoundedRectangleBorder(
                        borderRadius: BorderRadius.circular(10)),
                  ),
                ),
              ],
            ],
          ),
        ),
      ),
    );
  }
}

class AppKebab extends StatelessWidget {
  const AppKebab(
      {super.key,
      required this.onSelected,
      required this.items,
      this.tooltip = 'Aksi'});

  final ValueChanged<String> onSelected;
  final List<PopupMenuEntry<String>> items;
  final String tooltip;

  @override
  Widget build(BuildContext context) => PopupMenuButton<String>(
        tooltip: tooltip,
        padding: EdgeInsets.zero,
        icon: Icon(Icons.more_vert, size: 18, color: taskMuted(context)),
        onSelected: onSelected,
        itemBuilder: (_) => items,
      );
}

String appInitial(String value) {
  final text = value.trim();
  return text.isEmpty ? '?' : text.characters.first.toUpperCase();
}

const _blueFg = Color(0xFF1D4ED8);
const _blueBg = Color(0xFFDBEAFE);
const _blueFgDark = Color(0xFF93C5FD);
const _amberFg = Color(0xFFB45309);
const _amberBg = Color(0xFFFEF3C7);
const _amberFgDark = Color(0xFFFCD34D);
const _purpleFg = Color(0xFF6D28D9);
const _purpleBg = Color(0xFFEDE9FE);
const _purpleFgDark = Color(0xFFC4B5FD);
const _greenFg = Color(0xFF137A43);
const _greenBg = Color(0xFFDCFCE7);
const _greenFgDark = Color(0xFF86EFAC);
const _redFg = Color(0xFFBE123C);
const _redBg = Color(0xFFFFE4E6);
const _redFgDark = Color(0xFFFDA4AF);
const _slateFg = Color(0xFF334155);
const _slateBg = Color(0xFFE2E8F0);
const _slateFgDark = Color(0xFFCBD5E1);

bool _isDark(BuildContext context) =>
    Theme.of(context).brightness == Brightness.dark;

({String label, Color fg, Color bg}) appTierStyle(
    BuildContext context, Object? tier) {
  final dark = _isDark(context);
  return switch ('$tier') {
    'semi_grosir' => (
        label: 'Semi Grosir',
        fg: dark ? _amberFgDark : _amberFg,
        bg: dark ? const Color(0x2EFCD34D) : _amberBg,
      ),
    'grosir_seri' => (
        label: 'Grosir Seri',
        fg: dark ? _purpleFgDark : _purpleFg,
        bg: dark ? const Color(0x2EC4B5FD) : _purpleBg,
      ),
    _ => (
        label: 'Reguler',
        fg: dark ? _blueFgDark : _blueFg,
        bg: dark ? const Color(0x2E93C5FD) : _blueBg,
      ),
  };
}

({String label, Color fg, Color bg}) appRoleStyle(
    BuildContext context, Object? role) {
  final dark = _isDark(context);
  return switch ('$role') {
    'owner' => (
        label: 'Owner',
        fg: dark ? _blueFgDark : const Color(0xFF1E3A5F),
        bg: dark ? const Color(0x2E93C5FD) : const Color(0xFFE8F0FA),
      ),
    'manager' => (
        label: 'Manager',
        fg: dark ? _purpleFgDark : _purpleFg,
        bg: dark ? const Color(0x2EC4B5FD) : _purpleBg,
      ),
    'admin' => (
        label: 'Admin',
        fg: dark ? _greenFgDark : _greenFg,
        bg: dark ? const Color(0x2E86EFAC) : _greenBg,
      ),
    'gudang' => (
        label: 'Gudang',
        fg: dark ? _amberFgDark : _amberFg,
        bg: dark ? const Color(0x2EFCD34D) : _amberBg,
      ),
    'host' => (
        label: 'Host',
        fg: dark ? _slateFgDark : _slateFg,
        bg: dark ? const Color(0x2ECBD5E1) : _slateBg,
      ),
    _ => (
        label: 'Kasir',
        fg: dark ? _blueFgDark : _blueFg,
        bg: dark ? const Color(0x2E93C5FD) : _blueBg,
      ),
  };
}

({String label, Color fg, Color bg}) appStockStyle(
    BuildContext context, num stock, num minStock) {
  final dark = _isDark(context);
  if (stock <= 0) {
    return (
      label: 'Habis',
      fg: dark ? _redFgDark : _redFg,
      bg: dark ? const Color(0x2EFDA4AF) : _redBg,
    );
  }
  if (stock <= minStock) {
    return (
      label: 'Menipis',
      fg: dark ? _amberFgDark : _amberFg,
      bg: dark ? const Color(0x2EFCD34D) : _amberBg,
    );
  }
  return (
    label: 'Tersedia',
    fg: dark ? _greenFgDark : _greenFg,
    bg: dark ? const Color(0x2E86EFAC) : _greenBg,
  );
}

({String label, Color fg, Color bg}) appActiveStyle(
    BuildContext context, bool active) {
  final dark = _isDark(context);
  return active
      ? (
          label: 'Aktif',
          fg: dark ? _greenFgDark : _greenFg,
          bg: dark ? const Color(0x2E86EFAC) : _greenBg,
        )
      : (
          label: 'Nonaktif',
          fg: dark ? _redFgDark : _redFg,
          bg: dark ? const Color(0x2EFDA4AF) : _redBg,
        );
}

// =========================================================================
// Batch A — Soft Bulat 3A Toast, Section Eyebrow, dan Header Mobile 1C
// =========================================================================

enum AppToastKind { info, success, error, loading }

class AppNotificationEntry {
  const AppNotificationEntry({
    required this.kind,
    required this.message,
    required this.timestamp,
    this.title,
  });

  final AppToastKind kind;
  final String message;
  final String? title;
  final DateTime timestamp;
}

/// Riwayat notifikasi dalam sesi (mirip riwayat popover PWA 019421c6 / 118d6a91).
class AppNotificationHistory {
  AppNotificationHistory._();

  static final ValueNotifier<List<AppNotificationEntry>> entries =
      ValueNotifier(const []);
  static final ValueNotifier<int> unreadCount = ValueNotifier(0);

  static void record({
    required AppToastKind kind,
    required String message,
    String? title,
  }) {
    if (kind == AppToastKind.loading) return;
    final next = [
      AppNotificationEntry(
        kind: kind,
        message: message,
        title: title,
        timestamp: DateTime.now(),
      ),
      ...entries.value,
    ];
    entries.value = next.length > 30 ? next.sublist(0, 30) : next;
    unreadCount.value = (unreadCount.value + 1).clamp(0, 99);
  }

  static void markAllRead() {
    unreadCount.value = 0;
  }

  static void clear() {
    entries.value = const [];
    unreadCount.value = 0;
  }
}

({Color bg, Color border, Color fg, Color iconBg, IconData icon}) _toastStyle(
    BuildContext context, AppToastKind kind) {
  final dark = _isDark(context);
  return switch (kind) {
    AppToastKind.success => (
        bg: dark ? const Color(0xFF063B2A) : const Color(0xFFECFDF5),
        border: dark ? const Color(0x7334D399) : const Color(0xFF6EE7B7),
        fg: dark ? const Color(0xFFECFDF5) : const Color(0xFF064E3B),
        iconBg: dark ? const Color(0xFF10B981) : const Color(0xFF059669),
        icon: Icons.check_rounded,
      ),
    AppToastKind.error => (
        bg: dark ? const Color(0xFF4C1121) : const Color(0xFFFFF1F2),
        border: dark ? const Color(0x73FB7185) : const Color(0xFFFDA4AF),
        fg: dark ? const Color(0xFFFFF1F2) : const Color(0xFF881337),
        iconBg: dark ? const Color(0xFFF43F5E) : const Color(0xFFE11D48),
        icon: Icons.error_outline_rounded,
      ),
    AppToastKind.loading => (
        bg: dark ? const Color(0xFF182538) : const Color(0xFFEEF2F7),
        border: dark ? const Color(0x5994A3B8) : const Color(0xFFA8B8CC),
        fg: dark ? const Color(0xFFF1F5F9) : const Color(0xFF102A43),
        iconBg: dark ? const Color(0xFF2E5D8F) : kTaskDark,
        icon: Icons.hourglass_top_rounded,
      ),
    AppToastKind.info => (
        bg: dark ? const Color(0xFF132A52) : const Color(0xFFEFF6FF),
        border: dark ? const Color(0x7360A5FA) : const Color(0xFF93C5FD),
        fg: dark ? const Color(0xFFEFF6FF) : const Color(0xFF1E3A8A),
        iconBg: dark ? const Color(0xFF3B82F6) : const Color(0xFF2563EB),
        icon: Icons.info_outline_rounded,
      ),
  };
}

/// Menampilkan toast Soft Bulat 3A mengikuti desain PWA (commit 60934249).
void showAppToast(
  BuildContext context,
  String message, {
  String? title,
  AppToastKind kind = AppToastKind.info,
  Duration? duration,
}) {
  AppNotificationHistory.record(kind: kind, message: message, title: title);
  final messenger = ScaffoldMessenger.maybeOf(context);
  if (messenger == null) return;
  final style = _toastStyle(context, kind);
  final dark = _isDark(context);
  final resolvedDuration = duration ??
      (kind == AppToastKind.error
          ? const Duration(seconds: 4)
          : const Duration(milliseconds: 2600));
  messenger
    ..hideCurrentSnackBar()
    ..showSnackBar(
      SnackBar(
        duration: resolvedDuration,
        elevation: 6,
        padding: EdgeInsets.zero,
        backgroundColor: Colors.transparent,
        behavior: SnackBarBehavior.floating,
        margin: const EdgeInsets.fromLTRB(12, 0, 12, 16),
        shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(16)),
        content: Container(
          constraints: const BoxConstraints(minHeight: 60),
          padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 12),
          decoration: BoxDecoration(
            color: style.bg,
            borderRadius: BorderRadius.circular(16),
            border: Border.all(color: style.border, width: 1.5),
            boxShadow: [
              BoxShadow(
                color: dark ? const Color(0x66000000) : const Color(0x280F172A),
                blurRadius: 24,
                offset: const Offset(0, 10),
              ),
            ],
          ),
          child: Row(
            children: [
              Container(
                width: 38,
                height: 38,
                decoration: BoxDecoration(
                  color: style.iconBg,
                  shape: BoxShape.circle,
                  boxShadow: const [
                    BoxShadow(
                      color: Color(0x1F0F172A),
                      blurRadius: 6,
                      offset: Offset(0, 2),
                    ),
                  ],
                ),
                alignment: Alignment.center,
                child: kind == AppToastKind.loading
                    ? const SizedBox(
                        width: 18,
                        height: 18,
                        child: CircularProgressIndicator(
                          strokeWidth: 2.2,
                          color: Colors.white,
                        ),
                      )
                    : Icon(style.icon, size: 20, color: Colors.white),
              ),
              const SizedBox(width: 12),
              Expanded(
                child: Column(
                  mainAxisSize: MainAxisSize.min,
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    if (title != null && title.trim().isNotEmpty) ...[
                      Text(
                        title,
                        style: TextStyle(
                          fontSize: 14.5,
                          fontWeight: FontWeight.w700,
                          height: 1.25,
                          color: style.fg,
                        ),
                      ),
                      const SizedBox(height: 2),
                    ],
                    Text(
                      message,
                      style: TextStyle(
                        fontSize: 13.5,
                        fontWeight: FontWeight.w500,
                        height: 1.35,
                        color: style.fg.withValues(alpha: .92),
                      ),
                    ),
                  ],
                ),
              ),
              const SizedBox(width: 8),
              Material(
                color: dark
                    ? Colors.white.withValues(alpha: .12)
                    : const Color(0x0F0F172A),
                shape: const CircleBorder(),
                child: InkWell(
                  customBorder: const CircleBorder(),
                  onTap: () => messenger.hideCurrentSnackBar(),
                  child: SizedBox(
                    width: 30,
                    height: 30,
                    child: Icon(Icons.close_rounded, size: 16, color: style.fg),
                  ),
                ),
              ),
            ],
          ),
        ),
      ),
    );
}

/// Label eyebrow seragam untuk bagian halaman (mengikuti PWA 13beb9f9).
class AppEyebrow extends StatelessWidget {
  const AppEyebrow(
    this.text, {
    super.key,
    this.trailing,
    this.padding = const EdgeInsets.only(bottom: 6),
  });

  final String text;
  final Widget? trailing;
  final EdgeInsetsGeometry padding;

  @override
  Widget build(BuildContext context) {
    final dark = _isDark(context);
    final labelColor =
        dark ? const Color(0xFF94A3B8) : const Color(0xFF64748B);
    return Padding(
      padding: padding,
      child: Row(
        children: [
          Expanded(
            child: Text(
              text.toUpperCase(),
              maxLines: 1,
              overflow: TextOverflow.ellipsis,
              style: TextStyle(
                fontSize: TaskTypography.micro,
                fontWeight: FontWeight.w700,
                letterSpacing: 0.72,
                color: labelColor,
              ),
            ),
          ),
          if (trailing != null) trailing!,
        ],
      ),
    );
  }
}

/// Kapsul kontrol kanan Header Mobile 1C (refresh, menu, avatar/logo cabang).
class AppHeaderCapsule extends StatelessWidget {
  const AppHeaderCapsule({
    super.key,
    required this.children,
  });

  final List<Widget> children;

  @override
  Widget build(BuildContext context) {
    final dark = _isDark(context);
    return Container(
      padding: const EdgeInsets.all(2),
      decoration: BoxDecoration(
        color: dark
            ? const Color(0xEB1E293B)
            : Colors.white.withValues(alpha: .94),
        borderRadius: BorderRadius.circular(999),
        border: Border.all(
          color: dark ? const Color(0xFF334155) : const Color(0xFFDBE3EE),
        ),
        boxShadow: [
          BoxShadow(
            color: dark ? const Color(0x33000000) : const Color(0x0D0F172A),
            blurRadius: 8,
            offset: const Offset(0, 2),
          ),
        ],
      ),
      child: Row(
        mainAxisSize: MainAxisSize.min,
        children: [
          for (var i = 0; i < children.length; i++) ...[
            if (i > 0) const SizedBox(width: 2),
            children[i],
          ],
        ],
      ),
    );
  }
}

/// Tombol refresh ringkas 32px di dalam [AppHeaderCapsule] (mengikuti PWA ab97d563).
class AppHeaderRefreshButton extends StatelessWidget {
  const AppHeaderRefreshButton({
    super.key,
    required this.onPressed,
    this.loading = false,
    this.tooltip = 'Muat ulang',
  });

  final VoidCallback? onPressed;
  final bool loading;
  final String tooltip;

  @override
  Widget build(BuildContext context) {
    final dark = _isDark(context);
    final fg = dark ? const Color(0xFFE2E8F0) : kTaskDark;
    return Tooltip(
      message: tooltip,
      child: Material(
        color: Colors.transparent,
        shape: const CircleBorder(),
        child: InkWell(
          customBorder: const CircleBorder(),
          onTap: loading ? null : onPressed,
          child: SizedBox(
            width: 32,
            height: 32,
            child: Center(
              child: loading
                  ? SizedBox(
                      width: 15,
                      height: 15,
                      child: CircularProgressIndicator(
                        strokeWidth: 2,
                        color: fg,
                      ),
                    )
                  : Icon(Icons.refresh_rounded, size: 18, color: fg),
            ),
          ),
        ),
      ),
    );
  }
}

/// Avatar/logo cabang ringkas 32px dengan chevron kecil (mengikuti PWA 13beb9f9 & a0c89ae0).
class AppHeaderBranchAvatar extends StatelessWidget {
  const AppHeaderBranchAvatar({
    super.key,
    required this.label,
    this.logoUrl,
    this.onTap,
    this.showChevron = true,
    this.tooltip = 'Pilih toko/gudang',
  });

  final String label;
  final String? logoUrl;
  final VoidCallback? onTap;
  final bool showChevron;
  final String tooltip;

  @override
  Widget build(BuildContext context) {
    final dark = _isDark(context);
    final fallback = Container(
      width: 32,
      height: 32,
      decoration: const BoxDecoration(
        color: kTaskDark,
        shape: BoxShape.circle,
      ),
      alignment: Alignment.center,
      child: Text(
        appInitial(label),
        style: const TextStyle(
          fontSize: 11,
          fontWeight: FontWeight.w800,
          color: Colors.white,
        ),
      ),
    );
    final avatar = (logoUrl != null && logoUrl!.trim().isNotEmpty)
        ? ClipOval(
            child: Image.network(
              logoUrl!,
              width: 32,
              height: 32,
              fit: BoxFit.cover,
              cacheWidth: 96,
              errorBuilder: (_, __, ___) => fallback,
            ),
          )
        : fallback;

    return Tooltip(
      message: tooltip,
      child: Material(
        color: Colors.transparent,
        shape: const CircleBorder(),
        child: InkWell(
          customBorder: const CircleBorder(),
          onTap: onTap,
          child: SizedBox(
            width: 34,
            height: 34,
            child: Stack(
              clipBehavior: Clip.none,
              alignment: Alignment.center,
              children: [
                avatar,
                if (showChevron)
                  Positioned(
                    right: -1,
                    bottom: -1,
                    child: Container(
                      width: 14,
                      height: 14,
                      decoration: BoxDecoration(
                        color: dark ? const Color(0xFF1E293B) : Colors.white,
                        shape: BoxShape.circle,
                        border: Border.all(
                          color: dark
                              ? const Color(0xFF475569)
                              : const Color(0xFFCBD5E1),
                        ),
                      ),
                      child: Icon(
                        Icons.keyboard_arrow_down_rounded,
                        size: 11,
                        color: dark ? const Color(0xFFE2E8F0) : kTaskDark,
                      ),
                    ),
                  ),
              ],
            ),
          ),
        ),
      ),
    );
  }
}

/// Tombol lonceng riwayat notifikasi dengan popover kartu (mengikuti PWA 118d6a91).
class AppNotificationHistoryButton extends StatelessWidget {
  const AppNotificationHistoryButton({
    super.key,
    this.onDarkBar = false,
  });

  final bool onDarkBar;

  String _hhMm(DateTime dt) {
    final h = dt.hour.toString().padLeft(2, '0');
    final m = dt.minute.toString().padLeft(2, '0');
    return '$h:$m';
  }

  Future<void> _openPopover(BuildContext context) async {
    AppNotificationHistory.markAllRead();
    await showDialog<void>(
      context: context,
      barrierColor: const Color(0x330F172A),
      builder: (dialogCtx) => Dialog(
        insetPadding: const EdgeInsets.fromLTRB(16, 68, 16, 24),
        alignment: Alignment.topRight,
        shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(18)),
        child: ConstrainedBox(
          constraints: const BoxConstraints(maxWidth: 360, maxHeight: 420),
          child: ValueListenableBuilder<List<AppNotificationEntry>>(
            valueListenable: AppNotificationHistory.entries,
            builder: (ctx, list, _) => Column(
              mainAxisSize: MainAxisSize.min,
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                Padding(
                  padding: const EdgeInsets.fromLTRB(16, 14, 8, 8),
                  child: Row(
                    children: [
                      const Expanded(
                        child: AppEyebrow(
                          'Riwayat Notifikasi',
                          padding: EdgeInsets.zero,
                        ),
                      ),
                      if (list.isNotEmpty)
                        TextButton(
                          onPressed: AppNotificationHistory.clear,
                          style: TextButton.styleFrom(
                            minimumSize: const Size(0, 32),
                            padding: const EdgeInsets.symmetric(
                                horizontal: 8, vertical: 4),
                          ),
                          child: const Text('Hapus'),
                        ),
                      IconButton(
                        tooltip: 'Tutup',
                        onPressed: () => Navigator.pop(dialogCtx),
                        icon: const Icon(Icons.close_rounded, size: 18),
                      ),
                    ],
                  ),
                ),
                const Divider(height: 1),
                if (list.isEmpty)
                  Padding(
                    padding: const EdgeInsets.all(24),
                    child: Column(
                      mainAxisSize: MainAxisSize.min,
                      children: [
                        Icon(Icons.notifications_none_rounded,
                            size: 32, color: taskMuted(ctx)),
                        const SizedBox(height: 8),
                        Text(
                          'Belum ada notifikasi pada sesi ini.',
                          textAlign: TextAlign.center,
                          style: TextStyle(
                            fontSize: TaskTypography.secondary,
                            color: taskMuted(ctx),
                          ),
                        ),
                      ],
                    ),
                  )
                else
                  Flexible(
                    child: ListView.separated(
                      shrinkWrap: true,
                      padding: const EdgeInsets.symmetric(vertical: 6),
                      itemCount: list.length,
                      separatorBuilder: (_, __) => const Divider(height: 1),
                      itemBuilder: (ctx, i) {
                        final entry = list[i];
                        final style = _toastStyle(ctx, entry.kind);
                        return Padding(
                          padding: const EdgeInsets.symmetric(
                              horizontal: 14, vertical: 10),
                          child: Row(
                            crossAxisAlignment: CrossAxisAlignment.start,
                            children: [
                              Container(
                                width: 24,
                                height: 24,
                                margin: const EdgeInsets.only(top: 1),
                                decoration: BoxDecoration(
                                  color: style.iconBg,
                                  shape: BoxShape.circle,
                                ),
                                child: Icon(style.icon,
                                    size: 13, color: Colors.white),
                              ),
                              const SizedBox(width: 10),
                              Expanded(
                                child: Column(
                                  crossAxisAlignment: CrossAxisAlignment.start,
                                  children: [
                                    if (entry.title != null &&
                                        entry.title!.trim().isNotEmpty)
                                      Text(
                                        entry.title!,
                                        style: TextStyle(
                                          fontSize: TaskTypography.label,
                                          fontWeight: FontWeight.w700,
                                          color: ink(ctx),
                                        ),
                                      ),
                                    Text(
                                      entry.message,
                                      style: TextStyle(
                                        fontSize: TaskTypography.secondary,
                                        color: ink(ctx),
                                      ),
                                    ),
                                  ],
                                ),
                              ),
                              const SizedBox(width: 6),
                              Text(
                                _hhMm(entry.timestamp),
                                style: TextStyle(
                                  fontSize: TaskTypography.micro,
                                  color: taskMuted(ctx),
                                  fontFeatures: const [
                                    FontFeature.tabularFigures()
                                  ],
                                ),
                              ),
                            ],
                          ),
                        );
                      },
                    ),
                  ),
              ],
            ),
          ),
        ),
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    final fg = onDarkBar
        ? Colors.white
        : (_isDark(context) ? const Color(0xFFE2E8F0) : kTaskDark);
    return ValueListenableBuilder<int>(
      valueListenable: AppNotificationHistory.unreadCount,
      builder: (context, count, _) => Tooltip(
        message: 'Riwayat notifikasi',
        child: Material(
          color: Colors.transparent,
          shape: const CircleBorder(),
          child: InkWell(
            customBorder: const CircleBorder(),
            onTap: () => _openPopover(context),
            child: SizedBox(
              width: 40,
              height: 40,
              child: Stack(
                alignment: Alignment.center,
                children: [
                  Icon(Icons.notifications_none_rounded, size: 20, color: fg),
                  if (count > 0)
                    Positioned(
                      right: 6,
                      top: 6,
                      child: Container(
                        padding: const EdgeInsets.symmetric(horizontal: 4),
                        constraints:
                            const BoxConstraints(minWidth: 15, minHeight: 15),
                        decoration: BoxDecoration(
                          color: const Color(0xFFE11D48),
                          borderRadius: BorderRadius.circular(999),
                        ),
                        alignment: Alignment.center,
                        child: Text(
                          count > 9 ? '9+' : '$count',
                          style: const TextStyle(
                            fontSize: 9,
                            fontWeight: FontWeight.w800,
                            color: Colors.white,
                            height: 1.1,
                          ),
                        ),
                      ),
                    ),
                ],
              ),
            ),
          ),
        ),
      ),
    );
  }
}

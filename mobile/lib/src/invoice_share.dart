// ignore_for_file: prefer_const_constructors

import 'dart:io';
import 'dart:math' as math;
import 'dart:ui' as ui;

import 'package:flutter/material.dart';
import 'package:flutter/rendering.dart';
import 'package:path_provider/path_provider.dart';
import 'package:share_plus/share_plus.dart';

import 'format.dart';

/// Satu baris barang pada invoice yang dibagikan.
class InvoiceLine {
  const InvoiceLine({
    required this.name,
    this.variant = '',
    required this.qty,
    required this.price,
    required this.subtotal,
  });

  final String name;
  final String variant;
  final int qty;
  final double price;
  final double subtotal;
}

/// Data invoice gambar (tagihan). Nomor invoice berasal dari reservasi server
/// supaya nomor pada gambar sama dengan nomor transaksi sebenarnya.
class InvoicePayload {
  const InvoicePayload({
    required this.storeName,
    required this.storeAddress,
    required this.storePhones,
    required this.invoiceNo,
    required this.dateText,
    required this.cashier,
    required this.customerLabel,
    this.customerName,
    this.customerPhone,
    this.customerAddress,
    this.expedition,
    required this.items,
    required this.subtotal,
    required this.discount,
    required this.total,
    this.storeLogoUrl,
    this.instagram,
    this.note,
  });

  final String storeName;
  final String storeAddress;
  final List<String> storePhones;

  /// URL logo kepala invoice (opsional). Bila kosong/gagal dimuat, kepala
  /// invoice memakai inisial nama toko.
  final String? storeLogoUrl;
  final String invoiceNo;
  final String dateText;
  final String cashier;
  final String customerLabel;

  /// Data pengiriman pelanggan untuk blok PENGIRIMAN di kaki invoice.
  /// Blok hanya dicetak bila salah satu dari expedition/phone/address terisi.
  final String? customerName;
  final String? customerPhone;
  final String? customerAddress;
  final String? expedition;
  final List<InvoiceLine> items;
  final double subtotal;
  final double discount;
  final double total;
  final String? instagram;
  final String? note;
}

/// Toko "BASIK" tampil tanpa tulisan ANYOSTORE; toko lain tetap memakai
/// ANYOSTORE sebagai nama utama dan nama toko sebagai subjudul.
bool invoiceShowsBrand(String storeName) =>
    !storeName.toUpperCase().contains('BASIK');

/// Instagram hanya untuk toko BASIK.
String? invoiceInstagram(String storeName, [String storeAddress = '']) {
  final name = storeName.toUpperCase();
  final address = storeAddress.toUpperCase();
  if (name.contains('BASIK')) return '@basik.pgmta';
  if (name.contains('BLOK B') ||
      name.contains('TOKO B') ||
      address.contains('BLOK B')) {
    return '@anyostore';
  }
  return null;
}

/// Rekening transfer yang tampil di bawah total.
const invoiceBankAccounts = <({String bank, String number})>[
  (bank: 'BCA', number: '0042813603'),
  (bank: 'MANDIRI', number: '1640000929465'),
];
const invoiceBankHolder = 'Miftahul Fauzan';
const invoiceBankNote = 'Jika sudah transfer mohon konfirmasinya ya ka';

/// Uang pada invoice memakai spasi setelah Rp agar angka sejajar rapi.
String invoiceMoney(num value) => 'Rp ${fmtRp(value).replaceFirst('Rp', '')}';

/// Lebar logis invoice; ditangkap pada pixel ratio 2 sehingga keluar 1080 px.
const double invoiceLogicalWidth = 540;

/// Hasil gambar selalu 3:4 (lebar 3, tinggi 4). Bila isi invoice lebih pendek,
/// sisa bawah diisi putih; bila lebih panjang, tinggi mengikuti isi.
const double invoiceOutputWidth = 1080;
const double invoiceOutputHeight = 1440;

/// Bagian invoice yang dirender. Dipisah supaya blok rekening + kaki bisa
/// diletakkan di tengah sisa ruang kanvas 3:4.
enum InvoicePart { all, body, footer }

class InvoiceImage extends StatelessWidget {
  const InvoiceImage(
      {super.key, required this.payload, this.part = InvoicePart.all});

  final InvoicePayload payload;
  final InvoicePart part;

  @override
  Widget build(BuildContext context) {
    const denim = Color(0xFF1E3A5F);
    const inkColor = Color(0xFF0F172A);
    const muted = Color(0xFF64748B);
    const line = Color(0xFFE2E8F0);
    const paper = Color(0xFFFFFFFF);

    final showBrand = invoiceShowsBrand(payload.storeName);
    final totalQty = payload.items.fold<int>(0, (sum, item) => sum + item.qty);
    final initial = payload.storeName.trim().isEmpty
        ? 'A'
        : payload.storeName.trim().characters.first.toUpperCase();

    Widget meta(String label, String value) => Padding(
          padding: const EdgeInsets.only(bottom: 7),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Text(label.toUpperCase(),
                  style: const TextStyle(
                      fontSize: 9,
                      letterSpacing: .8,
                      fontWeight: FontWeight.w800,
                      color: muted)),
              const SizedBox(height: 1),
              Text(value,
                  style: const TextStyle(
                      fontSize: 12.5,
                      fontWeight: FontWeight.w700,
                      color: inkColor)),
            ],
          ),
        );

    Widget summaryRow(String label, String value, {bool bold = false}) =>
        Padding(
          padding: const EdgeInsets.symmetric(vertical: 2),
          child: Row(
            children: [
              Text(label,
                  style: TextStyle(
                      fontSize: 12,
                      color: bold ? denim : const Color(0xFF475569),
                      fontWeight: bold ? FontWeight.w800 : FontWeight.w500)),
              const Spacer(),
              Text(value,
                  style: TextStyle(
                      fontSize: bold ? 14 : 12,
                      color: bold ? denim : inkColor,
                      fontWeight: bold ? FontWeight.w800 : FontWeight.w600)),
            ],
          ),
        );

    final shippingName = payload.customerName?.trim() ?? '';
    final shippingPhone = payload.customerPhone?.trim() ?? '';
    final shippingAddress = payload.customerAddress?.trim() ?? '';
    final shippingExpedition = payload.expedition?.trim() ?? '';
    final hasShipping = shippingExpedition.isNotEmpty ||
        shippingPhone.isNotEmpty ||
        shippingAddress.isNotEmpty;

    Widget shippingRow(String label, String value, {int maxLines = 1}) =>
        Padding(
          padding: const EdgeInsets.only(top: 5),
          child: Row(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              SizedBox(
                width: 66,
                child: Text(label.toUpperCase(),
                    style: const TextStyle(
                        fontSize: 8,
                        letterSpacing: .6,
                        fontWeight: FontWeight.w800,
                        color: muted)),
              ),
              const SizedBox(width: 8),
              Expanded(
                child: Text(value,
                    maxLines: maxLines,
                    overflow: TextOverflow.ellipsis,
                    style: const TextStyle(
                        fontSize: 10.5,
                        height: 1.4,
                        fontWeight: FontWeight.w700,
                        color: inkColor)),
              ),
            ],
          ),
        );

    Widget contactLine(InvoiceBrandIcon brand, String text) => Padding(
          padding: const EdgeInsets.only(bottom: 5),
          child: Row(
            mainAxisSize: MainAxisSize.min,
            children: [
              SizedBox(
                width: 16,
                height: 16,
                child: Center(
                  child: InvoiceBrandIconWidget(
                      brand: brand, size: 14, color: const Color(0xF2FFFFFF)),
                ),
              ),
              const SizedBox(width: 7),
              Text(text,
                  style: const TextStyle(
                      fontSize: 10.5,
                      height: 1.2,
                      fontWeight: FontWeight.w700,
                      color: Color(0xF2FFFFFF))),
            ],
          ),
        );

    Widget logoBox() {
      final url = payload.storeLogoUrl?.trim() ?? '';
      final placeholder = SizedBox(
        key: const ValueKey('invoice-logo-initial'),
        width: 44,
        height: 44,
        child: Center(
          child: Text(initial,
              style: const TextStyle(
                  fontSize: 23, fontWeight: FontWeight.w900, color: denim)),
        ),
      );
      return Container(
        key: const ValueKey('invoice-logo'),
        width: 44,
        height: 44,
        clipBehavior: Clip.antiAlias,
        alignment: Alignment.center,
        decoration: BoxDecoration(
            color: Colors.white, borderRadius: BorderRadius.circular(12)),
        child: url.isEmpty
            ? placeholder
            : Image.network(
                url,
                width: 44,
                height: 44,
                fit: BoxFit.cover,
                // Logo yang gagal dimuat tidak boleh menggagalkan invoice.
                errorBuilder: (_, __, ___) => placeholder,
              ),
      );
    }

    final bodyChildren = <Widget>[
      // ===== Kepala: kiri logo + nama toko + alamat, kanan kontak =====
      Container(
        color: denim,
        padding: const EdgeInsets.fromLTRB(20, 18, 20, 18),
        child: Row(
          crossAxisAlignment: CrossAxisAlignment.center,
          children: [
            Expanded(
              child: Row(
                crossAxisAlignment: CrossAxisAlignment.center,
                children: [
                  logoBox(),
                  const SizedBox(width: 10),
                  Expanded(
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      mainAxisSize: MainAxisSize.min,
                      children: [
                        if (showBrand)
                          const Text('ANYOSTORE',
                              style: TextStyle(
                                  fontSize: 16,
                                  height: 1.15,
                                  fontWeight: FontWeight.w900,
                                  letterSpacing: .3,
                                  color: Colors.white)),
                        Text(
                            showBrand
                                ? payload.storeName.toUpperCase()
                                : payload.storeName,
                            style: TextStyle(
                                fontSize: showBrand ? 9 : 18,
                                height: 1.2,
                                fontWeight: FontWeight.w900,
                                letterSpacing: showBrand ? 1.6 : .1,
                                color: showBrand
                                    ? const Color(0xCCFFFFFF)
                                    : Colors.white)),
                        if (payload.storeAddress.trim().isNotEmpty) ...[
                          const SizedBox(height: 3),
                          Text(payload.storeAddress.trim(),
                              maxLines: 3,
                              overflow: TextOverflow.ellipsis,
                              style: const TextStyle(
                                  fontSize: 10.5,
                                  height: 1.35,
                                  fontWeight: FontWeight.w600,
                                  color: Color(0xE0FFFFFF))),
                        ],
                      ],
                    ),
                  ),
                ],
              ),
            ),
            const SizedBox(width: 10),
            Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              mainAxisSize: MainAxisSize.min,
              children: [
                for (final phone in payload.storePhones)
                  contactLine(InvoiceBrandIcon.whatsapp, phone),
                if (payload.instagram != null)
                  contactLine(InvoiceBrandIcon.instagram, payload.instagram!),
              ],
            ),
          ],
        ),
      ),

      // ===== Baris dokumen =====
      Container(
        padding: const EdgeInsets.fromLTRB(20, 11, 20, 11),
        decoration: const BoxDecoration(
            border: Border(bottom: BorderSide(color: line))),
        child: Row(
          children: [
            const Text('INVOICE',
                style: TextStyle(
                    fontSize: 12,
                    letterSpacing: 2.4,
                    fontWeight: FontWeight.w800,
                    color: denim)),
            const Spacer(),
            Text(payload.invoiceNo,
                style: const TextStyle(
                    fontSize: 12.5,
                    fontWeight: FontWeight.w800,
                    color: inkColor)),
          ],
        ),
      ),

      // ===== Meta =====
      Container(
        padding: const EdgeInsets.fromLTRB(20, 12, 20, 5),
        decoration: const BoxDecoration(
            border: Border(bottom: BorderSide(color: line))),
        child: Row(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Expanded(child: meta('Tanggal', payload.dateText)),
            Expanded(child: meta('Kasir', payload.cashier)),
            Expanded(child: meta('Pelanggan', payload.customerLabel)),
            Expanded(child: meta('Status', 'Tagihan')),
          ],
        ),
      ),

      // ===== Item =====
      Padding(
        padding: const EdgeInsets.fromLTRB(20, 10, 20, 0),
        child: Row(
          children: const [
            SizedBox(
                width: 32,
                child: Text('NO.',
                    style: TextStyle(
                        fontSize: 9,
                        letterSpacing: .8,
                        fontWeight: FontWeight.w800,
                        color: muted))),
            Expanded(
                child: Text('BARANG',
                    style: TextStyle(
                        fontSize: 9,
                        letterSpacing: .8,
                        fontWeight: FontWeight.w800,
                        color: muted))),
            SizedBox(
                width: 120,
                child: Text('HARGA/PCS',
                    style: TextStyle(
                        fontSize: 9,
                        letterSpacing: .8,
                        fontWeight: FontWeight.w800,
                        color: muted))),
            SizedBox(width: 10),
            SizedBox(
                width: 34,
                child: Text('QTY',
                    textAlign: TextAlign.center,
                    style: TextStyle(
                        fontSize: 9,
                        letterSpacing: .8,
                        fontWeight: FontWeight.w800,
                        color: muted))),
            SizedBox(width: 10),
            SizedBox(
                width: 104,
                child: Text('JUMLAH',
                    textAlign: TextAlign.right,
                    style: TextStyle(
                        fontSize: 9,
                        letterSpacing: .8,
                        fontWeight: FontWeight.w800,
                        color: muted))),
          ],
        ),
      ),
      Container(
          margin: const EdgeInsets.symmetric(horizontal: 20),
          height: 1,
          color: line),
      ...payload.items.asMap().entries.map((entry) {
        final item = entry.value;
        return Padding(
          padding: const EdgeInsets.symmetric(horizontal: 20, vertical: 8),
          child: Row(
            crossAxisAlignment: CrossAxisAlignment.center,
            children: [
              SizedBox(
                  width: 32,
                  child: Text('${entry.key + 1}.',
                      style: const TextStyle(fontSize: 11, color: inkColor))),
              Expanded(
                child: Text(item.name,
                    maxLines: 1,
                    overflow: TextOverflow.ellipsis,
                    style: const TextStyle(
                        fontSize: 12.5,
                        fontWeight: FontWeight.w700,
                        color: inkColor)),
              ),
              SizedBox(
                  width: 120,
                  child: Text(
                      item.price > 0 ? '${invoiceMoney(item.price)}/pcs' : '-',
                      style: const TextStyle(fontSize: 10, color: inkColor))),
              const SizedBox(width: 10),
              SizedBox(
                  width: 34,
                  child: Text('${item.qty}',
                      textAlign: TextAlign.center,
                      style: const TextStyle(fontSize: 12.5, color: inkColor))),
              const SizedBox(width: 10),
              SizedBox(
                  width: 104,
                  child: Text(invoiceMoney(item.subtotal),
                      textAlign: TextAlign.right,
                      style: const TextStyle(
                          fontSize: 12.5,
                          fontWeight: FontWeight.w700,
                          color: inkColor))),
            ],
          ),
        );
      }),

      // ===== Ringkasan =====
      Container(
        margin: const EdgeInsets.fromLTRB(20, 8, 20, 0),
        padding: const EdgeInsets.only(top: 8),
        decoration:
            const BoxDecoration(border: Border(top: BorderSide(color: line))),
        child: Column(
          children: [
            summaryRow('Total Qty', '$totalQty pcs'),
            summaryRow('Subtotal', invoiceMoney(payload.subtotal)),
            if (payload.discount > 0)
              summaryRow('Diskon', '-${invoiceMoney(payload.discount)}'),
            Container(
              margin: const EdgeInsets.symmetric(vertical: 6),
              padding: const EdgeInsets.symmetric(horizontal: 11, vertical: 9),
              decoration: BoxDecoration(
                  color: const Color(0xFFEEF3FB),
                  borderRadius: BorderRadius.circular(9)),
              child: Row(
                children: [
                  const Text('Total',
                      style: TextStyle(
                          fontSize: 14.5,
                          fontWeight: FontWeight.w800,
                          color: denim)),
                  const SizedBox(width: 12),
                  Expanded(
                    child: FittedBox(
                      fit: BoxFit.scaleDown,
                      alignment: Alignment.centerRight,
                      child: Text(invoiceMoney(payload.total),
                          style: const TextStyle(
                              fontSize: 20,
                              fontWeight: FontWeight.w900,
                              color: denim)),
                    ),
                  ),
                ],
              ),
            ),
          ],
        ),
      ),
      if (payload.note?.trim().isNotEmpty ?? false)
        Container(
          margin: const EdgeInsets.fromLTRB(20, 10, 20, 0),
          padding: const EdgeInsets.fromLTRB(11, 9, 11, 10),
          decoration: BoxDecoration(
              color: const Color(0xFFF8FAFC),
              border: Border.all(color: line),
              borderRadius: BorderRadius.circular(9)),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              const Text('CATATAN',
                  style: TextStyle(
                      fontSize: 8,
                      letterSpacing: 1.4,
                      fontWeight: FontWeight.w800,
                      color: denim)),
              const SizedBox(height: 3),
              Text(payload.note!.trim(),
                  maxLines: 4,
                  overflow: TextOverflow.ellipsis,
                  style: const TextStyle(
                      fontSize: 10.5, height: 1.5, color: Color(0xFF334155))),
            ],
          ),
        ),
    ];

    final footerChildren = <Widget>[
      // ===== Rekening =====
      Container(
        margin: const EdgeInsets.fromLTRB(20, 10, 20, 0),
        padding: const EdgeInsets.fromLTRB(13, 11, 13, 12),
        decoration: BoxDecoration(
          color: const Color(0xFFF8FAFC),
          border: Border.all(color: line),
          borderRadius: BorderRadius.circular(10),
        ),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            const Text('REKENING',
                style: TextStyle(
                    fontSize: 10,
                    letterSpacing: 1,
                    fontWeight: FontWeight.w800,
                    color: denim)),
            const SizedBox(height: 5),
            for (final account in invoiceBankAccounts)
              Padding(
                padding: const EdgeInsets.symmetric(vertical: 2),
                child: Row(
                  children: [
                    Container(
                      width: 12,
                      height: 12,
                      decoration: BoxDecoration(
                        color: Colors.white,
                        border: Border.all(color: muted, width: 1.4),
                        borderRadius: BorderRadius.circular(3),
                      ),
                    ),
                    const SizedBox(width: 8),
                    SizedBox(
                      width: 72,
                      child: Text(account.bank,
                          style: const TextStyle(
                              fontSize: 11.5,
                              fontWeight: FontWeight.w800,
                              color: Color(0xFF334155))),
                    ),
                    Text(account.number,
                        style: const TextStyle(
                            fontSize: 11.5,
                            fontWeight: FontWeight.w700,
                            letterSpacing: .2,
                            color: inkColor)),
                  ],
                ),
              ),
            const SizedBox(height: 4),
            const Text('a.n $invoiceBankHolder',
                style: TextStyle(
                    fontSize: 11,
                    fontWeight: FontWeight.w800,
                    color: inkColor)),
            const SizedBox(height: 3),
            const Text(invoiceBankNote,
                style: TextStyle(
                    fontSize: 10.5, height: 1.4, color: Color(0xFF475569))),
          ],
        ),
      ),

      // ===== Pengiriman (hanya bila data pelanggan tersedia) =====
      if (hasShipping)
        Container(
          margin: const EdgeInsets.fromLTRB(20, 10, 20, 0),
          padding: const EdgeInsets.fromLTRB(13, 10, 13, 12),
          decoration: BoxDecoration(
            color: const Color(0xFFF8FAFC),
            border: Border.all(color: line),
            borderRadius: BorderRadius.circular(10),
          ),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Row(
                children: [
                  const Text('PENGIRIMAN',
                      style: TextStyle(
                          fontSize: 10,
                          letterSpacing: 1,
                          fontWeight: FontWeight.w800,
                          color: denim)),
                  const Spacer(),
                  if (shippingExpedition.isNotEmpty)
                    Container(
                      padding: const EdgeInsets.symmetric(
                          horizontal: 8, vertical: 3),
                      decoration: BoxDecoration(
                        color: const Color(0xFFEEF3FB),
                        borderRadius: BorderRadius.circular(6),
                      ),
                      child: Text(shippingExpedition.toUpperCase(),
                          style: const TextStyle(
                              fontSize: 9.5,
                              fontWeight: FontWeight.w800,
                              color: denim)),
                    ),
                ],
              ),
              if (shippingName.isNotEmpty)
                shippingRow('Penerima', shippingName),
              if (shippingPhone.isNotEmpty)
                shippingRow('No. HP', shippingPhone),
              if (shippingAddress.isNotEmpty)
                shippingRow('Alamat', shippingAddress, maxLines: 3),
            ],
          ),
        ),

      // ===== Kaki =====
      Padding(
        padding: const EdgeInsets.fromLTRB(20, 12, 20, 16),
        child: const Column(
          children: [
            Text('Terima kasih sudah berbelanja',
                style: TextStyle(
                    fontSize: 11.5, fontWeight: FontWeight.w800, color: denim)),
            SizedBox(height: 6),
            Text('cek produk kami lainnya grosir.anyostore.id · v8',
                style: TextStyle(
                    fontSize: 10,
                    letterSpacing: .3,
                    fontWeight: FontWeight.w800,
                    color: denim)),
          ],
        ),
      ),
    ];

    final children = switch (part) {
      InvoicePart.body => bodyChildren,
      InvoicePart.footer => footerChildren,
      InvoicePart.all => [...bodyChildren, ...footerChildren],
    };
    return Container(
      width: invoiceLogicalWidth,
      color: paper,
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        mainAxisSize: MainAxisSize.min,
        children: children,
      ),
    );
  }
}

/// Render invoice menjadi PNG (3:4) lalu bagikan lewat share sheet sistem.
/// Isi (header sampai total) dicetak di atas; blok rekening + kaki diletakkan
/// di tengah sisa ruang kosong supaya hasilnya tidak menggantung di atas.
Future<void> shareInvoiceImage(BuildContext context, InvoicePayload payload,
    {bool paidWatermark = false}) async {
  final bodyKey = GlobalKey();
  final footerKey = GlobalKey();
  // Logo harus selesai diunduh sebelum batas render ditangkap; kalau gagal,
  // inisial toko yang dipakai (invoice tetap terkirim).
  final logoUrl = payload.storeLogoUrl?.trim() ?? '';
  if (logoUrl.isNotEmpty) {
    try {
      await precacheImage(NetworkImage(logoUrl), context);
    } catch (_) {}
    if (!context.mounted) return;
  }
  final overlay = Overlay.of(context, rootOverlay: true);
  late OverlayEntry entry;
  entry = OverlayEntry(
    builder: (_) => Positioned(
      left: -1400,
      top: 0,
      child: Material(
        color: Colors.white,
        child: Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            RepaintBoundary(
                key: bodyKey,
                child: InvoiceImage(payload: payload, part: InvoicePart.body)),
            RepaintBoundary(
                key: footerKey,
                child:
                    InvoiceImage(payload: payload, part: InvoicePart.footer)),
          ],
        ),
      ),
    ),
  );

  overlay.insert(entry);
  try {
    await WidgetsBinding.instance.endOfFrame;
    await Future<void>.delayed(const Duration(milliseconds: 30));
    final bodyBoundary =
        bodyKey.currentContext?.findRenderObject() as RenderRepaintBoundary?;
    final footerBoundary =
        footerKey.currentContext?.findRenderObject() as RenderRepaintBoundary?;
    if (bodyBoundary == null || footerBoundary == null) return;
    final body = await bodyBoundary.toImage(pixelRatio: 2);
    final footer = await footerBoundary.toImage(pixelRatio: 2);

    final height = math.max<double>(
        invoiceOutputHeight, (body.height + footer.height + 96).toDouble());
    final recorder = ui.PictureRecorder();
    final canvas = Canvas(recorder);
    canvas.drawRect(
      Rect.fromLTWH(0, 0, invoiceOutputWidth, height),
      Paint()..color = Colors.white,
    );
    canvas.drawImage(body, Offset.zero, Paint());
    final free = height - body.height - footer.height;
    final footerTop = body.height + math.max<double>(48, free / 2);
    canvas.drawImage(footer, Offset(0, footerTop), Paint());
    if (paidWatermark) {
      final watermark = TextPainter(
        text: const TextSpan(
          text: 'PAID / LUNAS',
          style: TextStyle(
            color: Color(0x291E3A5F),
            fontSize: 66,
            fontWeight: FontWeight.w900,
            letterSpacing: 2,
          ),
        ),
        textAlign: TextAlign.center,
        textDirection: TextDirection.ltr,
      )..layout(maxWidth: invoiceOutputWidth);
      canvas.save();
      canvas.translate(invoiceOutputWidth / 2, height / 2);
      canvas.rotate(-math.pi / 12);
      watermark.paint(
          canvas, Offset(-watermark.width / 2, -watermark.height / 2));
      canvas.restore();
    }

    final composed = await recorder
        .endRecording()
        .toImage(invoiceOutputWidth.toInt(), height.toInt());
    final data = await composed.toByteData(format: ui.ImageByteFormat.png);
    if (data == null) return;

    final directory = await getTemporaryDirectory();
    final safeNumber =
        payload.invoiceNo.replaceAll(RegExp(r'[^A-Za-z0-9-]'), '');
    // Nama file unik per share: aplikasi tujuan (WhatsApp/Telegram) bisa
    // menyimpan pratinjau lama bila path-nya sama persis.
    final stamp = DateTime.now().millisecondsSinceEpoch;
    final file = File('${directory.path}/invoice-$safeNumber-$stamp.png');
    await file.writeAsBytes(data.buffer.asUint8List(), flush: true);
    await Share.shareXFiles([XFile(file.path)],
        subject: 'Invoice ${payload.invoiceNo}');
  } finally {
    entry.remove();
  }
}

/// Label tipe harga pelanggan.
String invoiceCustomerTierLabel(Object? tier) {
  switch ('$tier') {
    case 'semi_grosir':
      return 'Semi Grosir';
    case 'grosir_seri':
      return 'Grosir Seri';
    default:
      return 'Reguler';
  }
}

/// Tanggal invoice: 10 Nov 2026 (tanpa jam).
String invoiceDateText(Object? raw) {
  const months = [
    'Jan',
    'Feb',
    'Mar',
    'Apr',
    'Mei',
    'Jun',
    'Jul',
    'Agu',
    'Sep',
    'Okt',
    'Nov',
    'Des'
  ];
  final text = '${raw ?? ''}'.trim();
  final parsed = DateTime.tryParse(text);
  if (parsed == null) return '-';
  final wib = RegExp(r'^\d{4}-\d{2}-\d{2}$').hasMatch(text)
      ? parsed
      : parsed.toUtc().add(const Duration(hours: 7));
  return '${wib.day} ${months[wib.month - 1]} ${wib.year}';
}

/// Ikon merek pada header invoice (digambar sendiri agar bentuknya mirip logo
/// asli, bukan ikon generik).
enum InvoiceBrandIcon { whatsapp, instagram }

class InvoiceBrandIconWidget extends StatelessWidget {
  const InvoiceBrandIconWidget({
    super.key,
    required this.brand,
    this.size = 12,
    this.color = Colors.white,
  });

  final InvoiceBrandIcon brand;
  final double size;
  final Color color;

  @override
  Widget build(BuildContext context) {
    return SizedBox(
      width: size,
      height: size,
      child:
          CustomPaint(painter: _BrandIconPainter(brand: brand, color: color)),
    );
  }
}

class _BrandIconPainter extends CustomPainter {
  _BrandIconPainter({required this.brand, required this.color});

  final InvoiceBrandIcon brand;
  final Color color;

  @override
  void paint(Canvas canvas, Size size) {
    // Digambar pada grid 24x24 lalu diskalakan, supaya kedua ikon punya
    // ukuran optik dan titik tengah yang sama (tidak terlihat miring).
    final unit = size.width / 24;
    canvas.save();
    canvas.scale(
        unit.clamp(0.01, double.infinity), unit.clamp(0.01, double.infinity));

    // Kedua ikon memakai kotak optik sama: 20 dari 24 grid (2..22),
    // sehingga ukuran & titik tengahnya identik -> sejajar antar baris.
    if (brand == InvoiceBrandIcon.whatsapp) {
      final waPath = Path()
        ..fillType = PathFillType.evenOdd
        // Outer speech bubble
        ..moveTo(12.04, 2)
        ..cubicTo(6.58, 2, 2.13, 6.45, 2.13, 11.91)
        ..cubicTo(2.13, 13.66, 2.59, 15.36, 3.45, 16.86)
        ..lineTo(2.05, 22)
        ..lineTo(7.3, 20.62)
        ..cubicTo(8.75, 21.41, 10.38, 21.83, 12.04, 21.83)
        ..cubicTo(17.5, 21.83, 21.95, 17.38, 21.95, 11.92)
        ..cubicTo(21.95, 9.27, 20.92, 6.78, 19.05, 4.91)
        ..cubicTo(17.18, 3.03, 14.69, 2, 12.04, 2)
        ..close()
        // Inner cutout
        ..moveTo(12.05, 20.15)
        ..cubicTo(10.57, 20.15, 9.11, 19.75, 7.84, 19)
        ..lineTo(7.54, 18.82)
        ..lineTo(4.42, 19.64)
        ..lineTo(5.25, 16.6)
        ..lineTo(5.06, 16.29)
        ..cubicTo(4.24, 14.98, 3.81, 13.47, 3.81, 11.91)
        ..cubicTo(3.81, 7.37, 7.5, 3.68, 12.05, 3.68)
        ..cubicTo(14.25, 3.68, 16.32, 4.54, 17.87, 6.09)
        ..cubicTo(19.42, 7.65, 20.28, 9.72, 20.28, 11.92)
        ..cubicTo(20.28, 16.46, 16.59, 20.15, 12.05, 20.15)
        ..close()
        // Handset silhouette
        ..moveTo(16.56, 13.99)
        ..cubicTo(16.31, 13.87, 15.1, 13.27, 14.87, 13.19)
        ..cubicTo(14.64, 13.11, 14.48, 13.07, 14.31, 13.31)
        ..cubicTo(14.15, 13.56, 13.67, 14.12, 13.53, 14.29)
        ..cubicTo(13.39, 14.45, 13.24, 14.47, 12.99, 14.35)
        ..cubicTo(12.74, 14.23, 11.95, 13.97, 11.01, 13.13)
        ..cubicTo(10.28, 12.48, 9.78, 11.67, 9.64, 11.42)
        ..cubicTo(9.5, 11.17, 9.62, 11.04, 9.75, 10.92)
        ..cubicTo(9.86, 10.81, 10, 10.63, 10.12, 10.48)
        ..cubicTo(10.24, 10.34, 10.29, 10.23, 10.37, 10.07)
        ..cubicTo(10.45, 9.91, 10.41, 9.76, 10.35, 9.64)
        ..cubicTo(10.29, 9.52, 9.79, 8.31, 9.59, 7.82)
        ..cubicTo(9.39, 7.34, 9.18, 7.41, 9.03, 7.4)
        ..cubicTo(8.89, 7.39, 8.72, 7.39, 8.56, 7.39)
        ..cubicTo(8.4, 7.39, 8.13, 7.45, 7.9, 7.7)
        ..cubicTo(7.68, 7.95, 7.04, 8.54, 7.04, 9.75)
        ..cubicTo(7.04, 10.96, 7.92, 12.13, 8.05, 12.3)
        ..cubicTo(8.17, 12.46, 9.79, 14.95, 12.26, 16.02)
        ..cubicTo(12.85, 16.27, 13.31, 16.43, 13.66, 16.54)
        ..cubicTo(14.25, 16.73, 14.79, 16.7, 15.22, 16.64)
        ..cubicTo(15.7, 16.57, 16.69, 16.04, 16.89, 15.46)
        ..cubicTo(17.1, 14.88, 17.1, 14.38, 17.04, 14.28)
        ..cubicTo(16.98, 14.17, 16.81, 14.11, 16.56, 13.99)
        ..close();

      canvas.drawPath(waPath, Paint()..color = color);
      canvas.restore();
      return;
    }

    final stroke = Paint()
      ..color = color
      ..style = PaintingStyle.stroke
      ..strokeWidth = 2.6
      ..strokeJoin = StrokeJoin.round;
    final fill = Paint()..color = color;
    canvas.drawRRect(
      RRect.fromRectAndRadius(
          const Rect.fromLTWH(2, 2, 20, 20), const Radius.circular(6)),
      stroke,
    );
    canvas.drawCircle(const Offset(12, 12), 5.2, stroke);
    canvas.drawCircle(const Offset(17.4, 6.6), 1.3, fill);
    canvas.restore();
  }

  @override
  bool shouldRepaint(_BrandIconPainter oldDelegate) =>
      oldDelegate.brand != brand || oldDelegate.color != color;
}

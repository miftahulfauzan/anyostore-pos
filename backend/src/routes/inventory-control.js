const express = require("express");
const db = require("../db");
const { copyAdditionalCategories } = require("../product-categories");
const { authenticate, authorize } = require("../auth");
const { copyMediaFile } = require("../media-storage");
const { adjustStock } = require("../stock");
const { transferPriceDelta, adjustCopiedPrice } = require("../transfer-price-adjustment");
const { normalizeTransferSku, makeTargetSku } = require("../transfer-sku");
const {
  canTransferAcrossBranches,
  selectCanonicalProductByName,
} = require("../transfer-rules");
const {
  toTransferNumber,
  groupTransferMovements,
} = require("../transfer-history");
const {
  buildTransferCancellationMovements,
  canCancelTransfer,
  validateTransferStatus,
} = require("../transfer-cancellation");
const { validateOpnameItems, assertStockSnapshot, matchingVariant, validateTransferItems } = require("../inventory-safety");
const { createOpnameWorkbook, XLSX_MIME } = require("../opname-excel");
const { localDateString } = require("../local-date");
const { beginTransferRequest, finishTransferRequest } = require("../transfer-request");
const router = express.Router();
router.use(authenticate);
const fail = (s, m) => Object.assign(new Error(m), { status: s });
// Saldo selalu di baris produk (variant_id NULL); varian hanya keterangan.
async function balance(c, warehouseId, productId) {
  const [r] = await c.execute(
    "SELECT id, quantity, CAST(revision AS CHAR) AS revision FROM warehouse_stocks WHERE warehouse_id = ? AND product_id = ? AND variant_id IS NULL FOR UPDATE",
    [warehouseId, productId],
  );
  return r[0];
}
async function change(
  c,
  branchId,
  warehouseId,
  productId,
  variantId,
  qty,
  userId,
  type,
  refType,
  refId,
  notes = null,
  productName = null,
) {
  const row = await balance(c, warehouseId, productId);
  const before = Number(row?.quantity ?? 0);
  const after = before + qty;
  // Stok masuk tetap diterima meski saldo akhir minus. Saat membatalkan transfer,
  // saldo hanya boleh turun kembali sampai sebelum transfer itu masuk.
  if (qty < 0 && after < 0) {
    let restoresTransferBaseline = false;
    if (refType === "transfer_cancel") {
      const [original] = await c.execute(
        `SELECT stock_before FROM stock_mutations
          WHERE warehouse_id = ? AND product_id = ? AND variant_id <=> ?
            AND reference_id = ?
            AND reference_type IN ('transfer', 'inter_store_transfer')
            AND type = 'transfer_in' AND qty = ?
          ORDER BY id DESC LIMIT 1 FOR UPDATE`,
        [warehouseId, productId, variantId, refId, -qty],
      );
      restoresTransferBaseline = original[0] != null
        && after >= Number(original[0].stock_before);
    }
    if (!restoresTransferBaseline) {
      let name = productName;
      if (!name) {
        try {
          const [products] = await c.execute(
            "SELECT name FROM products WHERE id = ? LIMIT 1",
            [productId],
          );
          name = products[0]?.name;
        } catch {
          name = null;
        }
      }
      name = name || `produk #${productId}`;
      throw fail(
        400,
        `Stok gudang untuk ${name} tidak cukup: tersedia ${before} pcs, perlu ${Math.abs(qty)} pcs.`,
      );
    }
  }
  await adjustStock(c, {
    branchId,
    warehouseId,
    productId,
    variantId,
    delta: qty,
    userId,
    type,
    referenceType: refType,
    referenceId: refId,
    notes,
  });
}

// Export formulir stok opname ke Excel (stok sistem terisi, stok fisik kosong).
router.get(
  "/opnames/export",
  authorize("owner", "manager", "admin", "gudang"),
  async (req, res, next) => {
    try {
      const warehouseId = Number(req.query.warehouse_id);
      if (!Number.isInteger(warehouseId) || warehouseId <= 0) {
        return res.status(400).json({ success: false, message: "Gudang wajib dipilih" });
      }
      const [warehouses] = await db.execute(
        `SELECT w.id, w.name, w.branch_id, b.name AS branch_name
           FROM warehouses w JOIN branches b ON b.id = w.branch_id
          WHERE w.id = ? AND w.is_active = TRUE`,
        [warehouseId],
      );
      const warehouse = warehouses[0];
      if (!warehouse) {
        return res.status(404).json({ success: false, message: "Gudang tidak ditemukan" });
      }
      const canCrossBranch = ["owner", "gudang"].includes(req.user.role);
      const requestedBranch = Number(req.query.branch_id);
      if (!canCrossBranch && Number(warehouse.branch_id) !== Number(req.user.branch_id)) {
        return res.status(403).json({ success: false, message: "Anda tidak memiliki akses ke gudang ini" });
      }
      if (canCrossBranch && Number.isInteger(requestedBranch) && requestedBranch > 0
          && Number(requestedBranch) !== Number(warehouse.branch_id)) {
        return res.status(400).json({ success: false, message: "Gudang bukan milik cabang yang dipilih" });
      }

      // Satu baris per produk; stok = saldo gudang (varian tidak menyimpan stok).
      const [products] = await db.execute(
        `SELECT p.id, p.sku, p.name, COALESCE(ws.quantity, 0) AS system_stock
           FROM products p
           LEFT JOIN warehouse_stocks ws
             ON ws.product_id = p.id AND ws.warehouse_id = ? AND ws.variant_id IS NULL
          WHERE p.branch_id = ? AND p.is_active = TRUE
          ORDER BY (p.sku IS NULL OR p.sku = ''), p.sku, p.name`,
        [warehouseId, warehouse.branch_id],
      );

      const dateLabel = localDateString();
      const workbook = createOpnameWorkbook({
        branchName: warehouse.branch_name,
        warehouseName: warehouse.name,
        dateLabel,
        products,
      });
      const bytes = Buffer.from(await workbook.xlsx.writeBuffer());
      res.set({
        "Content-Type": XLSX_MIME,
        "Content-Disposition": `attachment; filename="stock-opname-${warehouse.branch_id}-${warehouseId}-${dateLabel}.xlsx"`,
        "Content-Length": String(bytes.length),
        "Cache-Control": "no-store",
      });
      res.send(bytes);
    } catch (error) {
      next(error);
    }
  },
);

router.get(
  "/opnames",
  authorize("owner", "manager", "admin", "gudang"),
  async (req, res, next) => {
    try {
      const page = Math.max(1, Number.parseInt(req.query.page, 10) || 1);
      const limit = Math.min(100, Math.max(10, Number.parseInt(req.query.limit, 10) || 25));
      const offset = (page - 1) * limit;
      const where = ["1=1"];
      const params = [];
      const requestedBranch = String(req.query.branch_id || "");
      const requestedBranchId = Number(requestedBranch);

      if (!(req.user.role === "owner" && requestedBranch === "all")) {
        const branchId = req.user.role === "owner" && Number.isInteger(requestedBranchId) && requestedBranchId > 0
          ? requestedBranchId
          : Number(req.user.branch_id);
        if (!Number.isInteger(branchId) || branchId <= 0) throw fail(400, "Cabang riwayat opname tidak valid");
        where.push("so.branch_id = ?");
        params.push(branchId);
      }

      if (req.query.warehouse_id !== undefined && req.query.warehouse_id !== "") {
        const warehouseId = Number(req.query.warehouse_id);
        if (!Number.isInteger(warehouseId) || warehouseId <= 0) throw fail(400, "Gudang riwayat opname tidak valid");
        where.push("so.warehouse_id = ?");
        params.push(warehouseId);
      }

      const validDate = (value) => /^\d{4}-\d{2}-\d{2}$/.test(String(value || ""));
      const dateFrom = String(req.query.date_from || req.query.start || "");
      const dateTo = String(req.query.date_to || req.query.end || "");
      if (dateFrom && !validDate(dateFrom)) throw fail(400, "Tanggal mulai riwayat opname tidak valid");
      if (dateTo && !validDate(dateTo)) throw fail(400, "Tanggal akhir riwayat opname tidak valid");
      if (dateFrom) { where.push("so.opname_date >= ?"); params.push(dateFrom); }
      if (dateTo) { where.push("so.opname_date <= ?"); params.push(dateTo); }

      const whereSql = where.join(" AND ");
      const [rows] = await db.execute(
        `SELECT
           so.id,
           DATE_FORMAT(so.opname_date, '%Y-%m-%d') AS opname_date,
           so.total_items,
           so.total_selisih,
           so.status,
           so.notes,
           so.created_at,
           so.warehouse_id,
           w.name AS warehouse_name,
           so.branch_id,
           b.name AS branch_name,
           creator.name AS created_by_name,
           approver.name AS approved_by_name,
           COUNT(soi.id) AS item_count
         FROM stock_opnames so
         JOIN warehouses w ON w.id = so.warehouse_id
         JOIN branches b ON b.id = so.branch_id
         LEFT JOIN users creator ON creator.id = so.created_by
         LEFT JOIN users approver ON approver.id = so.approved_by
         LEFT JOIN stock_opname_items soi ON soi.opname_id = so.id
         WHERE ${whereSql}
         GROUP BY so.id, so.opname_date, so.total_items, so.total_selisih,
           so.status, so.notes, so.created_at, so.warehouse_id, w.name,
           so.branch_id, b.name, creator.name, approver.name
         ORDER BY so.opname_date DESC, so.id DESC
         LIMIT ${limit} OFFSET ${offset}`,
        params,
      );
      const [countRows] = await db.execute(
        `SELECT COUNT(*) AS total FROM stock_opnames so WHERE ${whereSql}`,
        params,
      );
      const total = Number(countRows[0]?.total || 0);
      const ids = rows.map((row) => row.id);
      const itemsByOpname = new Map();
      if (ids.length) {
        const placeholders = ids.map(() => "?").join(",");
        const [items] = await db.execute(
          `SELECT
             soi.opname_id,
             soi.product_id,
             soi.variant_id,
             p.name AS product_name,
             p.sku AS product_sku,
             pv.color AS variant_color,
             pv.size AS variant_size,
             soi.system_stock,
             soi.physical_stock,
             soi.selisih,
             soi.notes AS item_notes
           FROM stock_opname_items soi
           JOIN products p ON p.id = soi.product_id
           LEFT JOIN product_variants pv ON pv.id = soi.variant_id
           WHERE soi.opname_id IN (${placeholders})
           ORDER BY soi.opname_id, soi.id`,
          ids,
        );
        for (const item of items) {
          const list = itemsByOpname.get(item.opname_id) || [];
          list.push(item);
          itemsByOpname.set(item.opname_id, list);
        }
      }
      res.json({
        success: true,
        data: rows.map((row) => ({
          ...row,
          opname_date: row.opname_date instanceof Date
            ? localDateString(row.opname_date)
            : String(row.opname_date || "").slice(0, 10),
          total_items: Number(row.total_items || 0),
          total_selisih: Number(row.total_selisih || 0),
          item_count: Number(row.item_count || 0),
          items: itemsByOpname.get(row.id) || [],
        })),
        total,
        page,
        totalPages: Math.ceil(total / limit),
      });
    } catch (error) {
      next(error);
    }
  },
);

router.get(
  "/transfers/history",
  authorize("owner", "manager", "admin", "gudang"),
  async (req, res, next) => {
    try {
      const page = Math.max(1, Number.parseInt(req.query.page, 10) || 1);
      const limit = Math.min(
        100,
        Math.max(10, Number.parseInt(req.query.limit, 10) || 25),
      );
      const offset = (page - 1) * limit;
      const where = ["1=1"];
      const params = [];
      const requestedBranch = String(req.query.branch_id || "");
      const requestedBranchId = Number(requestedBranch);
      const ownerAll = req.user.role === "owner" && requestedBranch === "all";
      const scopedBranchId = ownerAll
        ? null
        : req.user.role === "owner" &&
            Number.isInteger(requestedBranchId) &&
            requestedBranchId > 0
          ? requestedBranchId
          : Number(req.user.branch_id);

      if (!ownerAll) {
        if (!Number.isInteger(scopedBranchId) || scopedBranchId <= 0) {
          throw fail(400, "Cabang riwayat transfer tidak valid");
        }
        if (req.user.role === "gudang") {
          // Admin gudang may create a cross-branch transfer. Keep that
          // transfer visible in their history even when neither endpoint is
          // their own branch; direction filters still narrow by endpoint.
          where.push("(wf.branch_id = ? OR wt.branch_id = ? OR st.created_by = ?)");
          params.push(scopedBranchId, scopedBranchId, req.user.id);
        } else {
          where.push("(wf.branch_id = ? OR wt.branch_id = ?)");
          params.push(scopedBranchId, scopedBranchId);
        }
      }

      const direction = String(req.query.direction || "");
      if (direction && !["outgoing", "incoming"].includes(direction)) {
        throw fail(400, "Arah transfer tidak valid");
      }
      if (direction === "outgoing" && scopedBranchId) {
        where.push("wf.branch_id = ?");
        params.push(scopedBranchId);
      }
      if (direction === "incoming" && scopedBranchId) {
        where.push("wt.branch_id = ?");
        params.push(scopedBranchId);
      }

      const status = String(req.query.status || "");
      if (status && !["pending", "approved", "completed", "cancelled"].includes(status)) {
        throw fail(400, "Status transfer tidak valid");
      }
      if (status) {
        where.push("st.status = ?");
        params.push(status);
      }

      const validDate = (value) => /^\d{4}-\d{2}-\d{2}$/.test(String(value || ""));
      const dateFrom = String(req.query.start || req.query.date_from || "");
      const dateTo = String(req.query.end || req.query.date_to || "");
      if (dateFrom && !validDate(dateFrom)) throw fail(400, "Tanggal mulai tidak valid");
      if (dateTo && !validDate(dateTo)) throw fail(400, "Tanggal akhir tidak valid");
      if (dateFrom) {
        where.push("st.created_at >= ?");
        params.push(`${dateFrom} 00:00:00`);
      }
      if (dateTo) {
        where.push("st.created_at <= ?");
        params.push(`${dateTo} 23:59:59`);
      }

      const search = String(req.query.search || "").trim().slice(0, 100);
      if (search) {
        const pattern = `%${search}%`;
        where.push(`EXISTS (
          SELECT 1
          FROM stock_transfer_items sti_search
          JOIN products p_search ON p_search.id = sti_search.product_id
          WHERE sti_search.transfer_id = st.id
            AND (p_search.name LIKE ? OR p_search.sku LIKE ?)
        )`);
        params.push(pattern, pattern);
      }

      const whereSql = where.join(" AND ");
      const joins = `
        JOIN warehouses wf ON wf.id = st.from_warehouse_id
        JOIN branches bf ON bf.id = wf.branch_id
        JOIN warehouses wt ON wt.id = st.to_warehouse_id
        JOIN branches bt ON bt.id = wt.branch_id
      `;
      const [rows] = await db.execute(
        `SELECT
           st.id,
           st.status,
           st.notes,
           st.created_at,
           st.cancelled_by,
           st.cancelled_at,
           st.cancellation_reason,
           wf.id AS source_warehouse_id,
           wf.name AS source_warehouse_name,
           bf.id AS source_branch_id,
           bf.name AS source_branch_name,
           bf.type AS source_branch_type,
           wt.id AS destination_warehouse_id,
           wt.name AS destination_warehouse_name,
           bt.id AS destination_branch_id,
           bt.name AS destination_branch_name,
           bt.type AS destination_branch_type,
           u.name AS admin_name,
           canceller.name AS cancelled_by_name,
           COUNT(DISTINCT sti.id) AS product_count,
           COALESCE(SUM(sti.quantity), 0) AS total_qty
         FROM stock_transfers st
         ${joins}
         LEFT JOIN users u ON u.id = st.created_by
         LEFT JOIN users canceller ON canceller.id = st.cancelled_by
         LEFT JOIN stock_transfer_items sti ON sti.transfer_id = st.id
         WHERE ${whereSql}
         GROUP BY st.id, st.status, st.notes, st.created_at,
           st.cancelled_by, st.cancelled_at, st.cancellation_reason,
           wf.id, wf.name, bf.id, bf.name,
           bf.type, wt.id, wt.name, bt.id, bt.name, bt.type, u.name,
           canceller.name
         ORDER BY st.created_at DESC, st.id DESC
         LIMIT ${limit} OFFSET ${offset}`,
        params,
      );

      const [countRows] = await db.execute(
        `SELECT COUNT(*) AS total
         FROM stock_transfers st
         ${joins}
         WHERE ${whereSql}`,
        params,
      );
      const total = Number(countRows[0]?.total || 0);
      const ids = rows.map((row) => row.id);
      let detailRows = [];
      if (ids.length) {
        const placeholders = ids.map(() => "?").join(",");
        [detailRows] = await db.execute(
          `SELECT
             sm.reference_id AS transfer_id,
             sm.id AS mutation_id,
             sm.branch_id,
             sm.warehouse_id,
             sm.product_id,
             sm.variant_id,
             sm.qty,
             sm.stock_before,
             sm.stock_after,
             p.name AS product_name,
             p.sku AS product_sku,
             pv.color AS variant_color,
             b.name AS branch_name,
             w.name AS warehouse_name
           FROM stock_mutations sm
           JOIN products p ON p.id = sm.product_id
           JOIN branches b ON b.id = sm.branch_id
           LEFT JOIN warehouses w ON w.id = sm.warehouse_id
           LEFT JOIN product_variants pv ON pv.id = sm.variant_id
           WHERE sm.reference_type IN ('transfer', 'inter_store_transfer')
             AND sm.reference_id IN (${placeholders})
           ORDER BY sm.reference_id, sm.id`,
          ids,
        );
      }

      const grouped = groupTransferMovements(detailRows);
      const data = rows.map((row) => {
        const detail = grouped.get(String(row.id)) || { from: [], to: [] };
        return {
          id: row.id,
          number: toTransferNumber(row.created_at, row.id),
          created_at: row.created_at,
          status: row.status,
          notes: row.notes || "",
          admin: row.admin_name || "Sistem",
          cancelled_by: row.cancelled_by || null,
          cancelled_at: row.cancelled_at || null,
          cancelled_by_name: row.cancelled_by_name || null,
          cancellation_reason: row.cancellation_reason || "",
          source: {
            branch_id: row.source_branch_id,
            branch_name: row.source_branch_name,
            branch_type: row.source_branch_type,
            warehouse_id: row.source_warehouse_id,
            warehouse_name: row.source_warehouse_name,
          },
          destination: {
            branch_id: row.destination_branch_id,
            branch_name: row.destination_branch_name,
            branch_type: row.destination_branch_type,
            warehouse_id: row.destination_warehouse_id,
            warehouse_name: row.destination_warehouse_name,
          },
          product_count: Number(row.product_count || 0),
          total_qty: Number(row.total_qty || 0),
          details: detail,
        };
      });

      res.json({
        success: true,
        data,
        total,
        page,
        limit,
        totalPages: Math.ceil(total / limit),
      });
    } catch (e) {
      next(e);
    }
  },
);

router.post(
  "/transfers/:id/cancel",
  authorize("owner", "gudang"),
  async (req, res, next) => {
    const c = await db.getConnection();
    try {
      const transferId = Number(req.params.id);
      if (!Number.isSafeInteger(transferId) || transferId <= 0) {
        throw fail(400, "ID transfer tidak valid");
      }
      const reason = typeof req.body?.reason === "string"
        ? req.body.reason.trim().slice(0, 255)
        : "";

      await c.beginTransaction();
      const [transferRows] = await c.execute(
        `SELECT
           st.id,
           st.status,
           st.created_by,
           st.created_at,
           wf.id AS source_warehouse_id,
           wf.branch_id AS source_branch_id,
           wt.id AS destination_warehouse_id,
           wt.branch_id AS destination_branch_id
         FROM stock_transfers st
         JOIN warehouses wf ON wf.id = st.from_warehouse_id
         JOIN warehouses wt ON wt.id = st.to_warehouse_id
         WHERE st.id = ?
         FOR UPDATE`,
        [transferId],
      );
      const transfer = transferRows[0];
      if (!transfer) throw fail(404, "Transfer tidak ditemukan");
      if (!canCancelTransfer(req.user, transfer)) throw fail(403, "Akses ditolak");
      validateTransferStatus(transfer.status);

      const [items] = await c.execute(
        `SELECT
           product_id,
           variant_id,
           destination_product_id,
           destination_variant_id,
           quantity
         FROM stock_transfer_items
         WHERE transfer_id = ?
         ORDER BY id
         FOR UPDATE`,
        [transferId],
      );
      if (!items.length) throw fail(400, "Transfer tidak memiliki rincian barang");

      const movements = buildTransferCancellationMovements(
        { ...transfer, number: toTransferNumber(transfer.created_at, transfer.id) },
        items,
        reason,
      );
      for (const movement of movements) {
        await change(
          c,
          movement.branchId,
          movement.warehouseId,
          movement.productId,
          movement.variantId,
          movement.delta,
          req.user.id,
          movement.type,
          movement.referenceType,
          movement.referenceId,
          movement.notes,
        );
      }

      const [updated] = await c.execute(
        `UPDATE stock_transfers
         SET status = 'cancelled',
             cancelled_by = ?,
             cancelled_at = NOW(),
             cancellation_reason = ?
         WHERE id = ? AND status = 'completed'`,
        [req.user.id, reason || null, transferId],
      );
      if (updated.affectedRows !== 1) throw fail(409, "Transfer sudah berubah status");

      await c.execute(
        "INSERT INTO activity_logs (user_id, action, description, ip_address, user_agent) VALUES (?, ?, ?, ?, ?)",
        [
          req.user.id,
          "transfer_cancel",
          `Transfer ${toTransferNumber(transfer.created_at, transfer.id)} dibatalkan${reason ? `: ${reason}` : ""}`,
          req.ip,
          req.get("user-agent") || null,
        ],
      );
      await c.commit();
      res.json({ success: true, data: { id: transferId, status: "cancelled" } });
    } catch (e) {
      await c.rollback();
      next(e);
    } finally {
      c.release();
    }
  },
);

// Alur transfer sengaja langsung 'completed' (self-approve) — tidak ada alur pending/approval terpisah.
router.post(
  "/transfers",
  authorize("owner", "manager", "admin", "gudang"),
  async (req, res, next) => {
    const c = await db.getConnection();
    try {
      const {
        from_warehouse_id: from,
        to_warehouse_id: to,
        notes,
        items,
      } = req.body;
      const fromId = Number(from);
      const toId = Number(to);
      if (
        !Number.isSafeInteger(fromId) ||
        !Number.isSafeInteger(toId) ||
        fromId <= 0 || toId <= 0 ||
        fromId === toId ||
        !Array.isArray(items) ||
        !items.length
      )
        throw fail(400, "Data transfer tidak valid");
      await c.beginTransaction();
      const request = await beginTransferRequest(c, req.user.id, "/transfers", req.body);
      if (request.replay) {
        await c.commit();
        return res.status(200).json({ success: true, data: request.replay, replayed: true });
      }
      const sourceSql = canTransferAcrossBranches(req.user.role)
        ? "SELECT id,branch_id FROM warehouses WHERE id=? AND is_active=TRUE FOR UPDATE"
        : "SELECT id,branch_id FROM warehouses WHERE id=? AND branch_id=? AND is_active=TRUE FOR UPDATE";
      const sourceParams = canTransferAcrossBranches(req.user.role)
        ? [fromId]
        : [fromId, req.user.branch_id];
      const [src] = await c.execute(sourceSql, sourceParams);
      if (!src[0]) throw fail(404, "Gudang asal tidak ditemukan di toko Anda");
      const branchId = src[0].branch_id;
      const [w] = await c.execute(
        "SELECT id FROM warehouses WHERE id=? AND branch_id=? AND is_active=TRUE",
        [toId, branchId],
      );
      if (!w[0])
        throw fail(404, "Gudang tujuan tidak ditemukan di cabang yang sama");
      const [t] = await c.execute(
        "INSERT INTO stock_transfers (from_warehouse_id,to_warehouse_id,branch_id,status,notes,created_by,approved_by,approved_at) VALUES (?, ?, ?, 'completed', ?, ?, ?, NOW())",
        [fromId, toId, branchId, notes?.trim() || null, req.user.id, req.user.id],
      );
      validateTransferItems(items);
      const sortedItems = [...items].sort((a, b) => Number(a.product_id) - Number(b.product_id));
      const lockWhIds = [fromId, toId].sort((a, b) => a - b);
      for (const item of sortedItems) {
        const q = Number(item.quantity);
        if (
          !Number.isInteger(Number(item.product_id)) ||
          !Number.isInteger(q) ||
          q <= 0
        )
          throw fail(400, "Item transfer tidak valid");
        const [pi] = await c.execute(
          "SELECT name FROM products WHERE id=? AND branch_id=? AND is_active=TRUE",
          [item.product_id, branchId],
        );
        if (!pi[0]) throw fail(404, "Produk tidak ditemukan");
        // Kunci kedua gudang dalam urutan ID menaik agar transfer bolak-balik tidak deadlock.
        await c.execute(
          "SELECT id FROM warehouse_stocks WHERE warehouse_id IN (?, ?) AND product_id=? AND variant_id IS NULL ORDER BY warehouse_id ASC FOR UPDATE",
          [lockWhIds[0], lockWhIds[1], item.product_id],
        );
        await change(
          c,
          branchId,
          fromId,
          item.product_id,
          null,
          -q,
          req.user.id,
          "transfer_out",
          "transfer",
          t.insertId,
          null,
          pi[0].name,
        );
        await change(
          c,
          branchId,
          toId,
          item.product_id,
          null,
          q,
          req.user.id,
          "transfer_in",
          "transfer",
          t.insertId,
        );
        await c.execute(
          "INSERT INTO stock_transfer_items (transfer_id,product_id,variant_id,destination_product_id,destination_variant_id,quantity) VALUES (?,?,?,?,?,?)",
          [t.insertId, item.product_id, null, item.product_id, null, q],
        );
      }
      const response = { id: t.insertId, status: "completed" };
      await finishTransferRequest(c, req.user.id, request.requestId, response);
      await c.commit();
      res
        .status(201)
        .json({ success: true, data: response });
    } catch (e) {
      await c.rollback();
      next(e);
    } finally {
      c.release();
    }
  },
);
router.get("/store-targets", authorize("owner", "manager", "admin", "gudang"), async (req, res, next) => {
  try {
    const [rows] = await db.execute(
      "SELECT b.id AS branch_id,b.name AS branch_name,w.id AS warehouse_id,w.name AS warehouse_name FROM branches b JOIN warehouses w ON w.branch_id=b.id AND w.is_active=TRUE WHERE b.is_active=TRUE AND (? IN ('owner','gudang') OR b.id<>?) ORDER BY b.name,w.name",
      [req.user.role, req.user.branch_id],
    );
    res.json({ success: true, data: rows });
  } catch (e) {
    next(e);
  }
});
router.post(
  "/transfers/inter-store",
  authorize("owner", "manager", "admin", "gudang"),
  async (req, res, next) => {
    const c = await db.getConnection();
    try {
      const {
        from_warehouse_id: from,
        to_warehouse_id: to,
        items,
        notes,
      } = req.body;
      const fromId = Number(from);
      const toId = Number(to);
      if (
        !Number.isSafeInteger(fromId) || fromId <= 0 ||
        !Number.isSafeInteger(toId) || toId <= 0 ||
        fromId === toId ||
        !Array.isArray(items) ||
        !items.length
      )
        throw fail(400, "Data transfer antartoko tidak valid");
      await c.beginTransaction();
      const request = await beginTransferRequest(c, req.user.id, "/transfers/inter-store", req.body);
      if (request.replay) {
        await c.commit();
        return res.status(200).json({ success: true, data: request.replay, replayed: true });
      }
      const warehouseSql = `SELECT w.id,w.branch_id,b.name AS branch_name,b.type AS branch_type
        FROM warehouses w JOIN branches b ON b.id=w.branch_id WHERE w.id=? AND w.is_active=TRUE`;
      const canCrossBranches = canTransferAcrossBranches(req.user.role);
      const lockWarehouse = async (whId) => {
        const isSource = whId === fromId;
        const sql = isSource && !canCrossBranches
          ? `${warehouseSql} AND w.branch_id=? FOR UPDATE OF w`
          : `${warehouseSql} FOR UPDATE OF w`;
        const params = isSource && !canCrossBranches ? [whId, req.user.branch_id] : [whId];
        const [rows] = await c.execute(sql, params);
        return rows;
      };
      // Kunci dua gudang dalam urutan ID menaik agar transfer bolak-balik tidak deadlock.
      const [firstWhId, secondWhId] = [fromId, toId].sort((a, b) => a - b);
      const firstRows = await lockWarehouse(firstWhId);
      const secondRows = await lockWarehouse(secondWhId);
      const source = firstWhId === fromId ? firstRows : secondRows;
      const target = firstWhId === toId ? firstRows : secondRows;
      if (
        !source[0] ||
        !target[0] ||
        source[0].branch_id === target[0].branch_id
      )
        throw fail(400, "Gudang asal atau tujuan tidak valid");
      const branchId = source[0].branch_id;
      const priceDelta = transferPriceDelta(source[0], target[0]);
      const [t] = await c.execute(
        "INSERT INTO stock_transfers (from_warehouse_id,to_warehouse_id,branch_id,status,notes,created_by,approved_by,approved_at) VALUES (?, ?, ?, 'completed', ?, ?, ?, NOW())",
        [fromId, toId, branchId, notes?.trim() || null, req.user.id, req.user.id],
      );
      validateTransferItems(items);
      const [destCatalog] = await c.execute(
        "SELECT id,name,sku FROM products WHERE branch_id=? AND is_active=TRUE ORDER BY id",
        [target[0].branch_id],
      );
      let createdProduct = false;
      for (const item of items) {
        const q = Number(item.quantity),
          productId = Number(item.product_id),
          variantId = item.variant_id ? Number(item.variant_id) : null;
        if (!Number.isInteger(productId) || !Number.isInteger(q) || q <= 0)
          throw fail(400, "Item transfer tidak valid");
        const [p] = await c.execute(
          "SELECT id,category_id,name,description,sku,barcode,price,cost,min_stock,gender FROM products WHERE id=? AND branch_id=? AND is_active=TRUE FOR UPDATE",
          [productId, branchId],
        );
        if (!p[0]) throw fail(404, "Produk asal tidak ditemukan");
        const nameMatch = selectCanonicalProductByName(destCatalog, p[0].name);
        let dest = [];
        if (nameMatch.product) {
          [dest] = await c.execute(
            "SELECT id FROM products WHERE id=? AND branch_id=? AND is_active=TRUE FOR UPDATE",
            [nameMatch.product.id, target[0].branch_id],
          );
        }
        const key = normalizeTransferSku(p[0].sku);
        const newSku = makeTargetSku(target[0].branch_id, p[0].sku);
        if (!dest[0]) {
          [dest] = await c.execute(
            "SELECT id FROM products WHERE branch_id=? AND is_active=TRUE AND (UPPER(TRIM(sku))=? OR UPPER(TRIM(sku))=CONCAT('B-',?) OR UPPER(TRIM(sku))=CONCAT('B',branch_id,'-',?)) ORDER BY id LIMIT 1 FOR UPDATE",
            [target[0].branch_id, key, key, key],
          );
        }
        if (!dest[0]) {
          if (!newSku)
            throw fail(
              400,
              "Produk asal tanpa SKU tidak bisa ditransfer antar toko",
            );
          const [dup] = await c.execute(
            "SELECT id FROM products WHERE sku=? LIMIT 1",
            [newSku],
          );
          if (dup[0]) throw fail(400, "SKU tujuan sudah ada di cabang lain");
          const [res] = await c.execute(
            "INSERT INTO products (branch_id,category_id,name,description,sku,barcode,price,cost,stock,min_stock,gender,is_active) VALUES (?,?,?,?,?,?,?,?,0,?,?,TRUE)",
            [
              target[0].branch_id,
              p[0].category_id,
              p[0].name,
              p[0].description,
              newSku,
              null,
              adjustCopiedPrice(p[0].price, priceDelta),
              p[0].cost || 0,
              p[0].min_stock,
              p[0].gender,
            ],
          );
          const newProductId = res.insertId;
          await copyAdditionalCategories(c, productId, newProductId);
          const [variants] = await c.execute(
            "SELECT id,color,size,sku,barcode,price FROM product_variants WHERE product_id=? AND is_active=TRUE",
            [productId],
          );
          const variantMap = new Map();
          for (const v of variants) {
            const [vr] = await c.execute(
              "INSERT INTO product_variants (product_id,size,color,sku,barcode,stock,price,is_active) VALUES (?,?,?,?,?,0,?,TRUE)",
              [
                newProductId,
                v.size || null,
                v.color || null,
                null,
                null,
                v.price != null ? v.price : null,
              ],
            );
            variantMap.set(v.id, vr.insertId);
          }
          const [wholesale] = await c.execute(
            "SELECT min_qty,max_qty,price,variant_id FROM wholesale_prices WHERE product_id=? AND is_active=TRUE",
            [productId],
          );
          for (const w of wholesale) {
            const mappedVariantId = w.variant_id != null ? (variantMap.get(w.variant_id) || null) : null;
            await c.execute(
              "INSERT INTO wholesale_prices (product_id,variant_id,min_qty,max_qty,price,is_active) VALUES (?,?,?,?,?,TRUE)",
              [newProductId, mappedVariantId, w.min_qty, w.max_qty, adjustCopiedPrice(w.price, priceDelta)],
            );
          }
          const [photos] = await c.execute(
            "SELECT filename,path,media_type,is_primary,sort_order,variant_id,`transform` FROM product_photos WHERE product_id=?",
            [productId],
          );
          for (const ph of photos) {
            const newPath = await copyMediaFile(ph.path, "products");
            const mappedPhotoVariantId = ph.variant_id != null ? (variantMap.get(ph.variant_id) || null) : null;
            await c.execute(
              "INSERT INTO product_photos (product_id,filename,path,media_type,is_primary,sort_order,variant_id,`transform`) VALUES (?,?,?,?,?,?,?,?)",
              [
                newProductId,
                ph.filename,
                newPath,
                ph.media_type,
                ph.is_primary,
                ph.sort_order,
                mappedPhotoVariantId,
                ph.transform,
              ],
            );
          }
          dest = [{ id: newProductId }];
          createdProduct = true;
        }
        let destVariantId = null;
        if (variantId) {
          const [vv] = await c.execute(
            "SELECT id,color,size,price FROM product_variants WHERE id=? AND product_id=? AND is_active=TRUE FOR UPDATE",
            [variantId, productId],
          );
          if (!vv[0]) throw fail(404, "Varian warna asal tidak ditemukan");
          let [dv] = await c.execute(
            "SELECT id,color,size FROM product_variants WHERE product_id=? AND is_active=TRUE FOR UPDATE",
            [dest[0].id],
          );
          dv = [matchingVariant(dv, vv[0])].filter(Boolean);
          if (!dv[0]) {
            const [ins] = await c.execute(
              "INSERT INTO product_variants (product_id,size,color,sku,barcode,stock,price,is_active) VALUES (?,?,?,?,?,0,?,TRUE)",
              [
                dest[0].id,
                vv[0].size || null,
                vv[0].color,
                null,
                null,
                vv[0].price != null ? vv[0].price : null,
              ],
            );
            dv = [{ id: ins.insertId }];
          }
          destVariantId = dv[0].id;
        }
        await change(
          c,
          branchId,
          fromId,
          productId,
          variantId,
          -q,
          req.user.id,
          "transfer_out",
          "inter_store_transfer",
          t.insertId,
          null,
          p[0].name,
        );
        await change(
          c,
          target[0].branch_id,
          toId,
          dest[0].id,
          destVariantId,
          q,
          req.user.id,
          "transfer_in",
          "inter_store_transfer",
          t.insertId,
        );
        await c.execute(
          "INSERT INTO stock_transfer_items (transfer_id,product_id,variant_id,destination_product_id,destination_variant_id,quantity) VALUES (?,?,?,?,?,?)",
          [t.insertId, productId, variantId, dest[0].id, destVariantId, q],
        );
      }
      const response = {
        id: t.insertId,
        status: "completed",
        auto_created: createdProduct,
      };
      await finishTransferRequest(c, req.user.id, request.requestId, response);
      await c.commit();
      res
        .status(201)
        .json({
          success: true,
          data: {
            ...response,
          },
        });
    } catch (e) {
      await c.rollback();
      next(e);
    } finally {
      c.release();
    }
  },
);
// Alur opname sengaja langsung 'approved' (self-approve) — tidak ada alur pending/approval terpisah.
router.post(
  "/opnames",
  authorize("owner", "manager", "admin", "gudang"),
  async (req, res, next) => {
    const c = await db.getConnection();
    try {
      const { warehouse_id: warehouseId, notes, items } = req.body;
      if (
        !Number.isInteger(Number(warehouseId)) ||
        !Array.isArray(items) ||
        !items.length
      )
        throw fail(400, "Data opname tidak valid");
      validateOpnameItems(items);
      await c.beginTransaction();
      const requestedBranch = Number(req.body.branch_id);
      let branchScope = Number(req.user.branch_id);
      if (
        ["owner", "gudang"].includes(req.user.role) &&
        Number.isSafeInteger(requestedBranch) &&
        requestedBranch > 0
      ) {
        if (req.user.role === "gudang") {
          const [branches] = await c.execute(
            "SELECT id FROM branches WHERE id=? AND is_active=TRUE LIMIT 1",
            [requestedBranch],
          );
          if (!branches[0]) throw fail(403, "Cabang tidak aktif atau tidak ditemukan");
        }
        branchScope = requestedBranch;
      }
      const [ws] = await c.execute(
        "SELECT id, branch_id FROM warehouses WHERE id=? AND branch_id=? AND is_active=TRUE FOR UPDATE",
        [warehouseId, branchScope],
      );
      if (!ws[0]) throw fail(404, "Gudang tidak ditemukan");
      const branchId = ws[0].branch_id;
      const productIds = [
        ...new Set(
          items.map((i) => Number(i.product_id)).filter(Number.isInteger),
        ),
      ];
      const ph = productIds.map(() => "?").join(",");
      const [prods] = productIds.length
        ? await c.execute(
            `SELECT id FROM products WHERE id IN (${ph}) AND branch_id=? AND is_active=TRUE`,
            [...productIds, branchId],
          )
        : [[]];
      if (prods.length !== productIds.length)
        throw fail(400, "Satu atau lebih produk tidak ditemukan di toko ini");
      const [o] = await c.execute(
        "INSERT INTO stock_opnames (warehouse_id,branch_id,opname_date,total_items,status,approved_by,approved_at,notes,created_by) VALUES (?, ?, ?, ?, 'approved', ?, NOW(), ?, ?)",
        [
          warehouseId,
          branchId,
          localDateString(),
          items.length,
          req.user.id,
          notes?.trim() || null,
          req.user.id,
        ],
      );
      let diff = 0;
      for (const item of items) {
        const physical = Number(item.physical_stock);
        if (
          !Number.isInteger(Number(item.product_id)) ||
          !Number.isInteger(physical) ||
          physical < 0
        )
          throw fail(400, "Item opname tidak valid");
        // Opname dihitung per produk; varian hanya keterangan gambar.
        const variantId = null;
        const row = await balance(c, warehouseId, item.product_id);
        assertStockSnapshot(item, row);
        const system = Number(row?.quantity ?? 0);
        const delta = physical - system;
        diff += delta;
        await c.execute(
          "INSERT INTO stock_opname_items (opname_id,product_id,variant_id,system_stock,physical_stock,selisih,notes) VALUES (?,?,?,?,?,?,?)",
          [
            o.insertId,
            item.product_id,
            variantId,
            system,
            physical,
            delta,
            item.notes?.trim() || null,
          ],
        );
        if (delta)
          await change(
            c,
            branchId,
            warehouseId,
            item.product_id,
            variantId,
            delta,
            req.user.id,
            "adjustment",
            "stock_opname",
            o.insertId,
          );
      }
      await c.execute(
        "UPDATE stock_opnames SET total_selisih = ? WHERE id = ?",
        [diff, o.insertId],
      );
      await c.execute(
        "INSERT INTO activity_logs (user_id, action, description, ip_address, user_agent) VALUES (?, ?, ?, ?, ?)",
        [
          req.user.id,
          "stock_opname",
          `Opname gudang ${warehouseId}: ${items.length} item, selisih ${diff}`,
          req.ip,
          req.get("user-agent") || null,
        ],
      );
      await c.commit();
      res
        .status(201)
        .json({
          success: true,
          data: { id: o.insertId, total_selisih: diff, status: "approved" },
        });
    } catch (e) {
      await c.rollback();
      next(e);
    } finally {
      c.release();
    }
  },
);
module.exports = router;

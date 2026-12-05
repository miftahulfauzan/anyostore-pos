// Perhitungan rincian metode bayar untuk Penutupan (daily-closing).
// Dipisah dari route supaya bisa di-UNIT-TEST — regression test refund dobel
// ada di test/closing-math.test.js.
const { money } = require('./money');

function buildClosingMethods({ payments, returnsData, movementsNet, financeCashNet = 0 }) {
  const methods = {};
  const ensureMethod = (name) => {
    if (!methods[name]) {
      methods[name] = { sales: 0, returns: 0, cancellations: 0, cash_in_out: 0 };
    }
    return methods[name];
  };
  let totalGross = 0;
  for (const p of payments) {
    methods[p.payment_method] = {
      sales: Number(p.sales),
      returns: 0,
      cancellations: Number(p.cancellations),
      cash_in_out: 0,
    };
    totalGross += Number(p.sales);
  }
  const knownRefunds = returnsData.filter((row) => row.refund_method);
  const unknownRefunds = returnsData.filter((row) => !row.refund_method);
  const unknownRefundTotal = unknownRefunds.reduce(
    (sum, row) => sum + Number(row.refund || 0),
    0
  );
  // Refund dihitung SATU KALI di sini (per metode refund). payments.cancellations
  // HANYA pembatalan — kalau refund ikut di cancellations hasilnya dobel.
  for (const row of knownRefunds) {
    const method = ensureMethod(row.refund_method);
    method.returns = money(Number(method.returns || 0) + Number(row.refund || 0));
  }
  if (unknownRefundTotal > 0 && totalGross > 0) {
    for (const m of Object.keys(methods)) {
      methods[m].returns = money(
        Number(methods[m].returns || 0) +
          (methods[m].sales / totalGross) * unknownRefundTotal
      );
    }
  }
  const cashNet = money(Number(movementsNet || 0) + Number(financeCashNet || 0));
  if (methods.cash || cashNet !== 0) {
    ensureMethod('cash').cash_in_out = cashNet;
  }
  let expectedTotal = 0;
  for (const m of Object.keys(methods)) {
    const v = methods[m];
    v.total = money(v.sales - v.returns - v.cancellations + v.cash_in_out);
    expectedTotal += Number(v.total);
  }
  return { methods, expected_total: money(expectedTotal) };
}

module.exports = { buildClosingMethods };

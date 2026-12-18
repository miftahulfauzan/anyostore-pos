const fs = require("node:fs");
const path = require("node:path");

const appDir = path.join(__dirname, "..", "..", "app");
const CSS_FILES = [
  "globals.css",
  "styles/admin-app.css",
  "inventory/transfers/transfer-print.css",
  "receipt/receipt.css",
  "expenses/expenses.css",
  "components/barcode-print.css",
  "styles/settings-workspaces.css",
  "dashboard/dashboard-olsera.css",
  "reports/reports-analytics.css",
  "inventory/stock-view.css",
  "inventory/opname/opname.css",
  "store-settings/theme-picker.css",
  "pos/pos-extras.css",
  "components/notification-history.css",
  "products/products-page.css",
  "history/history-page.css",
  "inventory/inventory-cart.css",
  "users/users.css",
];

function readAllCss() {
  return CSS_FILES.map((rel) => {
    const full = path.join(appDir, rel);
    return fs.existsSync(full) ? fs.readFileSync(full, "utf8") : "";
  }).join("\n");
}

module.exports = { readAllCss, CSS_FILES };

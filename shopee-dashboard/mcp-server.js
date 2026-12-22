import readline from 'node:readline';

const PROTOCOL_VERSION = '2024-11-05';
const BASE_URL = (process.env.SHOPEE_DASHBOARD_URL || 'https://shopee.anyostore.id').replace(/\/+$/, '');
const USERNAME = process.env.SHOPEE_DASHBOARD_USERNAME || '';
const PASSWORD = process.env.SHOPEE_DASHBOARD_PASSWORD || '';

const TOOLS = [
  {
    name: 'shopee_status',
    description: 'Cek status konfigurasi dan koneksi toko Shopee di shopee.anyostore.id.',
    inputSchema: { type: 'object', properties: {}, additionalProperties: false },
  },
  {
    name: 'shopee_shop_overview',
    description: 'Ambil ringkasan produk dan pesanan 7 hari terakhir dari toko Shopee.',
    inputSchema: { type: 'object', properties: {}, additionalProperties: false },
  },
  {
    name: 'shopee_ads_overview',
    description: 'Ambil saldo iklan, performa harian (ROAS, biaya, GMV, pesanan), dan daftar ID campaign Shopee Ads.',
    inputSchema: {
      type: 'object',
      properties: {
        start_date: { type: 'string', description: 'Tanggal mulai format DD-MM-YYYY (opsional, default 7 hari lalu).' },
        end_date: { type: 'string', description: 'Tanggal akhir format DD-MM-YYYY (opsional, default hari ini).' },
      },
      additionalProperties: false,
    },
  },
  {
    name: 'shopee_ads_campaigns',
    description: 'Ambil daftar campaign Shopee Ads aktif beserta nama, status, modal harian, Target ROAS, dan performa biaya/GMV/ROAS per campaign.',
    inputSchema: {
      type: 'object',
      properties: {
        start_date: { type: 'string', description: 'Tanggal mulai format DD-MM-YYYY (opsional, default hari ini).' },
        end_date: { type: 'string', description: 'Tanggal akhir format DD-MM-YYYY (opsional, default hari ini).' },
        include_all: { type: 'boolean', description: 'Jika true, tampilkan semua status termasuk deleted/ended.' },
      },
      additionalProperties: false,
    },
  },
  {
    name: 'shopee_ads_edit_campaign',
    description: 'Ubah campaign Shopee Ads (GMV Max): pause, resume, start, change_budget, change_roas_target, atau change_duration.',
    inputSchema: {
      type: 'object',
      properties: {
        campaign_id: { type: 'integer', description: 'ID campaign Shopee Ads.' },
        edit_action: {
          type: 'string',
          enum: ['pause', 'resume', 'start', 'change_budget', 'change_roas_target', 'change_duration'],
          description: 'Aksi perubahan campaign.',
        },
        daily_budget: { type: 'number', description: 'Wajib untuk change_budget (> 0).' },
        roas_target: { type: 'number', description: 'Wajib untuk change_roas_target (> 0).' },
        start_date: { type: 'string', description: 'Wajib untuk change_duration (DD-MM-YYYY).' },
        end_date: { type: 'string', description: 'Wajib untuk change_duration (DD-MM-YYYY).' },
        reference_id: { type: 'string', description: 'Opsional idempotency key.' },
      },
      required: ['campaign_id', 'edit_action'],
      additionalProperties: false,
    },
  },
];

let sessionCookie = '';

function extractSessionCookie(headers) {
  const list = typeof headers.getSetCookie === 'function'
    ? headers.getSetCookie()
    : [headers.get('set-cookie')].filter(Boolean);
  for (const raw of list) {
    const part = String(raw).split(';')[0]?.trim();
    if (part && part.includes('=')) return part;
  }
  return '';
}

export function createDashboardClient({ baseUrl = BASE_URL, username = USERNAME, password = PASSWORD, fetchImpl = fetch } = {}) {
  const origin = new URL(baseUrl).origin;
  let cookie = sessionCookie;

  async function login() {
    if (!username || !password) {
      throw new Error('SHOPEE_DASHBOARD_USERNAME dan SHOPEE_DASHBOARD_PASSWORD belum diatur.');
    }
    const res = await fetchImpl(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        origin,
      },
      body: JSON.stringify({ username, password }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      throw new Error(data.error || `Login gagal (HTTP ${res.status}).`);
    }
    const nextCookie = extractSessionCookie(res.headers);
    if (!nextCookie) throw new Error('Server tidak mengembalikan cookie sesi.');
    cookie = nextCookie;
    sessionCookie = nextCookie;
  }

  async function request(path, { method = 'GET', body } = {}, retry = true) {
    if (!cookie) await login();
    const res = await fetchImpl(`${baseUrl}${path}`, {
      method,
      headers: {
        accept: 'application/json',
        cookie,
        ...(body ? { 'content-type': 'application/json', origin } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
    });
    if (res.status === 401 && retry) {
      cookie = '';
      await login();
      return request(path, { method, body }, false);
    }
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || `Request gagal (HTTP ${res.status}).`);
    return data;
  }

  return {
    async callTool(name, args = {}) {
      if (name === 'shopee_status') return request('/api/status');
      if (name === 'shopee_shop_overview') return request('/api/shop/overview');
      if (name === 'shopee_ads_overview') {
        const params = new URLSearchParams();
        if (args.start_date) params.set('start_date', String(args.start_date));
        if (args.end_date) params.set('end_date', String(args.end_date));
        const qs = params.toString();
        return request(`/api/ads/overview${qs ? `?${qs}` : ''}`);
      }
      if (name === 'shopee_ads_campaigns') {
        const params = new URLSearchParams();
        if (args.start_date) params.set('start_date', String(args.start_date));
        if (args.end_date) params.set('end_date', String(args.end_date));
        if (args.include_all) params.set('include_all', '1');
        const qs = params.toString();
        return request(`/api/ads/campaigns${qs ? `?${qs}` : ''}`);
      }
      if (name === 'shopee_ads_edit_campaign') {
        return request('/api/ads/campaign/edit', { method: 'POST', body: args });
      }
      throw new Error(`Tool tidak dikenal: ${name}`);
    },
  };
}

export async function handleRpcMessage(message, client = createDashboardClient()) {
  if (!message || typeof message !== 'object') return null;
  const { id, method, params } = message;
  if (method === 'notifications/initialized' || id === undefined) return null;

  try {
    if (method === 'initialize') {
      return {
        jsonrpc: '2.0',
        id,
        result: {
          protocolVersion: PROTOCOL_VERSION,
          capabilities: { tools: {} },
          serverInfo: { name: 'anyostore-shopee-mcp', version: '0.1.0' },
        },
      };
    }
    if (method === 'ping') {
      return { jsonrpc: '2.0', id, result: {} };
    }
    if (method === 'tools/list') {
      return { jsonrpc: '2.0', id, result: { tools: TOOLS } };
    }
    if (method === 'tools/call') {
      const toolName = params?.name;
      const toolArgs = params?.arguments || {};
      try {
        const output = await client.callTool(toolName, toolArgs);
        return {
          jsonrpc: '2.0',
          id,
          result: {
            content: [{ type: 'text', text: JSON.stringify(output, null, 2) }],
          },
        };
      } catch (error) {
        return {
          jsonrpc: '2.0',
          id,
          result: {
            isError: true,
            content: [{ type: 'text', text: error.message || 'Gagal menjalankan tool.' }],
          },
        };
      }
    }
    return {
      jsonrpc: '2.0',
      id,
      error: { code: -32601, message: `Method not found: ${method}` },
    };
  } catch (error) {
    return {
      jsonrpc: '2.0',
      id,
      error: { code: -32603, message: error.message || 'Internal error' },
    };
  }
}

export { TOOLS };

if (import.meta.url === `file://${process.argv[1]}`) {
  const client = createDashboardClient();
  const rl = readline.createInterface({ input: process.stdin, crlfDelay: Infinity });
  rl.on('line', async (line) => {
    const trimmed = line.trim();
    if (!trimmed) return;
    let message;
    try {
      message = JSON.parse(trimmed);
    } catch {
      process.stdout.write(`${JSON.stringify({ jsonrpc: '2.0', id: null, error: { code: -32700, message: 'Parse error' } })}\n`);
      return;
    }
    const response = await handleRpcMessage(message, client);
    if (response) process.stdout.write(`${JSON.stringify(response)}\n`);
  });
}

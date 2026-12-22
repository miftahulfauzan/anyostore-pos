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
    description: 'Ubah campaign Shopee Ads: pause, resume, start, change_budget, change_roas_target, atau change_duration (default manual product ads; gunakan mode="gms" untuk Shop GMV Max).',
    inputSchema: {
      type: 'object',
      properties: {
        campaign_id: { type: 'integer', description: 'ID campaign Shopee Ads.' },
        edit_action: {
          type: 'string',
          enum: ['pause', 'resume', 'start', 'change_budget', 'change_roas_target', 'change_duration'],
          description: 'Aksi perubahan campaign.',
        },
        mode: { type: 'string', enum: ['manual', 'gms'], description: 'Opsional: default manual (edit_manual_product_ads), gunakan gms untuk edit_gms_product_campaign.' },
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
  {
    name: 'shopee_chat_conversations',
    description: 'Ambil daftar percakapan Seller Chat Shopee (filter all/unread/pinned).',
    inputSchema: {
      type: 'object',
      properties: {
        direction: { type: 'string', enum: ['latest', 'older'] },
        type: { type: 'string', enum: ['all', 'pinned', 'unread'] },
        page_size: { type: 'integer' },
        next_timestamp_nano: { type: 'string' },
      },
      additionalProperties: false,
    },
  },
  {
    name: 'shopee_chat_messages',
    description: 'Ambil riwayat pesan dalam satu percakapan Seller Chat Shopee.',
    inputSchema: {
      type: 'object',
      properties: {
        conversation_id: { type: 'string' },
        offset: { type: 'string' },
        page_size: { type: 'integer' },
      },
      required: ['conversation_id'],
      additionalProperties: false,
    },
  },
  {
    name: 'shopee_chat_send_message',
    description: 'Kirim balasan teks ke pembeli di Seller Chat Shopee.',
    inputSchema: {
      type: 'object',
      properties: {
        to_id: { type: 'integer', description: 'Buyer user ID tujuan.' },
        text: { type: 'string', description: 'Isi balasan teks (maks 1000 karakter).' },
      },
      required: ['to_id', 'text'],
      additionalProperties: false,
    },
  },
  {
    name: 'shopee_chat_read',
    description: 'Tandai percakapan Seller Chat sudah dibaca.',
    inputSchema: {
      type: 'object',
      properties: {
        conversation_id: { type: 'string' },
        last_read_message_id: { type: 'string' },
      },
      required: ['conversation_id', 'last_read_message_id'],
      additionalProperties: false,
    },
  },
  {
    name: 'shopee_flash_sale_list',
    description: 'Ambil daftar Flash Sale Toko Saya (type: 0=all, 1=upcoming, 2=ongoing, 3=expired).',
    inputSchema: {
      type: 'object',
      properties: {
        type: { type: 'integer' },
        offset: { type: 'integer' },
        limit: { type: 'integer' },
      },
      additionalProperties: false,
    },
  },
  {
    name: 'shopee_flash_sale_items',
    description: 'Ambil daftar produk/variasi dalam satu slot Flash Sale Toko Saya.',
    inputSchema: {
      type: 'object',
      properties: {
        flash_sale_id: { type: 'integer' },
        offset: { type: 'integer' },
        limit: { type: 'integer' },
      },
      required: ['flash_sale_id'],
      additionalProperties: false,
    },
  },
  {
    name: 'shopee_follow_prize_list',
    description: 'Ambil daftar Voucher Ikuti Toko (Follow Prize).',
    inputSchema: {
      type: 'object',
      properties: {
        status: { type: 'string', enum: ['all', 'upcoming', 'ongoing', 'expired'] },
        page_no: { type: 'integer' },
        page_size: { type: 'integer' },
      },
      additionalProperties: false,
    },
  },
  {
    name: 'shopee_follow_prize_detail',
    description: 'Ambil detail satu Voucher Ikuti Toko (Follow Prize).',
    inputSchema: {
      type: 'object',
      properties: {
        campaign_id: { type: 'integer' },
      },
      required: ['campaign_id'],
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
      if (name === 'shopee_chat_conversations') {
        const params = new URLSearchParams();
        if (args.direction) params.set('direction', String(args.direction));
        if (args.type) params.set('type', String(args.type));
        if (args.page_size) params.set('page_size', String(args.page_size));
        if (args.next_timestamp_nano) params.set('next_timestamp_nano', String(args.next_timestamp_nano));
        const qs = params.toString();
        return request(`/api/chat/conversations${qs ? `?${qs}` : ''}`);
      }
      if (name === 'shopee_chat_messages') {
        const params = new URLSearchParams({ conversation_id: String(args.conversation_id) });
        if (args.offset) params.set('offset', String(args.offset));
        if (args.page_size) params.set('page_size', String(args.page_size));
        return request(`/api/chat/messages?${params.toString()}`);
      }
      if (name === 'shopee_chat_send_message') {
        return request('/api/chat/send', { method: 'POST', body: args });
      }
      if (name === 'shopee_chat_read') {
        return request('/api/chat/read', { method: 'POST', body: args });
      }
      if (name === 'shopee_flash_sale_list') {
        const params = new URLSearchParams();
        if (args.type !== undefined) params.set('type', String(args.type));
        if (args.offset !== undefined) params.set('offset', String(args.offset));
        if (args.limit !== undefined) params.set('limit', String(args.limit));
        const qs = params.toString();
        return request(`/api/flash-sale/list${qs ? `?${qs}` : ''}`);
      }
      if (name === 'shopee_flash_sale_items') {
        const params = new URLSearchParams({ flash_sale_id: String(args.flash_sale_id) });
        if (args.offset !== undefined) params.set('offset', String(args.offset));
        if (args.limit !== undefined) params.set('limit', String(args.limit));
        return request(`/api/flash-sale/items?${params.toString()}`);
      }
      if (name === 'shopee_follow_prize_list') {
        const params = new URLSearchParams();
        if (args.status) params.set('status', String(args.status));
        if (args.page_no !== undefined) params.set('page_no', String(args.page_no));
        if (args.page_size !== undefined) params.set('page_size', String(args.page_size));
        const qs = params.toString();
        return request(`/api/follow-prize/list${qs ? `?${qs}` : ''}`);
      }
      if (name === 'shopee_follow_prize_detail') {
        return request(`/api/follow-prize/detail?campaign_id=${encodeURIComponent(String(args.campaign_id))}`);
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

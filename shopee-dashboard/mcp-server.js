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
  {
    name: 'shopee_follow_prize_create',
    description: 'Buat Voucher Ikuti Toko (Follow Prize) baru sesuai payload API Shopee.',
    inputSchema: {
      type: 'object',
      properties: {
        follow_prize_name: { type: 'string' },
        start_time: { type: 'integer' },
        end_time: { type: 'integer' },
        usage_quantity: { type: 'integer' },
        min_spend: { type: 'number' },
        reward_type: { type: 'integer' },
        discount_amount: { type: 'number' },
        percentage: { type: 'number' },
        max_price: { type: 'number' },
      },
      required: ['follow_prize_name', 'start_time', 'end_time', 'usage_quantity', 'min_spend', 'reward_type'],
      additionalProperties: true,
    },
  },
  {
    name: 'shopee_ads_hourly',
    description: 'Ambil performa Shopee Ads per jam untuk satu tanggal (DD-MM-YYYY).',
    inputSchema: {
      type: 'object',
      properties: {
        performance_date: { type: 'string', description: 'Tanggal format DD-MM-YYYY.' },
      },
      required: ['performance_date'],
      additionalProperties: false,
    },
  },
  {
    name: 'shopee_ads_recommendations',
    description: 'Ambil rekomendasi produk untuk diiklankan dari Shopee Ads.',
    inputSchema: { type: 'object', properties: {}, additionalProperties: false },
  },
  {
    name: 'shopee_ads_keywords',
    description: 'Ambil rekomendasi keyword iklan Shopee untuk satu produk.',
    inputSchema: {
      type: 'object',
      properties: {
        item_id: { type: 'integer' },
        input_keyword: { type: 'string' },
      },
      required: ['item_id'],
      additionalProperties: false,
    },
  },
  {
    name: 'shopee_flash_sale_slots',
    description: 'Ambil slot waktu yang tersedia untuk membuat Flash Sale Toko Saya.',
    inputSchema: {
      type: 'object',
      properties: {
        start_time: { type: 'integer', description: 'Unix timestamp mulai (opsional).' },
        end_time: { type: 'integer', description: 'Unix timestamp selesai (opsional).' },
      },
      additionalProperties: false,
    },
  },
  {
    name: 'shopee_flash_sale_create',
    description: 'Buat sesi Flash Sale Toko Saya baru pada timeslot_id tertentu.',
    inputSchema: {
      type: 'object',
      properties: { timeslot_id: { type: 'integer' } },
      required: ['timeslot_id'],
      additionalProperties: false,
    },
  },
  {
    name: 'shopee_flash_sale_add_items',
    description: 'Tambahkan produk/variasi ke dalam slot Flash Sale Toko Saya.',
    inputSchema: {
      type: 'object',
      properties: {
        flash_sale_id: { type: 'integer' },
        items: { type: 'array', items: { type: 'object' } },
      },
      required: ['flash_sale_id', 'items'],
      additionalProperties: false,
    },
  },
  {
    name: 'shopee_shop_health',
    description: 'Ambil metrik kesehatan toko Shopee (penalti, keterlambatan, kepuasan chat, dll).',
    inputSchema: { type: 'object', properties: {}, additionalProperties: false },
  },
  {
    name: 'shopee_returns_list',
    description: 'Ambil daftar komplain/retur Shopee.',
    inputSchema: {
      type: 'object',
      properties: {
        page_no: { type: 'integer' },
        page_size: { type: 'integer' },
        status: { type: 'string' },
      },
      additionalProperties: false,
    },
  },
  {
    name: 'shopee_returns_detail',
    description: 'Ambil detail satu kasus retur berdasarkan return_sn.',
    inputSchema: {
      type: 'object',
      properties: { return_sn: { type: 'string' } },
      required: ['return_sn'],
      additionalProperties: false,
    },
  },
  {
    name: 'shopee_orders_list',
    description: 'Ambil daftar pesanan Shopee berdasarkan rentang waktu & status (opsional).',
    inputSchema: {
      type: 'object',
      properties: {
        time_from: { type: 'integer' },
        time_to: { type: 'integer' },
        order_status: { type: 'string' },
        cursor: { type: 'string' },
        page_size: { type: 'integer' },
      },
      additionalProperties: false,
    },
  },
  {
    name: 'shopee_unpaid_followup',
    description: 'Kirim follow-up chat otomatis ke pembeli order UNPAID (maks 2x per order, jeda 6 jam, hanya 08.00-21.00 WIB). Gunakan dry_run=true untuk pratinjau tanpa mengirim.',
    inputSchema: {
      type: 'object',
      properties: {
        dry_run: { type: 'boolean', description: 'Jika true, hanya pratinjau pesan tanpa mengirim dan tanpa menyimpan riwayat.' },
      },
      additionalProperties: false,
    },
  },
  {
    name: 'shopee_products_low_stock',
    description: 'Cek daftar produk Live yang stoknya habis/menipis (READ-ONLY, tidak mengubah stok).',
    inputSchema: {
      type: 'object',
      properties: {
        threshold: { type: 'integer', description: 'Batas stok menipis (default 10).' },
      },
      additionalProperties: false,
    },
  },
  {
    name: 'shopee_product_models',
    description: 'Ambil daftar variasi (warna/size, model_id, harga, stok) satu produk.',
    inputSchema: {
      type: 'object',
      properties: { item_id: { type: 'integer' } },
      required: ['item_id'],
      additionalProperties: false,
    },
  },
  {
    name: 'shopee_product_update_stock',
    description: 'Ubah stok produk/variasi (HANYA jalankan bila diminta eksplisit oleh pemilik toko).',
    inputSchema: {
      type: 'object',
      properties: {
        item_id: { type: 'integer' },
        stock_list: { type: 'array', items: { type: 'object' } },
      },
      required: ['item_id', 'stock_list'],
      additionalProperties: false,
    },
  },
  {
    name: 'shopee_product_update_price',
    description: 'Ubah harga produk/variasi.',
    inputSchema: {
      type: 'object',
      properties: {
        item_id: { type: 'integer' },
        price_list: { type: 'array', items: { type: 'object' } },
      },
      required: ['item_id', 'price_list'],
      additionalProperties: false,
    },
  },
  {
    name: 'shopee_product_delete_model',
    description: 'Hapus satu variasi (model_id) yang kosong/tidak dijual lagi dari produk.',
    inputSchema: {
      type: 'object',
      properties: {
        item_id: { type: 'integer' },
        model_id: { type: 'integer' },
      },
      required: ['item_id', 'model_id'],
      additionalProperties: false,
    },
  },
  {
    name: 'shopee_discount_list',
    description: 'Ambil daftar Promo Toko / Diskon coret (discount_status: all/upcoming/ongoing/expired).',
    inputSchema: {
      type: 'object',
      properties: {
        discount_status: { type: 'string' },
        page_no: { type: 'integer' },
        page_size: { type: 'integer' },
      },
      additionalProperties: false,
    },
  },
  {
    name: 'shopee_discount_detail',
    description: 'Ambil detail satu Promo Toko beserta produknya.',
    inputSchema: {
      type: 'object',
      properties: { discount_id: { type: 'integer' } },
      required: ['discount_id'],
      additionalProperties: false,
    },
  },
  {
    name: 'shopee_discount_create',
    description: 'Buat Promo Toko baru.',
    inputSchema: { type: 'object', properties: { discount_name: { type: 'string' }, start_time: { type: 'integer' }, end_time: { type: 'integer' } }, required: ['discount_name', 'start_time', 'end_time'], additionalProperties: true },
  },
  {
    name: 'shopee_discount_add_items',
    description: 'Tambahkan produk/variasi ke Promo Toko.',
    inputSchema: { type: 'object', properties: { discount_id: { type: 'integer' }, item_list: { type: 'array', items: { type: 'object' } } }, required: ['discount_id', 'item_list'], additionalProperties: false },
  },
  {
    name: 'shopee_discount_end',
    description: 'Akhiri satu Promo Toko yang sedang berjalan.',
    inputSchema: { type: 'object', properties: { discount_id: { type: 'integer' } }, required: ['discount_id'], additionalProperties: false },
  },
  {
    name: 'shopee_voucher_list',
    description: 'Ambil daftar Voucher Toko (status: all/upcoming/ongoing/expired).',
    inputSchema: { type: 'object', properties: { status: { type: 'string' }, page_no: { type: 'integer' }, page_size: { type: 'integer' } }, additionalProperties: false },
  },
  {
    name: 'shopee_voucher_detail',
    description: 'Ambil detail satu Voucher Toko.',
    inputSchema: { type: 'object', properties: { voucher_id: { type: 'integer' } }, required: ['voucher_id'], additionalProperties: false },
  },
  {
    name: 'shopee_voucher_create',
    description: 'Buat Voucher Toko baru.',
    inputSchema: { type: 'object', properties: { voucher_name: { type: 'string' }, voucher_code: { type: 'string' }, start_time: { type: 'integer' }, end_time: { type: 'integer' } }, required: ['voucher_name', 'voucher_code', 'start_time', 'end_time'], additionalProperties: true },
  },
  {
    name: 'shopee_voucher_end',
    description: 'Akhiri satu Voucher Toko.',
    inputSchema: { type: 'object', properties: { voucher_id: { type: 'integer' } }, required: ['voucher_id'], additionalProperties: false },
  },
  {
    name: 'shopee_bundle_list',
    description: 'Ambil daftar Paket Diskon / Bundle Deal (time_status: 1=all, 2=upcoming, 3=ongoing, 4=expired).',
    inputSchema: { type: 'object', properties: { time_status: { type: 'integer' }, page_no: { type: 'integer' }, page_size: { type: 'integer' } }, additionalProperties: false },
  },
  {
    name: 'shopee_bundle_detail',
    description: 'Ambil detail satu Paket Diskon.',
    inputSchema: { type: 'object', properties: { bundle_deal_id: { type: 'integer' } }, required: ['bundle_deal_id'], additionalProperties: false },
  },
  {
    name: 'shopee_bundle_create',
    description: 'Buat Paket Diskon (Bundle Deal) baru.',
    inputSchema: { type: 'object', properties: { name: { type: 'string' }, start_time: { type: 'integer' }, end_time: { type: 'integer' }, rule_type: { type: 'integer' }, min_amount: { type: 'integer' } }, required: ['name', 'start_time', 'end_time', 'rule_type', 'min_amount'], additionalProperties: true },
  },
  {
    name: 'shopee_bundle_add_items',
    description: 'Tambahkan produk ke Paket Diskon.',
    inputSchema: { type: 'object', properties: { bundle_deal_id: { type: 'integer' }, item_list: { type: 'array', items: { type: 'object' } } }, required: ['bundle_deal_id', 'item_list'], additionalProperties: false },
  },
  {
    name: 'shopee_bundle_end',
    description: 'Akhiri satu Paket Diskon.',
    inputSchema: { type: 'object', properties: { bundle_deal_id: { type: 'integer' } }, required: ['bundle_deal_id'], additionalProperties: false },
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
      if (name === 'shopee_follow_prize_create') {
        return request('/api/follow-prize/create', { method: 'POST', body: args });
      }
      if (name === 'shopee_ads_hourly') {
        return request(`/api/ads/hourly?performance_date=${encodeURIComponent(String(args.performance_date))}`);
      }
      if (name === 'shopee_ads_recommendations') {
        return request('/api/ads/recommendations');
      }
      if (name === 'shopee_ads_keywords') {
        const params = new URLSearchParams({ item_id: String(args.item_id) });
        if (args.input_keyword) params.set('input_keyword', String(args.input_keyword));
        return request(`/api/ads/keywords?${params.toString()}`);
      }
      if (name === 'shopee_flash_sale_slots') {
        const params = new URLSearchParams();
        if (args.start_time !== undefined) params.set('start_time', String(args.start_time));
        if (args.end_time !== undefined) params.set('end_time', String(args.end_time));
        const qs = params.toString();
        return request(`/api/flash-sale/slots${qs ? `?${qs}` : ''}`);
      }
      if (name === 'shopee_flash_sale_create') {
        return request('/api/flash-sale/create', { method: 'POST', body: args });
      }
      if (name === 'shopee_flash_sale_add_items') {
        return request('/api/flash-sale/items/add', { method: 'POST', body: args });
      }
      if (name === 'shopee_shop_health') {
        return request('/api/health/shop');
      }
      if (name === 'shopee_returns_list') {
        const params = new URLSearchParams();
        if (args.page_no !== undefined) params.set('page_no', String(args.page_no));
        if (args.page_size !== undefined) params.set('page_size', String(args.page_size));
        if (args.status) params.set('status', String(args.status));
        const qs = params.toString();
        return request(`/api/returns/list${qs ? `?${qs}` : ''}`);
      }
      if (name === 'shopee_returns_detail') {
        return request(`/api/returns/detail?return_sn=${encodeURIComponent(String(args.return_sn))}`);
      }
      if (name === 'shopee_orders_list') {
        const params = new URLSearchParams();
        if (args.time_from !== undefined) params.set('time_from', String(args.time_from));
        if (args.time_to !== undefined) params.set('time_to', String(args.time_to));
        if (args.order_status) params.set('order_status', String(args.order_status));
        if (args.cursor) params.set('cursor', String(args.cursor));
        if (args.page_size !== undefined) params.set('page_size', String(args.page_size));
        const qs = params.toString();
        return request(`/api/orders/list${qs ? `?${qs}` : ''}`);
      }
      if (name === 'shopee_unpaid_followup') {
        return request('/api/orders/unpaid-followup', { method: 'POST', body: { dry_run: Boolean(args.dry_run) } });
      }
      if (name === 'shopee_products_low_stock') {
        const params = new URLSearchParams();
        if (args.threshold !== undefined) params.set('threshold', String(args.threshold));
        const qs = params.toString();
        return request(`/api/products/low-stock${qs ? `?${qs}` : ''}`);
      }
      if (name === 'shopee_product_models') {
        return request(`/api/products/models?item_id=${encodeURIComponent(String(args.item_id))}`);
      }
      if (name === 'shopee_product_update_stock') {
        return request('/api/products/stock', { method: 'POST', body: args });
      }
      if (name === 'shopee_product_update_price') {
        return request('/api/products/price', { method: 'POST', body: args });
      }
      if (name === 'shopee_product_delete_model') {
        return request('/api/products/model/delete', { method: 'POST', body: args });
      }
      if (name === 'shopee_discount_list') {
        const params = new URLSearchParams();
        if (args.discount_status) params.set('discount_status', String(args.discount_status));
        if (args.page_no !== undefined) params.set('page_no', String(args.page_no));
        if (args.page_size !== undefined) params.set('page_size', String(args.page_size));
        const qs = params.toString();
        return request(`/api/discount/list${qs ? `?${qs}` : ''}`);
      }
      if (name === 'shopee_discount_detail') {
        return request(`/api/discount/detail?discount_id=${encodeURIComponent(String(args.discount_id))}`);
      }
      if (name === 'shopee_discount_create') {
        return request('/api/discount/create', { method: 'POST', body: args });
      }
      if (name === 'shopee_discount_add_items') {
        return request('/api/discount/items/add', { method: 'POST', body: args });
      }
      if (name === 'shopee_discount_end') {
        return request('/api/discount/end', { method: 'POST', body: args });
      }
      if (name === 'shopee_voucher_list') {
        const params = new URLSearchParams();
        if (args.status) params.set('status', String(args.status));
        if (args.page_no !== undefined) params.set('page_no', String(args.page_no));
        if (args.page_size !== undefined) params.set('page_size', String(args.page_size));
        const qs = params.toString();
        return request(`/api/voucher/list${qs ? `?${qs}` : ''}`);
      }
      if (name === 'shopee_voucher_detail') {
        return request(`/api/voucher/detail?voucher_id=${encodeURIComponent(String(args.voucher_id))}`);
      }
      if (name === 'shopee_voucher_create') {
        return request('/api/voucher/create', { method: 'POST', body: args });
      }
      if (name === 'shopee_voucher_end') {
        return request('/api/voucher/end', { method: 'POST', body: args });
      }
      if (name === 'shopee_bundle_list') {
        const params = new URLSearchParams();
        if (args.time_status !== undefined) params.set('time_status', String(args.time_status));
        if (args.page_no !== undefined) params.set('page_no', String(args.page_no));
        if (args.page_size !== undefined) params.set('page_size', String(args.page_size));
        const qs = params.toString();
        return request(`/api/bundle/list${qs ? `?${qs}` : ''}`);
      }
      if (name === 'shopee_bundle_detail') {
        return request(`/api/bundle/detail?bundle_deal_id=${encodeURIComponent(String(args.bundle_deal_id))}`);
      }
      if (name === 'shopee_bundle_create') {
        return request('/api/bundle/create', { method: 'POST', body: args });
      }
      if (name === 'shopee_bundle_add_items') {
        return request('/api/bundle/items/add', { method: 'POST', body: args });
      }
      if (name === 'shopee_bundle_end') {
        return request('/api/bundle/end', { method: 'POST', body: args });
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

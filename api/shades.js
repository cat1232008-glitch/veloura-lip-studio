const { neon } = require('@neondatabase/serverless');
const { DEFAULT_SHADES } = require('./_default-shades');

function getSqlClient() {
  const dbUrl = process.env.DATABASE_URL || process.env.POSTGRES_URL;
  if (!dbUrl) {
    const err = new Error('尚未設定雲端資料庫環境變數（DATABASE_URL / POSTGRES_URL）。請於 Vercel Storage 連接 Neon 資料庫並重新部署。');
    err.statusCode = 503;
    throw err;
  }
  return neon(dbUrl);
}

async function ensureSchemaAndSeed(sql) {
  await sql`
    CREATE TABLE IF NOT EXISTS veloura_shades (
      id TEXT PRIMARY KEY,
      brand TEXT NOT NULL,
      name TEXT NOT NULL,
      hex TEXT NOT NULL,
      finish TEXT NOT NULL,
      undertone TEXT NOT NULL,
      season TEXT NOT NULL,
      price INTEGER NOT NULL,
      occasion TEXT NOT NULL,
      description TEXT NOT NULL,
      sort_order INTEGER NOT NULL DEFAULT 0,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `;

  await sql`
    CREATE TABLE IF NOT EXISTS veloura_meta (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL
    )
  `;

  const meta = await sql`SELECT value FROM veloura_meta WHERE key = 'seeded' LIMIT 1`;
  if (meta.length === 0) {
    for (let i = 0; i < DEFAULT_SHADES.length; i++) {
      const s = DEFAULT_SHADES[i];
      await sql`
        INSERT INTO veloura_shades (id, brand, name, hex, finish, undertone, season, price, occasion, description, sort_order)
        VALUES (${s.id}, ${s.brand}, ${s.name}, ${s.hex}, ${s.finish}, ${s.undertone}, ${s.season}, ${s.price}, ${s.occasion}, ${s.description}, ${i + 1})
        ON CONFLICT (id) DO NOTHING
      `;
    }
    await sql`
      INSERT INTO veloura_meta (key, value)
      VALUES ('seeded', 'true')
      ON CONFLICT (key) DO NOTHING
    `;
  }

  const caramelMeta = await sql`SELECT value FROM veloura_meta WHERE key = 'added_caramel_118' LIMIT 1`;
  if (caramelMeta.length === 0) {
    const caramel = DEFAULT_SHADES.find((s) => s.id === 'veloura-118');
    if (caramel) {
      await sql`
        INSERT INTO veloura_shades (id, brand, name, hex, finish, undertone, season, price, occasion, description, sort_order)
        VALUES (${caramel.id}, ${caramel.brand}, ${caramel.name}, ${caramel.hex}, ${caramel.finish}, ${caramel.undertone}, ${caramel.season}, ${caramel.price}, ${caramel.occasion}, ${caramel.description}, 13)
        ON CONFLICT (id) DO NOTHING
      `;
    }
    await sql`
      INSERT INTO veloura_meta (key, value)
      VALUES ('added_caramel_118', 'true')
      ON CONFLICT (key) DO NOTHING
    `;
  }
}

async function listShades(sql) {
  return await sql`
    SELECT id, brand, name, hex, finish, undertone, season, price, occasion, description
    FROM veloura_shades
    ORDER BY sort_order ASC, created_at DESC
  `;
}

function validateShadeBody(body) {
  if (!body || typeof body !== 'object') {
    return '請提供有效的色號資料格式。';
  }
  const brand = String(body.brand || '').trim();
  const name = String(body.name || '').trim();
  const hex = String(body.hex || '').trim().toUpperCase();
  const finish = String(body.finish || '').trim();
  const undertone = String(body.undertone || '').trim();
  const season = String(body.season || '').trim();
  const price = Number(body.price);

  if (!brand || !name) return '品牌與色號名稱為必填欄位。';
  if (!/^#[0-9A-F]{6}$/.test(hex)) return 'HEX 色碼格式須為 #RRGGBB。';
  if (!['warm', 'cool', 'neutral'].includes(undertone)) return '膚色基調須為 warm、cool 或 neutral。';
  if (!Number.isFinite(price) || price < 1) return '售價須為有效正整數。';
  if (!finish || !season) return '質地與四季分類為必填欄位。';
  return null;
}

function parseJsonBody(req) {
  if (req.body && typeof req.body === 'object') return req.body;
  if (typeof req.body === 'string' && req.body.trim()) {
    return JSON.parse(req.body);
  }
  return {};
}

module.exports = async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
  res.setHeader('Content-Type', 'application/json; charset=utf-8');

  try {
    const sql = getSqlClient();
    await ensureSchemaAndSeed(sql);

    if (req.method === 'GET') {
      const shades = await listShades(sql);
      return res.status(200).json({ shades, storage: 'cloud-neon' });
    }

    if (req.method === 'POST') {
      const body = parseJsonBody(req);
      const errMsg = validateShadeBody(body);
      if (errMsg) return res.status(400).json({ error: errMsg });

      const id = body.id && String(body.id).trim() ? String(body.id).trim() : `cloud-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
      const brand = String(body.brand).trim();
      const name = String(body.name).trim();
      const hex = String(body.hex).trim().toUpperCase();
      const finish = String(body.finish).trim();
      const undertone = String(body.undertone).trim();
      const season = String(body.season).trim();
      const price = Math.round(Number(body.price));
      const occasion = String(body.occasion || '日常百搭').trim() || '日常百搭';
      const description = String(body.description || '精選推薦色號。').trim() || '精選推薦色號。';

      const rows = await sql`
        INSERT INTO veloura_shades (id, brand, name, hex, finish, undertone, season, price, occasion, description, sort_order)
        VALUES (${id}, ${brand}, ${name}, ${hex}, ${finish}, ${undertone}, ${season}, ${price}, ${occasion}, ${description}, 0)
        RETURNING id, brand, name, hex, finish, undertone, season, price, occasion, description
      `;
      return res.status(201).json({ shade: rows[0] });
    }

    if (req.method === 'PUT') {
      const body = parseJsonBody(req);
      const id = String(body.id || '').trim();
      if (!id) return res.status(400).json({ error: '缺少欲編輯的色號 ID。' });

      const errMsg = validateShadeBody(body);
      if (errMsg) return res.status(400).json({ error: errMsg });

      const brand = String(body.brand).trim();
      const name = String(body.name).trim();
      const hex = String(body.hex).trim().toUpperCase();
      const finish = String(body.finish).trim();
      const undertone = String(body.undertone).trim();
      const season = String(body.season).trim();
      const price = Math.round(Number(body.price));
      const occasion = String(body.occasion || '日常百搭').trim() || '日常百搭';
      const description = String(body.description || '精選推薦色號。').trim() || '精選推薦色號。';

      const rows = await sql`
        UPDATE veloura_shades
        SET brand = ${brand},
            name = ${name},
            hex = ${hex},
            finish = ${finish},
            undertone = ${undertone},
            season = ${season},
            price = ${price},
            occasion = ${occasion},
            description = ${description},
            updated_at = NOW()
        WHERE id = ${id}
        RETURNING id, brand, name, hex, finish, undertone, season, price, occasion, description
      `;

      if (rows.length === 0) {
        return res.status(404).json({ error: '雲端資料庫找不到該筆色號，可能已被其他裝置刪除。' });
      }
      return res.status(200).json({ shade: rows[0] });
    }

    if (req.method === 'DELETE') {
      const action = req.query?.action;
      if (action === 'reset') {
        await sql`DELETE FROM veloura_shades`;
        for (let i = 0; i < DEFAULT_SHADES.length; i++) {
          const s = DEFAULT_SHADES[i];
          await sql`
            INSERT INTO veloura_shades (id, brand, name, hex, finish, undertone, season, price, occasion, description, sort_order)
            VALUES (${s.id}, ${s.brand}, ${s.name}, ${s.hex}, ${s.finish}, ${s.undertone}, ${s.season}, ${s.price}, ${s.occasion}, ${s.description}, ${i + 1})
          `;
        }
        await sql`
          INSERT INTO veloura_meta (key, value)
          VALUES ('seeded', 'true')
          ON CONFLICT (key) DO UPDATE SET value = 'true'
        `;
        const shades = await listShades(sql);
        return res.status(200).json({ shades });
      }

      const id = String(req.query?.id || '').trim();
      if (!id) return res.status(400).json({ error: '缺少欲刪除的色號 ID。' });

      const rows = await sql`DELETE FROM veloura_shades WHERE id = ${id} RETURNING id`;
      if (rows.length === 0) {
        return res.status(404).json({ error: '雲端資料庫找不到該筆色號，可能已被刪除。' });
      }
      return res.status(200).json({ deletedId: rows[0].id });
    }

    return res.status(405).json({ error: '不支援的 HTTP 方法。' });
  } catch (err) {
    console.error('Cloud Shades API error:', err);
    const status = err.statusCode || 500;
    return res.status(status).json({
      error: err.message || '雲端資料庫讀寫失敗，請稍後再試。'
    });
  }
};

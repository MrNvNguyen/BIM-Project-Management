// ===================================================
// ASSETS + ASSET DEPRECIATION ROUTES (Admin Only)
// Tách từ src/index.tsx — giữ nguyên hành vi.
// ===================================================
import type { Context } from 'hono'

type AssetRouteDeps = {
  authMiddleware: any
  adminOnly: any
  getFiscalYearSettings: (db: any) => Promise<{ start_month: number; start_day: number }>
}

const ASSET_CODE_PREFIX: Record<string, string> = {
  computer: 'PC',
  laptop: 'LP',
  monitor: 'MH',
  printer: 'IN',
  tablet: 'MTB',
  phone: 'DT',
  network: 'MN',
  storage: 'NAS',
  accessory: 'UPS',
  software: 'PM',
  equipment: 'TB',
  furniture: 'NT',
  vehicle: 'XE',
  other: 'KH',
}

function assetCodeSeries(codes: string[]): { prefix: string, max: number } | null {
  const counts = new Map<string, number>()
  const maxByPrefix = new Map<string, number>()
  for (const raw of codes) {
    const match = String(raw || '').trim().toUpperCase().match(/^BIM-([A-Z]+)-(\d+)$/)
    if (!match) continue
    const prefix = match[1]
    const n = parseInt(match[2], 10)
    counts.set(prefix, (counts.get(prefix) || 0) + 1)
    if (Number.isFinite(n)) maxByPrefix.set(prefix, Math.max(maxByPrefix.get(prefix) || 0, n))
  }
  let prefix = ''
  let count = 0
  for (const [key, value] of counts) {
    if (value > count) { prefix = key; count = value }
  }
  if (!prefix) return null
  return { prefix, max: maxByPrefix.get(prefix) || 0 }
}

async function allocateAssetCode(db: D1Database, category: string, requested: string): Promise<string> {
  const rows = await db.prepare(`SELECT asset_code, category FROM assets`).all()
  const all = (rows.results || []) as { asset_code?: string, category?: string }[]
  const used = new Set(all.map((row) => String(row.asset_code || '').trim().toUpperCase()))
  const wanted = String(requested || '').trim()
  if (wanted && !used.has(wanted.toUpperCase())) return wanted

  const inCategory = all
    .filter((row) => String(row.category || '') === category)
    .map((row) => String(row.asset_code || ''))
  const series = assetCodeSeries(inCategory)
  const prefix = series?.prefix || ASSET_CODE_PREFIX[category] || 'KH'
  const head = `BIM-${prefix}-`
  let max = 0
  for (const code of used) {
    if (!code.startsWith(head)) continue
    const n = parseInt(code.slice(head.length), 10)
    if (Number.isFinite(n) && n > max) max = n
  }
  let next = max + 1
  let code = `${head}${String(next).padStart(3, '0')}`
  while (used.has(code)) {
    next += 1
    code = `${head}${String(next).padStart(3, '0')}`
  }
  return code
}

// ===================================================
// ASSET DEPRECIATION ROUTES (Khấu hao tài sản)
// ===================================================

// Helper: đồng bộ accumulated_depreciation / net_book_value từ lịch KH đã phân bổ (SSOT)
async function syncAssetDepreciationFromSchedule(db: any, assetId: number) {
  const asset = await db.prepare(
    `SELECT purchase_price, depreciation_years, depreciation_status FROM assets WHERE id = ?`
  ).bind(assetId).first() as any
  if (!asset || !asset.depreciation_years || asset.depreciation_years <= 0) return

  const agg = await db.prepare(`
    SELECT
      COALESCE(SUM(CASE WHEN is_allocated = 1 THEN depreciation_amount ELSE 0 END), 0) AS allocated_total,
      COUNT(CASE WHEN is_allocated = 1 THEN 1 END) AS allocated_months,
      COUNT(*) AS total_months
    FROM asset_depreciation_schedule
    WHERE asset_id = ?
  `).bind(assetId).first() as any

  const purchasePrice = asset.purchase_price || 0
  const accumulated = agg?.allocated_total || 0
  const netBook = Math.max(0, purchasePrice - accumulated)
  const monthlyDepr = purchasePrice > 0 ? purchasePrice / (asset.depreciation_years * 12) : 0
  const totalMonths = agg?.total_months || 0
  const allocatedMonths = agg?.allocated_months || 0
  let status = asset.depreciation_status || 'active'
  if (purchasePrice > 0) {
    if (netBook <= 0 || (totalMonths > 0 && allocatedMonths >= totalMonths)) {
      status = 'completed'
    } else if (status !== 'paused') {
      status = 'active'
    }
  }

  await db.prepare(`
    UPDATE assets SET
      monthly_depreciation = ?,
      accumulated_depreciation = ?,
      net_book_value = ?,
      depreciation_status = ?
    WHERE id = ?
  `).bind(monthlyDepr, accumulated, netBook, status, assetId).run()
}

// Đồng bộ hàng loạt — sửa snapshot assets lệch so với lịch KH đã phân bổ
async function syncAllAssetDepreciationSnapshots(db: any) {
  await db.prepare(`
    UPDATE assets
    SET
      monthly_depreciation = CASE
        WHEN depreciation_years > 0 AND purchase_price > 0
        THEN purchase_price / (depreciation_years * 12.0)
        ELSE monthly_depreciation
      END,
      accumulated_depreciation = COALESCE((
        SELECT SUM(ads.depreciation_amount)
        FROM asset_depreciation_schedule ads
        WHERE ads.asset_id = assets.id AND ads.is_allocated = 1
      ), 0),
      net_book_value = MAX(0, purchase_price - COALESCE((
        SELECT SUM(ads.depreciation_amount)
        FROM asset_depreciation_schedule ads
        WHERE ads.asset_id = assets.id AND ads.is_allocated = 1
      ), 0))
    WHERE depreciation_years > 0
      AND depreciation_status IN ('active', 'completed', 'paused')
  `).run()
}

// Helper: Tính monthly_depreciation và sinh lịch khấu hao
async function generateDepreciationSchedule(db: any, assetId: number, purchasePrice: number, depreciationYears: number, startDate: string) {
  if (!depreciationYears || depreciationYears <= 0 || !purchasePrice || purchasePrice <= 0) return
  const monthlyAmount = purchasePrice / (depreciationYears * 12)
  const totalMonths = depreciationYears * 12
  const start = new Date(startDate)
  let accumulated = 0

  // Xóa lịch cũ chưa phân bổ
  await db.prepare(`DELETE FROM asset_depreciation_schedule WHERE asset_id = ? AND is_allocated = 0`).bind(assetId).run()

  for (let i = 0; i < totalMonths; i++) {
    const d = new Date(start.getFullYear(), start.getMonth() + i, 1)
    const yr = d.getFullYear()
    const mo = d.getMonth() + 1
    accumulated += monthlyAmount
    const netVal = Math.max(0, purchasePrice - accumulated)
    await db.prepare(`
      INSERT OR IGNORE INTO asset_depreciation_schedule
        (asset_id, year, month, depreciation_amount, accumulated_amount, net_book_value)
      VALUES (?, ?, ?, ?, ?, ?)
    `).bind(assetId, yr, mo, monthlyAmount, accumulated, netVal).run()
  }

  // Đồng bộ từ lịch đã phân bổ — không reset accumulated về 0
  await syncAssetDepreciationFromSchedule(db, assetId)
}

export function registerAssetRoutes(app: any, deps: AssetRouteDeps) {
  const { authMiddleware, adminOnly, getFiscalYearSettings } = deps

  app.get('/api/assets', authMiddleware, adminOnly, async (c: Context) => {
    try {
      const db = c.env.DB
      await syncAllAssetDepreciationSnapshots(db)
      const { category, status, department } = c.req.query()

      let query = `
        SELECT a.*, u.full_name as assigned_to_name, u.department as user_department,
               u.job_title as assigned_job_title,
               pa.asset_code as parent_asset_code, pa.name as parent_asset_name
        FROM assets a
        LEFT JOIN users u ON a.assigned_to = u.id
        LEFT JOIN assets pa ON a.parent_asset_id = pa.id
        WHERE 1=1
      `
      const params: any[] = []
      if (category) { query += ` AND a.category = ?`; params.push(category) }
      if (status) { query += ` AND a.status = ?`; params.push(status) }
      if (department) { query += ` AND a.department = ?`; params.push(department) }
      query += ' ORDER BY COALESCE(a.parent_asset_id, a.id) ASC, a.parent_asset_id ASC, a.asset_code ASC'

      const result = await db.prepare(query).bind(...params).all()
      const allRows = (result.results as any[]).map(a => ({
        ...a,
        image_url: typeof a.image_url === 'string' && a.image_url.startsWith('data:') ? null : a.image_url,
      }))

      // Tổ chức dạng cây: cha trước, con sau (gắn children vào từng parent)
      const map: Record<number, any> = {}
      const roots: any[] = []
      allRows.forEach(a => { map[a.id] = { ...a, children: [] } })
      allRows.forEach(a => {
        if (a.parent_asset_id && map[a.parent_asset_id]) {
          map[a.parent_asset_id].children.push(map[a.id])
        } else {
          roots.push(map[a.id])
        }
      })
      return c.json(roots)
    } catch (e: any) {
      return c.json({ error: e.message }, 500)
    }
  })

  app.post('/api/assets', authMiddleware, adminOnly, async (c: Context) => {
    try {
      const db = c.env.DB
      const user = c.get('user') as any
      const data = await c.req.json()
      const { name, category, brand, model, serial_number, specifications,
        purchase_date, purchase_price, current_value, warranty_expiry, status,
        location, department, assigned_to, notes,
        depreciation_years, depreciation_start_date, parent_asset_id, is_shared } = data

      if (!name || !category) return c.json({ error: 'Thiếu tên hoặc loại tài sản' }, 400)
      const asset_code = await allocateAssetCode(db, String(category), String(data.asset_code || ''))

      const depYears = depreciation_years ? parseInt(depreciation_years) : 0
      const depStart = depreciation_start_date || purchase_date || null
      const monthlyDepr = (depYears > 0 && purchase_price > 0)
        ? parseFloat(purchase_price) / (depYears * 12) : 0
      const parentId = parent_asset_id ? parseInt(parent_asset_id) : null

      const result = await db.prepare(
        `INSERT INTO assets (asset_code, name, category, brand, model, serial_number, specifications,
          purchase_date, purchase_price, current_value, warranty_expiry, status, location, department,
          assigned_to, notes, depreciation_years, depreciation_start_date, monthly_depreciation,
          depreciation_status, net_book_value, created_by, parent_asset_id, is_shared)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      ).bind(
        asset_code, name, category, brand || null, model || null, serial_number || null,
        specifications || null, purchase_date || null, purchase_price || 0, current_value || 0,
        warranty_expiry || null, status || 'active', location || null, department || null,
        (is_shared ? null : assigned_to) || null, notes || null,
        depYears, depStart, monthlyDepr,
        depYears > 0 ? 'active' : 'none',
        purchase_price || 0,
        user.id,
        parentId,
        is_shared ? 1 : 0
      ).run()

      const newId = result.meta.last_row_id as number

      // Tự động tạo lịch khấu hao nếu có depreciation_years
      if (depYears > 0 && purchase_price > 0 && depStart) {
        await generateDepreciationSchedule(db, newId, parseFloat(purchase_price), depYears, depStart)
      }

      return c.json({ success: true, id: newId, asset_code }, 201)
    } catch (e: any) {
      const msg = String(e?.message || '')
      if (/UNIQUE constraint failed:\s*assets\.asset_code/i.test(msg)) {
        return c.json({ error: 'Mã tài sản đã tồn tại. Chọn loại lại để lấy số tiếp theo.' }, 409)
      }
      return c.json({ error: msg || 'Không lưu được tài sản' }, 500)
    }
  })

  app.put('/api/assets/:id', authMiddleware, adminOnly, async (c: Context) => {
    try {
      const db = c.env.DB
      const id = parseInt(c.req.param('id'))
      const data = await c.req.json()
      const currentAsset = await db.prepare(`SELECT * FROM assets WHERE id = ?`).bind(id).first() as any
      if (!currentAsset) return c.json({ error: 'Asset not found' }, 404)

      if (data.is_shared) {
        data.is_shared = 1
        data.assigned_to = null
      } else if (data.is_shared !== undefined) {
        data.is_shared = 0
      }

      const fields = ['asset_code', 'name', 'category', 'brand', 'model', 'serial_number', 'specifications',
        'purchase_date', 'purchase_price', 'current_value', 'warranty_expiry',
        'status', 'location', 'department', 'assigned_to', 'notes',
        'depreciation_years', 'depreciation_start_date', 'depreciation_status', 'parent_asset_id',
        'is_shared']

      // Nếu người dùng set assigned_to nhưng KHÔNG thay đổi status → tự động đổi status sang 'active'
      // Nếu xóa người dùng (assigned_to = null) và không set status → tự động đổi về 'unused'
      if (data.assigned_to !== undefined && data.status === undefined && !data.is_shared) {
        if (data.assigned_to) {
          if (currentAsset.status === 'unused') data.status = 'active'
        } else {
          if (currentAsset.status === 'active') data.status = 'unused'
        }
      }

      const depFieldsChanged =
        (data.depreciation_years !== undefined && Number(data.depreciation_years) !== Number(currentAsset.depreciation_years || 0)) ||
        (data.depreciation_start_date !== undefined && String(data.depreciation_start_date || '') !== String(currentAsset.depreciation_start_date || '')) ||
        (data.purchase_price !== undefined && Number(data.purchase_price) !== Number(currentAsset.purchase_price || 0))

      const updates = fields.filter(f => data[f] !== undefined).map(f => `${f} = ?`)
      const values = fields.filter(f => data[f] !== undefined).map(f => data[f])
      updates.push('updated_at = CURRENT_TIMESTAMP')
      values.push(id)
      await db.prepare(`UPDATE assets SET ${updates.join(', ')} WHERE id = ?`).bind(...values).run()

      // Chỉ tính lại lịch KH khi tham số khấu hao/giá mua thực sự thay đổi — không khi đổi người sử dụng
      const asset = await db.prepare(`SELECT * FROM assets WHERE id = ?`).bind(id).first() as any
      if (asset && asset.depreciation_years && asset.depreciation_start_date && asset.purchase_price > 0) {
        if (depFieldsChanged) {
          await generateDepreciationSchedule(db, id, asset.purchase_price, asset.depreciation_years, asset.depreciation_start_date)
        }
      }

      return c.json({ success: true })
    } catch (e: any) {
      const msg = String(e?.message || '')
      if (/UNIQUE constraint failed:\s*assets\.asset_code/i.test(msg)) {
        return c.json({ error: 'Mã tài sản đã tồn tại' }, 409)
      }
      return c.json({ error: msg || 'Không lưu được tài sản' }, 500)
    }
  })

  app.delete('/api/assets/:id', authMiddleware, adminOnly, async (c: Context) => {
    try {
      const db = c.env.DB
      const id = parseInt(c.req.param('id'))
      // Unlink children trước khi xóa cha (tránh orphan)
      await db.prepare('UPDATE assets SET parent_asset_id = NULL WHERE parent_asset_id = ?').bind(id).run()
      await db.prepare('DELETE FROM assets WHERE id = ?').bind(id).run()
      return c.json({ success: true })
    } catch (e: any) {
      return c.json({ error: e.message }, 500)
    }
  })

  // GET /api/assets/:id/depreciation — Lịch khấu hao của 1 tài sản
  app.get('/api/assets/:id/depreciation', authMiddleware, adminOnly, async (c: Context) => {
    try {
      const db = c.env.DB
      const id = parseInt(c.req.param('id'))
      const { year } = c.req.query()

      const asset = await db.prepare(
        `SELECT * FROM assets WHERE id = ?`
      ).bind(id).first()
      if (!asset) return c.json({ error: 'Asset not found' }, 404)

      await syncAssetDepreciationFromSchedule(db, id)
      const assetSynced = await db.prepare(`SELECT * FROM assets WHERE id = ?`).bind(id).first()

      let q = `SELECT * FROM asset_depreciation_schedule WHERE asset_id = ?`
      const params: any[] = [id]
      if (year) { q += ` AND year = ?`; params.push(parseInt(year)) }
      q += ` ORDER BY year ASC, month ASC`

      const schedule = await db.prepare(q).bind(...params).all()
      return c.json({ asset: assetSynced, schedule: schedule.results })
    } catch (e: any) { return c.json({ error: e.message }, 500) }
  })

  // POST /api/assets/:id/depreciation/setup — Cài đặt/cập nhật khấu hao cho tài sản
  app.post('/api/assets/:id/depreciation/setup', authMiddleware, adminOnly, async (c: Context) => {
    try {
      const db = c.env.DB
      const id = parseInt(c.req.param('id'))
      const { depreciation_years, depreciation_start_date } = await c.req.json()

      if (![3, 5].includes(parseInt(depreciation_years))) {
        return c.json({ error: 'depreciation_years phải là 3 hoặc 5' }, 400)
      }

      const asset = await db.prepare(`SELECT * FROM assets WHERE id = ?`).bind(id).first() as any
      if (!asset) return c.json({ error: 'Asset not found' }, 404)
      if (!asset.purchase_price || asset.purchase_price <= 0) {
        return c.json({ error: 'Tài sản chưa có giá mua. Vui lòng cập nhật giá mua trước.' }, 400)
      }

      const startDate = depreciation_start_date || asset.purchase_date
      if (!startDate) return c.json({ error: 'Cần cung cấp ngày bắt đầu khấu hao' }, 400)

      const yrs = parseInt(depreciation_years)
      // Cập nhật fields trên asset
      await db.prepare(`
        UPDATE assets SET
          depreciation_years = ?,
          depreciation_start_date = ?,
          depreciation_status = 'active'
        WHERE id = ?
      `).bind(yrs, startDate, id).run()

      await generateDepreciationSchedule(db, id, asset.purchase_price, yrs, startDate)

      return c.json({ success: true, message: `Đã tạo lịch khấu hao ${yrs} năm (${yrs * 12} tháng)` })
    } catch (e: any) { return c.json({ error: e.message }, 500) }
  })

  // GET /api/depreciation/summary — Tổng hợp khấu hao tất cả tài sản theo tháng/năm
  app.get('/api/depreciation/summary', authMiddleware, adminOnly, async (c: Context) => {
    try {
      const db = c.env.DB
      await syncAllAssetDepreciationSnapshots(db)
      const { year, month } = c.req.query()
      const yr = parseInt(year || new Date().getFullYear().toString())
      const mo = month ? parseInt(month) : null

      // Lấy tổng khấu hao từng tháng trong năm (nếu lọc tháng thì chỉ lấy tháng đó)
      let monthlySummary: any
      if (mo) {
        monthlySummary = await db.prepare(`
          SELECT
            ads.year, ads.month,
            COUNT(DISTINCT ads.asset_id) AS asset_count,
            SUM(ads.depreciation_amount) AS total_depreciation,
            SUM(CASE WHEN ads.is_allocated = 1 THEN ads.depreciation_amount ELSE 0 END) AS allocated_amount,
            SUM(CASE WHEN ads.is_allocated = 0 THEN ads.depreciation_amount ELSE 0 END) AS pending_allocation
          FROM asset_depreciation_schedule ads
          JOIN assets a ON a.id = ads.asset_id
          WHERE ads.year = ? AND ads.month = ? AND a.depreciation_status = 'active' AND a.status != 'retired'
          GROUP BY ads.year, ads.month
          ORDER BY ads.month ASC
        `).bind(yr, mo).all()
      } else {
        monthlySummary = await db.prepare(`
          SELECT
            ads.year, ads.month,
            COUNT(DISTINCT ads.asset_id) AS asset_count,
            SUM(ads.depreciation_amount) AS total_depreciation,
            SUM(CASE WHEN ads.is_allocated = 1 THEN ads.depreciation_amount ELSE 0 END) AS allocated_amount,
            SUM(CASE WHEN ads.is_allocated = 0 THEN ads.depreciation_amount ELSE 0 END) AS pending_allocation
          FROM asset_depreciation_schedule ads
          JOIN assets a ON a.id = ads.asset_id
          WHERE ads.year = ? AND a.depreciation_status = 'active' AND a.status != 'retired'
          GROUP BY ads.year, ads.month
          ORDER BY ads.month ASC
        `).bind(yr).all()
      }

      // Lấy danh sách tài sản đang khấu hao
      const activeAssets = await db.prepare(`
        SELECT
          a.id, a.asset_code, a.name, a.category,
          a.purchase_price, a.purchase_date, a.depreciation_years,
          a.monthly_depreciation, a.depreciation_start_date, a.depreciation_status,
          a.accumulated_depreciation, a.net_book_value
        FROM assets a
        WHERE a.depreciation_status = 'active' AND a.status != 'retired'
        ORDER BY a.asset_code ASC
      `).all()

      // Chi tiết từng tài sản theo tháng (nếu lọc theo tháng cụ thể)
      let monthDetail: any[] = []
      if (mo) {
        const detail = await db.prepare(`
          SELECT
            ads.*,
            a.asset_code, a.name AS asset_name, a.category,
            a.purchase_price, a.depreciation_years
          FROM asset_depreciation_schedule ads
          JOIN assets a ON a.id = ads.asset_id
          WHERE ads.year = ? AND ads.month = ? AND a.depreciation_status = 'active' AND a.status != 'retired'
          ORDER BY a.asset_code ASC
        `).bind(yr, mo).all()
        monthDetail = detail.results as any[]
      }

      // Tổng giá trị tài sản & khấu hao lũy kế
      const totalStats = await db.prepare(`
        SELECT
          COUNT(*) AS total_assets,
          SUM(purchase_price) AS total_purchase_value,
          SUM(monthly_depreciation) AS total_monthly_depreciation,
          SUM(accumulated_depreciation) AS total_accumulated,
          SUM(net_book_value) AS total_net_value
        FROM assets
        WHERE depreciation_status = 'active' AND status != 'retired'
      `).first()

      return c.json({
        year: yr,
        month: mo,
        total_stats: totalStats,
        monthly_summary: monthlySummary.results,
        active_assets: activeAssets.results,
        month_detail: monthDetail
      })
    } catch (e: any) { return c.json({ error: e.message }, 500) }
  })

  // GET /api/depreciation/allocation-preview — Xem trước dự án sẽ được phân bổ cho tháng/năm
  app.get('/api/depreciation/allocation-preview', authMiddleware, adminOnly, async (c: Context) => {
    try {
      const db = c.env.DB
      const { year, month } = c.req.query()
      if (!year || !month) return c.json({ error: 'Cần cung cấp year và month' }, 400)

      const yr = parseInt(year)
      const mo = parseInt(month)
      const lastDayOfMonth = new Date(yr, mo, 0).getDate()
      const monthEndDate = `${yr}-${String(mo).padStart(2,'0')}-${String(lastDayOfMonth).padStart(2,'0')}`

      // Tổng khấu hao tháng này
      const totalRow = await db.prepare(`
        SELECT SUM(ads.depreciation_amount) AS total, COUNT(DISTINCT ads.asset_id) AS asset_count
        FROM asset_depreciation_schedule ads
        JOIN assets a ON a.id = ads.asset_id
        WHERE ads.year = ? AND ads.month = ?
          AND a.depreciation_status = 'active' AND a.status != 'retired'
      `).bind(yr, mo).first() as any

      const total = totalRow?.total || 0
      const assetCount = totalRow?.asset_count || 0

      // Dự án đã bắt đầu (active + start_date <= cuối tháng)
      const eligibleProjects = await db.prepare(`
        SELECT id, code, name, start_date, status
        FROM projects
        WHERE status = 'active'
          AND start_date IS NOT NULL
          AND start_date <= ?
        ORDER BY start_date ASC, code ASC
      `).bind(monthEndDate).all()
      const eligible = eligibleProjects.results as any[]

      // Dự án active nhưng chưa bắt đầu (start_date > cuối tháng)
      const notYetProjects = await db.prepare(`
        SELECT id, code, name, start_date, status
        FROM projects
        WHERE status = 'active'
          AND (start_date IS NULL OR start_date > ?)
        ORDER BY code ASC
      `).bind(monthEndDate).all()
      const notYet = notYetProjects.results as any[]

      const perProject = eligible.length > 0 ? total / eligible.length : 0

      return c.json({
        year: yr, month: mo,
        month_end_date: monthEndDate,
        total_depreciation: total,
        asset_count: assetCount,
        eligible_projects: eligible.map((p: any) => ({
          id: p.id, code: p.code, name: p.name, start_date: p.start_date,
          amount: perProject
        })),
        excluded_projects: notYet.map((p: any) => ({
          id: p.id, code: p.code, name: p.name, start_date: p.start_date,
          reason: p.start_date ? `Bắt đầu ${p.start_date} (sau tháng ${String(mo).padStart(2,'0')}/${yr})` : 'Chưa có ngày bắt đầu'
        })),
        eligible_count: eligible.length,
        excluded_count: notYet.length,
        per_project: perProject
      })
    } catch (e: any) { return c.json({ error: e.message }, 500) }
  })

  // POST /api/depreciation/allocate-to-shared-cost — Phân bổ khấu hao tháng vào chi phí chung
  app.post('/api/depreciation/allocate-to-shared-cost', authMiddleware, adminOnly, async (c: Context) => {
    try {
      const db = c.env.DB
      const user = c.get('user') as any
      const { year, month } = await c.req.json()

      if (!year || !month) return c.json({ error: 'Cần cung cấp year và month' }, 400)

      const yr = parseInt(year)
      const mo = parseInt(month)
      const monthName = `${String(mo).padStart(2,'0')}/${yr}`

      // Lấy cấu hình năm tài chính để tính fiscal_year đúng
      const fySettings = await getFiscalYearSettings(db)
      // Nếu tháng phân bổ < tháng bắt đầu NTC → thuộc NTC(yr-1), ngược lại → NTC(yr)
      // Ví dụ: start_month=2, tháng 1/2024 < tháng 2 → NTC2023; tháng 2/2024 → NTC2024
      const fiscalYear = mo < fySettings.start_month ? yr - 1 : yr
      const fiscalYearLabel = `NTC${fiscalYear}`

      // Lấy tất cả tài sản đang KH trong tháng này và CHƯA được phân bổ
      const scheduleRows = await db.prepare(`
        SELECT ads.*, a.asset_code, a.name AS asset_name
        FROM asset_depreciation_schedule ads
        JOIN assets a ON a.id = ads.asset_id
        WHERE ads.year = ? AND ads.month = ?
          AND ads.is_allocated = 0
          AND a.depreciation_status = 'active' AND a.status != 'retired'
      `).bind(yr, mo).all()

      const rows = scheduleRows.results as any[]
      if (rows.length === 0) {
        // Kiểm tra xem có tài sản nào đã phân bổ chưa
        const allocatedCount = await db.prepare(`
          SELECT COUNT(*) AS cnt FROM asset_depreciation_schedule ads
          JOIN assets a ON a.id = ads.asset_id
          WHERE ads.year = ? AND ads.month = ? AND ads.is_allocated = 1
            AND a.depreciation_status = 'active' AND a.status != 'retired'
        `).bind(yr, mo).first() as any
        
        if (allocatedCount?.cnt > 0) {
          return c.json({ error: `Tất cả tài sản trong tháng ${monthName} đã được phân bổ vào chi phí chung rồi` }, 400)
        } else {
          return c.json({ error: `Không có tài sản nào đang khấu hao trong tháng ${monthName}` }, 400)
        }
      }

      const totalDepreciation = rows.reduce((s: number, r: any) => s + (r.depreciation_amount || 0), 0)

      // Ngày cuối của tháng khấu hao (để so sánh với start_date dự án)
      // Dự án được tính vào phân bổ khi start_date <= ngày cuối tháng đó
      const lastDayOfMonth = new Date(yr, mo, 0).getDate()  // mo không trừ 1 vì Date dùng 0-indexed
      const monthEndDate = `${yr}-${String(mo).padStart(2,'0')}-${String(lastDayOfMonth).padStart(2,'0')}`

      // Lấy danh sách dự án active ĐÃ BẮT ĐẦU từ tháng khấu hao trở về trước
      // Điều kiện: status='active' VÀ start_date <= ngày cuối tháng khấu hao
      // Nếu start_date IS NULL → bỏ qua (dự án chưa xác định ngày bắt đầu)
      const activeProjects = await db.prepare(`
        SELECT id, code, name, contract_value, status, start_date
        FROM projects
        WHERE status = 'active'
          AND start_date IS NOT NULL
          AND start_date <= ?
        ORDER BY code ASC
      `).bind(monthEndDate).all()
      const projList = activeProjects.results as any[]

      if (projList.length === 0) {
        return c.json({
          error: `Không có dự án nào đã bắt đầu từ tháng ${monthName} trở về trước để phân bổ chi phí khấu hao`
        }, 400)
      }

      // Tạo shared_cost với fiscal_year đúng trong year field
      const projNames = projList.map((p: any) => p.code).join(', ')
      const scIns = await db.prepare(`
        INSERT INTO shared_costs
          (description, cost_type, amount, currency, cost_date, notes, allocation_basis, year, month, created_by)
        VALUES (?, ?, ?, 'VND', ?, ?, 'equal', ?, ?, ?)
      `).bind(
        `Khấu hao tài sản tháng ${monthName} (${fiscalYearLabel})`,
        'depreciation',
        totalDepreciation,
        `${yr}-${String(mo).padStart(2,'0')}-01`,
        `Tự động phân bổ từ ${rows.length} tài sản đang khấu hao. Tổng: ${totalDepreciation.toLocaleString('vi-VN')} VND. Chia đều cho ${projList.length} dự án đã bắt đầu: ${projNames}`,
        fiscalYear,
        mo,
        user.id
      ).run()

      const scId = scIns.meta.last_row_id as number

      // Phân bổ đều cho các dự án đã bắt đầu trong/trước tháng khấu hao
      const perProject = totalDepreciation / projList.length
      const pct = 100 / projList.length

      for (const proj of projList) {
        await db.prepare(`
          INSERT OR REPLACE INTO shared_cost_allocations
            (shared_cost_id, project_id, allocation_pct, allocated_amount)
          VALUES (?, ?, ?, ?)
        `).bind(scId, proj.id, pct, perProject).run()
      }

      // Đánh dấu đã phân bổ trên schedule
      for (const row of rows) {
        await db.prepare(`
          UPDATE asset_depreciation_schedule
          SET is_allocated = 1, shared_cost_id = ?, allocated_at = CURRENT_TIMESTAMP
          WHERE id = ?
        `).bind(scId, row.id).run()
      }

      // Cập nhật accumulated_depreciation và net_book_value trên assets
      for (const row of rows) {
        await db.prepare(`
          UPDATE assets SET
            accumulated_depreciation = accumulated_depreciation + ?,
            net_book_value = MAX(0, purchase_price - (accumulated_depreciation + ?))
          WHERE id = ?
        `).bind(row.depreciation_amount, row.depreciation_amount, row.asset_id).run()
      }

      return c.json({
        success: true,
        shared_cost_id: scId,
        message: `Đã phân bổ ${totalDepreciation.toLocaleString('vi-VN')} VND khấu hao tháng ${monthName} (${fiscalYearLabel}) cho ${projList.length} dự án`,
        total_depreciation: totalDepreciation,
        project_count: projList.length,
        per_project: perProject,
        asset_count: rows.length,
        fiscal_year: fiscalYear,
        fiscal_year_label: fiscalYearLabel,
        projects: projList.map((p: any) => ({ id: p.id, code: p.code, name: p.name, start_date: p.start_date, amount: perProject })),
        month_end_date: monthEndDate
      })
    } catch (e: any) { return c.json({ error: e.message }, 500) }
  })

  // POST /api/depreciation/repair-snapshots — Đồng bộ accumulated/net_book từ lịch KH (sửa dữ liệu lệch)
  app.post('/api/depreciation/repair-snapshots', authMiddleware, adminOnly, async (c: Context) => {
    try {
      const db = c.env.DB
      await syncAllAssetDepreciationSnapshots(db)
      const countRow = await db.prepare(
        `SELECT COUNT(*) AS cnt FROM assets WHERE depreciation_years > 0 AND depreciation_status IN ('active','completed','paused')`
      ).first() as any
      return c.json({
        success: true,
        synced_assets: countRow?.cnt || 0,
        message: `Đã đồng bộ khấu hao lũy kế từ lịch KH cho ${countRow?.cnt || 0} tài sản`
      })
    } catch (e: any) { return c.json({ error: e.message }, 500) }
  })

  // POST /api/depreciation/repair-orphaned — Sửa dữ liệu khấu hao bị orphan
  // Orphan = is_allocated=1 nhưng shared_cost_id không tồn tại trong shared_costs
  app.post('/api/depreciation/repair-orphaned', authMiddleware, adminOnly, async (c: Context) => {
    try {
      const db = c.env.DB

      // Tìm tất cả schedule rows bị orphan:
      // is_allocated=1 nhưng shared_cost_id IS NULL hoặc không tồn tại trong shared_costs
      const orphanedRows = await db.prepare(`
        SELECT ads.id, ads.asset_id, ads.year, ads.month, ads.depreciation_amount, ads.shared_cost_id
        FROM asset_depreciation_schedule ads
        WHERE ads.is_allocated = 1
          AND (
            ads.shared_cost_id IS NULL
            OR NOT EXISTS (
              SELECT 1 FROM shared_costs sc WHERE sc.id = ads.shared_cost_id
            )
          )
      `).all()

      const rows = orphanedRows.results as any[]
      if (rows.length === 0) {
        return c.json({ success: true, repaired: 0, message: 'Không có dữ liệu khấu hao orphan nào' })
      }

      // Nhóm theo year+month để rollback accumulated_depreciation đúng
      const monthMap = new Map<string, any[]>()
      for (const row of rows) {
        const key = `${row.year}-${row.month}`
        if (!monthMap.has(key)) monthMap.set(key, [])
        monthMap.get(key)!.push(row)
      }

      // Reset is_allocated = 0 cho tất cả orphan rows
      await db.prepare(`
        UPDATE asset_depreciation_schedule
        SET is_allocated = 0, shared_cost_id = NULL, allocated_at = NULL
        WHERE is_allocated = 1
          AND (
            shared_cost_id IS NULL
            OR NOT EXISTS (
              SELECT 1 FROM shared_costs sc WHERE sc.id = asset_depreciation_schedule.shared_cost_id
            )
          )
      `).run()

      // Rollback accumulated_depreciation và net_book_value cho từng tài sản bị ảnh hưởng
      const assetMap = new Map<number, number>()
      for (const row of rows) {
        assetMap.set(row.asset_id, (assetMap.get(row.asset_id) || 0) + (row.depreciation_amount || 0))
      }
      for (const [assetId, totalRollback] of assetMap) {
        await db.prepare(`
          UPDATE assets SET
            accumulated_depreciation = MAX(0, accumulated_depreciation - ?),
            net_book_value = MIN(purchase_price, net_book_value + ?)
          WHERE id = ?
        `).bind(totalRollback, totalRollback, assetId).run()
      }

      return c.json({
        success: true,
        repaired: rows.length,
        affected_assets: assetMap.size,
        affected_months: [...monthMap.keys()],
        message: `Đã sửa ${rows.length} dòng khấu hao orphan cho ${assetMap.size} tài sản`
      })
    } catch (e: any) { return c.json({ error: e.message }, 500) }
  })

  // GET /api/depreciation/monthly-unallocated — Lấy các tháng chưa phân bổ (tối đa 24 tháng gần nhất)
  app.get('/api/depreciation/monthly-unallocated', authMiddleware, adminOnly, async (c: Context) => {
    try {
      const db = c.env.DB
      const { limit } = c.req.query()
      const maxRows = parseInt(limit || '24')
      const rows = await db.prepare(`
        SELECT
          ads.year, ads.month,
          COUNT(DISTINCT ads.asset_id) AS asset_count,
          SUM(ads.depreciation_amount) AS total_depreciation
        FROM asset_depreciation_schedule ads
        JOIN assets a ON a.id = ads.asset_id
        WHERE ads.is_allocated = 0
          AND a.depreciation_status = 'active'
          AND a.status != 'retired'
          AND (ads.year < CAST(strftime('%Y','now') AS INTEGER) OR
               (ads.year = CAST(strftime('%Y','now') AS INTEGER)
                AND ads.month <= CAST(strftime('%m','now') AS INTEGER)))
        GROUP BY ads.year, ads.month
        ORDER BY ads.year DESC, ads.month DESC
        LIMIT ?
      `).bind(maxRows).all()
      return c.json(rows.results)
    } catch (e: any) { return c.json({ error: e.message }, 500) }
  })
}

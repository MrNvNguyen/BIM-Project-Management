// ================================================================
// MODULE: TÀI SẢN + KHẤU HAO (tách từ app.js)
// Nạp sau /static/app.js — dùng chung các biến/hàm toàn cục của app.js
// ($, api, toast, fmtMoney, allAssets, ...).
// ================================================================

// ================================================================
// ASSETS
// ================================================================
function captureAssetView() {
  const openParents = []
  document.querySelectorAll('tr[class*="asset-child-of-"]').forEach(row => {
    const match = row.className.match(/asset-child-of-(\d+)/)
    if (match && row.style.display !== 'none') openParents.push(Number(match[1]))
  })
  const box = $('assetsTable')?.closest('.overflow-x-auto')
  return {
    page: _assetPage,
    scrollY: window.scrollY,
    scrollX: box ? box.scrollLeft : 0,
    openParents: [...new Set(openParents)],
  }
}

function restoreAssetView(snap) {
  if (!snap) return
  snap.openParents.forEach(id => {
    document.querySelectorAll(`.asset-child-of-${id}`).forEach(row => { row.style.display = '' })
    const icon = document.getElementById(`toggle-icon-${id}`)
    if (icon) icon.className = 'fas fa-chevron-up'
  })
  const box = $('assetsTable')?.closest('.overflow-x-auto')
  if (box) box.scrollLeft = snap.scrollX
  window.scrollTo(0, snap.scrollY)
}

async function loadAssets(opts = {}) {
  const snap = opts.preserveView ? captureAssetView() : null
  try {
    if (!allUsers.length) allUsers = await api('/users')
    allAssets = await api('/assets')
    renderAssetStats()
    if (snap) {
      _assetPage = snap.page
      filterAssets(true)
      restoreAssetView(snap)
      requestAnimationFrame(() => restoreAssetView(snap))
    } else {
      _assetPage = 1
      renderAssetsTable(allAssets)
    }
  } catch (e) { toast('Lỗi tải tài sản: ' + e.message, 'error') }
}

function renderAssetStats() {
  const stats = $('assetStats')
  if (!stats) return
  // Flatten cây để tính stats
  const flat = []
  ;(allAssets || []).forEach(a => { flat.push(a); (a.children||[]).forEach(c => flat.push(c)) })

  const byStatus = {}
  flat.forEach(a => byStatus[a.status] = (byStatus[a.status] || 0) + 1)
  const totalPurchase = flat.reduce((s, a) => s + (a.purchase_price || 0), 0)
  const totalNetValue = flat.reduce((s, a) => s + (a.net_book_value || a.current_value || 0), 0)
  const deprActive = flat.filter(a => a.depreciation_status === 'active').length
  const totalMonthlyDepr = flat.filter(a => a.depreciation_status === 'active').reduce((s, a) => s + (a.monthly_depreciation || 0), 0)

  stats.innerHTML = [
    { label: 'Tổng tài sản', value: allAssets.length, icon: 'laptop', color: '#0066CC', bg: 'bg-blue-100' },
    { label: 'Đang sử dụng', value: byStatus['active'] || 0, icon: 'check-circle', color: '#00A651', bg: 'bg-green-100' },
    { label: 'Đang khấu hao', value: deprActive, icon: 'chart-line', color: '#8B5CF6', bg: 'bg-purple-100', sub: `${fmt(totalMonthlyDepr)}/tháng` },
    { label: 'Giá trị còn lại', value: fmtMoney(totalNetValue), icon: 'coins', color: '#FF6B00', bg: 'bg-orange-100', sub: `Giá mua: ${fmtMoney(totalPurchase)}` }
  ].map(s => `<div class="kpi-card" style="border-color:${s.color}">
    <div class="flex justify-between">
      <div>
        <p class="text-xs text-gray-500">${s.label}</p>
        <p class="text-xl font-bold mt-1" style="color:${s.color}">${s.value}</p>
        ${s.sub ? `<p class="text-xs text-gray-400 mt-0.5">${s.sub}</p>` : ''}
      </div>
      <div class="w-12 h-12 rounded-xl ${s.bg} flex items-center justify-center">
        <i class="fas fa-${s.icon} text-xl" style="color:${s.color}"></i>
      </div>
    </div>
  </div>`).join('')
}

function renderAssetsTable(assets) {
  const tbody = $('assetsTable')
  if (!tbody) return
  const statusColors = { active: 'badge-completed', unused: 'badge-todo', maintenance: 'badge-review', repair: 'badge-high', retired: 'badge-cancelled', lost: 'badge-overdue' }
  const statusLabels = { active: 'Đang dùng', unused: 'Chưa dùng', maintenance: 'Bảo trì', repair: 'Sửa chữa', retired: 'Thanh lý', lost: 'Mất' }
  const deprColors = { active: 'background:#ede9fe;color:#5b21b6', none: 'background:#f3f4f6;color:#6b7280', completed: 'background:#d1fae5;color:#065f46', paused: 'background:#fef3c7;color:#92400e' }
  const deprLabels = { active: 'Đang KH', none: 'Không KH', completed: 'Hết KH', paused: 'Tạm dừng' }

  // Render 1 hàng tài sản (dùng chung cho cha và con)
  function renderRow(a, isChild = false) {
    // Ưu tiên dùng assigned_to_name từ API (JOIN sẵn), fallback sang allUsers
    const assignedName = a.is_shared
      ? 'Dùng chung'
      : (a.assigned_to_name ||
      (a.assigned_to ? (allUsers.find(u => u.id == a.assigned_to)?.full_name || null) : null))
    const deprSt = a.depreciation_status || 'none'
    const netVal = a.net_book_value || a.current_value || 0
    const pctDepr = a.purchase_price > 0 ? Math.min(100, Math.round((a.accumulated_depreciation || 0) / a.purchase_price * 100)) : 0
    const hasChildren = a.children && a.children.length > 0
    const childCount = hasChildren ? a.children.length : 0

    // Style cho hàng con: thụt lề, nền nhạt, đường kẻ trái
    const rowStyle = isChild
      ? 'background:#f8faff; border-left:3px solid #93c5fd;'
      : ''
    const indent = isChild
      ? `<span style="display:inline-block;width:20px;color:#93c5fd;flex-shrink:0"><i class="fas fa-level-up-alt fa-rotate-90 text-xs"></i></span>`
      : ''

    // Badge số tài sản con (chỉ hàng cha)
    const childBadge = hasChildren
      ? `<span class="ml-1 text-xs px-1.5 py-0.5 rounded-full font-semibold" style="background:#dbeafe;color:#1d4ed8" title="${childCount} linh kiện/thành phần">${childCount} thành phần</span>`
      : ''

    // Nút expand/collapse (chỉ hàng cha có children)
    const toggleBtn = hasChildren
      ? `<button onclick="toggleAssetChildren(${a.id})" class="text-blue-400 hover:text-blue-600 px-1 text-xs" id="toggle-${a.id}" title="Xem/ẩn tài sản con"><i class="fas fa-chevron-down" id="toggle-icon-${a.id}"></i></button>`
      : ''

    return `<tr class="table-row" style="${rowStyle}" id="asset-row-${a.id}">
      <td class="py-2 pr-3 font-mono text-sm font-bold text-primary">
        <div class="flex items-center gap-1">
          ${indent}${toggleBtn}
          <span>${a.asset_code}</span>
        </div>
      </td>
      <td class="py-2 pr-3">
        <div class="font-medium text-gray-800 text-sm">${a.name}${childBadge}</div>
        <div class="text-xs text-gray-400">${a.brand || ''} ${a.model ? '/ ' + a.model : ''}</div>
      </td>
      <td class="py-2 pr-3 text-xs text-gray-500 max-w-[160px]">
        ${a.specifications ? `<span title="${a.specifications.replace(/"/g,'&quot;')}" class="block truncate cursor-help">${a.specifications}</span>` : '<span class="text-gray-300">-</span>'}
      </td>
      <td class="py-2 pr-3"><span class="badge" style="background:#e0f2fe;color:#0369a1">${getAssetCategoryName(a.category)}</span></td>
      <td class="py-2 pr-3 text-sm text-gray-600">${a.purchase_date ? fmtDate(a.purchase_date) : '-'}</td>
      <td class="py-2 pr-3 text-sm text-gray-700">
        ${assignedName ? `<div class="flex items-center gap-1.5"><span class="w-6 h-6 rounded-full bg-blue-100 text-blue-700 text-xs flex items-center justify-center font-bold flex-shrink-0">${assignedName.split(' ').pop()?.charAt(0) || '?'}</span><span class="truncate max-w-[100px]" title="${assignedName}">${assignedName}</span></div>` : '<span class="text-gray-300">-</span>'}
      </td>
      <td class="py-2 pr-3 text-sm text-right font-medium text-gray-800">${fmt(a.purchase_price)}</td>
      <td class="py-2 pr-3 text-sm text-right font-semibold" style="color:#8B5CF6">${deprSt === 'active' ? fmt(a.monthly_depreciation) : '<span class="text-gray-300">-</span>'}</td>
      <td class="py-2 pr-3 text-sm text-right font-bold text-primary">${fmt(netVal)}
        ${deprSt === 'active' ? `<div class="progress-bar mt-1" style="height:4px"><div class="progress-fill${pctDepr > 80 ? ' danger' : ''}" style="width:${pctDepr}%"></div></div>` : ''}
      </td>
      <td class="py-2 pr-3"><span class="badge text-xs" style="${deprColors[deprSt]||deprColors.none}">${deprLabels[deprSt]||deprSt}${deprSt==='active'?' ('+a.depreciation_years+'y)':''}</span></td>
      <td class="py-2 pr-3"><span class="badge ${statusColors[a.status]||'badge-todo'}">${statusLabels[a.status]||a.status}</span></td>
      <td class="py-2">
        <div class="flex gap-1 flex-wrap">
          <button onclick="openAssetModal(${a.id})" class="btn-secondary text-xs px-2 py-1" title="Chỉnh sửa"><i class="fas fa-edit"></i></button>
          ${!isChild ? `<button onclick="openAssetModalAsChild(${a.id})" class="text-xs px-2 py-1 rounded-lg border border-blue-200 text-blue-600 hover:bg-blue-50" title="Thêm tài sản con"><i class="fas fa-plus-circle"></i></button>` : ''}
          ${deprSt !== 'none' ? `<button onclick="openDeprDetailFromAsset(${a.id})" class="text-xs px-2 py-1 rounded-lg border border-purple-200 text-purple-600 hover:bg-purple-50" title="Lịch KH"><i class="fas fa-chart-line"></i></button>` : ''}
          <button onclick="deleteAsset(${a.id})" class="text-red-400 hover:text-red-600 px-1.5 text-sm" title="Xóa"><i class="fas fa-trash"></i></button>
        </div>
      </td>
    </tr>`
  }

  // Render cả cây: cha rồi các con (ban đầu ẩn con)
  // Flatten để phân trang: mỗi "row đơn vị" là 1 cha (kèm con của nó)
  if (!assets || assets.length === 0) {
    tbody.innerHTML = '<tr><td colspan="12" class="text-center py-8 text-gray-400">Không có tài sản</td></tr>'
    assetShowFilteredTotal(0)
    return
  }

  // Phân trang theo tài sản CHA (mỗi cha + các con của nó = 1 đơn vị)
  const totalParents = assets.length
  const totalPages = Math.max(1, Math.ceil(totalParents / ASSET_PAGE_SIZE))
  if (_assetPage > totalPages) _assetPage = totalPages
  const start = (_assetPage - 1) * ASSET_PAGE_SIZE
  const pageAssets = assets.slice(start, start + ASSET_PAGE_SIZE)

  let html = ''
  pageAssets.forEach(a => {
    html += renderRow(a, false)
    if (a.children && a.children.length > 0) {
      a.children.forEach(child => {
        const childRow = renderRow(child, true)
        html += childRow.replace(
          /^<tr class="table-row"/,
          `<tr class="table-row asset-child-of-${a.id}" style="display:none"`
        )
      })
    }
  })
  tbody.innerHTML = html

  // Render pagination bar
  const pgDiv  = $('assetPagination')
  const pgInfo = $('assetPaginationInfo')
  const pgBtns = $('assetPaginationBtns')
  if (pgDiv) {
    if (totalPages <= 1) {
      assetShowFilteredTotal(totalParents)
    } else {
      pgDiv.classList.remove('hidden')
      if (pgInfo) pgInfo.textContent = `Hiển thị ${start + 1}–${Math.min(start + ASSET_PAGE_SIZE, totalParents)} / ${totalParents} tài sản`
      if (pgBtns) {
        let btns = ''
        btns += `<button onclick="setAssetPage(${_assetPage - 1})" class="px-2 py-1 text-xs rounded border ${_assetPage <= 1 ? 'opacity-40 cursor-not-allowed border-gray-200 text-gray-400' : 'border-blue-300 text-blue-600 hover:bg-blue-50'}" ${_assetPage <= 1 ? 'disabled' : ''}>‹ Trước</button>`
        const delta = 2
        let pages = []
        for (let p = 1; p <= totalPages; p++) {
          if (p === 1 || p === totalPages || (p >= _assetPage - delta && p <= _assetPage + delta)) pages.push(p)
          else if (pages[pages.length - 1] !== '...') pages.push('...')
        }
        pages.forEach(p => {
          if (p === '...') {
            btns += `<span class="px-1 text-xs text-gray-400">…</span>`
          } else {
            btns += `<button onclick="setAssetPage(${p})" class="px-2.5 py-1 text-xs rounded border ${p === _assetPage ? 'bg-blue-600 text-white border-blue-600' : 'border-gray-200 text-gray-600 hover:bg-gray-50'}">${p}</button>`
          }
        })
        btns += `<button onclick="setAssetPage(${_assetPage + 1})" class="px-2 py-1 text-xs rounded border ${_assetPage >= totalPages ? 'opacity-40 cursor-not-allowed border-gray-200 text-gray-400' : 'border-blue-300 text-blue-600 hover:bg-blue-50'}" ${_assetPage >= totalPages ? 'disabled' : ''}>Sau ›</button>`
        pgBtns.innerHTML = btns
      }
    }
  }
}

function assetFilterActive() {
  return !!(($('assetSearch')?.value || '').trim()
    || $('assetCategoryFilter')?.value
    || $('assetStatusFilter')?.value
    || $('assetDeprFilter')?.value)
}

function assetShowFilteredTotal(total) {
  const pgDiv = $('assetPagination')
  const pgInfo = $('assetPaginationInfo')
  const pgBtns = $('assetPaginationBtns')
  if (!pgDiv) return
  if (!assetFilterActive()) {
    pgDiv.classList.add('hidden')
    return
  }
  pgDiv.classList.remove('hidden')
  if (pgInfo) pgInfo.textContent = `${total} tài sản`
  if (pgBtns) pgBtns.innerHTML = ''
}

function setAssetPage(p) {
  _assetPage = Math.max(1, p)
  filterAssets(true)
  const tbl = $('assetsTable'); if (tbl) tbl.closest('.overflow-x-auto')?.scrollIntoView({ behavior: 'smooth', block: 'nearest' })
}

// Toggle hiện/ẩn tài sản con
function toggleAssetChildren(parentId) {
  const rows = document.querySelectorAll(`.asset-child-of-${parentId}`)
  const iconEl = $(`toggle-icon-${parentId}`)
  const isHidden = rows.length > 0 && rows[0].style.display === 'none'
  rows.forEach(r => r.style.display = isHidden ? '' : 'none')
  if (iconEl) {
    iconEl.className = isHidden ? 'fas fa-chevron-up' : 'fas fa-chevron-down'
  }
}

function filterAssets(keepPage = false) {
  const search = ($('assetSearch')?.value || '').toLowerCase()
  const category = $('assetCategoryFilter')?.value || ''
  const status = $('assetStatusFilter')?.value || ''
  const depr = $('assetDeprFilter')?.value || ''

  // Flatten tree để lọc
  const flatAll = []
  ;(allAssets || []).forEach(a => {
    flatAll.push(a)
    ;(a.children || []).forEach(c => flatAll.push(c))
  })

  // Nếu không có filter → render tree gốc
  const hasFilter = search || category || status || depr
  if (!hasFilter) {
    if (!keepPage) _assetPage = 1
    renderAssetsTable(allAssets)
    return
  }

  // Có filter → render flat (không hiển thị tree)
  const filtered = flatAll.filter(a =>
    (!search || a.name.toLowerCase().includes(search) || a.asset_code.toLowerCase().includes(search) || (a.brand||'').toLowerCase().includes(search)) &&
    (!category || a.category === category) &&
    (!status || a.status === status) &&
    (!depr || (a.depreciation_status || 'none') === depr)
  ).sort((a, b) => String(a.asset_code || '').localeCompare(String(b.asset_code || ''), 'en', { numeric: true }))
  // Render flat kết quả (không children)
  const flatAssets = filtered.map(a => ({ ...a, children: [] }))
  if (!keepPage) _assetPage = 1
  renderAssetsTable(flatAssets)
}

// ─────────────────────────────────────────────────────────────
// Xuất Excel tài sản theo mẫu PBIMDD (3 sheet, không đổi form)
// ─────────────────────────────────────────────────────────────
const ASSET_EXCEL_TEMPLATE = '/static/templates/tai-san-pbimdd.xlsx'
const ASSET_EXCEL_DATA_START = 8
const ASSET_EXCEL_DATA_END = 68

function assetExcelCategory(category) {
  const m = {
    computer: 'Máy trạm',
    laptop: 'Laptop',
    monitor: 'Màn hình',
    printer: 'Máy in / máy scan',
    tablet: 'Máy tính bảng',
    phone: 'Điện thoại',
    network: 'Thiết bị mạng',
    storage: 'Ổ cứng / NAS',
    accessory: 'Phụ kiện khác',
    software: 'Phần mềm / bản quyền',
    equipment: 'Phụ kiện khác',
    furniture: 'Phụ kiện khác',
    vehicle: 'Phụ kiện khác',
    other: 'Phụ kiện khác',
  }
  return m[category] || 'Phụ kiện khác'
}

function assetExcelCondition(status) {
  const m = {
    active: 'Tốt',
    unused: 'Tốt',
    maintenance: 'Chậm',
    repair: 'Hỏng một phần',
    retired: 'Hỏng',
    lost: 'Hỏng',
  }
  return m[status] || 'Tốt'
}

function assetExcelDatePlusYears(iso, years) {
  if (!iso) return ''
  const m = String(iso).match(/^(\d{4})-(\d{2})-(\d{2})/)
  if (!m) return ''
  const y = Number(m[1]) + years
  const dt = Date.UTC(y, Number(m[2]) - 1, Number(m[3]))
  if (Number.isNaN(dt)) return ''
  return String(Math.round(dt / 86400000) + 25569)
}

function assetExcelDateSerial(iso) {
  return assetExcelDatePlusYears(iso, 0)
}

function assetExcelDisplayDate(iso) {
  const m = String(iso || '').match(/^(\d{4})-(\d{2})-(\d{2})/)
  if (!m) return ''
  return `${m[3]}/${m[2]}/${m[1]}`
}

function assetExcelXmlEscape(s) {
  return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
}

function assetExcelStyleMap(bold, boldBase) {
  const text = bold ? boldBase : 10
  const cols = {}
  'ABCDEFGHIJKLMNO'.split('').forEach(col => { cols[col] = text })
  cols.H = bold ? boldBase + 1 : 11
  cols.I = bold ? boldBase + 2 : 12
  cols.J = bold ? boldBase + 3 : 13
  return cols
}

function assetExcelEnsureBoldStyles(xml) {
  const marker = 'numFmtId="164" fontId="5" fillId="0" borderId="3"'
  const count = Number((xml.match(/<cellXfs count="(\d+)">/) || [])[1] || 0)
  if (xml.includes(marker)) return { xml, boldBase: count - 4 }
  const extra = [
    '<xf numFmtId="0" fontId="5" fillId="0" borderId="3" xfId="0" applyFont="1" applyBorder="1" applyAlignment="1"><alignment vertical="center"/></xf>',
    '<xf numFmtId="1" fontId="5" fillId="0" borderId="3" xfId="0" applyFont="1" applyNumberFormat="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center"/></xf>',
    '<xf numFmtId="3" fontId="5" fillId="0" borderId="3" xfId="0" applyFont="1" applyNumberFormat="1" applyBorder="1" applyAlignment="1"><alignment vertical="center"/></xf>',
    '<xf numFmtId="164" fontId="5" fillId="0" borderId="3" xfId="0" applyFont="1" applyNumberFormat="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center"/></xf>',
  ].join('')
  return {
    xml: xml.replace(/<cellXfs count="\d+">/, `<cellXfs count="${count + 4}">`).replace('</cellXfs>', extra + '</cellXfs>'),
    boldBase: count,
  }
}

function assetExcelSetRow(rowXml, rowNum, values, styleMap) {
  return rowXml.replace(/<c r="([A-O])(\d+)"([^>]*?)(?:\/>|>[\s\S]*?<\/c>)/g, (full, col, r) => {
    if (Number(r) !== rowNum) return full
    const spec = values && values[col]
    const sAttr = styleMap && styleMap[col] != null ? ` s="${styleMap[col]}"` : ''
    if (!spec || spec.v === '' || spec.v == null) return `<c r="${col}${rowNum}"${sAttr}/>`
    if (spec.t === 'n') return `<c r="${col}${rowNum}"${sAttr}><v>${spec.v}</v></c>`
    return `<c r="${col}${rowNum}"${sAttr} t="inlineStr"><is><t xml:space="preserve">${assetExcelXmlEscape(spec.v).replace(/\n/g, '&#10;')}</t></is></c>`
  })
}

function assetExcelRenumberRow(rowXml, newNum) {
  return rowXml
    .replace(/<row\b([^>]*?)\sr="\d+"/, `<row$1 r="${newNum}"`)
    .replace(/\sr="([A-Z]+)\d+"/g, ` r="$1${newNum}"`)
}

function assetExcelShiftRefs(xml, fromRow, delta) {
  if (!delta) return xml
  const shiftRef = ref => ref.replace(/([A-Z]+)(\d+)/g, (_, c, n) => {
    const rn = Number(n)
    return c + (rn >= fromRow ? rn + delta : rn)
  })
  let out = xml.replace(/<row\b[^>]*\sr="(\d+)"[^>]*>[\s\S]*?<\/row>/g, (row, n) => {
    return Number(n) >= fromRow ? assetExcelRenumberRow(row, Number(n) + delta) : row
  })
  out = out.replace(/ref="([A-Z]+\d+(?::[A-Z]+\d+)?)"/g, (full, ref) => `ref="${shiftRef(ref)}"`)
  return out
}

function assetExcelFillSheet(xml, records, boldBase) {
  const need = records.length
  const capacity = ASSET_EXCEL_DATA_END - ASSET_EXCEL_DATA_START + 1
  let extra = 0
  let sheet = xml
  if (need > capacity) {
    extra = need - capacity
    sheet = assetExcelShiftRefs(sheet, ASSET_EXCEL_DATA_END + 1, extra)
    const protoMatch = sheet.match(new RegExp(`<row\\b[^>]*\\sr="${ASSET_EXCEL_DATA_START}"[^>]*>[\\s\\S]*?<\\/row>`))
    if (protoMatch) {
      let inserted = ''
      for (let i = 0; i < extra; i++) {
        inserted += assetExcelRenumberRow(protoMatch[0], ASSET_EXCEL_DATA_END + 1 + i)
      }
      const anchor = sheet.match(new RegExp(`<row\\b[^>]*\\sr="${ASSET_EXCEL_DATA_END}"[^>]*>[\\s\\S]*?<\\/row>`))
      if (anchor) sheet = sheet.replace(anchor[0], anchor[0] + inserted)
    }
  }
  const clearUntil = ASSET_EXCEL_DATA_START + Math.max(need, capacity) - 1
  sheet = sheet.replace(/<row\b[^>]*\sr="(\d+)"[^>]*>[\s\S]*?<\/row>/g, (row, n) => {
    const rn = Number(n)
    const idx = rn - ASSET_EXCEL_DATA_START
    if (rn < ASSET_EXCEL_DATA_START || rn > clearUntil) return row
    const rec = records[idx]
    const blank = { A: null, B: null, C: null, D: null, E: null, F: null, G: null, H: null, I: null, J: null, K: null, L: null, M: null, N: null, O: null }
    return assetExcelSetRow(row, rn, rec || blank, assetExcelStyleMap(!!(rec && rec._bold), boldBase))
  })
  return sheet
}

function assetExcelCrc32(bytes) {
  let c = ~0
  for (let i = 0; i < bytes.length; i++) {
    c ^= bytes[i]
    for (let k = 0; k < 8; k++) c = (c >>> 1) ^ (0xedb88320 & -(c & 1))
  }
  return ~c >>> 0
}

function assetExcelReadZip(u8) {
  const view = new DataView(u8.buffer, u8.byteOffset, u8.byteLength)
  let eocd = -1
  for (let i = u8.length - 22; i >= 0; i--) {
    if (view.getUint32(i, true) === 0x06054b50) { eocd = i; break }
  }
  if (eocd < 0) throw new Error('File mẫu Excel không hợp lệ')
  const count = view.getUint16(eocd + 10, true)
  let cd = view.getUint32(eocd + 16, true)
  const entries = []
  for (let n = 0; n < count; n++) {
    if (view.getUint32(cd, true) !== 0x02014b50) throw new Error('File mẫu Excel không hợp lệ')
    const method = view.getUint16(cd + 10, true)
    const flag = view.getUint16(cd + 8, true)
    const time = view.getUint16(cd + 12, true)
    const date = view.getUint16(cd + 14, true)
    const crc = view.getUint32(cd + 16, true)
    const compSize = view.getUint32(cd + 20, true)
    const uncompSize = view.getUint32(cd + 24, true)
    const nameLen = view.getUint16(cd + 28, true)
    const extraLen = view.getUint16(cd + 30, true)
    const commentLen = view.getUint16(cd + 32, true)
    const localOff = view.getUint32(cd + 42, true)
    const name = new TextDecoder().decode(u8.subarray(cd + 46, cd + 46 + nameLen))
    const localNameLen = view.getUint16(localOff + 26, true)
    const localExtraLen = view.getUint16(localOff + 28, true)
    const dataOff = localOff + 30 + localNameLen + localExtraLen
    const extra = u8.slice(localOff + 30 + localNameLen, dataOff)
    const data = u8.slice(dataOff, dataOff + compSize)
    entries.push({ name, method, flag, time, date, crc, compSize, uncompSize, extra, data })
    cd += 46 + nameLen + extraLen + commentLen
  }
  return entries
}

function assetExcelWriteZip(entries) {
  const parts = []
  const cds = []
  let offset = 0
  const enc = new TextEncoder()
  for (const e of entries) {
    const nameBytes = enc.encode(e.name)
    const local = new Uint8Array(30 + nameBytes.length + e.extra.length)
    const lv = new DataView(local.buffer)
    lv.setUint32(0, 0x04034b50, true)
    lv.setUint16(4, 20, true)
    lv.setUint16(6, e.flag, true)
    lv.setUint16(8, e.method, true)
    lv.setUint16(10, e.time, true)
    lv.setUint16(12, e.date, true)
    lv.setUint32(14, e.crc, true)
    lv.setUint32(18, e.data.length, true)
    lv.setUint32(22, e.uncompSize, true)
    lv.setUint16(26, nameBytes.length, true)
    lv.setUint16(28, e.extra.length, true)
    local.set(nameBytes, 30)
    local.set(e.extra, 30 + nameBytes.length)
    const cd = new Uint8Array(46 + nameBytes.length)
    const cv = new DataView(cd.buffer)
    cv.setUint32(0, 0x02014b50, true)
    cv.setUint16(4, 20, true)
    cv.setUint16(6, 20, true)
    cv.setUint16(8, e.flag, true)
    cv.setUint16(10, e.method, true)
    cv.setUint16(12, e.time, true)
    cv.setUint16(14, e.date, true)
    cv.setUint32(16, e.crc, true)
    cv.setUint32(20, e.data.length, true)
    cv.setUint32(24, e.uncompSize, true)
    cv.setUint16(28, nameBytes.length, true)
    cv.setUint32(42, offset, true)
    cd.set(nameBytes, 46)
    parts.push(local, e.data)
    cds.push(cd)
    offset += local.length + e.data.length
  }
  const cdStart = offset
  let cdSize = 0
  cds.forEach(cd => { parts.push(cd); cdSize += cd.length })
  const eocd = new Uint8Array(22)
  const ev = new DataView(eocd.buffer)
  ev.setUint32(0, 0x06054b50, true)
  ev.setUint16(8, entries.length, true)
  ev.setUint16(10, entries.length, true)
  ev.setUint32(12, cdSize, true)
  ev.setUint32(16, cdStart, true)
  parts.push(eocd)
  const total = parts.reduce((s, p) => s + p.length, 0)
  const out = new Uint8Array(total)
  let p = 0
  parts.forEach(part => { out.set(part, p); p += part.length })
  return out
}

async function assetExcelInflate(bytes) {
  const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('deflate-raw'))
  return new Uint8Array(await new Response(stream).arrayBuffer())
}

async function assetExcelDeflate(bytes) {
  const stream = new Blob([bytes]).stream().pipeThrough(new CompressionStream('deflate-raw'))
  return new Uint8Array(await new Response(stream).arrayBuffer())
}

function assetExcelFamilyHolder(asset) {
  if (asset.is_shared) return { group: 'shared', name: 'Dùng chung của phòng', title: '' }
  const user = asset.assigned_to ? allUsers.find(u => u.id == asset.assigned_to) : null
  const name = asset.assigned_to_name || user?.full_name || ''
  if (!name) return { group: 'unused', name: 'Chưa sử dụng', title: '' }
  return { group: 'user', name, title: asset.assigned_job_title || user?.job_title || '' }
}

function assetExcelOrderedAssets() {
  const families = (allAssets || []).map(parent => {
    const holder = assetExcelFamilyHolder(parent)
    const rows = [{ ...parent, _parentName: '', _bold: true, _holder: holder }]
    ;(parent.children || []).forEach(child => {
      rows.push({
        ...child,
        _parentName: parent.name || parent.asset_code || '',
        _bold: false,
        _holder: holder,
      })
    })
    return { holder, rows }
  })
  const rank = group => group === 'user' ? 0 : group === 'shared' ? 1 : 2
  families.sort((a, b) => {
    const byGroup = rank(a.holder.group) - rank(b.holder.group)
    if (byGroup) return byGroup
    const byName = a.holder.name.localeCompare(b.holder.name, 'vi')
    if (byName) return byName
    return String(a.rows[0].asset_code || '').localeCompare(String(b.rows[0].asset_code || ''), 'vi', { numeric: true })
  })
  return families.flatMap(family => family.rows)
}

function assetExcelRecords(flatRows) {
  return flatRows.map(a => {
    const holder = a._holder || assetExcelFamilyHolder(a)
    const brandModel = [a.brand, a.model].filter(Boolean).join(' ')
    const boughtIso = a.purchase_date ? String(a.purchase_date).substring(0, 10) : ''
    const bought = boughtIso ? assetExcelDisplayDate(boughtIso) : ''
    const warranty = boughtIso ? assetExcelDatePlusYears(boughtIso, 3) : ''
    const note = a._parentName ? `Tài sản con của ${a._parentName}` : ''
    return {
      _bold: !!a._bold,
      A: null,
      B: holder.name ? { t: 's', v: holder.name } : null,
      C: holder.title ? { t: 's', v: holder.title } : null,
      D: { t: 's', v: assetExcelCategory(a.category) },
      E: brandModel ? { t: 's', v: brandModel } : null,
      F: a.serial_number ? { t: 's', v: a.serial_number } : null,
      G: a.specifications ? { t: 's', v: a.specifications } : null,
      H: bought ? { t: 's', v: bought } : null,
      I: { t: 'n', v: Number(a.purchase_price) || 0 },
      J: warranty ? { t: 'n', v: warranty } : null,
      K: { t: 's', v: assetExcelCondition(a.status) },
      L: { t: 's', v: 'Công ty cấp' },
      M: null,
      N: a.asset_code ? { t: 's', v: a.asset_code } : null,
      O: note ? { t: 's', v: note } : null,
    }
  })
}

async function exportAssetsExcel() {
  if (!allAssets || allAssets.length === 0) {
    toast('Không có dữ liệu tài sản để xuất', 'warning')
    return
  }

  const flatRows = assetExcelOrderedAssets()

  try {
    const res = await fetch(ASSET_EXCEL_TEMPLATE)
    if (!res.ok) throw new Error('Không tải được file mẫu')
    const src = new Uint8Array(await res.arrayBuffer())
    const entries = assetExcelReadZip(src)
    const sheet = entries.find(e => e.name === 'xl/worksheets/sheet1.xml')
    const stylesEntry = entries.find(e => e.name === 'xl/styles.xml')
    if (!sheet || !stylesEntry) throw new Error('File mẫu thiếu sheet Tài sản')
    const stylesBytes = stylesEntry.method === 0 ? stylesEntry.data : await assetExcelInflate(stylesEntry.data)
    const styled = assetExcelEnsureBoldStyles(new TextDecoder().decode(stylesBytes))
    const stylesOut = new TextEncoder().encode(styled.xml)
    const stylesPacked = await assetExcelDeflate(stylesOut)
    stylesEntry.method = 8
    stylesEntry.crc = assetExcelCrc32(stylesOut)
    stylesEntry.uncompSize = stylesOut.length
    stylesEntry.data = stylesPacked
    const xmlBytes = sheet.method === 0 ? sheet.data : await assetExcelInflate(sheet.data)
    const xml = new TextDecoder().decode(xmlBytes)
    const filled = assetExcelFillSheet(xml, assetExcelRecords(flatRows), styled.boldBase)
    const outBytes = new TextEncoder().encode(filled)
    const packed = await assetExcelDeflate(outBytes)
    sheet.method = 8
    sheet.crc = assetExcelCrc32(outBytes)
    sheet.uncompSize = outBytes.length
    sheet.data = packed
    const zip = assetExcelWriteZip(entries)
    const blob = new Blob([zip], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' })
    const url = URL.createObjectURL(blob)
    const link = document.createElement('a')
    const today = new Date().toISOString().substring(0, 10).replace(/-/g, '')
    link.href = url
    link.download = `Tai_san_PBIMDD_${today}.xlsx`
    document.body.appendChild(link)
    link.click()
    document.body.removeChild(link)
    URL.revokeObjectURL(url)
    toast(`Đã xuất ${flatRows.length} tài sản theo mẫu Excel`, 'success')
  } catch (err) {
    toast('Không xuất được Excel: ' + (err.message || err), 'error')
  }
}

async function openAssetModal(assetId = null) {
  if (!allUsers.length) allUsers = await api('/users')
  $('assetModalTitle').textContent = assetId ? 'Chỉnh sửa tài sản' : 'Thêm tài sản mới'
  $('assetId').value = assetId || ''
  $('assetParentId').value = ''
  $('assetAssignedTo').innerHTML = assetAssigneeOptionsHtml()

  // Ẩn banner tài sản cha mặc định
  if ($('assetParentRow')) $('assetParentRow').classList.add('hidden')
  if ($('assignParentRow')) $('assignParentRow').classList.add('hidden')
  if ($('changeParentUI')) $('changeParentUI').classList.add('hidden')
  if ($('assignParentUI')) $('assignParentUI').classList.add('hidden')

  if (assetId) {
    // Tìm trong tree (cha hoặc con)
    let asset = allAssets.find(a => a.id === assetId)
    if (!asset) allAssets.forEach(a => { if (!asset) asset = (a.children||[]).find(c => c.id === assetId) })
    if (asset) {
      $('assetCode').value = asset.asset_code || ''
      $('assetName').value = asset.name || ''
      $('assetCategory').value = asset.category || 'computer'
      $('assetStatus').value = asset.status || 'active'
      $('assetBrand').value = asset.brand || ''
      $('assetModel').value = asset.model || ''
      $('assetSerial').value = asset.serial_number || ''
      $('assetPurchaseDate').value = asset.purchase_date || ''
      setMoneyInput('assetPurchasePrice', asset.purchase_price || 0)
      setMoneyInput('assetCurrentValue', asset.current_value || 0)
      $('assetDepartment').value = asset.department || ''
      $('assetAssignedTo').value = asset.is_shared ? 'shared' : (asset.assigned_to || '')
      $('assetSpecs').value = asset.specifications || ''
      $('assetDepreciationYears').value = asset.depreciation_years || 0
      $('assetDepreciationStart').value = asset.depreciation_start_date || asset.purchase_date || ''

      // Hiển thị banner tài sản cha nếu là tài sản con
      if (asset.parent_asset_id) {
        $('assetParentId').value = asset.parent_asset_id
        const parentName = asset.parent_asset_name || asset.parent_asset_code || `#${asset.parent_asset_id}`
        $('assetParentLabel').textContent = parentName
        $('assetParentRow').classList.remove('hidden')
        if ($('assignParentRow')) $('assignParentRow').classList.add('hidden')
      } else {
        // Tài sản độc lập → hiển thị section "Gắn vào tài sản cha"
        if ($('assignParentRow')) $('assignParentRow').classList.remove('hidden')
      }
    }
  } else {
    ;['assetCode','assetName','assetBrand','assetModel','assetSerial','assetDepartment','assetSpecs'].forEach(f => { if ($(f)) $(f).value = '' })
    setMoneyInput('assetPurchasePrice', 0)
    setMoneyInput('assetCurrentValue', 0)
    $('assetCategory').value = 'computer'
    $('assetStatus').value = 'active'
    $('assetPurchaseDate').value = today()
    $('assetAssignedTo').value = ''
    $('assetDepreciationYears').value = '0'
    $('assetDepreciationStart').value = today()
    if ($('assignParentRow')) $('assignParentRow').classList.add('hidden')
    _assetSuggestedCode = ''
    applySuggestedAssetCode()
  }
  updateDeprPreview()
  openModal('assetModal')
}

// Mở modal thêm tài sản con cho một tài sản cha
async function openAssetModalAsChild(parentId) {
  if (!allUsers.length) allUsers = await api('/users')
  const parentAsset = allAssets.find(a => a.id === parentId)
  if (!parentAsset) return

  $('assetModalTitle').innerHTML = `<i class="fas fa-sitemap text-blue-500 mr-2"></i>Thêm tài sản con`
  $('assetId').value = ''
  $('assetParentId').value = parentId

  // Hiển thị banner tài sản cha
  $('assetParentLabel').textContent = `[${parentAsset.asset_code}] ${parentAsset.name}`
  $('assetParentRow').classList.remove('hidden')
  if ($('assignParentRow')) $('assignParentRow').classList.add('hidden')
  if ($('changeParentUI')) $('changeParentUI').classList.add('hidden')

  $('assetAssignedTo').innerHTML = assetAssigneeOptionsHtml()

  // Clear các field, inherit phòng ban từ cha
  ;['assetCode','assetName','assetBrand','assetModel','assetSerial','assetSpecs'].forEach(f => { if ($(f)) $(f).value = '' })
  setMoneyInput('assetPurchasePrice', 0)
  setMoneyInput('assetCurrentValue', 0)
  $('assetCategory').value = parentAsset.category || 'computer'
  $('assetStatus').value = 'active'
  $('assetDepartment').value = parentAsset.department || ''
  $('assetAssignedTo').value = parentAsset.is_shared ? 'shared' : (parentAsset.assigned_to || '')
  $('assetPurchaseDate').value = today()
  $('assetDepreciationYears').value = '0'
  $('assetDepreciationStart').value = today()
  _assetSuggestedCode = ''
  applySuggestedAssetCode()

  updateDeprPreview()
  openModal('assetModal')
}

// Bỏ liên kết tài sản cha (chuyển thành tài sản độc lập)
function clearAssetParent() {
  $('assetParentId').value = ''
  $('assetParentRow').classList.add('hidden')
  // Hiển thị section tài sản độc lập nếu đang chỉnh sửa
  if ($('assetId').value) {
    $('assignParentRow').classList.remove('hidden')
    populateParentSelectList('assignParentSelect', null)
  }
  cancelChangeParent()
}

// Populate danh sách dropdown tài sản cha có thể chọn
// excludeId: id của tài sản hiện tại (không đưa vào list)
// currentParentId: id của tài sản cha hiện tại (để bỏ qua hoặc highlight)
function populateParentSelectList(selectId, excludeId) {
  const sel = $(selectId)
  if (!sel) return
  // Chỉ lấy các tài sản cha (không có parent_asset_id) và không phải tài sản hiện tại
  const parentAssets = allAssets.filter(a => !a.parent_asset_id && a.id !== excludeId)
  sel.innerHTML = '<option value="">-- Chọn tài sản cha --</option>' +
    parentAssets.map(a => `<option value="${a.id}">[${a.asset_code}] ${a.name}</option>`).join('')
}

// ── Toggle UI đổi tài sản cha (khi đang là tài sản con) ──
function toggleChangeParentUI() {
  const ui = $('changeParentUI')
  if (!ui) return
  const isHidden = ui.classList.contains('hidden')
  if (isHidden) {
    const currentId = $('assetId').value ? parseInt($('assetId').value) : null
    populateParentSelectList('changeParentSelect', currentId)
    ui.classList.remove('hidden')
  } else {
    ui.classList.add('hidden')
  }
}

function cancelChangeParent() {
  if ($('changeParentUI')) $('changeParentUI').classList.add('hidden')
}

function applyChangeParent() {
  const sel = $('changeParentSelect')
  if (!sel || !sel.value) { showToast('Vui lòng chọn tài sản cha', 'warning'); return }
  const parentId = parseInt(sel.value)
  const parentAsset = allAssets.find(a => a.id === parentId)
  if (!parentAsset) return
  $('assetParentId').value = parentId
  $('assetParentLabel').textContent = `[${parentAsset.asset_code}] ${parentAsset.name}`
  $('assetParentRow').classList.remove('hidden')
  $('assignParentRow').classList.add('hidden')
  cancelChangeParent()
  showToast('Đã chọn tài sản cha mới. Nhấn Lưu để áp dụng.', 'info')
}

// ── Toggle UI gắn tài sản độc lập vào tài sản cha ──
function toggleAssignParentUI() {
  const ui = $('assignParentUI')
  if (!ui) return
  const isHidden = ui.classList.contains('hidden')
  if (isHidden) {
    const currentId = $('assetId').value ? parseInt($('assetId').value) : null
    populateParentSelectList('assignParentSelect', currentId)
    ui.classList.remove('hidden')
  } else {
    ui.classList.add('hidden')
  }
}

function cancelAssignParent() {
  if ($('assignParentUI')) $('assignParentUI').classList.add('hidden')
}

function applyAssignParent() {
  const sel = $('assignParentSelect')
  if (!sel || !sel.value) { showToast('Vui lòng chọn tài sản cha', 'warning'); return }
  const parentId = parseInt(sel.value)
  const parentAsset = allAssets.find(a => a.id === parentId)
  if (!parentAsset) return
  $('assetParentId').value = parentId
  $('assetParentLabel').textContent = `[${parentAsset.asset_code}] ${parentAsset.name}`
  $('assetParentRow').classList.remove('hidden')
  $('assignParentRow').classList.add('hidden')
  cancelAssignParent()
  showToast('Đã gắn vào tài sản cha. Nhấn Lưu để áp dụng.', 'info')
}

function updateDeprPreview() {
  const yrs = parseInt($('assetDepreciationYears')?.value || '0')
  const price = parseMoneyVal('assetPurchasePrice')
  const box = $('deprPreviewBox')
  const txt = $('deprPreviewText')
  if (!box || !txt) return
  if (yrs > 0 && price > 0) {
    const monthly = price / (yrs * 12)
    const yearly = price / yrs
    box.style.display = 'block'
    txt.innerHTML = `Khấu hao <strong>${yrs} năm</strong> = <strong class="text-green-700">${fmt(monthly)}/tháng</strong> &nbsp;|&nbsp; <strong>${fmt(yearly)}/năm</strong> &nbsp;|&nbsp; Tổng: ${fmt(price)}`
  } else {
    box.style.display = 'none'
  }
}

// Live preview khi đổi giá mua
document.addEventListener('input', (e) => {
  if (e.target?.id === 'assetPurchasePrice') updateDeprPreview()
})

$('assetForm').addEventListener('submit', async (e) => {
  e.preventDefault()
  const id = $('assetId').value
  const parentId = $('assetParentId').value ? parseInt($('assetParentId').value) : null
  const data = {
    asset_code: $('assetCode').value, name: $('assetName').value,
    category: $('assetCategory').value, status: $('assetStatus').value,
    brand: $('assetBrand').value, model: $('assetModel').value,
    serial_number: $('assetSerial').value, purchase_date: $('assetPurchaseDate').value,
    purchase_price: parseMoneyVal('assetPurchasePrice'),
    current_value: parseMoneyVal('assetCurrentValue'),
    department: $('assetDepartment').value,
    assigned_to: $('assetAssignedTo').value === 'shared' ? null : (parseInt($('assetAssignedTo').value) || null),
    is_shared: $('assetAssignedTo').value === 'shared' ? 1 : 0,
    specifications: $('assetSpecs').value,
    depreciation_years: parseInt($('assetDepreciationYears').value) || 0,
    depreciation_start_date: $('assetDepreciationStart').value || null,
    parent_asset_id: parentId
  }
  try {
    if (id) {
      await api(`/assets/${id}`, { method: 'put', data })
      // Backend tự động tính lại lịch KH khi có thay đổi depreciation_years, depreciation_start_date hoặc purchase_price
    } else {
      const created = await api('/assets', { method: 'post', data })
      if (created?.asset_code) data.asset_code = created.asset_code
    }
    closeModal('assetModal')
    toast(id ? 'Cập nhật tài sản thành công' : `Đã thêm tài sản ${data.asset_code}`)
    await loadAssets({ preserveView: true })
  } catch (e) { toast('Lỗi: ' + (e.response?.data?.error || e.message), 'error') }
})

async function deleteAsset(id) {
  if (!confirm('Xóa tài sản này?')) return
  try {
    await api(`/assets/${id}`, { method: 'delete' })
    toast('Đã xóa tài sản')
    await loadAssets({ preserveView: true })
  } catch (e) { toast('Lỗi: ' + e.message, 'error') }
}

// Mở chi tiết KH từ bảng tài sản
async function openDeprDetailFromAsset(assetId) {
  navigate('depreciation')
  setTimeout(() => {
    switchDeprTab('assets')
    openDeprDetail(assetId)
  }, 400)
}

// ================================================================
// DEPRECIATION (Khấu hao tài sản)
// ================================================================
let deprSummaryData = null

async function loadDepreciation() {
  initDeprYearFilter()
  switchDeprTab(_openSection || 'monthly')
  await loadDepreciationSummary()
  await loadDeprPending()
}

function initDeprYearFilter() {
  const sel = $('deprYearFilter')
  if (!sel) return
  // Luôn re-init để đảm bảo options đúng
  const cur = new Date().getFullYear()
  const currentVal = sel.value ? parseInt(sel.value) : cur
  sel.innerHTML = ''
  for (let y = cur + 2; y >= cur - 5; y--) {
    const opt = document.createElement('option')
    opt.value = y; opt.textContent = `Năm ${y}`
    if (y === currentVal) opt.selected = true
    sel.appendChild(opt)
  }
  // Nếu chưa chọn năm nào, set default là năm hiện tại
  if (!sel.value) sel.value = cur
}

// Khi thay đổi năm → reset tháng về "Cả năm"
function onDeprYearChange() {
  const monthSel = $('deprMonthFilter')
  if (monthSel) monthSel.value = ''
  loadDepreciationSummary()
}

async function loadDepreciationSummary() {
  // Show loading state
  const kpiEl = $('deprKpiCards')
  const monthlyTbody = $('deprMonthlyTable')
  if (monthlyTbody) monthlyTbody.innerHTML = '<tr><td colspan="7" class="text-center py-6 text-gray-400"><i class="fas fa-spinner fa-spin mr-2"></i>Đang tải...</td></tr>'
  try {
    const year = $('deprYearFilter')?.value || new Date().getFullYear()
    const month = $('deprMonthFilter')?.value || ''
    let url = `/depreciation/summary?year=${year}`
    if (month) url += `&month=${month}`
    deprSummaryData = await api(url)
    renderDeprKpiCards(deprSummaryData)
    renderDeprMonthlyTable(deprSummaryData)
    renderDeprAssetsTable(deprSummaryData)
    // Nếu đang filter tháng, tự switch sang tab monthly để xem chi tiết
    const selectedMonth = $('deprMonthFilter')?.value
    if (selectedMonth) switchDeprTab('monthly')
  } catch (e) { toast('Lỗi tải dữ liệu khấu hao: ' + e.message, 'error') }
}

async function loadDeprPending() {
  try {
    const rows = await api('/depreciation/monthly-unallocated?limit=24')
    renderDeprPendingTable(rows)
    // Badge - chỉ đếm 3 tháng gần nhất để badge không quá lớn
    const badge = $('deprPendingBadge')
    if (badge) {
      if (rows.length > 0) { badge.textContent = rows.length; badge.style.cssText = 'display:inline-flex!important' }
      else { badge.style.cssText = 'display:none!important' }
    }
  } catch (e) { /* silent */ }
}

function renderDeprKpiCards(data) {
  const el = $('deprKpiCards')
  if (!el || !data) return
  const st = data.total_stats || {}
  const monthlySummary = data.monthly_summary || []
  const selectedMonth = data.month
  const selectedYear = data.year

  // Tính tổng từ monthly_summary (1 tháng hoặc cả năm tùy filter)
  const totalDepr = monthlySummary.reduce((s, m) => s + (m.total_depreciation || 0), 0)
  const allocated = monthlySummary.reduce((s, m) => s + (m.allocated_amount || 0), 0)
  const pending = monthlySummary.reduce((s, m) => s + (m.pending_allocation || 0), 0)

  const periodLabel = selectedMonth
    ? `T${selectedMonth}/${selectedYear}`
    : `Năm ${selectedYear}`

  el.innerHTML = [
    { label: 'Tài sản đang KH', value: st.total_assets || 0, sub: `Tổng giá trị: ${fmtMoney(st.total_purchase_value || 0)}`, icon: 'laptop', color: '#0066CC' },
    { label: 'KH/tháng (hiện tại)', value: fmtMoney(st.total_monthly_depreciation || 0), sub: 'Tổng tất cả tài sản đang KH', icon: 'calendar-alt', color: '#8B5CF6' },
    { label: `Tổng KH ${periodLabel}`, value: fmtMoney(totalDepr), sub: `Đã phân bổ: ${fmtMoney(allocated)}`, icon: 'chart-bar', color: '#00A651' },
    { label: `Chờ phân bổ ${periodLabel}`, value: fmtMoney(pending), sub: pending > 0 ? 'Cần phân bổ vào dự án' : 'Đã phân bổ hết ✓', icon: 'clock', color: pending > 0 ? '#FF6B00' : '#6B7280' }
  ].map(s => `<div class="kpi-card" style="border-color:${s.color}">
    <div class="flex justify-between">
      <div>
        <p class="text-xs text-gray-500">${s.label}</p>
        <p class="text-lg font-bold mt-1" style="color:${s.color}">${s.value}</p>
        <p class="text-xs text-gray-400 mt-0.5">${s.sub}</p>
      </div>
      <div class="w-10 h-10 rounded-xl flex items-center justify-center" style="background:${s.color}20">
        <i class="fas fa-${s.icon}" style="color:${s.color}"></i>
      </div>
    </div>
  </div>`).join('')
}

function renderDeprMonthlyTable(data) {
  const tbody = $('deprMonthlyTable')
  if (!tbody || !data) return
  const months = data.monthly_summary || []
  const curY = new Date().getFullYear()
  const curM = new Date().getMonth() + 1
  const selectedYear = parseInt($('deprYearFilter')?.value || curY)
  const selectedMonth = parseInt($('deprMonthFilter')?.value || '0') || null

  if (months.length === 0) {
    const msg = selectedMonth
      ? `Không có tài sản nào đang khấu hao trong T${selectedMonth}/${selectedYear}`
      : `Không có tài sản nào đang khấu hao trong năm ${selectedYear}`
    tbody.innerHTML = `<tr><td colspan="7" class="text-center py-8 text-gray-400">
      <i class="fas fa-info-circle mr-2"></i>${msg}
    </td></tr>`
    return
  }

  tbody.innerHTML = months.map(m => {
    const isPast = (m.year < curY) || (m.year == curY && m.month < curM)
    const isCur = (m.year == curY && m.month == curM)
    const alloc = m.allocated_amount || 0
    const pending = m.pending_allocation || 0
    const isFullAllocated = pending < 1
    return `<tr class="table-row${isCur ? ' bg-blue-50' : ''}">
      <td class="py-2.5 px-3 font-semibold text-gray-700">
        T${m.month}/${m.year}${isCur ? ' <span class="text-xs text-blue-600 ml-1">(Tháng hiện tại)</span>' : ''}
      </td>
      <td class="py-2.5 px-3 text-center text-gray-600">${m.asset_count}</td>
      <td class="py-2.5 px-3 text-right font-bold text-purple-700">${fmt(m.total_depreciation)}</td>
      <td class="py-2.5 px-3 text-right text-green-700">${fmt(alloc)}</td>
      <td class="py-2.5 px-3 text-right ${pending > 0 ? 'text-orange-600 font-semibold' : 'text-gray-400'}">${pending > 0 ? fmt(pending) : '-'}</td>
      <td class="py-2.5 px-3 text-center">
        ${isFullAllocated
          ? '<span class="badge" style="background:#d1fae5;color:#065f46"><i class="fas fa-check mr-1"></i>Đã phân bổ</span>'
          : isPast || isCur
            ? '<span class="badge" style="background:#fef3c7;color:#92400e"><i class="fas fa-clock mr-1"></i>Chờ phân bổ</span>'
            : '<span class="badge badge-todo">Chưa đến hạn</span>'
        }
      </td>
      <td class="py-2.5 px-3 text-center">
        ${(isPast || isCur) && !isFullAllocated
          ? `<button onclick="allocateDeprMonth(${m.year},${m.month})" class="btn-primary text-xs px-3 py-1.5">
               <i class="fas fa-share mr-1"></i>Phân bổ vào dự án
             </button>`
          : isFullAllocated
            ? `<span class="text-xs text-gray-400"><i class="fas fa-check-circle text-green-500 mr-1"></i>Hoàn thành</span>`
            : '<span class="text-xs text-gray-300">Chưa đến hạn</span>'
        }
      </td>
    </tr>`
  }).join('')

  // Nếu filter theo tháng cụ thể → hiển thị chi tiết tài sản trong tháng đó
  renderDeprMonthDetailSection(data)
}

// Hiển thị bảng chi tiết từng tài sản trong tháng được chọn
function renderDeprMonthDetailSection(data) {
  const detailSection = $('deprMonthDetailSection')
  if (!detailSection) return
  const monthDetail = data.month_detail || []
  const selectedMonth = parseInt($('deprMonthFilter')?.value || '0') || null
  const selectedYear = parseInt($('deprYearFilter')?.value || new Date().getFullYear())

  if (!selectedMonth || monthDetail.length === 0) {
    detailSection.style.display = 'none'
    return
  }

  detailSection.style.display = 'block'
  const tbody = detailSection.querySelector('#deprMonthDetailTable')
  if (!tbody) return

  tbody.innerHTML = monthDetail.map(row => `
    <tr class="table-row">
      <td class="py-2 px-3">
        <span class="font-mono text-xs font-bold text-primary">${row.asset_code}</span>
        <div class="text-xs text-gray-500">${row.asset_name}</div>
      </td>
      <td class="py-2 px-3 text-right text-sm">${fmt(row.purchase_price)}</td>
      <td class="py-2 px-3 text-right font-semibold text-purple-700">${fmt(row.depreciation_amount)}</td>
      <td class="py-2 px-3 text-right text-orange-600">${fmt(row.accumulated_amount)}</td>
      <td class="py-2 px-3 text-right font-bold text-primary">${fmt(row.net_book_value)}</td>
      <td class="py-2 px-3 text-center">
        ${row.is_allocated
          ? '<span class="badge" style="background:#d1fae5;color:#065f46"><i class="fas fa-check mr-1"></i>Đã PB</span>'
          : '<span class="badge badge-todo">Chưa PB</span>'}
      </td>
    </tr>
  `).join('')
}

function renderDeprAssetsTable(data) {
  const tbody = $('deprAssetsTable')
  if (!tbody || !data) return
  const assets = data.active_assets || []
  if (assets.length === 0) {
    tbody.innerHTML = '<tr><td colspan="9" class="text-center py-8 text-gray-400">Chưa có tài sản nào đang khấu hao</td></tr>'
    return
  }

  tbody.innerHTML = assets.map(a => {
    const totalMonths = (a.depreciation_years || 0) * 12
    const usedMonths = a.purchase_price > 0 ? Math.round((a.accumulated_depreciation || 0) / (a.monthly_depreciation || 1)) : 0
    const pct = totalMonths > 0 ? Math.min(100, Math.round(usedMonths / totalMonths * 100)) : 0
    const netVal = a.net_book_value || 0
    return `<tr class="table-row">
      <td class="py-2.5 px-3">
        <div class="font-semibold text-gray-800 text-sm">${a.asset_code}</div>
        <div class="text-xs text-gray-500">${a.name}</div>
        <div class="text-xs text-gray-400">${getAssetCategoryName(a.category)}</div>
      </td>
      <td class="py-2.5 px-3 text-right text-sm">${fmt(a.purchase_price)}</td>
      <td class="py-2.5 px-3 text-center">
        <span class="badge" style="background:#ede9fe;color:#5b21b6">${a.depreciation_years} năm</span>
      </td>
      <td class="py-2.5 px-3 text-center text-xs text-gray-600">${a.depreciation_start_date || '-'}</td>
      <td class="py-2.5 px-3 text-right font-semibold text-purple-700">${fmt(a.monthly_depreciation)}</td>
      <td class="py-2.5 px-3 text-right text-orange-600">${fmt(a.accumulated_depreciation || 0)}</td>
      <td class="py-2.5 px-3 text-right font-bold text-primary">${fmt(netVal)}</td>
      <td class="py-2.5 px-3" style="min-width:140px">
        <div class="flex items-center gap-2">
          <div class="progress-bar flex-1" style="height:8px">
            <div class="progress-fill${pct > 80 ? ' danger' : ''}" style="width:${pct}%"></div>
          </div>
          <span class="text-xs font-semibold ${pct > 80 ? 'text-red-600' : 'text-gray-600'}">${pct}%</span>
        </div>
        <div class="text-xs text-gray-400 mt-0.5">${usedMonths}/${totalMonths} tháng</div>
      </td>
      <td class="py-2.5 px-3 text-center">
        <button onclick="openDeprDetail(${a.id})" class="btn-secondary text-xs px-2 py-1">
          <i class="fas fa-list-alt mr-1"></i>Chi tiết
        </button>
      </td>
    </tr>`
  }).join('')
}

function renderDeprPendingTable(rows) {
  const tbody = $('deprPendingTable')
  if (!tbody) return
  if (rows.length === 0) {
    tbody.innerHTML = '<tr><td colspan="5" class="text-center py-8 text-gray-400"><i class="fas fa-check-circle text-green-400 text-2xl mb-2 block"></i>Tất cả đã được phân bổ!</td></tr>'
    // Cập nhật summary info nếu có
    const summaryEl = $('deprPendingSummary')
    if (summaryEl) summaryEl.innerHTML = '<span class="text-green-600 text-sm font-medium"><i class="fas fa-check-circle mr-1"></i>Tất cả đã phân bổ</span>'
    return
  }
  const totalPending = rows.reduce((s, r) => s + (r.total_depreciation || 0), 0)
  // Cập nhật summary info
  const summaryEl = $('deprPendingSummary')
  if (summaryEl) summaryEl.innerHTML = `<span class="text-orange-600 text-sm font-semibold">${rows.length} tháng chờ phân bổ — Tổng: ${fmtMoney(totalPending)}</span>`

  const curY = new Date().getFullYear()
  const curM = new Date().getMonth() + 1
  tbody.innerHTML = rows.map(r => {
    const isCurrentMonth = (r.year == curY && r.month == curM)
    const isPast = (r.year < curY) || (r.year == curY && r.month < curM)
    return `
    <tr class="table-row${isCurrentMonth ? ' bg-blue-50' : ''}">
      <td class="py-2.5 px-3 font-semibold text-gray-700">
        Tháng ${r.month}/${r.year}
        ${isCurrentMonth ? '<span class="ml-2 badge" style="background:#dbeafe;color:#1d4ed8;font-size:10px">Tháng này</span>' : ''}
        ${isPast && !isCurrentMonth ? '<span class="ml-2 badge" style="background:#fef3c7;color:#92400e;font-size:10px">Quá hạn</span>' : ''}
      </td>
      <td class="py-2.5 px-3 text-center text-gray-600">${r.asset_count} tài sản</td>
      <td class="py-2.5 px-3 text-right font-bold text-orange-600">${fmt(r.total_depreciation)}</td>
      <td class="py-2.5 px-3 text-center">
        <span id="deprPreview-${r.year}-${r.month}" class="text-xs text-gray-400 italic">
          <i class="fas fa-spinner fa-spin mr-1"></i>Đang tải...
        </span>
      </td>
      <td class="py-2.5 px-3 text-center">
        <button onclick="allocateDeprMonth(${r.year},${r.month})" class="btn-primary text-xs px-3 py-1.5">
          <i class="fas fa-share mr-1"></i>Phân bổ
        </button>
      </td>
    </tr>
  `}).join('')

  // Load preview cho từng tháng (bất đồng bộ, không block render)
  rows.forEach(r => loadDeprRowPreview(r.year, r.month))
}

// Load preview dự án cho một dòng trong bảng chờ phân bổ
async function loadDeprRowPreview(year, month) {
  const el = $(`deprPreview-${year}-${month}`)
  if (!el) return
  try {
    const preview = await api(`/depreciation/allocation-preview?year=${year}&month=${month}`)
    if (preview.eligible_count === 0) {
      el.innerHTML = '<span class="text-red-500"><i class="fas fa-exclamation-triangle mr-1"></i>Không có dự án</span>'
    } else {
      const projList = preview.eligible_projects.map(p => `<span title="${p.name} (bắt đầu ${p.start_date})" class="inline-block bg-blue-100 text-blue-700 text-xs rounded px-1.5 py-0.5 mr-1">${p.code}</span>`).join('')
      const excludedNote = preview.excluded_count > 0
        ? `<span class="text-gray-400 text-xs ml-1" title="${preview.excluded_projects.map(p=>p.code+': '+p.reason).join('; ')}">+${preview.excluded_count} chưa bắt đầu</span>`
        : ''
      el.innerHTML = projList + excludedNote
    }
  } catch {
    el.innerHTML = '<span class="text-gray-400 text-xs">-</span>'
  }
}

// Sửa dữ liệu khấu hao orphan (is_allocated=1 nhưng không có shared_cost tương ứng)
async function repairOrphanedDepr() {
  if (!confirm('Kiểm tra và sửa dữ liệu khấu hao bị lỗi?\n\nThao tác này sẽ:\n• Tìm các tháng khấu hao đã đánh dấu "đã phân bổ" nhưng không có chi phí chung tương ứng\n• Reset các tháng đó về trạng thái "chưa phân bổ"\n\nLưu ý: Thao tác này an toàn và có thể phân bổ lại sau.')) return
  try {
    const res = await api('/depreciation/repair-orphaned', { method: 'post', data: {} })
    if (res.repaired === 0) {
      toast('✅ Không có dữ liệu lỗi - tất cả dữ liệu khấu hao đều hợp lệ')
    } else {
      toast(`✅ Đã sửa ${res.repaired} dòng khấu hao lỗi cho ${res.affected_assets} tài sản\nCác tháng bị ảnh hưởng: ${res.affected_months.join(', ')}`)
    }
    await loadDepreciationSummary()
    await loadDeprPending()
  } catch (e) { toast('Lỗi: ' + (e.response?.data?.error || e.message), 'error') }
}

async function allocateDeprMonth(year, month) {
  const monthName = `T${month}/${year}`
  try {
    // Lấy preview để biết dự án nào sẽ được phân bổ
    const preview = await api(`/depreciation/allocation-preview?year=${year}&month=${month}`)
    const fiscalYear = month < 2 ? year - 1 : year
    const fiscalLabel = preview.fiscal_year_label || `NTC${fiscalYear}`

    if (preview.eligible_count === 0) {
      toast(`Không có dự án nào đã bắt đầu từ tháng ${monthName} trở về trước để phân bổ`, 'warning')
      return
    }

    // Tạo confirm dialog chi tiết
    const eligibleLines = preview.eligible_projects.map(p =>
      `  ✅ ${p.code} - ${p.name} (bắt đầu ${p.start_date || '?'}): ${fmtMoney(p.amount)}`
    ).join('\n')
    const excludedLines = preview.excluded_projects.length > 0
      ? '\n\nDự án KHÔNG được tính (chưa bắt đầu):\n' + preview.excluded_projects.map(p =>
          `  ❌ ${p.code} - ${p.name}: ${p.reason}`
        ).join('\n')
      : ''

    const msg = `Phân bổ khấu hao tháng ${monthName} vào Chi phí chung?

Tổng khấu hao: ${fmtMoney(preview.total_depreciation)} (${preview.asset_count} tài sản)
Chia đều cho ${preview.eligible_count} dự án đã bắt đầu:

${eligibleLines}${excludedLines}

Thao tác này không thể hoàn tác.`

    if (!confirm(msg)) return

    const res = await api('/depreciation/allocate-to-shared-cost', { method: 'post', data: { year, month } })
    const ntcLabel = res.fiscal_year_label || fiscalLabel
    // Hiển thị chi tiết từng dự án trong toast
    const projDetail = res.projects
      ? res.projects.map(p => `${p.code}: ${fmtMoney(p.amount)}`).join(' | ')
      : `${fmtMoney(res.per_project)}/dự án`
    toast(`✅ Đã phân bổ ${fmtMoney(res.total_depreciation)} (${ntcLabel}) cho ${res.project_count} dự án\n${projDetail}`)
    await loadDepreciationSummary()
    await loadDeprPending()
  } catch (e) { toast('Lỗi: ' + (e.response?.data?.error || e.message), 'error') }
}

function switchDeprTab(tab) {
  writeSection('depreciation', tab, 'monthly')
  ;['monthly','assets','pending'].forEach(t => {
    const btn = $(`deprTab-${t}`)
    const content = $(`deprContent-${t}`)
    if (btn) btn.classList.toggle('active', t === tab)
    if (content) content.style.display = t === tab ? 'block' : 'none'
  })
}

// Modal chi tiết lịch KH từng tài sản
let deprDetailAssetId = null

async function openDeprDetail(assetId) {
  deprDetailAssetId = assetId
  // Khởi tạo year filter
  const sel = $('deprDetailYear')
  if (sel) {
    const cur = new Date().getFullYear()
    sel.innerHTML = ''
    for (let y = cur + 2; y >= cur - 3; y--) {
      const opt = document.createElement('option')
      opt.value = y; opt.textContent = `Năm ${y}`
      if (y === cur) opt.selected = true
      sel.appendChild(opt)
    }
  }
  openModal('deprDetailModal')
  await loadAssetDeprDetail()
}

async function loadAssetDeprDetail() {
  if (!deprDetailAssetId) return
  try {
    const year = $('deprDetailYear')?.value || new Date().getFullYear()
    const res = await api(`/assets/${deprDetailAssetId}/depreciation?year=${year}`)
    const asset = res.asset
    const schedule = res.schedule || []

    $('deprDetailTitle').textContent = `Lịch KH: ${asset.name} (${asset.asset_code})`
    const infoEl = $('deprDetailAssetInfo')
    if (infoEl) {
      infoEl.innerHTML = `
        <div><div class="text-xs text-gray-400">Giá mua</div><div class="font-bold text-gray-800">${fmt(asset.purchase_price)}</div></div>
        <div><div class="text-xs text-gray-400">KH/tháng</div><div class="font-bold text-purple-700">${fmt(asset.monthly_depreciation)}</div></div>
        <div><div class="text-xs text-gray-400">Thời hạn KH</div><div class="font-bold text-gray-700">${asset.depreciation_years} năm (${(asset.depreciation_years||0)*12} tháng)</div></div>
        <div><div class="text-xs text-gray-400">Giá trị còn lại</div><div class="font-bold text-primary">${fmt(asset.net_book_value)}</div></div>
        <div><div class="text-xs text-gray-400">Đã KH lũy kế</div><div class="font-bold text-orange-600">${fmt(asset.accumulated_depreciation)}</div></div>
        <div><div class="text-xs text-gray-400">Trạng thái KH</div><div><span class="badge text-xs" style="background:#ede9fe;color:#5b21b6">${asset.depreciation_status==='active'?'Đang KH':'Không KH'}</span></div></div>
      `
    }

    const tbody = $('deprDetailTable')
    if (tbody) {
      if (schedule.length === 0) {
        tbody.innerHTML = `<tr><td colspan="5" class="text-center py-6 text-gray-400">Không có dữ liệu năm ${year}</td></tr>`
      } else {
        tbody.innerHTML = schedule.map(row => `
          <tr class="table-row${row.is_allocated ? '' : ''}">
            <td class="py-2 px-3 font-medium text-gray-700">Tháng ${row.month}/${row.year}</td>
            <td class="py-2 px-3 text-right text-purple-700 font-semibold">${fmt(row.depreciation_amount)}</td>
            <td class="py-2 px-3 text-right text-orange-600">${fmt(row.accumulated_amount)}</td>
            <td class="py-2 px-3 text-right text-primary font-bold">${fmt(row.net_book_value)}</td>
            <td class="py-2 px-3 text-center">
              ${row.is_allocated
                ? '<span class="badge" style="background:#d1fae5;color:#065f46"><i class="fas fa-check mr-1"></i>Đã phân bổ</span>'
                : '<span class="badge badge-todo">Chưa phân bổ</span>'}
            </td>
          </tr>
        `).join('')
      }
    }
  } catch (e) { toast('Lỗi: ' + e.message, 'error') }
}

import fs from 'node:fs'
import path from 'node:path'
import os from 'node:os'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { fileURLToPath } from 'node:url'

const execFileAsync = promisify(execFile)
const __filename = fileURLToPath(import.meta.url)
const __dirname = path.dirname(__filename)
const ROOT_DIR = path.resolve(__dirname, '..')

const CATALOGO_PATH = path.join(__dirname, 'local-data', 'catalogo-11-maquinarias.json')
const EVIDENCIAS_DIR = path.join(ROOT_DIR, 'evidencias-locales', 'aduanas-china')
const VISUALES_DIR = path.join(ROOT_DIR, 'evidencias-locales', 'placas-visuales')
const TEMP_HTML_DIR = path.join(os.tmpdir(), 'sajama-evidencias-html')

const EDGE_PATHS = [
  'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
  'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
  'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
]

function findBrowser() {
  for (const p of EDGE_PATHS) {
    if (fs.existsSync(p)) return p
  }
  throw new Error('No se encontró Microsoft Edge ni Chrome instalado para renderizar PDFs.')
}

function esc(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
}

function fmtNum(n, dec = 2) {
  return Number(n || 0).toLocaleString('en-US', {
    minimumFractionDigits: dec,
    maximumFractionDigits: dec,
  })
}

function numeroEnLetrasUSD(amount) {
  const num = Math.round(Number(amount) || 0)
  const ones = ['', 'ONE', 'TWO', 'THREE', 'FOUR', 'FIVE', 'SIX', 'SEVEN', 'EIGHT', 'NINE',
    'TEN', 'ELEVEN', 'TWELVE', 'THIRTEEN', 'FOURTEEN', 'FIFTEEN', 'SIXTEEN', 'SEVENTEEN', 'EIGHTEEN', 'NINETEEN']
  const tens = ['', '', 'TWENTY', 'THIRTY', 'FORTY', 'FIFTY', 'SIXTY', 'SEVENTY', 'EIGHTY', 'NINETY']
  function below1000(n) {
    let s = ''
    if (n >= 100) { s += ones[Math.floor(n / 100)] + ' HUNDRED '; n %= 100 }
    if (n >= 20) { s += tens[Math.floor(n / 10)] + ' '; n %= 10 }
    if (n > 0) s += ones[n] + ' '
    return s.trim()
  }
  let res = ''
  const thousands = Math.floor(num / 1000)
  const rest = num % 1000
  if (thousands > 0) res += below1000(thousands) + ' THOUSAND '
  if (rest > 0) res += below1000(rest)
  return `SAY U.S. DOLLARS ${res.trim() || 'ZERO'} ONLY`
}

function montoChinoMayus(amount) {
  const digits = ['零', '壹', '贰', '叁', '肆', '伍', '陆', '柒', '捌', '玖']
  const units = ['', '拾', '佰', '仟', '万', '拾', '佰']
  const s = String(Math.round(Number(amount) || 0))
  let out = ''
  for (let i = 0; i < s.length; i++) {
    const d = Number(s[i])
    const pos = s.length - 1 - i
    if (d !== 0) {
      out += digits[d] + (units[pos] || '')
    } else if (pos === 4 && !out.endsWith('万')) {
      out += '万'
    } else if (!out.endsWith('零') && i < s.length - 1 && Number(s[i + 1]) !== 0) {
      out += '零'
    }
  }
  return `美元${out.replace(/零+$/, '')}元整`
}

function barcodeSvg(code, width = 180, height = 28) {
  let x = 2
  const bars = []
  for (let i = 0; i < code.length; i++) {
    const c = code.charCodeAt(i)
    const w1 = (c % 2) + 1
    const w2 = ((c >> 1) % 2) + 1
    const w3 = ((c >> 2) % 3) + 1
    bars.push(`<rect x="${x}" y="0" width="${w1}" height="${height}" fill="#111"/>`)
    x += w1 + 1
    bars.push(`<rect x="${x}" y="0" width="${w2}" height="${height}" fill="#111"/>`)
    x += w2 + w3
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${Math.max(x + 2, 100)} ${height}" preserveAspectRatio="none">${bars.join('')}</svg>`
}

function selloRojoCircularSvg(nombreEmpresa, subtexto, uscc) {
  const shortName = nombreEmpresa.slice(0, 14)
  return `<svg xmlns="http://www.w3.org/2000/svg" width="116" height="116" viewBox="0 0 120 120">
    <circle cx="60" cy="60" r="54" fill="none" stroke="#c81e1e" stroke-width="3.2" opacity="0.88"/>
    <circle cx="60" cy="60" r="49" fill="none" stroke="#c81e1e" stroke-width="1" opacity="0.75"/>
    <polygon points="60,34 65,49 81,49 68,58 73,73 60,64 47,73 52,58 39,49 55,49" fill="#c81e1e" opacity="0.86"/>
    <text x="60" y="25" text-anchor="middle" font-size="8.2" fill="#c81e1e" font-family="SimSun">${esc(shortName)}</text>
    <text x="60" y="88" text-anchor="middle" font-size="8.5" fill="#c81e1e" font-family="SimSun">${esc(subtexto)}</text>
    <text x="60" y="100" text-anchor="middle" font-size="6.4" fill="#c81e1e" font-family="SimSun">${esc(uscc.slice(-10))}</text>
  </svg>`
}

function selloAduanaChinaSvg(puertoCodigo, fecha) {
  return `<svg xmlns="http://www.w3.org/2000/svg" width="148" height="72" viewBox="0 0 160 78">
    <rect x="3" y="3" width="154" height="72" rx="4" fill="none" stroke="#c81e1e" stroke-width="2.6" opacity="0.9"/>
    <rect x="7" y="7" width="146" height="64" rx="2" fill="none" stroke="#c81e1e" stroke-width="0.9" opacity="0.75"/>
    <text x="80" y="24" text-anchor="middle" font-size="11.5" fill="#c81e1e" font-family="SimSun">中华人民共和国海关</text>
    <text x="80" y="42" text-anchor="middle" font-size="12" fill="#c81e1e" font-family="SimSun">验讫放行章 (${esc(puertoCodigo)})</text>
    <text x="80" y="59" text-anchor="middle" font-size="9.5" fill="#c81e1e" font-family="SimSun">RELEASED ${esc(fecha)}</text>
  </svg>`
}

function selloNavieraSvg(fecha) {
  return `<svg xmlns="http://www.w3.org/2000/svg" width="156" height="66" viewBox="0 0 170 72">
    <rect x="3" y="3" width="164" height="66" rx="4" fill="none" stroke="#1d4ed8" stroke-width="2.2" opacity="0.88"/>
    <text x="85" y="22" text-anchor="middle" font-size="10.5" fill="#1d4ed8" font-family="SimSun">中远海运集装箱运输有限公司</text>
    <text x="85" y="39" text-anchor="middle" font-size="10" fill="#1d4ed8" font-family="SimSun">SHIPPED ON BOARD / 已装船</text>
    <text x="85" y="56" text-anchor="middle" font-size="9" fill="#1d4ed8" font-family="SimSun">COSCO SHIPPING · ${esc(fecha)}</text>
  </svg>`
}

const BASE_PDF_CSS = `
  @page { size: A4 portrait; margin: 10mm 11mm; }
  * { box-sizing: border-box; margin: 0; padding: 0; }
  body {
    font-family: "SimSun", serif;
    font-size: 9pt;
    color: #111827;
    line-height: 1.35;
    background: #ffffff;
  }
  .page { width: 100%; }
  table { width: 100%; border-collapse: collapse; }
  th, td { border: 1px solid #374151; padding: 4px 6px; vertical-align: top; }
  th { background: #f3f4f6; font-weight: 700; text-align: left; }
  .mono { font-family: "SimSun", serif; letter-spacing: 0.25px; }
  .right { text-align: right; }
  .center { text-align: center; }
  .bold { font-weight: 700; }
  .small { font-size: 7.5pt; color: #374151; }
  .xs { font-size: 7pt; color: #4b5563; }
  .label { font-size: 7.2pt; color: #374151; font-weight: 700; display: block; margin-bottom: 2px; }
  .red { color: #b91c1c; }
  .navy { color: #1e3a8a; }
`

// ── 1. 海运提单 (OCEAN BILL OF LADING) ────────────────────────────────
function htmlBL(m, emp) {
  const a = m.aduana
  return `<!DOCTYPE html><html lang="zh-CN"><head><meta charset="UTF-8"><style>
    ${BASE_PDF_CSS}
    .bl-head { display: flex; justify-content: space-between; align-items: center; border-bottom: 3px solid #1e3a8a; padding-bottom: 6px; margin-bottom: 8px; }
    .carrier { font-size: 15pt; font-weight: 900; color: #1e3a8a; letter-spacing: 0.5px; }
    .carrier-sub { font-size: 8.5pt; color: #1e40af; font-weight: 700; }
    .bl-badge { border: 2px solid #b91c1c; color: #b91c1c; font-weight: 900; padding: 3px 10px; font-size: 9pt; border-radius: 3px; }
    .cargo-table th { background: #dbeafe; color: #1e3a8a; text-align: center; font-size: 8pt; }
    .stamp-wrap { display: flex; justify-content: space-between; align-items: flex-end; margin-top: 10px; }
  </style></head><body><div class="page">
    <div class="bl-head">
      <div>
        <div class="carrier">COSCO SHIPPING LINES 中远海运</div>
        <div class="carrier-sub">海 运 提 单 · OCEAN BILL OF LADING (COMBINED TRANSPORT / PORT TO PORT)</div>
      </div>
      <div class="center">
        <div class="bl-badge">正本 ORIGINAL</div>
        <div class="xs mono" style="margin-top:3px">B/L NO.: <b>${esc(a.blNo)}</b></div>
      </div>
    </div>

    <table>
      <tr>
        <td style="width:52%">
          <span class="label">托运人 SHIPPER / EXPORTER</span>
          <div class="bold">${esc(a.exportadorZh)}</div>
          <div class="small">${esc(a.exportadorEn)}</div>
          <div class="xs">${esc(a.exportadorDir)}</div>
          <div class="xs mono">统一社会信用代码 USCC: ${esc(a.exportadorUscc)}</div>
        </td>
        <td style="width:48%">
          <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:5px;">
            <div>
              <span class="label">提单号 BILL OF LADING NO.</span>
              <div class="bold mono navy" style="font-size:10.5pt">${esc(a.blNo)}</div>
            </div>
            <div>${barcodeSvg(a.blNo, 130, 24)}</div>
          </div>
          <div class="small"><b>订舱号 Booking No.:</b> <span class="mono">BK-${esc(a.blNo.slice(-8))}</span></div>
          <div class="small"><b>出口报关关联号 DIM Ref.:</b> <span class="mono bold red">${esc(a.dimReferencia)}</span></div>
          <div class="small"><b>合同号 Export Ref. / S/C:</b> <span class="mono">${esc(a.contratoNo)}</span></div>
        </td>
      </tr>
      <tr>
        <td>
          <span class="label">收货人 CONSIGNEE</span>
          <div class="bold">${esc(emp.nombreZh)}</div>
          <div class="small bold">${esc(m.empresa)} (NIT: ${esc(emp.nit)})</div>
          <div class="xs">${esc(emp.direccion)}</div>
          <div class="xs">TEL: ${esc(emp.telefono)}</div>
        </td>
        <td rowspan="2">
          <span class="label">运输条款及交货说明 CARRIER'S RECEIPT & TRANSIT CLAUSE</span>
          <div class="xs" style="margin-top:4px; line-height:1.45">
            货物表面状况良好，已装上本提单所载明之远洋船舶。承运人同意按背面条款将货物运至卸货港并转运交付至收货人指定之玻利维亚保税清关口岸。<br/>
            <b>CARGO IN TRANSIT TO BOLIVIA (TRÁNSITO ADUANERO A BOLIVIA — LEY GENERAL DE ADUANAS).</b><br/>
            SHIPPER'S LOAD, STOW AND COUNT (SLAC). HEAVY MACHINERY UNIT WITH VERIFIED CHASSIS NUMBER.
          </div>
          <div style="margin-top:8px; padding:4px 6px; background:#eff6ff; border:1px solid #93c5fd;" class="xs">
            <b>发票号 Invoice No.:</b> <span class="mono">${esc(a.facturaReferencia)}</span><br/>
            <b>装箱单号 Packing List:</b> <span class="mono">${esc(a.listaEmpaqueReferencia)}</span><br/>
            <b>内部编号 Asset Code:</b> <span class="mono">${esc(m.codigo)}</span>
          </div>
        </td>
      </tr>
      <tr>
        <td>
          <span class="label">通知方 NOTIFY PARTY</span>
          <div class="bold">${esc(m.empresa)} — DEPTO. IMPORTACIONES Y ADUANAS</div>
          <div class="xs">${esc(emp.direccion)} | TEL: ${esc(emp.telefono)}</div>
        </td>
      </tr>
    </table>

    <table style="margin-top:-1px">
      <tr>
        <td style="width:28%"><span class="label">前程运输 PRE-CARRIAGE BY</span><div>中国内陆拖车 / INLAND TRUCK</div></td>
        <td style="width:24%"><span class="label">收货地 PLACE OF RECEIPT</span><div>${esc(a.puertoSalidaZh)}</div></td>
        <td style="width:24%"><span class="label">装货港 PORT OF LOADING</span><div class="bold">${esc(a.puertoSalidaZh)}</div></td>
        <td style="width:24%"><span class="label">船名及航次 VESSEL & VOYAGE</span><div class="bold mono">${esc(a.buqueViaje)}</div></td>
      </tr>
      <tr>
        <td><span class="label">卸货港 PORT OF DISCHARGE</span><div class="bold">${esc(a.puertoDestinoZh)}</div></td>
        <td><span class="label">最终交货地 PLACE OF DELIVERY</span><div class="bold">LA PAZ / EL ALTO, BOLIVIA</div></td>
        <td><span class="label">运输条款 SERVICE MODE</span><div>CY / CY (重型机械专线)</div></td>
        <td><span class="label">运费支付 FREIGHT TERMS</span><div class="bold navy">运费预付 FREIGHT PREPAID</div></td>
      </tr>
    </table>

    <table class="cargo-table" style="margin-top:8px">
      <thead>
        <tr>
          <th style="width:22%">集装箱号 / 封号 / 唛头<br/>CONTAINER / SEAL / MARKS</th>
          <th style="width:10%">件数及包装<br/>PKGS</th>
          <th style="width:42%">货物名称、型号及底盘号<br/>DESCRIPTION OF GOODS & SERIAL NO.</th>
          <th style="width:13%">毛重<br/>GROSS WEIGHT</th>
          <th style="width:13%">尺码体积<br/>MEASUREMENT</th>
        </tr>
      </thead>
      <tbody>
        <tr style="height:215px">
          <td class="mono small">
            <b>箱号/舱位 Container:</b><br/>${esc(a.contenedor)}<br/><br/>
            <b>铅封号 Seal No.:</b><br/>${esc(a.sello)}<br/><br/>
            <b>唛头 Shipping Marks:</b><br/>
            ${esc(m.empresa)}<br/>
            BOLIVIA VIA ARICA<br/>
            CODE: ${esc(m.codigo)}<br/>
            VIN: ${esc(m.serie)}
          </td>
          <td class="center bold">
            1 台<br/>(1 UNIT)<br/><br/>
            <span class="xs">${esc(a.empaqueZh)}</span>
          </td>
          <td>
            <div class="bold" style="font-size:9.5pt">${esc(m.nombreZh)}</div>
            <div class="bold navy">${esc(m.nombreEs)}</div>
            <div class="small" style="margin-top:5px">
              <b>品牌 Brand:</b> ${esc(m.marca)}<br/>
              <b>规格型号 Model:</b> <span class="mono bold">${esc(m.modelo)}</span><br/>
              <b>车架号/底盘号 Chassis/VIN:</b> <span class="mono bold red">${esc(m.serie)}</span><br/>
              <b>发动机型号 Engine:</b> ${esc(m.motor)}<br/>
              <b>制造年份 Year / Status:</b> ${esc(m.anioFabricacion)} · ${esc(m.condicionZh)}<br/>
              <b>商品编码 HS CODE:</b> <span class="mono bold">${esc(a.hsCode)}</span><br/>
              <b>净重 Net Weight:</b> ${fmtNum(a.pesoNetoKg, 0)} KGS<br/>
              <b>外形尺寸 Dimensions:</b> ${esc(a.dimensionesM)} M<br/>
              <b>关联海关报关单/DIM:</b> <span class="mono bold">${esc(a.dimReferencia)}</span>
            </div>
            <div class="xs" style="margin-top:8px; border-top:1px dashed #9ca3af; padding-top:4px">
              REMARKS: SHIPPER DECLARES MACHINE IS DRAINED OF FUEL & BATTERY DISCONNECTED FOR SAFE OCEAN CARRIAGE.
            </div>
          </td>
          <td class="right bold mono">${fmtNum(a.pesoBrutoKg, 2)}<br/>KGS</td>
          <td class="right bold mono">${fmtNum(a.volumenCbm, 2)}<br/>CBM</td>
        </tr>
        <tr style="background:#f8fafc">
          <td colspan="3" class="bold">合计 TOTAL: ONE (1) UNIT HEAVY MACHINERY ONLY — 壹台整机</td>
          <td class="right bold mono">${fmtNum(a.pesoBrutoKg, 2)} KGS</td>
          <td class="right bold mono">${fmtNum(a.volumenCbm, 2)} CBM</td>
        </tr>
      </tbody>
    </table>

    <table style="margin-top:8px">
      <tr>
        <td style="width:34%"><span class="label">正本提单份数 NO. OF ORIGINAL B/L</span><div class="bold">THREE (3) ORIGINALS / 叁份正本</div></td>
        <td style="width:33%"><span class="label">装船日期 SHIPPED ON BOARD DATE</span><div class="bold mono">${esc(a.fechaEmbarque)}</div></td>
        <td style="width:33%"><span class="label">签发地点及日期 PLACE & DATE OF ISSUE</span><div class="bold">${esc(a.puertoSalidaZh.split(' ')[0])} · ${esc(a.fechaEmbarque)}</div></td>
      </tr>
    </table>

    <div class="stamp-wrap">
      <div class="xs" style="width:55%">
        <b>承运人签章 SIGNED FOR THE CARRIER (COSCO SHIPPING LINES CO., LTD.):</b><br/>
        本提单数据与出口商业发票 (${esc(a.facturaReferencia)})、装箱单 (${esc(a.listaEmpaqueReferencia)}) 及海关报关单 (${esc(a.aduanaNo)} / ${esc(a.dimReferencia)}) 核对一致（单单相符）。
      </div>
      <div>${selloNavieraSvg(a.fechaEmbarque)}</div>
    </div>
  </div></body></html>`
}

// ── 2. 商业发票 (COMMERCIAL INVOICE) ──────────────────────────────────
function htmlFactura(m, emp) {
  const a = m.aduana
  const flete = Math.round(m.precioUsd * 0.055)
  const seguro = Math.round(m.precioUsd * 0.008)
  const fob = m.precioUsd - flete - seguro
  return `<!DOCTYPE html><html lang="zh-CN"><head><meta charset="UTF-8"><style>
    ${BASE_PDF_CSS}
    .letterhead { text-align: center; border-bottom: 2.5px solid #111827; padding-bottom: 6px; margin-bottom: 8px; }
    .lh-zh { font-size: 14pt; font-weight: 900; color: #111827; letter-spacing: 1px; }
    .lh-en { font-size: 9pt; font-weight: 700; color: #374151; }
    .doc-title { text-align: center; font-size: 14pt; font-weight: 900; letter-spacing: 4px; margin: 8px 0 4px; color: #111827; }
    .doc-sub { text-align: center; font-size: 9.5pt; font-weight: 700; letter-spacing: 2px; margin-bottom: 10px; color: #374151; }
    .inv-table th { background: #f3f4f6; text-align: center; font-size: 8.2pt; }
    .stamp-row { display: flex; justify-content: space-between; align-items: flex-end; margin-top: 14px; }
  </style></head><body><div class="page">
    <div class="letterhead">
      <div class="lh-zh">${esc(a.exportadorZh)}</div>
      <div class="lh-en">${esc(a.exportadorEn)}</div>
      <div class="xs">地址 ADD: ${esc(a.exportadorDir)} | 统一社会信用代码 USCC: <span class="mono">${esc(a.exportadorUscc)}</span></div>
    </div>

    <div class="doc-title">商 业 发 票</div>
    <div class="doc-sub">COMMERCIAL INVOICE</div>

    <table>
      <tr>
        <td style="width:55%">
          <span class="label">买方 / 收货人 TO (BUYER / CONSIGNEE):</span>
          <div class="bold">${esc(emp.nombreZh)}</div>
          <div class="bold">${esc(m.empresa)}</div>
          <div class="small">税号 TAX ID / NIT: <span class="mono bold">${esc(emp.nit)}</span></div>
          <div class="xs">${esc(emp.direccion)}</div>
          <div class="xs">TEL: ${esc(emp.telefono)}</div>
        </td>
        <td style="width:45%">
          <div class="small"><b>发票号码 INVOICE NO.:</b> <span class="mono bold red">${esc(a.facturaReferencia)}</span></div>
          <div class="small"><b>开票日期 DATE:</b> <span class="mono bold">${esc(a.fechaDeclaracion)}</span></div>
          <div class="small"><b>销售合同号 S/C NO.:</b> <span class="mono">${esc(a.contratoNo)}</span></div>
          <div class="small"><b>海运提单号 B/L NO.:</b> <span class="mono">${esc(a.blNo)}</span></div>
          <div class="small"><b>报关单/DIM号:</b> <span class="mono bold">${esc(a.dimReferencia)}</span></div>
          <div class="small"><b>付款方式 PAYMENT:</b> T/T 30% 预付 / 70% 见提单副本</div>
        </td>
      </tr>
      <tr>
        <td>
          <span class="label">起运港 PORT OF LOADING / 船名航次 VESSEL:</span>
          <div class="small">${esc(a.puertoSalidaZh)} · <span class="mono">${esc(a.buqueViaje)}</span></div>
        </td>
        <td>
          <span class="label">目的港 DESTINATION / 贸易术语 INCOTERMS 2020:</span>
          <div class="small bold">${esc(a.puertoDestinoZh)} · <span class="navy">${esc(a.incoterm)}</span></div>
        </td>
      </tr>
    </table>

    <table class="inv-table" style="margin-top:10px">
      <thead>
        <tr>
          <th style="width:6%">项号<br/>NO.</th>
          <th style="width:13%">商品编码<br/>HS CODE</th>
          <th style="width:45%">品名、规格型号及整机序列号<br/>DESCRIPTION OF GOODS, MODEL & CHASSIS NO.</th>
          <th style="width:10%">数量<br/>QTY</th>
          <th style="width:13%">单价 (美元)<br/>UNIT PRICE</th>
          <th style="width:13%">总金额 (美元)<br/>AMOUNT (USD)</th>
        </tr>
      </thead>
      <tbody>
        <tr style="height:175px">
          <td class="center bold">01</td>
          <td class="center mono bold">${esc(a.hsCode)}</td>
          <td>
            <div class="bold" style="font-size:9.5pt">${esc(m.nombreZh)}</div>
            <div class="bold">${esc(m.nombreEs)}</div>
            <div class="small" style="margin-top:6px">
              <b>品牌 Brand:</b> ${esc(m.marca)}<br/>
              <b>型号 Model:</b> <span class="mono bold">${esc(m.modelo)}</span><br/>
              <b>底盘号/车架号 Chassis / VIN:</b> <span class="mono bold red">${esc(m.serie)}</span><br/>
              <b>发动机 Engine:</b> ${esc(m.motor)}<br/>
              <b>状态 Condition:</b> ${esc(m.anioFabricacion)}年产 · ${esc(m.condicionZh)}<br/>
              <b>集装箱/舱位 Container:</b> <span class="mono">${esc(a.contenedor)}</span><br/>
              <b>净重/毛重 N.W./G.W.:</b> ${fmtNum(a.pesoNetoKg, 0)} KGS / ${fmtNum(a.pesoBrutoKg, 0)} KGS
            </div>
          </td>
          <td class="center bold">1 台<br/>(1 UNIT)</td>
          <td class="right mono bold">USD ${fmtNum(m.precioUsd)}</td>
          <td class="right mono bold">USD ${fmtNum(m.precioUsd)}</td>
        </tr>
        <tr>
          <td colspan="4" class="small">
            <b>价格构成明细 (${esc(a.incoterm)} BREAKDOWN):</b>
            出厂离岸价 FOB China: <span class="mono">USD ${fmtNum(fob)}</span> +
            海运费 Ocean Freight: <span class="mono">USD ${fmtNum(flete)}</span> +
            保险费 Insurance: <span class="mono">USD ${fmtNum(seguro)}</span>
          </td>
          <td class="bold center">合计 TOTAL</td>
          <td class="right mono bold red" style="font-size:10pt">USD ${fmtNum(m.precioUsd)}</td>
        </tr>
      </tbody>
    </table>

    <table style="margin-top:8px">
      <tr>
        <td>
          <div class="small"><b>总金额英文大写 TOTAL IN WORDS:</b> <span class="bold">${esc(numeroEnLetrasUSD(m.precioUsd))}</span></div>
          <div class="small" style="margin-top:3px"><b>总金额中文大写:</b> <span class="bold">${esc(montoChinoMayus(m.precioUsd))}</span> (参考汇率 BCB 1 USD = 12.58 BOB · 折合 ${fmtNum(m.precioUsd * 12.58)} Bs)</div>
          <div class="xs" style="margin-top:5px">
            <b>原产地声明 COUNTRY OF ORIGIN:</b> 中华人民共和国 (PEOPLE'S REPUBLIC OF CHINA) — 兹证明本商业发票所列货物、价值及车架号真实无误。
          </div>
        </td>
      </tr>
    </table>

    <div class="stamp-row">
      <div class="small" style="width:62%">
        <b>收款银行信息 BENEFICIARY BANK DETAILS:</b><br/>
        BANK OF CHINA (中国银行股份有限公司) · SWIFT: BKCHCNBJ<br/>
        BENEFICIARY: ${esc(a.exportadorEn)}<br/>
        REF: ${esc(a.facturaReferencia)} / ${esc(m.codigo)} / ${esc(a.dimReferencia)}
      </div>
      <div class="center">
        ${selloRojoCircularSvg(a.exportadorZh, '出口业务专用章', a.exportadorUscc)}
        <div class="xs bold">授权签字盖章 AUTHORIZED SIGNATURE & STAMP</div>
      </div>
    </div>
  </div></body></html>`
}

// ── 3. 装箱单 (PACKING LIST) ──────────────────────────────────────────
function htmlPackingList(m, emp) {
  const a = m.aduana
  return `<!DOCTYPE html><html lang="zh-CN"><head><meta charset="UTF-8"><style>
    ${BASE_PDF_CSS}
    .letterhead { text-align: center; border-bottom: 2.5px solid #111827; padding-bottom: 6px; margin-bottom: 8px; }
    .lh-zh { font-size: 14pt; font-weight: 900; color: #111827; }
    .lh-en { font-size: 9pt; font-weight: 700; color: #374151; }
    .doc-title { text-align: center; font-size: 14pt; font-weight: 900; letter-spacing: 5px; margin: 8px 0 4px; }
    .doc-sub { text-align: center; font-size: 9.5pt; font-weight: 700; letter-spacing: 2px; margin-bottom: 10px; color: #374151; }
    .pk-table th { background: #f3f4f6; text-align: center; font-size: 8pt; }
    .stamp-row { display: flex; justify-content: space-between; align-items: flex-end; margin-top: 14px; }
  </style></head><body><div class="page">
    <div class="letterhead">
      <div class="lh-zh">${esc(a.exportadorZh)}</div>
      <div class="lh-en">${esc(a.exportadorEn)}</div>
      <div class="xs">地址 ADD: ${esc(a.exportadorDir)} | 统一社会信用代码 USCC: <span class="mono">${esc(a.exportadorUscc)}</span></div>
    </div>

    <div class="doc-title">装 箱 单</div>
    <div class="doc-sub">PACKING LIST (HEAVY MACHINERY / OVER-DIMENSIONAL CARGO)</div>

    <table>
      <tr>
        <td style="width:55%">
          <span class="label">收货人 TO (CONSIGNEE):</span>
          <div class="bold">${esc(emp.nombreZh)}</div>
          <div class="bold">${esc(m.empresa)} (NIT: ${esc(emp.nit)})</div>
          <div class="xs">${esc(emp.direccion)}</div>
        </td>
        <td style="width:45%">
          <div class="small"><b>装箱单号 PACKING LIST NO.:</b> <span class="mono bold red">${esc(a.listaEmpaqueReferencia)}</span></div>
          <div class="small"><b>关联发票号 INVOICE NO.:</b> <span class="mono">${esc(a.facturaReferencia)}</span></div>
          <div class="small"><b>海运提单号 B/L NO.:</b> <span class="mono">${esc(a.blNo)}</span></div>
          <div class="small"><b>报关单/DIM号:</b> <span class="mono bold">${esc(a.dimReferencia)}</span></div>
          <div class="small"><b>日期 DATE:</b> <span class="mono">${esc(a.fechaDeclaracion)}</span></div>
        </td>
      </tr>
      <tr>
        <td>
          <span class="label">装货港 PORT OF LOADING & 船名航次 VESSEL:</span>
          <div class="small">${esc(a.puertoSalidaZh)} · <span class="mono">${esc(a.buqueViaje)}</span></div>
        </td>
        <td>
          <span class="label">卸货港 PORT OF DISCHARGE & 柜号 CONTAINER / SEAL:</span>
          <div class="small">${esc(a.puertoDestinoZh)} · <span class="mono bold">${esc(a.contenedor)} / ${esc(a.sello)}</span></div>
        </td>
      </tr>
    </table>

    <table class="pk-table" style="margin-top:10px">
      <thead>
        <tr>
          <th style="width:17%">唛头及编号<br/>SHIPPING MARKS</th>
          <th style="width:33%">货品名称、规格及车架号<br/>DESCRIPTION & CHASSIS NO.</th>
          <th style="width:10%">数量<br/>QTY</th>
          <th style="width:14%">尺寸 (长x宽x高)<br/>DIMENSIONS (M)</th>
          <th style="width:9%">净重<br/>N.W.(KG)</th>
          <th style="width:9%">毛重<br/>G.W.(KG)</th>
          <th style="width:8%">体积<br/>CBM</th>
        </tr>
      </thead>
      <tbody>
        <tr style="height:175px">
          <td class="mono xs">
            <b>${esc(m.empresa)}</b><br/>
            LA PAZ / BOLIVIA<br/>
            VIA ARICA PORT<br/><br/>
            ASSET: ${esc(m.codigo)}<br/>
            MODEL: ${esc(m.modelo)}<br/>
            VIN:<br/><b>${esc(m.serie)}</b><br/>
            C/NO. 1/1
          </td>
          <td>
            <div class="bold" style="font-size:9.2pt">${esc(m.nombreZh)}</div>
            <div class="bold">${esc(m.nombreEs)}</div>
            <div class="small" style="margin-top:6px">
              <b>品牌/型号:</b> ${esc(m.marca)} · <span class="mono bold">${esc(m.modelo)}</span><br/>
              <b>整机车架号/底盘号 (VIN):</b> <span class="mono bold red">${esc(m.serie)}</span><br/>
              <b>发动机型号:</b> ${esc(m.motor)}<br/>
              <b>HS 编码:</b> <span class="mono">${esc(a.hsCode)}</span><br/>
              <b>包装方式 Packaging:</b> ${esc(a.empaqueZh)}
            </div>
            <div class="xs" style="margin-top:8px; background:#f9fafb; border:1px solid #d1d5db; padding:4px">
              <b>随车附件清单 (INCLUDED IN CAB / TOOLBOX):</b><br/>
              1. 随车标准维修工具箱 1 套 (Standard Tool Kit)<br/>
              2. 中/英文操作保养手册及合格证 1 套 (Manual & Factory Cert.)<br/>
              3. 滤芯保养包及备用钥匙 2 把 (Filter Kit & 2 Ignition Keys)
            </div>
          </td>
          <td class="center bold">1 台<br/>(1 UNIT)</td>
          <td class="center mono small">${esc(a.dimensionesM)} m</td>
          <td class="right mono bold">${fmtNum(a.pesoNetoKg, 0)}</td>
          <td class="right mono bold">${fmtNum(a.pesoBrutoKg, 0)}</td>
          <td class="right mono bold">${fmtNum(a.volumenCbm, 2)}</td>
        </tr>
        <tr style="background:#f8fafc">
          <td colspan="2" class="bold">合计 TOTAL PACKAGES: 1 台 (ONE UNIT ONLY — ${esc(a.empaqueZh)})</td>
          <td class="center bold">1 UNIT</td>
          <td class="center xs">已过磅核验 VGM OK</td>
          <td class="right mono bold">${fmtNum(a.pesoNetoKg, 0)}</td>
          <td class="right mono bold">${fmtNum(a.pesoBrutoKg, 0)}</td>
          <td class="right mono bold">${fmtNum(a.volumenCbm, 2)}</td>
        </tr>
      </tbody>
    </table>

    <table style="margin-top:8px">
      <tr>
        <td class="xs">
          <b>重量及配载核对声明 VGM & LASHING CERTIFICATE NOTE:</b>
          本装箱单所列净重 (${fmtNum(a.pesoNetoKg, 0)} KG)、毛重 (${fmtNum(a.pesoBrutoKg, 0)} KG) 及体积 (${fmtNum(a.volumenCbm, 2)} CBM) 已经港区过磅核实，与海运提单 (${esc(a.blNo)}) 及中华人民共和国海关出口货物报关单 (${esc(a.aduanaNo)} / ${esc(a.dimReferencia)}) 完全一致。非木质包装 (NON-WOODEN PACKING / NUDE HEAVY MACHINERY)。
        </td>
      </tr>
    </table>

    <div class="stamp-row">
      <div class="small" style="width:62%">
        <b>装船核验人 PACKING INSPECTOR:</b> 张伟 (ZHANG WEI) — 质检部<br/>
        <b>核验日期 DATE:</b> <span class="mono">${esc(a.fechaDeclaracion)}</span><br/>
        <b>单证一致编号:</b> <span class="mono">${esc(m.codigo)} · ${esc(a.dimReferencia)}</span>
      </div>
      <div class="center">
        ${selloRojoCircularSvg(a.exportadorZh, '储运装箱专用章', a.exportadorUscc)}
        <div class="xs bold">出口单位签章 EXPORTER STAMP</div>
      </div>
    </div>
  </div></body></html>`
}

// ── 4. 中华人民共和国海关出口货物报关单 (CUSTOMS DECLARATION / DIM) ───
function htmlDIM(m, emp) {
  const a = m.aduana
  const flete = Math.round(m.precioUsd * 0.055)
  const seguro = Math.round(m.precioUsd * 0.008)
  return `<!DOCTYPE html><html lang="zh-CN"><head><meta charset="UTF-8"><style>
    ${BASE_PDF_CSS}
    body { font-family: "SimSun", "Microsoft YaHei", sans-serif; font-size: 8.2pt; }
    .customs-top { display: flex; justify-content: space-between; align-items: flex-end; margin-bottom: 4px; }
    .customs-title { text-align: center; font-size: 14pt; font-weight: 900; letter-spacing: 3px; flex: 1; }
    .customs-sub { text-align: center; font-size: 7.5pt; color: #374151; margin-top: 2px; }
    .grid td { padding: 3px 5px; border: 1px solid #111827; }
    .g-lbl { font-size: 6.8pt; color: #374151; display: block; margin-bottom: 1px; }
    .g-val { font-size: 8.2pt; font-weight: 700; color: #111827; }
    .items-tbl th { background: #f3f4f6; text-align: center; font-size: 7.5pt; border: 1px solid #111827; padding: 3px; }
    .items-tbl td { border: 1px solid #111827; padding: 4px; font-size: 7.8pt; }
  </style></head><body><div class="page">
    <div class="customs-top">
      <div style="width:170px">
        ${barcodeSvg(a.aduanaNo, 155, 22)}
        <div class="xs mono">预录入编号: ${esc(a.preEntradaNo)}</div>
      </div>
      <div>
        <div class="customs-title">中华人民共和国海关出口货物报关单</div>
        <div class="customs-sub">CHINA CUSTOMS EXPORT DECLARATION (中国国际贸易单一窗口) · 关联DIM/ póliza: <b class="mono red">${esc(a.dimReferencia)}</b></div>
      </div>
      <div style="width:170px" class="right">
        <div class="xs">海关编号 CUSTOMS NO.:</div>
        <div class="mono bold" style="font-size:9pt">${esc(a.aduanaNo)}</div>
        <div class="xs mono">页码: 1 / 1</div>
      </div>
    </div>

    <table class="grid">
      <tr>
        <td colspan="2" style="width:40%"><span class="g-lbl">境内发货人 (${esc(a.exportadorUscc)})</span><div class="g-val">${esc(a.exportadorZh)}</div></td>
        <td style="width:18%"><span class="g-lbl">出境关别</span><div class="g-val">${esc(a.puertoSalidaZh.split(' ')[0])} (${esc(a.puertoCodigo)})</div></td>
        <td style="width:14%"><span class="g-lbl">出口日期</span><div class="g-val mono">${esc(a.fechaEmbarque)}</div></td>
        <td style="width:14%"><span class="g-lbl">申报日期</span><div class="g-val mono">${esc(a.fechaDeclaracion)}</div></td>
        <td style="width:14%"><span class="g-lbl">备案号 / DIM编号</span><div class="g-val mono red">${esc(a.dimReferencia)}</div></td>
      </tr>
      <tr>
        <td colspan="2"><span class="g-lbl">境外收货人 (OVERSEAS CONSIGNEE)</span><div class="g-val">${esc(m.empresa)} (${esc(emp.nit)})</div><div class="xs">${esc(emp.nombreZh)}</div></td>
        <td><span class="g-lbl">运输方式</span><div class="g-val">水路运输 (2)</div></td>
        <td colspan="2"><span class="g-lbl">运输工具名称及航次号</span><div class="g-val mono">${esc(a.buqueViaje)}</div></td>
        <td><span class="g-lbl">提运单号</span><div class="g-val mono">${esc(a.blNo)}</div></td>
      </tr>
      <tr>
        <td colspan="2"><span class="g-lbl">生产销售单位</span><div class="g-val">${esc(a.exportadorZh)}</div></td>
        <td><span class="g-lbl">监管方式</span><div class="g-val">一般贸易 (0110)</div></td>
        <td><span class="g-lbl">征免性质</span><div class="g-val">一般征税 (101)</div></td>
        <td><span class="g-lbl">许可证号</span><div class="g-val">—</div></td>
        <td><span class="g-lbl">合同协议号</span><div class="g-val mono">${esc(a.contratoNo)}</div></td>
      </tr>
      <tr>
        <td><span class="g-lbl">贸易国(地区)</span><div class="g-val">玻利维亚 (BOL)</div></td>
        <td><span class="g-lbl">运抵国(地区)</span><div class="g-val">玻利维亚 (BOL)</div></td>
        <td><span class="g-lbl">指运港</span><div class="g-val">${esc(a.puertoDestinoZh.split(' ')[0])}</div></td>
        <td><span class="g-lbl">离境口岸</span><div class="g-val">${esc(a.puertoSalidaZh.split(' ')[0])}</div></td>
        <td colspan="2"><span class="g-lbl">包装种类</span><div class="g-val">裸装 / 框架箱 (00/NE)</div></td>
      </tr>
      <tr>
        <td><span class="g-lbl">件数</span><div class="g-val mono">1 台</div></td>
        <td><span class="g-lbl">毛重(千克)</span><div class="g-val mono">${fmtNum(a.pesoBrutoKg, 2)}</div></td>
        <td><span class="g-lbl">净重(千克)</span><div class="g-val mono">${fmtNum(a.pesoNetoKg, 2)}</div></td>
        <td><span class="g-lbl">成交方式</span><div class="g-val">${esc(a.incoterm.split(' ')[0])} (1)</div></td>
        <td><span class="g-lbl">运费 (USD)</span><div class="g-val mono">${fmtNum(flete)}</div></td>
        <td><span class="g-lbl">保费 (USD)</span><div class="g-val mono">${fmtNum(seguro)}</div></td>
      </tr>
      <tr>
        <td colspan="6">
          <span class="g-lbl">随附单证及编号</span>
          <div class="small mono">
            [商业发票: ${esc(a.facturaReferencia)}] &nbsp; [装箱单: ${esc(a.listaEmpaqueReferencia)}] &nbsp; [海运提单: ${esc(a.blNo)}] &nbsp; [玻利维亚海关DIM/PÓLIZA: ${esc(a.dimReferencia)}]
          </div>
        </td>
      </tr>
      <tr>
        <td colspan="6">
          <span class="g-lbl">标记唛码及备注 (MARKS, CHASSIS / VIN & CONTAINER REMARKS)</span>
          <div class="small">
            <b>整机车架号/底盘号 (CHASSIS / VIN):</b> <span class="mono bold red">${esc(m.serie)}</span> &nbsp;|&nbsp;
            <b>发动机型号:</b> ${esc(m.motor)} &nbsp;|&nbsp;
            <b>柜号/封号:</b> <span class="mono">${esc(a.contenedor)} / ${esc(a.sello)}</span><br/>
            <b>尺寸体积:</b> ${esc(a.dimensionesM)} M (${fmtNum(a.volumenCbm, 2)} CBM) &nbsp;|&nbsp;
            <b>玻利维亚收货企业:</b> ${esc(m.empresa)} &nbsp;|&nbsp;
            <b>对应设备编码:</b> <span class="mono">${esc(m.codigo)}</span> &nbsp;|&nbsp;
            <b>PÓLIZA / DIM:</b> <span class="mono bold">${esc(a.dimReferencia)}</span>
          </div>
        </td>
      </tr>
    </table>

    <table class="items-tbl" style="margin-top:6px">
      <thead>
        <tr>
          <th style="width:5%">项号</th>
          <th style="width:12%">商品编号<br/>(HS CODE)</th>
          <th style="width:35%">商品名称及规格型号<br/>(含海关规范申报要素)</th>
          <th style="width:10%">数量及单位</th>
          <th style="width:11%">单价 / 总价<br/>(币制)</th>
          <th style="width:10%">原产国(地区)</th>
          <th style="width:10%">最终目的国</th>
          <th style="width:7%">征免</th>
        </tr>
      </thead>
      <tbody>
        <tr style="height:145px">
          <td class="center bold">01</td>
          <td class="center mono bold">${esc(a.hsCode)}</td>
          <td>
            <div class="bold">${esc(m.nombreZh)}</div>
            <div class="xs bold">${esc(m.nombreEs)}</div>
            <div class="xs" style="margin-top:4px; line-height:1.35">
              <b>规范申报要素:</b> ${esc(a.declaracionElementos)}
            </div>
            <div class="xs mono" style="margin-top:4px">
              型号: ${esc(m.modelo)} | VIN: ${esc(m.serie)}
            </div>
          </td>
          <td class="center">
            <div class="bold">1 台</div>
            <div class="xs mono">${fmtNum(a.pesoNetoKg, 0)} 千克</div>
          </td>
          <td class="right mono">
            <div>${fmtNum(m.precioUsd)}</div>
            <div class="bold red">${fmtNum(m.precioUsd)}</div>
            <div class="xs">美元 (USD/502)</div>
          </td>
          <td class="center">中国<br/>(CHN/142)</td>
          <td class="center">玻利维亚<br/>(BOL/604)</td>
          <td class="center">照章征税</td>
        </tr>
      </tbody>
    </table>

    <table class="grid" style="margin-top:6px">
      <tr>
        <td style="width:34%">
          <span class="g-lbl">特殊关系确认 / 价格影响确认 / 特许权使用费</span>
          <div class="xs">特殊关系确认: 否 &nbsp;|&nbsp; 价格影响确认: 否 &nbsp;|&nbsp; 支付特许权使用费确认: 否</div>
        </td>
        <td style="width:33%">
          <span class="g-lbl">报关人员 / 申报单位</span>
          <div class="small">报关员: 李明华 (证号: 3203001948)</div>
          <div class="xs">中远海运报关代理有限公司</div>
        </td>
        <td style="width:33%">
          <span class="g-lbl">兹申明对以上内容承担如实申报、依法纳税之法律责任</span>
          <div class="xs">申报日期: <span class="mono">${esc(a.fechaDeclaracion)}</span></div>
        </td>
      </tr>
      <tr>
        <td colspan="2" style="height:82px; vertical-align:middle">
          <div class="xs">
            <b>海关批注及签章 CUSTOMS ENDORSEMENT:</b><br/>
            经审核，单单相符（提单 ${esc(a.blNo)}、发票 ${esc(a.facturaReferencia)}、装箱单 ${esc(a.listaEmpaqueReferencia)} 与本报关单一致），整机车架号 <span class="mono bold">${esc(m.serie)}</span> 核验通过，准予放行出境转运玻利维亚（对应进口编号 ${esc(a.dimReferencia)}）。
          </div>
        </td>
        <td class="center" style="vertical-align:middle">
          ${selloAduanaChinaSvg(a.puertoCodigo, a.fechaEmbarque)}
        </td>
      </tr>
    </table>
  </div></body></html>`
}

// ── Placa metálica y tarjeta técnica (PNG para Storage Emulator) ──────
function htmlTarjetaActivo({ codigo, empresa, nombreEs, nombreZh, modelo, serie, motor, precioUsd, estado, numPoliza, color, tipo }) {
  const badgeColor = color || '#166534'
  return `<!DOCTYPE html><html lang="es"><head><meta charset="UTF-8"><style>
    * { box-sizing: border-box; margin: 0; padding: 0; }
    body { width: 840px; height: 520px; font-family: "Microsoft YaHei", Arial, sans-serif; background: linear-gradient(135deg, #0f172a 0%, #1e293b 60%, #16241f 100%); color: #fff; padding: 28px; display: flex; flex-direction: column; justify-content: space-between; overflow: hidden; }
    .top { display: flex; justify-content: space-between; align-items: center; border-bottom: 2px solid rgba(255,255,255,0.15); padding-bottom: 14px; }
    .brand { font-size: 14px; font-weight: 800; letter-spacing: 1.5px; color: #e4d825; text-transform: uppercase; }
    .pill { background: ${badgeColor}; padding: 6px 14px; border-radius: 999px; font-size: 13px; font-weight: 800; }
    .mid { display: flex; gap: 24px; align-items: center; margin: 16px 0; }
    .icon-box { width: 220px; height: 220px; border-radius: 18px; background: rgba(255,255,255,0.06); border: 2px solid rgba(228,216,37,0.35); display: flex; flex-direction: column; align-items: center; justify-content: center; flex-shrink: 0; }
    .code-big { font-size: 34px; font-weight: 900; color: #e4d825; font-family: Consolas, monospace; }
    .info h1 { font-size: 27px; font-weight: 900; line-height: 1.2; margin-bottom: 6px; }
    .info h2 { font-size: 18px; font-weight: 600; color: #cbd5e1; margin-bottom: 14px; }
    .specs { display: grid; grid-template-columns: 1fr 1fr; gap: 10px; }
    .spec { background: rgba(255,255,255,0.07); padding: 9px 12px; border-radius: 10px; border-left: 3px solid #e4d825; }
    .spec span { display: block; font-size: 11px; color: #94a3b8; text-transform: uppercase; }
    .spec b { font-size: 14px; font-family: Consolas, monospace; color: #f8fafc; }
    .bot { display: flex; justify-content: space-between; align-items: center; border-top: 1px solid rgba(255,255,255,0.15); padding-top: 12px; font-size: 12px; color: #94a3b8; }
  </style></head><body>
    <div class="top">
      <div>
        <div class="brand">${esc(empresa)} · SAJAMA 4x4 (LOCAL)</div>
        <div style="font-size:12px; color:#94a3b8; margin-top:2px">FICHA VISUAL DE ${esc(tipo)} / 设备技术卡片</div>
      </div>
      <div class="pill">${esc(estado)}</div>
    </div>
    <div class="mid">
      <div class="icon-box">
        <svg width="108" height="108" viewBox="0 0 64 64" fill="none">
          <rect x="6" y="28" width="38" height="18" rx="4" stroke="#E4D825" stroke-width="3"/>
          <path d="M44 33H54L58 41V46H44V33Z" stroke="#E4D825" stroke-width="3"/>
          <circle cx="17" cy="49" r="6" fill="#0f172a" stroke="#E4D825" stroke-width="3"/>
          <circle cx="34" cy="49" r="6" fill="#0f172a" stroke="#E4D825" stroke-width="3"/>
          <circle cx="51" cy="49" r="6" fill="#0f172a" stroke="#E4D825" stroke-width="3"/>
          <path d="M14 28V16H32V28" stroke="#94a3b8" stroke-width="2.5"/>
        </svg>
        <div class="code-big">${esc(codigo)}</div>
      </div>
      <div class="info" style="flex:1">
        <h1>${esc(nombreEs)}</h1>
        <h2>${esc(nombreZh)}</h2>
        <div class="specs">
          <div class="spec"><span>Modelo / 型号</span><b>${esc(modelo)}</b></div>
          <div class="spec"><span>Chasis / Serie (VIN)</span><b>${esc(serie)}</b></div>
          <div class="spec"><span>Póliza / DIM</span><b>${esc(numPoliza)}</b></div>
          <div class="spec"><span>Valor Referencia</span><b>USD ${fmtNum(precioUsd, 0)}</b></div>
        </div>
      </div>
    </div>
    <div class="bot">
      <div>${esc(motor || 'Equipo certificado de importación — Evidencia local SAJAMA 4x4')}</div>
      <div style="font-family:Consolas,monospace">LOCAL EMULATOR ASSET</div>
    </div>
  </body></html>`
}

function htmlPlacaSerie({ codigo, empresa, marca, nombreEs, nombreZh, modelo, serie, motor, pesoBrutoKg, numPoliza }) {
  return `<!DOCTYPE html><html lang="es"><head><meta charset="UTF-8"><style>
    * { box-sizing: border-box; margin: 0; padding: 0; }
    body { width: 840px; height: 520px; background: #1e293b; display: flex; align-items: center; justify-content: center; font-family: "Microsoft YaHei", Consolas, monospace; padding: 24px; }
    .plate { width: 780px; height: 460px; background: linear-gradient(145deg, #e2e8f0 0%, #cbd5e1 45%, #94a3b8 100%); border-radius: 16px; border: 4px solid #334155; padding: 22px 28px; position: relative; box-shadow: inset 0 0 24px rgba(0,0,0,0.2); display: flex; flex-direction: column; justify-content: space-between; color: #0f172a; }
    .rivet { position: absolute; width: 18px; height: 18px; border-radius: 50%; background: radial-gradient(circle at 35% 35%, #f8fafc, #475569); border: 1.5px solid #1e293b; }
    .r1 { top: 14px; left: 14px; } .r2 { top: 14px; right: 14px; } .r3 { bottom: 14px; left: 14px; } .r4 { bottom: 14px; right: 14px; }
    .hdr { text-align: center; border-bottom: 3px solid #0f172a; padding-bottom: 8px; }
    .hdr h1 { font-size: 20px; font-weight: 900; letter-spacing: 1px; }
    .hdr p { font-size: 13px; font-weight: 700; color: #1e293b; }
    .grid { display: grid; grid-template-columns: 1fr 1fr; gap: 10px; margin: 12px 0; }
    .cell { border: 2px solid #334155; background: rgba(255,255,255,0.68); border-radius: 6px; padding: 8px 12px; }
    .cell span { display: block; font-size: 11px; font-weight: 700; color: #475569; }
    .cell b { display: block; font-size: 16px; font-weight: 900; color: #0f172a; margin-top: 2px; }
    .vin-box { border: 3px solid #991b1b; background: #fff; border-radius: 8px; padding: 10px 16px; display: flex; justify-content: space-between; align-items: center; }
    .vin-box span { font-size: 12px; font-weight: 800; color: #991b1b; }
    .vin-box b { font-size: 24px; font-weight: 900; letter-spacing: 2px; color: #111827; }
    .ftr { display: flex; justify-content: space-between; align-items: center; font-size: 12px; font-weight: 700; border-top: 2px solid #334155; padding-top: 8px; }
  </style></head><body>
    <div class="plate">
      <div class="rivet r1"></div><div class="rivet r2"></div><div class="rivet r3"></div><div class="rivet r4"></div>
      <div class="hdr">
        <h1>产品铭牌 · PLACA DE IDENTIFICACIÓN DE FÁBRICA</h1>
        <p>${esc(marca || empresa)} &nbsp;|&nbsp; ${esc(nombreZh)} / ${esc(nombreEs)}</p>
      </div>
      <div class="vin-box">
        <div>
          <span>PIN / VIN / 整机车架号 (CHASIS / SERIE)</span><br/>
          <b>${esc(serie)}</b>
        </div>
        <div>${barcodeSvg(serie, 170, 38)}</div>
      </div>
      <div class="grid">
        <div class="cell"><span>MODELO / 规格型号</span><b>${esc(modelo)}</b></div>
        <div class="cell"><span>EMPRESA IMPORTADORA / 收货单位</span><b>${esc(empresa)}</b></div>
        <div class="cell"><span>PÓLIZA / DIM ADUANA / 报关单号</span><b>${esc(numPoliza)}</b></div>
        <div class="cell"><span>MOTOR / PESO / 发动机与重量</span><b>${esc(motor || (pesoBrutoKg ? `${pesoBrutoKg} KG` : 'STD 2026'))}</b></div>
      </div>
      <div class="ftr">
        <span>MADE IN P.R. CHINA · 中华人民共和国制造</span>
        <span>CÓDIGO INTERNO: ${esc(codigo)} · YEAR 2026</span>
      </div>
    </div>
  </body></html>`
}

async function renderPdf(browser, htmlContent, outPdfPath, tempName, profileDir) {
  const htmlPath = path.join(TEMP_HTML_DIR, `${tempName}.html`)
  fs.writeFileSync(htmlPath, htmlContent, 'utf8')
  const fileUrl = 'file:///' + htmlPath.replace(/\\/g, '/')
  await execFileAsync(browser, [
    '--headless=new',
    '--disable-gpu',
    '--no-sandbox',
    '--no-first-run',
    '--disable-extensions',
    '--disable-sync',
    '--disable-background-networking',
    `--user-data-dir=${profileDir}`,
    '--no-pdf-header-footer',
    `--print-to-pdf=${outPdfPath}`,
    fileUrl,
  ], { timeout: 30000 })
  return fs.statSync(outPdfPath).size
}

async function renderPng(browser, htmlContent, outPngPath, tempName, profileDir) {
  const htmlPath = path.join(TEMP_HTML_DIR, `${tempName}.html`)
  fs.writeFileSync(htmlPath, htmlContent, 'utf8')
  const fileUrl = 'file:///' + htmlPath.replace(/\\/g, '/')
  await execFileAsync(browser, [
    '--headless=new',
    '--disable-gpu',
    '--no-sandbox',
    '--no-first-run',
    '--disable-extensions',
    '--disable-sync',
    '--disable-background-networking',
    `--user-data-dir=${profileDir}`,
    '--hide-scrollbars',
    '--window-size=840,520',
    `--screenshot=${outPngPath}`,
    fileUrl,
  ], { timeout: 30000 })
  return fs.statSync(outPngPath).size
}

async function runPool(tasks, concurrency = 4, label = '') {
  const results = []
  let idx = 0
  let done = 0
  async function worker(workerId) {
    const profileDir = path.join(TEMP_HTML_DIR, `edge-profile-${workerId}`)
    fs.mkdirSync(profileDir, { recursive: true })
    while (idx < tasks.length) {
      const current = idx++
      results[current] = await tasks[current](profileDir)
      done++
      if (done % 8 === 0 || done === tasks.length) {
        console.log(`  [${label}] Progreso: ${done}/${tasks.length}`)
      }
    }
  }
  await Promise.all(Array.from({ length: concurrency }, (_, i) => worker(i)))
  return results
}

async function main() {
  const browser = findBrowser()
  console.log(`Usando motor de renderizado: ${browser}`)

  const catalogo = JSON.parse(fs.readFileSync(CATALOGO_PATH, 'utf8'))
  fs.mkdirSync(EVIDENCIAS_DIR, { recursive: true })
  fs.mkdirSync(VISUALES_DIR, { recursive: true })
  fs.mkdirSync(TEMP_HTML_DIR, { recursive: true })

  const pdfTasks = []
  const pngTasks = []
  const correspondencia = []

  for (const m of catalogo.maquinarias) {
    const emp = catalogo.empresas[m.empresa]
    const dirMaq = path.join(EVIDENCIAS_DIR, m.codigo)
    fs.mkdirSync(dirMaq, { recursive: true })

    const files = {
      bl: path.join(dirMaq, `01_BL_${m.codigo}_${m.aduana.blNo}.pdf`),
      factura: path.join(dirMaq, `02_Factura_${m.codigo}_${m.aduana.facturaReferencia}.pdf`),
      packingList: path.join(dirMaq, `03_PackingList_${m.codigo}_${m.aduana.listaEmpaqueReferencia}.pdf`),
      dim: path.join(dirMaq, `04_DIM_${m.codigo}_${m.aduana.dimReferencia}.pdf`),
    }

    const entry = {
      codigo: m.codigo,
      empresa: m.empresa,
      nombreEs: m.nombreEs,
      nombreZh: m.nombreZh,
      modelo: m.modelo,
      serieChasis: m.serie,
      precioUsd: m.precioUsd,
      numPoliza: m.aduana.dimReferencia,
      blReferencia: m.aduana.blReferencia,
      facturaReferencia: m.aduana.facturaReferencia,
      listaEmpaqueReferencia: m.aduana.listaEmpaqueReferencia,
      dimReferencia: m.aduana.dimReferencia,
      archivosPdf: {
        bl: path.relative(ROOT_DIR, files.bl).replace(/\\/g, '/'),
        factura: path.relative(ROOT_DIR, files.factura).replace(/\\/g, '/'),
        packingList: path.relative(ROOT_DIR, files.packingList).replace(/\\/g, '/'),
        dim: path.relative(ROOT_DIR, files.dim).replace(/\\/g, '/'),
      },
      tamanosBytes: {},
    }
    correspondencia.push(entry)

    pdfTasks.push(async (profileDir) => {
      entry.tamanosBytes.bl = await renderPdf(browser, htmlBL(m, emp), files.bl, `${m.codigo}_bl`, profileDir)
    })
    pdfTasks.push(async (profileDir) => {
      entry.tamanosBytes.factura = await renderPdf(browser, htmlFactura(m, emp), files.factura, `${m.codigo}_fac`, profileDir)
    })
    pdfTasks.push(async (profileDir) => {
      entry.tamanosBytes.packingList = await renderPdf(browser, htmlPackingList(m, emp), files.packingList, `${m.codigo}_pl`, profileDir)
    })
    pdfTasks.push(async (profileDir) => {
      entry.tamanosBytes.dim = await renderPdf(browser, htmlDIM(m, emp), files.dim, `${m.codigo}_dim`, profileDir)
    })

    // Visuales de maquinaria (tarjeta + placa de serie)
    const dirVisMaq = path.join(VISUALES_DIR, 'maquinaria')
    fs.mkdirSync(dirVisMaq, { recursive: true })
    const pngMaq = path.join(dirVisMaq, `${m.codigo}_maquina.png`)
    const pngPlaca = path.join(dirVisMaq, `${m.codigo}_placa.png`)
    pngTasks.push(async (profileDir) => {
      await renderPng(browser, htmlTarjetaActivo({
        codigo: m.codigo, empresa: m.empresa, nombreEs: m.nombreEs, nombreZh: m.nombreZh,
        modelo: m.modelo, serie: m.serie, motor: m.motor, precioUsd: m.precioUsd,
        estado: m.estado, numPoliza: m.aduana.dimReferencia, color: m.aduana.colorTema, tipo: 'MAQUINARIA PESADA'
      }), pngMaq, `${m.codigo}_card`, profileDir)
    })
    pngTasks.push(async (profileDir) => {
      await renderPng(browser, htmlPlacaSerie({
        codigo: m.codigo, empresa: m.empresa, marca: m.marca, nombreEs: m.nombreEs, nombreZh: m.nombreZh,
        modelo: m.modelo, serie: m.serie, motor: m.motor, pesoBrutoKg: m.aduana.pesoBrutoKg, numPoliza: m.aduana.dimReferencia
      }), pngPlaca, `${m.codigo}_plate`, profileDir)
    })
  }

  // Visuales de equipos (tarjeta + placa de serie)
  const dirVisEq = path.join(VISUALES_DIR, 'equipos')
  fs.mkdirSync(dirVisEq, { recursive: true })
  for (const eq of catalogo.equipos) {
    const pngEq = path.join(dirVisEq, `${eq.codigo}_equipo.png`)
    const pngPl = path.join(dirVisEq, `${eq.codigo}_placa.png`)
    pngTasks.push(async (profileDir) => {
      await renderPng(browser, htmlTarjetaActivo({
        codigo: eq.codigo, empresa: eq.empresa, nombreEs: eq.nombreEs, nombreZh: eq.nombreZh,
        modelo: eq.modelo, serie: eq.serie, motor: `Cant: ${eq.cantidad} unidad(es) — ${eq.observaciones}`,
        precioUsd: eq.precioUsd, estado: eq.estado, numPoliza: eq.numPoliza, color: '#047857', tipo: 'EQUIPO AUXILIAR'
      }), pngEq, `${eq.codigo}_card`, profileDir)
    })
    pngTasks.push(async (profileDir) => {
      await renderPng(browser, htmlPlacaSerie({
        codigo: eq.codigo, empresa: eq.empresa, marca: eq.empresa, nombreEs: eq.nombreEs, nombreZh: eq.nombreZh,
        modelo: eq.modelo, serie: eq.serie, motor: `Cant: ${eq.cantidad} u.`, pesoBrutoKg: null, numPoliza: eq.numPoliza
      }), pngPl, `${eq.codigo}_plate`, profileDir)
    })
  }

  console.log(`Generando ${pdfTasks.length} PDFs aduaneros en chino (11 maquinarias x 4 documentos)...`)
  await runPool(pdfTasks, 4, 'PDFs')

  console.log(`Generando ${pngTasks.length} imágenes de fichas y placas técnicas locales...`)
  await runPool(pngTasks, 4, 'PNGs')

  // Validar límites de tamaño (Aduana.jsx MAX_PDF_BYTES = 200 KB y Firestore doc < 1 MiB)
  let maxPdf = 0
  let maxDocBase64 = 0
  let alertas = 0
  for (const item of correspondencia) {
    const t = item.tamanosBytes
    const sumaRaw = t.bl + t.factura + t.packingList + t.dim
    const estBase64 = Math.ceil(sumaRaw * 1.37) + 2500
    item.totalBase64EstimadoBytes = estBase64
    maxPdf = Math.max(maxPdf, t.bl, t.factura, t.packingList, t.dim)
    maxDocBase64 = Math.max(maxDocBase64, estBase64)
    if (t.bl > 200 * 1024 || t.factura > 200 * 1024 || t.packingList > 200 * 1024 || t.dim > 200 * 1024 || estBase64 > 980 * 1024) {
      alertas++
      console.warn(`ADVERTENCIA TAMAÑO en ${item.codigo}:`, t, `Base64=${estBase64}`)
    }
  }

  fs.writeFileSync(
    path.join(EVIDENCIAS_DIR, 'correspondencia-11-maquinarias.json'),
    JSON.stringify({ generadoEn: new Date().toISOString(), entorno: 'SOLO_LOCAL_EMULADORES', totalMaquinarias: 11, totalPdfs: 44, items: correspondencia }, null, 2),
    'utf8'
  )

  console.log(`\nOK Evidencias generadas en: ${EVIDENCIAS_DIR}`)
  console.log(`   Total PDFs chinos: ${pdfTasks.length} | PDF más pesado: ${(maxPdf / 1024).toFixed(1)} KB (límite UI: 200 KB)`)
  console.log(`   Doc Firestore aduana más pesado estimado: ${(maxDocBase64 / 1024).toFixed(1)} KB (límite Firestore: 1024 KB)`)
  console.log(`   Alertas de tamaño: ${alertas}`)

  // Limpiar HTML temporal
  fs.rmSync(TEMP_HTML_DIR, { recursive: true, force: true })
  if (alertas > 0) process.exit(2)
}

main().catch(err => {
  console.error('Error generando evidencias:', err)
  process.exit(1)
})

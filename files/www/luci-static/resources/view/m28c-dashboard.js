'use strict';
'require view';
'require rpc';
'require fs';
'require uci';
'require poll';
'require ui';

/* M28C + RM500Q-GL unified dashboard.
   All data comes from ubus (qmodem / system / network) and m28c-fanctl. */

const callCell   = rpc.declare({ object: 'qmodem', method: 'cell_info', params: ['config_section'] });
const callBase   = rpc.declare({ object: 'qmodem', method: 'base_info', params: ['config_section'] });
const callSim    = rpc.declare({ object: 'qmodem', method: 'sim_info', params: ['config_section'] });
const callSys    = rpc.declare({ object: 'system', method: 'info', params: [] });
const callIfDump = rpc.declare({ object: 'network.interface', method: 'dump', params: [] });
const callDevs   = rpc.declare({ object: 'network.device', method: 'status', params: [] });
const callNetDev = rpc.declare({ object: 'luci-rpc', method: 'getNetworkDevices', params: [] });

const CSS = `
:root[data-m28cd-theme="dark"] .m28cd{--d-card:#151d2b;--d-soft:#1b2536;--d-line:#263147;--d-text:#e8eef8;--d-muted:#8b9ab3}
:root[data-m28cd-theme="light"] .m28cd{--d-card:#ffffff;--d-soft:#f7f9fd;--d-line:#e3e9f2;--d-text:#182236;--d-muted:#68758c}
.m28cd{--d-accent:#2563eb;--d-good:#10b981;--d-warn:#f59e0b;--d-hero:linear-gradient(125deg,#1d4ed8 0%,#2563eb 45%,#0ea5e9 100%);
  --d-card:var(--cbi-box-background,#fff);--d-soft:var(--cbi-section-background,#f6f8fb);--d-line:var(--cbi-border,#e3e9f2);
  --d-text:var(--body-color,#182236);--d-muted:var(--body-color-muted,#68758c);
  font-family:-apple-system,BlinkMacSystemFont,"Segoe UI","PingFang SC","Microsoft YaHei",sans-serif;color:var(--d-text);
  max-width:1280px;margin:0 auto;padding:4px 0 24px}
.m28cd *, .m28cd *::before, .m28cd *::after{box-sizing:border-box}
.m28cd .hd{display:flex;align-items:center;justify-content:space-between;gap:14px;flex-wrap:wrap;margin-bottom:16px}
.m28cd .hd h2{font-size:20px;font-weight:700;margin:0;letter-spacing:-.3px}
.m28cd .hd .sub{font-size:12px;color:var(--d-muted);margin-top:2px}
.m28cd .tabs{display:flex;gap:6px;flex-wrap:wrap;margin:0 0 16px;border-bottom:1px solid var(--d-line);padding:0 0 10px;background:transparent;border-radius:0;box-shadow:none;overflow:visible;white-space:normal;align-items:center}
.m28cd .tab{border:1px solid var(--d-line);background:var(--d-soft);color:var(--d-muted);border-radius:9px;padding:7px 14px;font-size:12.5px;font-weight:600;cursor:pointer;font-family:inherit}
.m28cd .tab.on{background:var(--d-accent);border-color:var(--d-accent);color:#fff}
.m28cd .pill{display:inline-flex;align-items:center;gap:6px;padding:5px 11px;border-radius:999px;font-size:11.5px;font-weight:600;background:rgba(16,185,129,.13);color:var(--d-good)}
.m28cd .pill i{width:7px;height:7px;border-radius:50%;background:currentColor;display:inline-block}
.m28cd .refresh-wrap{display:inline-flex;align-items:center;gap:6px}
.m28cd .refresh-lab{font-size:11px;color:var(--d-muted);font-weight:600}
.m28cd .seg{display:inline-flex;border:1px solid var(--d-line);border-radius:8px;padding:3px;gap:2px;background:var(--d-card)}
.m28cd .seg button{border:0;background:transparent;color:var(--d-muted);font-size:11px;padding:4px 8px;border-radius:5px;cursor:pointer;font-weight:600;font-family:inherit}
.m28cd .seg button.on{background:var(--d-accent);color:#fff}
.m28cd .grid{display:grid;grid-template-columns:1.55fr 1fr;gap:16px}
.m28cd .grid2{display:grid;grid-template-columns:1fr 1fr;gap:16px}
.m28cd .bottom{display:grid;grid-template-columns:1fr 1fr 1fr;gap:16px;margin-top:16px}
.m28cd .stack{display:flex;flex-direction:column;gap:16px}
.m28cd .card{background:var(--d-card);border:1px solid var(--d-line);border-radius:14px;padding:18px;box-shadow:0 2px 12px rgba(20,35,70,.04)}
.m28cd .ch{display:flex;align-items:center;justify-content:space-between;margin-bottom:14px;gap:8px}
.m28cd .ch h3{font-size:14px;font-weight:700;margin:0}
.m28cd .tag{font-size:10.5px;color:var(--d-muted);background:var(--d-soft);border:1px solid var(--d-line);padding:3px 8px;border-radius:999px;font-weight:600;white-space:nowrap}
.m28cd .hero{background:var(--d-hero);color:#fff;border:0;position:relative;overflow:hidden}
.m28cd .hero::after{content:"";position:absolute;right:-60px;top:-80px;width:240px;height:240px;border-radius:50%;background:rgba(255,255,255,.09)}
.m28cd .hero .kicker{font-size:10.5px;opacity:.82;text-transform:uppercase;letter-spacing:1.2px;font-weight:700}
.m28cd .hero .big{font-size:30px;font-weight:800;letter-spacing:-.8px;margin-top:3px;display:flex;align-items:center;gap:9px;flex-wrap:wrap;position:relative;z-index:1}
.m28cd .hero .big span{font-size:12px;font-weight:700;background:rgba(255,255,255,.2);padding:4px 9px;border-radius:7px;letter-spacing:0}
.m28cd .bars{display:flex;align-items:flex-end;gap:3px;height:24px;position:relative;z-index:1}
.m28cd .bars i{width:5px;border-radius:2px;background:rgba(255,255,255,.32);display:block}
.m28cd .bars i:nth-child(1){height:7px}.m28cd .bars i:nth-child(2){height:11px}.m28cd .bars i:nth-child(3){height:15px}.m28cd .bars i:nth-child(4){height:19px}.m28cd .bars i:nth-child(5){height:24px;background:#fff}
.m28cd .bars i.off{background:rgba(255,255,255,.18)}
.m28cd .meta{display:flex;gap:18px;flex-wrap:wrap;margin-top:12px;font-size:11.5px;opacity:.9;position:relative;z-index:1}
.m28cd .meta div b{display:block;font-size:14px;font-weight:700;opacity:1}
.m28cd .sigs{display:grid;grid-template-columns:repeat(3,1fr);gap:10px;margin-top:16px;position:relative;z-index:1}
.m28cd .sig{background:rgba(255,255,255,.14);border:1px solid rgba(255,255,255,.18);border-radius:10px;padding:10px 12px}
.m28cd .sig .lab{font-size:10.5px;opacity:.82}
.m28cd .sig .val{font-size:19px;font-weight:800;margin:2px 0 7px;letter-spacing:-.4px}
.m28cd .sig .val small{font-size:10.5px;font-weight:600;opacity:.8;margin-left:3px}
.m28cd .track{height:5px;border-radius:99px;background:rgba(255,255,255,.22);overflow:hidden}
.m28cd .track i{display:block;height:100%;border-radius:99px;background:#fff}
.m28cd .kv{display:flex;justify-content:space-between;align-items:center;padding:7px 0;border-bottom:1px dashed var(--d-line);font-size:12px;gap:10px}
.m28cd .kv:last-child{border-bottom:0;padding-bottom:0}
.m28cd .kv span{color:var(--d-muted)}
.m28cd .kv b{font-weight:600;font-variant-numeric:tabular-nums;text-align:right}
.m28cd .badge{font-size:10px;padding:2px 7px;border-radius:999px;background:rgba(16,185,129,.13);color:var(--d-good);font-weight:700;white-space:nowrap}
.m28cd .badge.blue{background:rgba(37,99,235,.12);color:var(--d-accent)}
.m28cd .ring-row{display:flex;gap:13px;align-items:center;margin-bottom:10px}
.m28cd .ring{position:relative;width:70px;height:70px;flex:none}
.m28cd .ring svg{transform:rotate(-90deg)}
.m28cd .ring .pct{position:absolute;inset:0;display:grid;place-items:center;font-size:14px;font-weight:800}
.m28cd .ring-txt b{font-size:15px;display:block}
.m28cd .ring-txt small{font-size:11px;color:var(--d-muted)}
.m28cd .fan-val{font-size:26px;font-weight:800;letter-spacing:-.8px;font-variant-numeric:tabular-nums}
.m28cd .fan-val small{font-size:12px;color:var(--d-muted);font-weight:600}
.m28cd input[type=range]{width:100%;accent-color:var(--d-accent);height:6px;cursor:pointer}
.m28cd .presets{display:flex;gap:7px;margin:10px 0 12px}
.m28cd .presets button{flex:1;border:1px solid var(--d-line);background:var(--d-soft);color:var(--d-text);border-radius:8px;padding:6px 0;font-size:11.5px;font-weight:600;cursor:pointer;font-family:inherit}
.m28cd .presets button.on{background:var(--d-accent);border-color:var(--d-accent);color:#fff}
.m28cd .actions{display:flex;gap:8px}
.m28cd .actions button{flex:1;border:1px solid var(--d-line);background:var(--d-soft);color:var(--d-muted);border-radius:8px;padding:8px;font-size:12px;font-weight:700;cursor:pointer;font-family:inherit}
.m28cd .actions button.on{background:rgba(37,99,235,.12);border-color:var(--d-accent);color:var(--d-accent)}
.m28cd .apply{width:100%;margin-top:10px;border:0;background:var(--d-accent);color:#fff;border-radius:8px;padding:9px;font-size:12.5px;font-weight:700;cursor:pointer;font-family:inherit}
.m28cd .qbtn{display:flex;align-items:center;justify-content:space-between;padding:10px 12px;border:1px solid var(--d-line);background:var(--d-soft);border-radius:9px;font-size:12.5px;font-weight:600;margin-bottom:8px;cursor:pointer;text-decoration:none;color:var(--d-text)}
.m28cd .qbtn:last-child{margin-bottom:0}
.m28cd .qbtn span{color:var(--d-muted);font-weight:400;font-size:11px}
.m28cd .qbtn:hover{border-color:var(--d-accent);text-decoration:none}
.m28cd table{width:100%;border-collapse:collapse;font-size:12px}
.m28cd th,.m28cd td{padding:8px 9px;text-align:left;border-bottom:1px solid var(--d-line)}
.m28cd th{color:var(--d-muted);font-size:10.5px;text-transform:uppercase;letter-spacing:.3px;background:var(--d-soft)}
.m28cd tr:last-child td{border-bottom:0}
.m28cd .note{font-size:11px;color:var(--d-muted);margin-top:9px}
.m28cd .spark{width:100%;height:66px;margin-top:8px}
.m28cd .view{display:none}.m28cd .view.on{display:block}
.m28cd #m28cd-fanparam{white-space:nowrap}
.m28cd .curve-edit{touch-action:none;user-select:none;-webkit-user-select:none}
.m28cd .curve-edit svg{display:block;width:100%;height:210px;touch-action:none}
.m28cd .curve-edit .pt{cursor:grab}
.m28cd .curve-fields{display:grid;grid-template-columns:repeat(5,minmax(0,1fr));gap:6px;margin-top:8px}
.m28cd .curve-fields .cf{border:1px solid var(--d-line);background:var(--d-soft);border-radius:9px;padding:7px 6px;min-width:0}
.m28cd .curve-fields .cf h4{margin:0 0 5px;font-size:10.5px;color:var(--d-muted);font-weight:700;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.m28cd .curve-fields label{display:flex;align-items:center;justify-content:space-between;gap:2px;font-size:10.5px;color:var(--d-muted);margin-top:4px;white-space:nowrap}
.m28cd .curve-fields label span{display:inline-flex;align-items:center;gap:2px;white-space:nowrap}
.m28cd .curve-fields input{width:40px;border:1px solid var(--d-line);background:var(--d-card);color:var(--d-text);border-radius:6px;padding:2px 4px;font-size:11.5px;font-weight:700;font-variant-numeric:tabular-nums;text-align:right;font-family:inherit;-moz-appearance:textfield;appearance:textfield}
.m28cd .curve-fields input::-webkit-outer-spin-button,.m28cd .curve-fields input::-webkit-inner-spin-button{-webkit-appearance:none;margin:0}
.m28cd .curve-fields input:focus{outline:2px solid rgba(37,99,235,.25);border-color:var(--d-accent)}
.m28cd .curve-fields .cfpwm{margin-top:5px;font-size:9.5px;color:var(--d-muted);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.m28cd .curve-bar{display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap;margin-top:11px}
.m28cd .curve-bar .cbtns{display:flex;gap:8px}
.m28cd .curve-bar button{border:1px solid var(--d-line);background:var(--d-soft);color:var(--d-text);border-radius:8px;padding:7px 14px;font-size:12px;font-weight:700;cursor:pointer;font-family:inherit}
.m28cd .curve-bar button.primary{border:0;background:var(--d-accent);color:#fff}
.m28cd .curve-bar button:disabled{opacity:.45;cursor:not-allowed}
.m28cd .curve-bar .dirty{font-size:11.5px;color:var(--d-warn);font-weight:700}
.m28cd .net2{display:grid;grid-template-columns:1fr 1fr;gap:16px}
.m28cd .net2 .ncol+.ncol{border-left:1px solid var(--d-line);padding-left:16px}
.m28cd .net2 .subhead{display:flex;align-items:center;gap:6px;font-size:11px;font-weight:700;letter-spacing:.6px;color:var(--d-muted);text-transform:uppercase;margin-bottom:6px}
.m28cd .net2 .subhead::before{content:"";width:6px;height:6px;border-radius:50%;background:var(--d-accent)}
.m28cd .net2 .kv{font-size:11.5px;padding:6px 0;gap:8px}
.m28cd .net2 .kv b{max-width:68%;overflow-wrap:anywhere}
.m28cd .net2 .kv b a{color:var(--d-accent);text-decoration:none}
.m28cd .net2 .kv b .mono{font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace}
@media(max-width:760px){.m28cd .curve-fields{grid-template-columns:repeat(2,1fr)}.m28cd .net2{grid-template-columns:1fr}.m28cd .net2 .ncol+.ncol{border-left:0;padding-left:0;border-top:1px solid var(--d-line);padding-top:12px}}
@media(max-width:980px){.m28cd .grid,.m28cd .grid2,.m28cd .bottom{grid-template-columns:1fr}}
`;

function injectStyle() {
	if (document.getElementById('m28cd-style'))
		return;
	const st = document.createElement('style');
	st.id = 'm28cd-style';
	st.textContent = CSS;
	document.head.appendChild(st);
}

function esc(s) {
	return String(s == null ? '--' : s).replace(/[&<>"']/g, function(c) {
		return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
	});
}

function mapInfo(res) {
	const out = {};
	if (res && Array.isArray(res.modem_info)) {
		res.modem_info.forEach(function(e) {
			if (e && e.key)
				out[String(e.key).trim().toLowerCase()] = String(e.value == null ? '' : e.value).trim();
		});
	}
	return out;
}

function pick(obj, keys) {
	for (let i = 0; i < keys.length; i++) {
		const k = keys[i].toLowerCase();
		if (obj[k] !== undefined && obj[k] !== '' && obj[k] !== '-')
			return obj[k];
	}
	return '--';
}

function pctBar(v, min, max) {
	const a = parseFloat(v), lo = parseFloat(min), hi = parseFloat(max);
	if (!isFinite(a) || !isFinite(lo) || !isFinite(hi) || hi === lo)
		return 50;
	return Math.max(5, Math.min(100, Math.round((a - lo) * 100 / (hi - lo))));
}

function parseCurve(s) {
	const pts = [];
	String(s || '').trim().split(/\s+/).forEach(function(x) {
		const a = x.split(':');
		const t = Number(a[0]), p = Number(a[1]);
		if (a.length === 2 && isFinite(t) && isFinite(p))
			pts.push({ t: t, p: Math.max(0, Math.min(255, p)) });
	});
	return pts;
}

function fmtCurve(s) {
	return parseCurve(s).map(function(o) {
		return o.t + '℃→' + Math.round(o.p * 100 / 255) + '%';
	}).join(' · ') || '--';
}

function fmtBytes(n) {
	return (Number(n || 0) / 1048576).toFixed(1) + ' MB';
}

function fmtUptime(sec) {
	sec = Number(sec || 0);
	const d = Math.floor(sec / 86400), h = Math.floor((sec % 86400) / 3600), m = Math.floor((sec % 3600) / 60);
	return (d ? d + '天 ' : '') + (h ? h + '小时 ' : '') + m + '分钟';
}

const CURVE_T0 = 30, CURVE_T1 = 90, CURVE_X0 = 56, CURVE_X1 = 486, CURVE_Y0 = 146, CURVE_Y1 = 20;
const CURVE_W = 500, CURVE_H = 190;

function curveX(t) {
	t = Math.max(CURVE_T0, Math.min(CURVE_T1, Number(t) || CURVE_T0));
	return CURVE_X0 + (t - CURVE_T0) * (CURVE_X1 - CURVE_X0) / (CURVE_T1 - CURVE_T0);
}
function curveY(p) {
	p = Math.max(0, Math.min(255, Number(p) || 0));
	return CURVE_Y0 - (p / 255) * (CURVE_Y0 - CURVE_Y1);
}
function pwmToPct(p) { return Math.round(Math.max(0, Math.min(255, Number(p) || 0)) * 100 / 255); }
function pctToPwm(pct) { return Math.max(0, Math.min(255, Math.round(Number(pct) * 255 / 100))); }
function curveToStr(pts) { return pts.map(function(o) { return o.t + ':' + o.p; }).join(' '); }

function buildCurveSvg(pts, fan, dragIdx) {
	if (!pts || pts.length < 2) return '';
	let svg = '';
	[ 0, 25, 50, 75, 100 ].forEach(function(pct) {
		const y = curveY(pctToPwm(pct)).toFixed(1);
		svg += '<line x1="' + CURVE_X0 + '" y1="' + y + '" x2="' + CURVE_X1 + '" y2="' + y + '" stroke="var(--d-line)" stroke-width="' + (pct === 0 ? '1.2' : '0.8') + '"' + (pct === 0 ? '' : ' stroke-dasharray="3 4"') + '/>';
		svg += '<text x="' + (CURVE_X0 - 6) + '" y="' + (Number(y) + 3).toFixed(1) + '" text-anchor="end" fill="var(--d-muted)" font-size="9" pointer-events="none">' + pct + '%</text>';
	});
	for (let t = CURVE_T0; t <= CURVE_T1; t += 10) {
		const x = curveX(t).toFixed(1);
		svg += '<line x1="' + x + '" y1="' + CURVE_Y1 + '" x2="' + x + '" y2="' + CURVE_Y0 + '" stroke="var(--d-line)" stroke-width="0.8" stroke-dasharray="3 4" opacity="0.55"/>';
		svg += '<text x="' + x + '" y="' + (CURVE_Y0 + 15) + '" text-anchor="middle" fill="var(--d-muted)" font-size="9.5" pointer-events="none">' + t + '°C</text>';
	}
	let d = 'M' + curveX(CURVE_T0).toFixed(1) + ' ' + curveY(pts[0].p).toFixed(1);
	pts.forEach(function(o) { d += ' L' + curveX(o.t).toFixed(1) + ' ' + curveY(o.p).toFixed(1); });
	d += ' L' + curveX(CURVE_T1).toFixed(1) + ' ' + curveY(pts[pts.length - 1].p).toFixed(1);
	svg += '<path d="' + d + ' L' + CURVE_X1 + ' ' + CURVE_Y0 + ' L' + CURVE_X0 + ' ' + CURVE_Y0 + ' Z" fill="rgba(37,99,235,.08)" pointer-events="none"/>';
	svg += '<path d="' + d + '" fill="none" stroke="var(--d-accent)" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" pointer-events="none"/>';
	if (fan && fan.temp != null && isFinite(Number(fan.temp))) {
		const tx = curveX(Number(fan.temp)).toFixed(1), ty = curveY(Number(fan.pwm || 0)).toFixed(1);
		svg += '<line x1="' + tx + '" y1="' + (CURVE_Y1 - 2) + '" x2="' + tx + '" y2="' + CURVE_Y0 + '" stroke="var(--d-warn)" stroke-width="1.4" stroke-dasharray="4 3" pointer-events="none"/>';
		svg += '<circle cx="' + tx + '" cy="' + ty + '" r="4.5" fill="var(--d-warn)" stroke="var(--d-card)" stroke-width="1.6" pointer-events="none"/>';
		const lx = Math.min(CURVE_X1 - 70, Math.max(CURVE_X0 + 6, Number(tx) + 6));
		svg += '<text x="' + lx.toFixed(1) + '" y="' + (CURVE_Y1 + 12) + '" fill="var(--d-warn)" font-size="10" font-weight="700" pointer-events="none">' + esc(fan.temp) + '℃ · 段' + esc(fan.stage || '-') + '</text>';
	}
	pts.forEach(function(o, i) {
		const cx = curveX(o.t), cy = curveY(o.p);
		const dragging = i === dragIdx;
		const pct = pwmToPct(o.p);
		const lx = Math.max(CURVE_X0 + 30, Math.min(CURVE_X1 - 30, cx));
		let ly = cy - 16;
		if (ly < CURVE_Y1 + 6) ly = cy + 26;
		svg += '<text x="' + lx.toFixed(1) + '" y="' + ly.toFixed(1) + '" text-anchor="middle" font-size="10.5" font-weight="700" fill="var(--d-text)" pointer-events="none">' + o.t + '°C · ' + pct + '%</text>';
		svg += '<g class="pt" data-i="' + i + '">' +
			'<circle cx="' + cx.toFixed(1) + '" cy="' + cy.toFixed(1) + '" r="16" fill="transparent"/>' +
			'<circle cx="' + cx.toFixed(1) + '" cy="' + cy.toFixed(1) + '" r="' + (dragging ? 9 : 7) + '" fill="var(--d-accent)" stroke="var(--d-card)" stroke-width="2.2"/>' +
			'<text x="' + cx.toFixed(1) + '" y="' + (cy + 3.3).toFixed(1) + '" text-anchor="middle" font-size="9" font-weight="800" fill="#fff" pointer-events="none">' + (i + 1) + '</text></g>';
	});
	return svg;
}

let pollRunning = false;
let refreshInterval = 5;
let txHistory = [];

return view.extend({
	render: function() {
		injectStyle();

		const root = E('div', { class: 'm28cd' });
		const byId = function(id) { return root.querySelector('#' + id); };
		root.innerHTML =
			'<div class="hd"><div><h2>M28C · RM500Q 控制台</h2>' +
			'<div class="sub">Widora MangoPi M28C V1.61 · Quectel RM500Q-GL · 实时状态</div></div>' +
			'<div style="display:flex;align-items:center;gap:10px;flex-wrap:wrap">' +
			'<span class="pill" id="m28cd-link"><i></i><span>连接中</span></span>' +
			'<span class="refresh-wrap"><span class="refresh-lab">刷新</span>' +
			'<div class="seg" id="m28cd-interval"><button data-i="2">2s</button><button data-i="5">5s</button>' +
			'<button data-i="10">10s</button><button data-i="30">30s</button><button data-i="60">60s</button></div></span>' +
			'<div class="seg" id="m28cd-theme"><button data-t="auto" class="on">自动</button>' +
			'<button data-t="light">浅色</button><button data-t="dark">深色</button></div></div></div>' +

			'<div class="tabs" id="m28cd-tabs">' +
			'<button class="tab on" data-v="overview">总览仪表盘</button>' +
			'<button class="tab" data-v="signal">5G 与信号</button>' +
			'<button class="tab" data-v="fan">风扇温控</button>' +
			'<button class="tab" data-v="system">系统与流量</button>' +
			'<a class="tab" style="text-decoration:none" href="' + L.url('admin/modem/qmodem/overview') + '">QModem 设置 ↗</a>' +
			'<a class="tab" style="text-decoration:none" href="' + L.url('admin/modem/qmodem/sms') + '">短信 ↗</a>' +
			'<a class="tab" style="text-decoration:none" href="' + L.url('admin/system/ttyd/ttyd') + '">网页终端 ↗</a>' +
			'</div>' +

			'<div class="view on" id="m28cd-v-overview">' +
			'<div class="grid"><div><div id="m28cd-hero"></div>' +
			'<section class="card" style="margin-top:16px"><div class="ch"><h3>公网与局域网</h3><span class="tag" id="m28cd-nettag">检测中</span></div>' +
			'<div class="net2">' +
			'<div class="ncol"><div class="subhead">公网信息</div>' +
			'<div class="kv"><span>公网 IPv4</span><b id="m28cd-pubip">--</b></div>' +
			'<div class="kv"><span>运营商</span><b id="m28cd-puborg">--</b></div>' +
			'<div class="kv"><span>归属地</span><b id="m28cd-publoc">--</b></div>' +
			'<div class="kv"><span>蜂窝接入 IP</span><b id="m28cd-pubwwan">--</b></div>' +
			'<div class="kv"><span>上行网关</span><b id="m28cd-pubgw">--</b></div>' +
			'<div class="kv"><span>DNS</span><b id="m28cd-pubdns">--</b></div></div>' +
			'<div class="ncol"><div class="subhead">局域网信息</div>' +
			'<div class="kv"><span>局域网地址</span><b id="m28cd-lanaddr">--</b></div>' +
			'<div class="kv"><span>主机名</span><b id="m28cd-lanhost">--</b></div>' +
			'<div class="kv"><span>DHCP 地址池</span><b id="m28cd-lanpool">--</b></div>' +
			'<div class="kv"><span>已分配客户端</span><b id="m28cd-lanleases">--</b></div>' +
			'<div class="kv"><span>Wi-Fi SSID</span><b id="m28cd-lanssid">--</b></div>' +
			'<div class="kv"><span>无线信道</span><b id="m28cd-lanchan">--</b></div></div>' +
			'</div><div class="note" id="m28cd-netnote">公网出口信息每 10 分钟检测一次（经蜂窝网络查询 ipinfo.io）。</div></section></div><div class="stack">' +
			'<section class="card"><div class="ch"><h3>主机状态</h3><span class="tag">M28C</span></div>' +
			'<div class="ring-row"><div class="ring" id="m28cd-memring"></div>' +
			'<div class="ring-txt"><b id="m28cd-memtxt">内存 --</b><small id="m28cd-memsub">读取中…</small></div></div>' +
			'<div class="kv"><span>SoC 温度</span><b id="m28cd-soctemp">--</b></div>' +
			'<div class="kv"><span>CPU 负载</span><b id="m28cd-load">--</b></div>' +
			'<div class="kv"><span>运行时间</span><b id="m28cd-uptime">--</b></div>' +
			'<div class="kv"><span>固件版本</span><b id="m28cd-ver">--</b></div></section>' +
			'<section class="card" id="m28cd-fancard">' +
			'<div class="ch"><h3>风扇控制</h3><span class="tag" id="m28cd-policy">--</span></div>' +
			'<div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:10px">' +
			'<div class="fan-val" id="m28cd-fanval">--</div><span class="badge blue" id="m28cd-fanstate">--</span></div>' +
			'<input type="range" id="m28cd-range" min="0" max="255" value="0">' +
			'<div class="presets" id="m28cd-presets"><button data-v="0">停止</button><button data-v="64">静音</button>' +
			'<button data-v="128">均衡</button><button data-v="255">全速</button></div>' +
			'<div class="actions" id="m28cd-mode"><button data-m="auto" class="on">自动曲线</button>' +
			'<button data-m="manual">手动覆盖</button></div>' +
			'<button class="apply" id="m28cd-apply">应用风扇设置</button>' +
			'<div class="note">手动值写入 /tmp/m28c-fan-manual，切回自动即恢复温控曲线。</div></section>' +
			'</div></div></div>' +
			'<div class="bottom">' +
			'<section class="card"><div class="ch"><h3>SIM 与模组</h3><span class="badge" id="m28cd-simbadge">--</span></div>' +
			'<div class="kv"><span>模组型号</span><b id="m28cd-modem">--</b></div>' +
			'<div class="kv"><span>固件版本</span><b id="m28cd-rev">--</b></div>' +
			'<div class="kv"><span>AT 端口</span><b id="m28cd-at">--</b></div>' +
			'<div class="kv"><span>SIM 卡槽</span><b id="m28cd-simslot">--</b></div>' +
			'<div class="kv"><span>模组温度 / 电压</span><b id="m28cd-modtemp">--</b></div>' +
			'<div class="kv"><span>IMEI</span><b id="m28cd-imei">--</b></div></section>' +
			'<section class="card"><div class="ch"><h3>网络与流量</h3><span class="tag" id="m28cd-ifname">--</span></div>' +
			'<div class="kv"><span>蜂窝 IPv4</span><b id="m28cd-wwanip">--</b></div>' +
			'<div class="kv"><span>局域网</span><b id="m28cd-lanip">--</b></div>' +
			'<div class="kv"><span>当前下行 / 上行</span><b id="m28cd-rate">--</b></div>' +
			'<svg class="spark" id="m28cd-spark" viewBox="0 0 400 66" preserveAspectRatio="none"></svg>' +
			'<div class="note">每 5 秒采样接口计数，曲线为最近采样速率。</div></section>' +
			'<section class="card"><div class="ch"><h3>快捷入口</h3><span class="tag">原 LuCI 保留</span></div>' +
			'<a class="qbtn" href="' + L.url('admin/modem/qmodem/config_advanced') + '">QModem 高级设置 <span>频段 / 拨号 →</span></a>' +
			'<a class="qbtn" href="' + L.url('admin/modem/qmodem/sms') + '">短信收发与转发 <span>QModem SMS →</span></a>' +
			'<a class="qbtn" href="' + L.url('admin/network/network') + '">网络与 Wi-Fi 配置 <span>LuCI 网络 →</span></a>' +
			'<a class="qbtn" href="' + L.url('admin/services/m28c-fan') + '">风扇曲线参数 <span>UCI →</span></a>' +
			'<a class="qbtn" href="' + L.url('admin/system/flash') + '">系统升级与备份 <span>LuCI 系统 →</span></a></section>' +
			'</div></div>' +

			'<div class="view" id="m28cd-v-signal"><div id="m28cd-sig-hero" style="margin-bottom:16px"></div>' +
			'<div class="grid2">' +
			'<section class="card"><div class="ch"><h3>信号稳定性</h3><span class="tag">RSRP 趋势</span></div>' +
			'<svg class="spark" id="m28cd-sigspark" viewBox="0 0 400 120" preserveAspectRatio="none" style="height:120px"></svg>' +
			'<div class="note">每次轮询记录 RSRP，保留最近 40 个采样点。</div></section>' +
			'<section class="card"><div class="ch"><h3>小区与网络参数</h3><span class="tag">cell_info</span></div>' +
			'<div class="kv"><span>网络模式</span><b id="m28cd-netmode">--</b></div>' +
			'<div class="kv"><span>双工模式</span><b id="m28cd-duplex">--</b></div>' +
			'<div class="kv"><span>MCC / MNC</span><b id="m28cd-plmn">--</b></div>' +
			'<div class="kv"><span>频段</span><b id="m28cd-band">--</b></div>' +
			'<div class="kv"><span>物理小区 ID</span><b id="m28cd-pci">--</b></div>' +
			'<div class="kv"><span>ARFCN / SCS</span><b id="m28cd-arfcn">--</b></div>' +
			'<div class="kv"><span>TAC</span><b id="m28cd-tac">--</b></div></section></div>' +
			'<div class="grid2" style="margin-top:16px">' +
			'<section class="card"><div class="ch"><h3>SIM 与模组详情</h3><span class="badge" id="m28cd-simbadge2">--</span></div>' +
			'<div class="kv"><span>模组 / 版本</span><b id="m28cd-modem2">--</b></div>' +
			'<div class="kv"><span>SIM 状态 / 卡槽</span><b id="m28cd-simslot2">--</b></div>' +
			'<div class="kv"><span>ISP / PLMN</span><b id="m28cd-isp">--</b></div>' +
			'<div class="kv"><span>模组温度 / 电压</span><b id="m28cd-modtemp2">--</b></div>' +
			'<div class="kv"><span>IMEI</span><b id="m28cd-imei2">--</b></div>' +
			'<div class="kv"><span>IMSI</span><b id="m28cd-imsi">--</b></div>' +
			'<div class="kv"><span>ICCID</span><b id="m28cd-iccid">--</b></div></section>' +
			'<section class="card"><div class="ch"><h3>快捷操作</h3><span class="tag">跳转原页面</span></div>' +
			'<a class="qbtn" href="' + L.url('admin/modem/qmodem/overview') + '">QModem 概览与诊断 <span>→</span></a>' +
			'<a class="qbtn" href="' + L.url('admin/modem/qmodem/debug') + '">AT 调试与邻区 <span>→</span></a>' +
			'<a class="qbtn" href="' + L.url('admin/modem/qmodem/settings') + '">模组设置 <span>→</span></a>' +
			'<a class="qbtn" href="' + L.url('admin/modem/qmodem/sim_switch') + '">SIM 卡切换 <span>→</span></a></section>' +
			'</div></div>' +

			'<div class="view" id="m28cd-v-fan"><div class="grid2">' +
			'<section class="card"><div class="ch"><h3>温控曲线</h3><span class="tag" id="m28cd-fanparam">加载中</span></div>' +
			'<div class="curve-edit"><svg id="m28cd-curve" viewBox="0 0 500 190" preserveAspectRatio="none"></svg></div>' +
			'<div class="curve-fields" id="m28cd-curvefields"></div>' +
			'<div class="curve-bar"><span class="dirty" id="m28cd-curvedirty"></span><span class="cbtns">' +
			'<button type="button" id="m28cd-curve-reset" disabled>恢复已保存</button>' +
			'<button type="button" class="primary" id="m28cd-curve-save" disabled>保存曲线</button></span></div>' +
			'<div class="note" id="m28cd-curvenote">读取 UCI 温控参数中…</div></section>' +
			'<section class="card"><div class="ch"><h3>手动 / 自动调速</h3><span class="badge blue" id="m28cd-policy2">--</span></div>' +
			'<div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:10px">' +
			'<div class="fan-val" id="m28cd-fanval2">--</div><span class="badge blue" id="m28cd-fanstate2">--</span></div>' +
			'<input type="range" id="m28cd-range2" min="0" max="255" value="0">' +
			'<div class="presets" id="m28cd-presets2"><button data-v="0">停止</button><button data-v="64">静音</button>' +
			'<button data-v="128">均衡</button><button data-v="255">全速</button></div>' +
			'<div class="actions" id="m28cd-mode2"><button data-m="auto" class="on">自动曲线</button>' +
			'<button data-m="manual">手动覆盖</button></div>' +
			'<button class="apply" id="m28cd-apply2">应用风扇设置</button></section></div>' +
			'<section class="card" style="margin-top:16px"><div class="ch"><h3>运行参数</h3><span class="tag">m28c-fanctl status</span></div>' +
			'<table><thead><tr><th>项</th><th>当前值</th><th>说明</th></tr></thead><tbody id="m28cd-fantable"></tbody></table></section></div>' +

			'<div class="view" id="m28cd-v-system"><div class="bottom" style="margin-top:0">' +
			'<section class="card"><div class="ch"><h3>系统</h3><span class="tag">RK3528</span></div>' +
			'<div class="kv"><span>固件</span><b id="m28cd-sysver">--</b></div>' +
			'<div class="kv"><span>运行时间</span><b id="m28cd-sysup">--</b></div>' +
			'<div class="kv"><span>CPU 负载</span><b id="m28cd-sysload">--</b></div>' +
			'<div class="kv"><span>内存</span><b id="m28cd-sysmem">--</b></div>' +
			'<div class="kv"><span>SoC 温度</span><b id="m28cd-systemp">--</b></div>' +
			'<div class="kv"><span>主机名</span><b id="m28cd-host">--</b></div></section>' +
			'<section class="card"><div class="ch"><h3>网络接口</h3><span class="tag">IPv4</span></div>' +
			'<table><thead><tr><th>接口</th><th>地址</th><th>状态</th></tr></thead><tbody id="m28cd-iftable"></tbody></table></section>' +
			'<section class="card"><div class="ch"><h3>系统操作</h3><span class="tag">原 LuCI</span></div>' +
			'<a class="qbtn" href="' + L.url('admin/network/network') + '">网络与 Wi-Fi 配置 <span>→</span></a>' +
			'<a class="qbtn" href="' + L.url('admin/system/package-manager') + '">软件包与主题 <span>→</span></a>' +
			'<a class="qbtn" href="' + L.url('admin/system/flash') + '">固件在线升级 <span>→</span></a>' +
			'<a class="qbtn" href="' + L.url('admin/system/ttyd/ttyd') + '">网页终端 ttyd <span>→</span></a></section></div>' +
			'<section class="card" style="margin-top:16px"><div class="ch"><h3>流量趋势</h3><span class="tag">最近采样</span></div>' +
			'<svg class="spark" id="m28cd-ratespark" viewBox="0 0 900 130" preserveAspectRatio="none" style="height:130px"></svg></section></div>';

		// tab switching
		root.querySelectorAll('.tab[data-v]').forEach(function(btn) {
			btn.addEventListener('click', function() {
				const v = btn.dataset.v;
				root.querySelectorAll('.tab[data-v]').forEach(function(x) { x.classList.toggle('on', x === btn); });
				root.querySelectorAll('.view').forEach(function(x) { x.classList.toggle('on', x.id === 'm28cd-v-' + v); });
			});
		});

		// theme toggle
		const themeSeg = root.querySelector('#m28cd-theme');
		const savedTheme = localStorage.getItem('m28cd-theme') || 'auto';
		function applyTheme(t) {
			document.documentElement.setAttribute('data-m28cd-theme', t);
			themeSeg.querySelectorAll('button').forEach(function(b) { b.classList.toggle('on', b.dataset.t === t); });
			localStorage.setItem('m28cd-theme', t);
		}
		themeSeg.querySelectorAll('button').forEach(function(b) {
			b.addEventListener('click', function() { applyTheme(b.dataset.t); });
		});
		applyTheme(savedTheme);

		// refresh interval control (2s - 60s, persisted in localStorage)
		const intervalSeg = root.querySelector('#m28cd-interval');
		const savedInterval = parseInt(localStorage.getItem('m28cd-interval') || '5', 10);
		refreshInterval = ([2, 5, 10, 30, 60].indexOf(savedInterval) >= 0) ? savedInterval : 5;
		function applyInterval(sec, rearm) {
			refreshInterval = sec;
			try { localStorage.setItem('m28cd-interval', String(sec)); } catch (e) {}
			intervalSeg.querySelectorAll('button').forEach(function(b) {
				b.classList.toggle('on', parseInt(b.dataset.i, 10) === sec);
			});
			if (rearm) {
				try { poll.remove(refresh); } catch (e) {}
				poll.add(refresh, sec);
				pollRunning = true;
			}
		}
		intervalSeg.querySelectorAll('button').forEach(function(b) {
			b.addEventListener('click', function() {
				const sec = parseInt(b.dataset.i, 10);
				if (!isFinite(sec) || sec === refreshInterval) return;
				applyInterval(sec, true);
			});
		});
		applyInterval(refreshInterval, false);

		// fan controls (two mirrored cards)
		let fanManual = false;
		let fanValue = 0;
		let fanStatus = null, fanInterval = 10;
		let curveSaved = [], curveDraft = null, curveDragIdx = -1;
		function setFanUI(v, manual) {
			fanValue = Number(v) || 0;
			fanManual = !!manual;
			const pctv = Math.round(fanValue * 100 / 255);
			[ 'm28cd-fanval', 'm28cd-fanval2' ].forEach(function(id) {
				const el = byId(id);
				if (el) el.innerHTML = pctv + '<small> % · ' + (fanManual ? '手动' : '自动') + '</small>';
			});
			[ 'm28cd-fanstate', 'm28cd-fanstate2' ].forEach(function(id) {
				const el = byId(id);
				if (el) el.textContent = fanManual ? '手动覆盖' : '自动温控';
			});
			[ 'm28cd-range', 'm28cd-range2' ].forEach(function(id) {
				const el = byId(id); if (el) el.value = fanValue;
			});
			[ 'm28cd-presets', 'm28cd-presets2' ].forEach(function(id) {
				const el = byId(id);
				if (el) el.querySelectorAll('button').forEach(function(b) { b.classList.toggle('on', Number(b.dataset.v) === fanValue); });
			});
			[ 'm28cd-mode', 'm28cd-mode2' ].forEach(function(id) {
				const el = byId(id);
				if (el) el.querySelectorAll('button').forEach(function(b) { b.classList.toggle('on', (b.dataset.m === 'manual') === fanManual); });
			});
		}
		[ 'm28cd-range', 'm28cd-range2' ].forEach(function(id) {
			const el = byId(id);
			el.addEventListener('input', function() { setFanUI(el.value, true); });
		});
		[ 'm28cd-presets', 'm28cd-presets2' ].forEach(function(id) {
			byId(id).querySelectorAll('button').forEach(function(b) {
				b.addEventListener('click', function() { setFanUI(b.dataset.v, true); });
			});
		});
		[ 'm28cd-mode', 'm28cd-mode2' ].forEach(function(id) {
			byId(id).querySelectorAll('button').forEach(function(b) {
				b.addEventListener('click', function() { setFanUI(fanValue, b.dataset.m === 'manual'); });
			});
		});
		function applyFan() {
			const args = fanManual ? [ 'set_manual', String(fanValue) ] : [ 'set_auto' ];
			fs.exec_direct('/usr/bin/m28c-fanctl', args, 'json').then(function(res) {
				if (res && res.ok === false) {
					ui.addNotification(null, E('p', _('Fan apply failed: ') + (res.error || 'unknown')), 'error');
				} else {
					ui.addNotification(null, E('p', _('Fan control updated')), 'info');
				}
				refresh();
			}).catch(function(e) {
				ui.addNotification(null, E('p', _('Fan apply failed: ') + String(e)), 'error');
			});
		}
		byId('m28cd-apply').addEventListener('click', applyFan);
		byId('m28cd-apply2').addEventListener('click', applyFan);

		function txt(id, v) { const el = byId(id); if (el) el.textContent = v; }
		function html(id, v) { const el = byId(id); if (el) el.innerHTML = v; }

		// ---- interactive five-stage curve editor ----
		const curveSvg = byId('m28cd-curve');
		const curveFields = byId('m28cd-curvefields');
		const curveDirtyEl = byId('m28cd-curvedirty');
		const curveSaveBtn = byId('m28cd-curve-save');
		const curveResetBtn = byId('m28cd-curve-reset');

		function curveDirty() {
			if (!curveDraft) return false;
			if (curveDraft.length !== curveSaved.length) return true;
			for (let i = 0; i < curveDraft.length; i++)
				if (curveDraft[i].t !== curveSaved[i].t || curveDraft[i].p !== curveSaved[i].p) return true;
			return false;
		}
		function renderCurveFields(pts) {
			let h = '';
			pts.forEach(function(o, i) {
				h += '<div class="cf"><h4>第 ' + (i + 1) + ' 段' + (i === 0 ? ' · 起转' : (i === pts.length - 1 ? ' · 全速' : '')) + '</h4>' +
					'<label>温度<span><input type="number" inputmode="numeric" data-i="' + i + '" data-k="t" min="' + CURVE_T0 + '" max="' + CURVE_T1 + '" step="1" value="' + o.t + '"> ℃</span></label>' +
					'<label>转速<span><input type="number" inputmode="numeric" data-i="' + i + '" data-k="pct" min="0" max="100" step="1" value="' + pwmToPct(o.p) + '"> %</span></label>' +
					'<div class="cfpwm note" data-f="' + i + '">PWM ' + o.p + ' / 255</div></div>';
			});
			curveFields.innerHTML = h;
		}
		function syncCurveFields() {
			if (!curveDraft) return;
			curveFields.querySelectorAll('input').forEach(function(inp) {
				const i = Number(inp.dataset.i), o = curveDraft[i];
				if (!o) return;
				inp.value = (inp.dataset.k === 't') ? o.t : pwmToPct(o.p);
			});
			curveFields.querySelectorAll('.cfpwm').forEach(function(el) {
				const o = curveDraft[Number(el.dataset.f)];
				if (o) el.textContent = 'PWM ' + o.p + ' / 255';
			});
		}
		function updateCurveChrome() {
			const pts = curveDraft || curveSaved;
			if (!pts.length) { txt('m28cd-fanparam', '加载中'); return; }
			const dirty = curveDirty();
			txt('m28cd-fanparam', (dirty ? '未保存 · ' : '') + '五段曲线');
			txt('m28cd-curvenote', (dirty ? '未保存预览：' : '当前曲线：') + fmtCurve(curveToStr(pts)) +
				'；拖动圆点或输入数值调整，点击“保存曲线”后立即生效（2℃ 回差防抖，采样 ' + fanInterval + 's）');
			curveDirtyEl.textContent = dirty ? '有未保存修改' : '';
			curveSaveBtn.disabled = !dirty;
			curveResetBtn.disabled = !dirty && curveDraft === null;
		}
		function drawCurve() {
			const pts = curveDraft || curveSaved;
			if (pts.length < 2) return;
			curveSvg.innerHTML = buildCurveSvg(pts, fanStatus, curveDragIdx);
			updateCurveChrome();
		}
		function ensureCurveDraft() {
			if (!curveDraft) {
				curveDraft = curveSaved.map(function(o) { return { t: o.t, p: o.p }; });
				renderCurveFields(curveDraft);
			}
			return curveDraft;
		}
		function applyCurveFromStatus(curve, interval) {
			fanInterval = Number(interval) || fanInterval || 10;
			const pts = parseCurve(curve);
			if (pts.length < 2) return;
			curveSaved = pts;
			if (!curveDraft) renderCurveFields(curveSaved);
			drawCurve();
		}
		function applyFieldInput(inp, clamp) {
			if (!curveDraft) return false;
			const i = Number(inp.dataset.i), k = inp.dataset.k, pts = curveDraft;
			const o = pts[i];
			if (!o) return false;
			const v = parseInt(inp.value, 10);
			if (!isFinite(v)) return false;
			if (k === 't') {
				const minT = i === 0 ? CURVE_T0 : pts[i - 1].t + 1;
				const maxT = i === pts.length - 1 ? CURVE_T1 : pts[i + 1].t - 1;
				if (v < minT || v > maxT) {
					if (!clamp) return false;
					o.t = Math.max(minT, Math.min(maxT, v));
					inp.value = o.t;
				} else {
					o.t = v;
				}
			} else {
				if (v < 0 || v > 100) {
					if (!clamp) return false;
				}
				let cp = pctToPwm(Math.max(0, Math.min(100, v)));
				const minP = i === 0 ? 0 : pts[i - 1].p;
				const maxP = i === pts.length - 1 ? 255 : pts[i + 1].p;
				const clamped = Math.max(minP, Math.min(maxP, cp));
				if (clamped !== cp && !clamp) return false;
				o.p = clamped;
				if (clamp) inp.value = pwmToPct(clamped);
			}
			const foot = curveFields.querySelector('.cfpwm[data-f="' + i + '"]');
			if (foot) foot.textContent = 'PWM ' + o.p + ' / 255';
			return true;
		}

		curveSvg.addEventListener('pointerdown', function(ev) {
			const g = ev.target && ev.target.closest ? ev.target.closest('.pt') : null;
			if (!g || curveSaved.length < 2) return;
			ev.preventDefault();
			ensureCurveDraft();
			curveDragIdx = Number(g.dataset.i);
			try { curveSvg.setPointerCapture(ev.pointerId); } catch (e) {}
			drawCurve();
		});
		curveSvg.addEventListener('pointermove', function(ev) {
			if (curveDragIdx < 0 || !curveDraft) return;
			const pts = curveDraft, i = curveDragIdx;
			const rect = curveSvg.getBoundingClientRect();
			if (!rect.width || !rect.height) return;
			ev.preventDefault();
			const sx = (ev.clientX - rect.left) / rect.width * CURVE_W;
			const sy = (ev.clientY - rect.top) / rect.height * CURVE_H;
			let t = Math.round(CURVE_T0 + (sx - CURVE_X0) * (CURVE_T1 - CURVE_T0) / (CURVE_X1 - CURVE_X0));
			let p = Math.round((CURVE_Y0 - sy) * 255 / (CURVE_Y0 - CURVE_Y1));
			const minT = i === 0 ? CURVE_T0 : pts[i - 1].t + 1;
			const maxT = i === pts.length - 1 ? CURVE_T1 : pts[i + 1].t - 1;
			const minP = i === 0 ? 0 : pts[i - 1].p;
			const maxP = i === pts.length - 1 ? 255 : pts[i + 1].p;
			t = Math.max(minT, Math.min(maxT, t));
			p = Math.max(minP, Math.min(maxP, p));
			if (pts[i].t !== t || pts[i].p !== p) {
				pts[i].t = t; pts[i].p = p;
				syncCurveFields();
			}
			drawCurve();
		});
		function curveDragEnd(ev) {
			if (curveDragIdx < 0) return;
			curveDragIdx = -1;
			try { curveSvg.releasePointerCapture(ev.pointerId); } catch (e) {}
			drawCurve();
		}
		curveSvg.addEventListener('pointerup', curveDragEnd);
		curveSvg.addEventListener('pointercancel', curveDragEnd);

		curveFields.addEventListener('input', function(ev) {
			if (!curveDraft || !ev.target || ev.target.dataset.k === undefined) return;
			if (applyFieldInput(ev.target, false)) drawCurve();
		});
		curveFields.addEventListener('change', function(ev) {
			if (!curveDraft || !ev.target || ev.target.dataset.k === undefined) return;
			if (!applyFieldInput(ev.target, true)) syncCurveFields();
			drawCurve();
		});

		curveSaveBtn.addEventListener('click', function() {
			if (!curveDraft || !curveDirty()) return;
			const str = curveToStr(curveDraft);
			curveSaveBtn.disabled = true;
			fs.exec_direct('/usr/bin/m28c-fanctl', [ 'set_curve', str ], 'json').then(function(res) {
				if (res && res.ok === false) {
					ui.addNotification(null, E('p', _('Save curve failed: ') + (res.error || 'unknown')), 'error');
					curveSaveBtn.disabled = false;
				} else {
					curveSaved = curveDraft.map(function(o) { return { t: o.t, p: o.p }; });
					curveDraft = null;
					renderCurveFields(curveSaved);
					drawCurve();
					ui.addNotification(null, E('p', _('Fan curve saved and applied')), 'info');
					refresh();
				}
			}).catch(function(e) {
				ui.addNotification(null, E('p', _('Save curve failed: ') + String(e)), 'error');
				curveSaveBtn.disabled = false;
			});
		});
		curveResetBtn.addEventListener('click', function() {
			curveDraft = null;
			curveDragIdx = -1;
			renderCurveFields(curveSaved);
			drawCurve();
		});


		function sparkPath(vals, w, h, min, max) {
			if (!vals.length) return '';
			const pts = vals.map(function(v, i) {
				const x = vals.length === 1 ? w : i * w / (vals.length - 1);
				const r = (v - min) / (max - min || 1);
				return x.toFixed(1) + ' ' + (h - 8 - Math.max(0, Math.min(1, r)) * (h - 16)).toFixed(1);
			});
			return 'M' + pts.join(' L');
		}

		let lastRx = null, lastTx = null, lastTs = 0;
		let rsrpHistory = [];
		let netInfoBusy = false, netInfoTs = 0;

		function refreshNetInfo() {
			if (netInfoBusy || Date.now() - netInfoTs < 60000) return;
			netInfoBusy = true;
			fs.exec_direct('/usr/bin/m28c-netinfo', [], 'json').then(function(r) {
				if (!r || typeof r !== 'object') return;
				const pub = r.public || {}, lan = r.lan || {};
				if (pub.ip) {
					html('m28cd-pubip', '<span class="mono">' + esc(pub.ip) + '</span>');
					txt('m28cd-puborg', pub.org || '--');
					const loc = [pub.region, pub.city].filter(function(x) { return x; }).join(' · ');
					txt('m28cd-publoc', (loc || '--') + (pub.country ? ' (' + pub.country + ')' : ''));
					txt('m28cd-nettag', '公网已检测');
				} else {
					txt('m28cd-pubip', '未能获取');
					txt('m28cd-puborg', '--');
					txt('m28cd-publoc', '--');
					txt('m28cd-nettag', '公网不可达');
				}
				txt('m28cd-lanaddr', lan.ip ? (lan.ip + '/' + (lan.prefix || 24)) : '--');
				txt('m28cd-lanhost', lan.hostname || '--');
				if (lan.dhcp_off) txt('m28cd-lanpool', 'DHCP 已关闭');
				else txt('m28cd-lanpool', (lan.dhcp_start && lan.dhcp_end) ? (lan.dhcp_start + ' – ' + lan.dhcp_end) : '--');
				txt('m28cd-lanleases', (lan.leases != null ? lan.leases : '--') + ' 台');
				if (lan.wifi_on === 0) {
					txt('m28cd-lanssid', '已禁用');
					txt('m28cd-lanchan', '--');
				} else {
					txt('m28cd-lanssid', lan.ssid || '--');
					const parts = [];
					if (lan.channel) parts.push('信道 ' + lan.channel);
					if (lan.band) parts.push(lan.band === '5g' ? '5 GHz' : (lan.band === '2g' ? '2.4 GHz' : lan.band));
					if (lan.htmode) parts.push(lan.htmode);
					txt('m28cd-lanchan', parts.length ? parts.join(' · ') : '--');
				}
				if (r.ts) txt('m28cd-netnote', '公网出口信息每 10 分钟检测一次（经蜂窝网络查询 ipinfo.io），上次检测时间：' + new Date(r.ts * 1000).toLocaleString());
			}).catch(function() {
				txt('m28cd-nettag', '检测失败');
			}).then(function() {
				netInfoBusy = false;
				netInfoTs = Date.now();
			});
		}

		function refresh() {
			return Promise.all([
				uci.load('qmodem').then(function() { const secs = uci.sections('qmodem', 'modem-device') || []; const sec = secs[0]; return (sec && sec['.name']) || '2_1_2'; }).catch(function() { return '2_1_2'; })
			]).then(function(secs) {
				const section = secs[0];
				return Promise.all([
					callCell(section).then(mapInfo).catch(function() { return {}; }),
					callBase(section).then(mapInfo).catch(function() { return {}; }),
					callSim(section).then(mapInfo).catch(function() { return {}; }),
					callSys().then(function(r) { return (r && typeof r === 'object') ? r : {}; }).catch(function() { return {}; }),
					callIfDump().then(function(r) { return (r && typeof r === 'object') ? r : {}; }).catch(function() { return {}; }),
					callDevs().then(function(r) { return (r && typeof r === 'object') ? r : {}; }).catch(function() { return {}; }),
					callNetDev().then(function(r) { return (r && typeof r === 'object') ? r : {}; }).catch(function() { return {}; }),
					fs.exec_direct('/usr/bin/m28c-fanctl', [ 'status' ], 'json').catch(function() { return null; })
				]);
			}).then(function(d) {
				const cell = d[0], base = d[1], sim = d[2], sys = d[3], ifs = d[4], devs = d[5], netdevs = d[6], fan = d[7];

				const netmode = pick(cell, ['network_mode']);
				const band = pick(cell, ['band']);
				const rsrp = pick(cell, ['rsrp']), rsrq = pick(cell, ['rsrq']), sinr = pick(cell, ['sinr']);
				const modeShort = netmode.indexOf('SA') >= 0 ? '5G SA' : (netmode.indexOf('NR') >= 0 ? '5G' : (netmode.indexOf('LTE') >= 0 ? '4G LTE' : netmode));
				const bandShort = band !== '--' ? 'NR Band ' + band : '--';
				const plmn = (pick(cell, ['mcc']) + '/' + pick(cell, ['mnc'])).replace(/\s+/g, '');
				const psim = pick(sim, ['sim status', 'sim_status']);
				const link = root.querySelector('#m28cd-link');
				if (link) {
					link.querySelector('span').textContent = base['connect_status'] === 'Yes' ? (modeShort + ' 已连接') : '调制解调器未连接';
					link.style.color = base['connect_status'] === 'Yes' ? 'var(--d-good)' : 'var(--d-warn)';
				}

				const bars = Math.max(1, Math.min(5, Math.round((parseFloat(rsrp) + 140) / 96 * 5) || 3));
				let barHtml = '';
				for (let i = 1; i <= 5; i++) barHtml += '<i class="' + (i > bars ? 'off' : '') + '"></i>';
				const heroHtml =
					'<section class="card hero"><div style="display:flex;justify-content:space-between;align-items:flex-start;position:relative;z-index:1">' +
					'<div><div class="kicker">蜂窝网络 · ' + esc(pick(base, ['name'])) + '</div>' +
					'<div class="big">' + esc(modeShort) + ' <span>' + esc(bandShort) + ' · ' + esc(pick(cell, ['duplex mode'])) + '</span></div></div>' +
					'<div class="bars">' + barHtml + '</div></div>' +
					'<div class="meta"><div>运营商 / PLMN<b>' + esc(plmn) + '</b></div>' +
					'<div>小区 PCI<b>' + esc(pick(cell, ['physical cell id'])) + '</b></div>' +
					'<div>ARFCN<b>' + esc(pick(cell, ['arfcn'])) + '</b></div>' +
					'<div>TAC<b>' + esc(pick(cell, ['tac'])) + '</b></div>' +
					'<div>SCS<b>' + esc(pick(cell, ['scs'])) + ' kHz</b></div></div>' +
					'<div class="sigs">' +
					'<div class="sig"><div class="lab">RSRP 参考信号功率</div><div class="val">' + esc(rsrp) + '<small>dBm</small></div><div class="track"><i style="width:' + pctBar(rsrp, -140, -44) + '%"></i></div></div>' +
					'<div class="sig"><div class="lab">RSRQ 参考信号质量</div><div class="val">' + esc(rsrq) + '<small>dB</small></div><div class="track"><i style="width:' + pctBar(rsrq, -19.5, -3) + '%"></i></div></div>' +
					'<div class="sig"><div class="lab">SINR 信噪比</div><div class="val">' + esc(sinr) + '<small>dB</small></div><div class="track"><i style="width:' + pctBar(sinr, 0, 30) + '%"></i></div></div>' +
					'</div></section>';
				html('m28cd-hero', heroHtml);
				html('m28cd-sig-hero', heroHtml);

				// system
				const mem = sys.memory || {};
				const memPct = mem.total ? Math.round((mem.total - mem.available) * 100 / mem.total) : 0;
				const load = sys.load || [];
				const loadStr = load.length ? [ load[0], load[1], load[2] ].map(function(x) { return (x / 65536).toFixed(2); }).join(' / ') : '--';
				html('m28cd-memring', '<svg width="70" height="70"><circle cx="35" cy="35" r="29" fill="none" stroke="rgba(128,140,160,.25)" stroke-width="6"/>' +
					'<circle cx="35" cy="35" r="29" fill="none" stroke="var(--d-accent)" stroke-width="6" stroke-linecap="round" stroke-dasharray="182" stroke-dashoffset="' + (182 - 182 * memPct / 100).toFixed(1) + '"/></svg><div class="pct">' + memPct + '%</div>');
				txt('m28cd-memtxt', '内存 ' + fmtBytes(mem.total - mem.available) + ' / ' + fmtBytes(mem.total));
				txt('m28cd-memsub', '可用 ' + fmtBytes(mem.available));
				txt('m28cd-soctemp', fan && fan.temp != null ? fan.temp + ' °C' : '--');
				txt('m28cd-systemp', fan && fan.temp != null ? fan.temp + ' °C' : '--');
				txt('m28cd-load', loadStr);
				txt('m28cd-sysload', loadStr);
				txt('m28cd-uptime', fmtUptime(sys.uptime));
				txt('m28cd-sysup', fmtUptime(sys.uptime));
				txt('m28cd-ver', sys.version || '--');
				txt('m28cd-sysver', sys.version || '--');
				txt('m28cd-host', sys.hostname || '--');
				const memStr = fmtBytes(mem.total - mem.available) + ' / ' + fmtBytes(mem.total) + '（' + memPct + '%）';
				txt('m28cd-sysmem', memStr);

				// modem / sim
				txt('m28cd-modem', pick(base, ['name']));
				txt('m28cd-modem2', pick(base, ['name']) + ' · ' + pick(base, ['revision']));
				txt('m28cd-rev', pick(base, ['revision']));
				txt('m28cd-at', pick(base, ['at_port']));
				const modTv = pick(base, ['temperature']) + ' · ' + pick(base, ['voltage']);
				txt('m28cd-modtemp', modTv);
				txt('m28cd-modtemp2', modTv);
				txt('m28cd-simbadge', psim === 'ready' ? 'SIM ready' : psim);
				txt('m28cd-simbadge2', psim === 'ready' ? 'SIM ready' : psim);
				txt('m28cd-simslot', 'Slot ' + pick(sim, ['sim slot']) + ' · ' + psim);
				txt('m28cd-simslot2', 'Slot ' + pick(sim, ['sim slot']) + ' · ' + psim);
				txt('m28cd-isp', pick(sim, ['isp']));
				txt('m28cd-imei', pick(sim, ['imei']));
				txt('m28cd-imei2', pick(sim, ['imei']));
				txt('m28cd-imsi', pick(sim, ['imsi']));
				txt('m28cd-iccid', pick(sim, ['iccid']));
				txt('m28cd-netmode', netmode);
				txt('m28cd-duplex', pick(cell, ['duplex mode']));
				txt('m28cd-plmn', plmn);
				txt('m28cd-band', bandShort);
				txt('m28cd-pci', pick(cell, ['physical cell id']));
				txt('m28cd-arfcn', pick(cell, ['arfcn']) + ' / ' + pick(cell, ['scs']) + ' kHz');
				txt('m28cd-tac', pick(cell, ['tac']));

				// rsrp history
				const rv = parseFloat(rsrp);
				if (isFinite(rv)) {
					rsrpHistory.push(rv);
					if (rsrpHistory.length > 40) rsrpHistory.shift();
				}
				html('m28cd-sigspark', '<path d="' + sparkPath(rsrpHistory, 400, 120, -120, -60) + '" fill="none" stroke="var(--d-accent)" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/>');

				// network interfaces
				const ifaceList = (ifs.interface || []);
				const devStats = devs || {};
				let wwanIp = '--', wwanName = '--', wwanDev = null, lanIp = '--';
				let ifRows = '';
				ifaceList.forEach(function(it) {
					const addr = (it['ipv4-address'] && it['ipv4-address'][0]) ? it['ipv4-address'][0].address : '--';
					const dev = it.l3_device || it.ifname || '--';
					const isWwan = it.proto === 'dhcp' && dev.indexOf('wwan') === 0;
					if (isWwan) { wwanIp = addr + '/30'; wwanName = dev; wwanDev = dev; }
					if (it.interface === 'lan') lanIp = addr;
					ifRows += '<tr><td><b>' + esc(it.interface) + '</b></td><td>' + esc(addr) + '</td><td><span class="badge">' + (it.up ? 'UP' : 'DOWN') + '</span></td></tr>';
				});
				Object.keys(netdevs || {}).forEach(function(n) {
					const d = netdevs[n];
					if (d.ipaddrs && d.ipaddrs.length && n.indexOf('wwan') === 0 && wwanIp === '--')
						wwanIp = d.ipaddrs[0].address;
				});
				txt('m28cd-wwanip', wwanIp);
				txt('m28cd-ifname', wwanName);
				txt('m28cd-lanip', lanIp + '/24');
				html('m28cd-iftable', ifRows || '<tr><td colspan="3">--</td></tr>');

				// public / LAN info (cellular gateway+dns from interface dump)
				let wwanObj = null;
				ifaceList.forEach(function(it) {
					if (it.proto === 'dhcp' && String(it.l3_device || it.ifname || '').indexOf('wwan') === 0 && !wwanObj) wwanObj = it;
				});
				let gw = '--', dns = '--';
				if (wwanObj) {
					(wwanObj.route || []).forEach(function(rt) {
						if (rt.target === '0.0.0.0' && rt.nexthop && gw === '--') gw = rt.nexthop;
					});
					if (Array.isArray(wwanObj['dns-server']) && wwanObj['dns-server'].length) dns = wwanObj['dns-server'].join(', ');
				}
				txt('m28cd-pubwwan', wwanIp);
				txt('m28cd-pubgw', gw);
				txt('m28cd-pubdns', dns);
				refreshNetInfo();

				// traffic delta
				const now = Date.now();
				let rxRate = 0, txRate = 0;
				if (wwanDev && devStats[wwanDev] && devStats[wwanDev].statistics) {
					const st = devStats[wwanDev].statistics;
					if (lastRx !== null && lastTs > 0) {
						const dt = Math.max(0.5, (now - lastTs) / 1000);
						rxRate = Math.max(0, (st.rx_bytes - lastRx) * 8 / dt / 1e6);
						txRate = Math.max(0, (st.tx_bytes - lastTx) * 8 / dt / 1e6);
					}
					lastRx = st.rx_bytes; lastTx = st.tx_bytes; lastTs = now;
				}
				txHistory.push(rxRate);
				if (txHistory.length > 40) txHistory.shift();
				txt('m28cd-rate', rxRate.toFixed(2) + ' Mbps / ' + txRate.toFixed(2) + ' Mbps');
				const sparkPathStr = sparkPath(txHistory, 400, 66, 0, Math.max(2, Math.max.apply(null, txHistory.concat([2]))));
				html('m28cd-spark', '<path d="' + sparkPathStr + '" fill="none" stroke="var(--d-accent)" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/>');
				html('m28cd-ratespark', '<path d="' + sparkPath(txHistory, 900, 130, 0, Math.max(2, Math.max.apply(null, txHistory.concat([2])))) + '" fill="none" stroke="var(--d-accent)" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/>');

				// fan
				fanStatus = fan || null;
				if (fan) {
					const manual = (fan.manual !== null && fan.manual !== undefined);
					setFanUI(manual ? fan.manual : fan.pwm, manual);
					txt('m28cd-policy', fan.policy || '--');
					txt('m28cd-policy2', fan.policy || '--');
					html('m28cd-fantable',
						'<tr><td>温控策略</td><td><b>' + esc(fan.policy) + '</b></td><td>内核 thermal_zone0</td></tr>' +
						'<tr><td>PWM 节点</td><td><b>' + esc(fan.pwm_path) + '</b></td><td>pwm-fan</td></tr>' +
						'<tr><td>当前温度 / 占空比</td><td><b>' + esc(fan.temp) + ' °C / ' + Math.round((fan.pwm || 0) * 100 / 255) + '%</b></td><td>' + esc(fan.pwm) + ' / 255</td></tr>' +
						'<tr><td>温控曲线（五段）</td><td><b>' + esc(fmtCurve(fan.curve)) + '</b></td><td>自动模式</td></tr>' +
						'<tr><td>当前段位</td><td><b>' + esc(fan.stage ? fan.stage + ' / 5' : '--') + '</b></td><td>' + esc(fan.temp) + ' °C</td></tr>' +
						'<tr><td>手动覆盖</td><td><b>' + (manual ? fan.manual + ' / 255' : '无') + '</b></td><td>自动温控生效</td></tr>' +
						'<tr><td>服务状态</td><td><b>' + (fan.running ? '运行中' : '已停止') + '</b></td><td>enabled=' + esc(fan.enabled) + '</td></tr>');
				}
				return uci.load('m28c-fan').then(function() {
					const g = uci.get('m28c-fan', 'general') || {};
					const curve = (fan && fan.curve) || g.curve || '45:0 50:90 58:140 68:200 78:255';
					applyCurveFromStatus(curve, g.interval);
				}).catch(function() {
					if (fan && fan.curve) applyCurveFromStatus(fan.curve);
				});
			});
		}

		refresh();
		if (!pollRunning) {
			poll.add(refresh, refreshInterval);
			pollRunning = true;
		}
		return root;
	}
});

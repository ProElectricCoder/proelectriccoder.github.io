import { polygonPoints, pathData, anchor, PARAMS, endpoints, parsePath, formatPath, changeType, movePoint, shapeToPath, arcThrough } from './svg.js';

const NS = 'http://www.w3.org/2000/svg', KEY = 'svgcraft-doc';
const $ = id => document.getElementById(id), stage = $('stage'), paper = $('paper'), holder = $('doc'), overlay = $('overlay');
const el = (tag, attrs = {}, parent) => { const e = document.createElementNS(NS, tag); for (const k in attrs) e.setAttribute(k, attrs[k]); parent?.appendChild(e); return e; };
const SHAPES = 'rect,circle,ellipse,line,polyline,polygon,path,text,g,image,use';
let svg, tool = 'select', sel = null, zoom = 1, pan = { x: 0, y: 0 }, drag = null, draft = null, history = [], step = -1;

// ── Document ──
// Opened files and pasted source must not run code here: this site also holds the sign-in
function clean(text) {
	const doc = new DOMParser().parseFromString(text, 'image/svg+xml'), root = doc.documentElement;
	if (doc.querySelector('parsererror') || root.localName !== 'svg' || root.namespaceURI !== NS) throw new Error('That is not a valid SVG file.');
	for (const e of [root, ...root.querySelectorAll('*')]) {
		if (e.namespaceURI !== NS || /^(script|foreignObject|a|animate|animateTransform|animateMotion|set)$/i.test(e.localName)) { e.remove(); continue; }
		for (const a of [...e.attributes]) {
			const v = a.value.trim();
			if (/^on/i.test(a.localName) || (a.localName === 'href' && !/^(#|data:image\/(png|jpe?g|gif|webp);)/i.test(v))) e.removeAttributeNode(a);
		}
		if (e.localName === 'style') e.textContent = e.textContent.replace(/@import[^;]*;?/gi, '').replace(/url\(\s*(?!['"]?#)[^)]*\)/gi, 'none');
		const s = e.getAttribute('style'); if (s) e.setAttribute('style', s.replace(/url\(\s*(?!['"]?#)[^)]*\)/gi, 'none'));
	}
	return root;
}

function load(text) {
	const root = document.importNode(clean(text), true), box = (root.getAttribute('viewBox') || '').split(/[\s,]+/).map(Number);
	const w = parseFloat(root.getAttribute('width')) || box[2] || 512, h = parseFloat(root.getAttribute('height')) || box[3] || 512;
	if (box.length !== 4) root.setAttribute('viewBox', `0 0 ${w} ${h}`);
	root.setAttribute('width', w); root.setAttribute('height', h);
	holder.replaceChildren(root); svg = root; sel = draft = null;
	const vb = svg.viewBox.baseVal;
	$('width').value = vb.width; $('height').value = vb.height;
	svg.setAttribute('width', vb.width); svg.setAttribute('height', vb.height);
}
const blank = (w = 512, h = 512) => `<svg xmlns="${NS}" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}"></svg>`;
const source = () => new XMLSerializer().serializeToString(svg);

function commit() {
	const s = source(); if (s === history[step]) return;
	history = [...history.slice(0, step + 1), s].slice(-100); step = history.length - 1;
	try { localStorage.setItem(KEY, s); } catch { $('hint').textContent = 'Autosave is unavailable. Use Save before closing.'; }
	draw();
}
function travel(d) { if (!history[step + d]) return; step += d; load(history[step]); try { localStorage.setItem(KEY, history[step]); } catch {} draw(); }

// ── View ──
function view() { paper.style.transform = `translate(${pan.x}px,${pan.y}px) scale(${zoom})`; draw(); }
function fit() {
	const r = stage.getBoundingClientRect(), vb = svg.viewBox.baseVal;
	zoom = Math.min((r.width - 40) / vb.width, (r.height - 40) / vb.height) || 1;
	pan = { x: (r.width - vb.width * zoom) / 2 - 0, y: (r.height - vb.height * zoom) / 2 }; view();
}
// Alt switches snapping off while it is held
const gridSize = () => Math.max(0, +$('grid').value || 0);
const snapped = v => { const g = $('snap').checked ? gridSize() : 0; return g ? Math.round(v / g) * g : v; };
function drawGrid() {
	const g = gridSize(); if (!$('showGrid').checked || !g) return;
	const vb = svg.viewBox.baseVal, step = g * Math.ceil(6 / (g * zoom));   // skip lines when zoomed far out
	let d = '';
	for (let x = Math.ceil(vb.x / step) * step; x <= vb.x + vb.width; x += step) { const a = toScreen(x, vb.y), b = toScreen(x, vb.y + vb.height); d += `M${a.x} ${a.y}V${b.y}`; }
	for (let y = Math.ceil(vb.y / step) * step; y <= vb.y + vb.height; y += step) { const a = toScreen(vb.x, y), b = toScreen(vb.x + vb.width, y); d += `M${a.x} ${a.y}H${b.x}`; }
	el('path', { d, class: 'grid' }, overlay);
}
function point(e, snap = true) {
	const r = stage.getBoundingClientRect(), vb = svg.viewBox.baseVal, s = snap && !e.altKey ? snapped : v => v;
	return { x: s((e.clientX - r.left - pan.x) / zoom + vb.x), y: s((e.clientY - r.top - pan.y) / zoom + vb.y) };
}
const toScreen = (x, y) => { const vb = svg.viewBox.baseVal; return { x: (x - vb.x) * zoom + pan.x, y: (y - vb.y) * zoom + pan.y }; };
// A shape's own coordinates <-> document coordinates (top-level shapes only have their own transform)
const matrix = e => e.transform.baseVal.consolidate()?.matrix || svg.createSVGMatrix();
const apply = (m, x, y) => new DOMPoint(x, y).matrixTransform(m);
const setMatrix = (e, m) => e.setAttribute('transform', `matrix(${[m.a, m.b, m.c, m.d, m.e, m.f].map(v => +v.toFixed(4)).join(' ')})`);
function bounds(e) {
	const b = e.getBBox(), m = matrix(e);
	const c = [[b.x, b.y], [b.x + b.width, b.y], [b.x, b.y + b.height], [b.x + b.width, b.y + b.height]].map(([x, y]) => apply(m, x, y));
	const xs = c.map(p => p.x), ys = c.map(p => p.y), x = Math.min(...xs), y = Math.min(...ys);
	return { x, y, width: Math.max(...xs) - x, height: Math.max(...ys) - y };
}

function draw() {
	overlay.replaceChildren();
	drawGrid();
	for (const b of document.querySelectorAll('[data-tool]')) b.classList.toggle('on', b.dataset.tool === tool);
	document.querySelector('[data-act=undo]').disabled = step <= 0; document.querySelector('[data-act=redo]').disabled = step >= history.length - 1;
	if (sel && !sel.isConnected) sel = null;
	geometry();
	const handle = (x, y, data, round) => { const p = toScreen(x, y); const h = round ? el('circle', { cx: p.x, cy: p.y, r: 5, class: 'h ctl' }, overlay) : el('rect', { x: p.x - 5, y: p.y - 5, width: 10, height: 10, class: 'h' }, overlay); h.dataset.h = data; };
	if (tool === 'node' && sel?.localName === 'path') {
		const cmds = parsePath(sel.getAttribute('d')), m = matrix(sel);
		if (cmds) {
			const ends = endpoints(cmds), at = (px, py) => { const p = apply(m, px, py); return toScreen(p.x, p.y); };
			const arm = (a, b) => el('line', { x1: a.x, y1: a.y, x2: b.x, y2: b.y, class: 'arm' }, overlay);
			const dot = (px, py, data) => { const p = apply(m, px, py); handle(p.x, p.y, data, true); };
			cmds.forEach(({ c, v }, i) => {
				const end = ends[i], from = ends[i - 1];
				if (c === 'C') { arm(at(from.x, from.y), at(v[0], v[1])); arm(at(end.x, end.y), at(v[2], v[3])); dot(v[0], v[1], `c:${i}:0`); dot(v[2], v[3], `c:${i}:2`); }
				if (c === 'S') { arm(at(end.x, end.y), at(v[0], v[1])); dot(v[0], v[1], `c:${i}:0`); }
				if (c === 'Q') { arm(at(from.x, from.y), at(v[0], v[1])); arm(at(end.x, end.y), at(v[0], v[1])); dot(v[0], v[1], `c:${i}:0`); }
			});
			// a round arc gets a middle handle that changes how far it bulges
			cmds.forEach(({ c, v }, i) => {
				if (c !== 'A' || Math.abs(v[0] - v[1]) > 0.01) return;
				const seg = el('path', { d: formatPath([{ c: 'M', v: [ends[i - 1].x, ends[i - 1].y] }, cmds[i]]), fill: 'none' }, overlay);
				const mid = seg.getPointAtLength(seg.getTotalLength() / 2); seg.remove();
				dot(mid.x, mid.y, `m:${i}`);
			});
			cmds.forEach(({ c }, i) => { if (c !== 'Z') { const p = apply(m, ends[i].x, ends[i].y); handle(p.x, p.y, `p:${i}`); } });
		}
		return;
	}
	if (!sel) return;
	const b = bounds(sel), p = toScreen(b.x, b.y);
	el('rect', { x: p.x, y: p.y, width: b.width * zoom, height: b.height * zoom, class: 'box' }, overlay);
	if (tool === 'select') for (const [fx, fy] of [[0, 0], [1, 0], [0, 1], [1, 1]]) handle(b.x + fx * b.width, b.y + fy * b.height, `s:${fx}:${fy}`);
}

// ── Geometry: every parameter of the selected shape ──
const FIELDS = {
	rect: ['x', 'y', 'width', 'height', 'rx', 'ry'], circle: ['cx', 'cy', 'r'], ellipse: ['cx', 'cy', 'rx', 'ry'], line: ['x1', 'y1', 'x2', 'y2'],
	text: ['x', 'y', 'font-size', 'font-weight', 'letter-spacing'], image: ['x', 'y', 'width', 'height'], use: ['x', 'y', 'width', 'height']
};
const COMMON = ['id', 'transform', 'fill-opacity', 'stroke-opacity', 'stroke-dasharray', 'stroke-dashoffset'];
const CHOICES = { 'fill-rule': ['nonzero', 'evenodd'], 'stroke-linecap': ['butt', 'round', 'square'], 'stroke-linejoin': ['miter', 'round', 'bevel'] };
let geoKey = null, refreshers = [];

function field(parent, name, get, set, options) {
	const label = document.createElement('label'), input = document.createElement(options ? 'select' : 'input');
	label.append(name, input);
	if (options === 'flag') { const c = document.createElement('input'); c.type = 'checkbox'; input.replaceWith(c); c.checked = !!get(); c.addEventListener('change', () => { set(c.checked ? 1 : 0); draw(); commit(); }); refreshers.push(() => { c.checked = !!get(); }); parent.append(label); return; }
	if (options) for (const o of options) input.add(new Option(o || 'default', o));
	input.setAttribute('aria-label', name); input.value = get();
	input.addEventListener('input', () => { set(input.value); draw(); });
	input.addEventListener('change', () => { commit(); draw(); });
	refreshers.push(() => { if (input !== document.activeElement) input.value = get(); });
	parent.append(label);
}
const attrField = (parent, e, name, options) => field(parent, name, () => e.getAttribute(name) ?? '', v => {
	v = name === 'id' ? v.replace(/[^\w-]/g, '') : v;
	if (v === '' || /url\s*\(/i.test(v)) e.removeAttribute(name); else e.setAttribute(name, v);
}, options);
const button = (parent, text, run, title = text) => { const b = document.createElement('button'); b.type = 'button'; b.textContent = text; b.title = title; b.setAttribute('aria-label', title); b.addEventListener('click', () => { run(); geoKey = null; draw(); commit(); }); parent.append(b); return b; };

function pathEditor(box, e) {
	const cmds = parsePath(e.getAttribute('d'));
	const read = () => parsePath(e.getAttribute('d')), write = list => e.setAttribute('d', formatPath(list));
	const raw = document.createElement('textarea'); raw.rows = 3; raw.value = e.getAttribute('d') || ''; raw.setAttribute('aria-label', 'Path data');
	raw.addEventListener('change', () => { if (parsePath(raw.value)) { e.setAttribute('d', raw.value); geoKey = null; draw(); commit(); } else { $('hint').textContent = 'That path data is not valid, so it was not applied.'; raw.value = e.getAttribute('d'); } });
	refreshers.push(() => { if (raw !== document.activeElement) raw.value = e.getAttribute('d'); });
	box.append(raw);
	if (!cmds) return;
	if (cmds.length > 200) { box.append('This path is too long for the command list. Edit its data above.'); return; }
	cmds.forEach((cmd, i) => {
		const set = document.createElement('fieldset'), head = document.createElement('div'); head.className = 'row';
		const type = document.createElement('select'); type.setAttribute('aria-label', `Command ${i + 1}`);
		for (const c of Object.keys(PARAMS)) type.add(new Option(`${c} ${{ M: 'move', L: 'line', H: 'horizontal', V: 'vertical', C: 'cubic curve', S: 'smooth cubic', Q: 'quadratic', T: 'smooth quadratic', A: 'arc', Z: 'close' }[c]}`, c));
		type.value = cmd.c; type.disabled = i === 0;
		type.addEventListener('change', () => { write(changeType(read(), i, type.value)); geoKey = null; draw(); commit(); });
		head.append(type);
		button(head, '+', () => { const list = read(), end = endpoints(list)[i]; list.splice(i + 1, 0, { c: 'L', v: [end.x + 32, end.y + 32] }); write(list); }, 'Insert a command after this one');
		if (i > 0) button(head, '−', () => { const list = read(); list.splice(i, 1); write(list); }, 'Remove this command');
		set.append(head);
		PARAMS[cmd.c].forEach((name, k) => field(set, name, () => +(read()?.[i]?.v[k] ?? 0).toFixed(2), v => {
			const list = read(); if (!list?.[i] || v === '' || !Number.isFinite(+v)) return;
			list[i].v[k] = +v; write(list);
		}, cmd.c === 'A' && (k === 3 || k === 4) ? 'flag' : undefined));
		box.append(set);
	});
}

function geometry() {
	const e = sel, box = $('geo');
	// rebuilt only when the selection or its list of commands changes, so typing keeps its focus
	const key = e ? `${e.localName}|${e.localName === 'path' ? (parsePath(e.getAttribute('d')) || []).map(c => c.c).join('') : ''}|${e.dataset.sides ? 'n' : ''}` : '';
	if (key === geoKey && e === box.shape) return refreshers.forEach(f => f());
	geoKey = key; box.shape = e; refreshers = []; box.replaceChildren();
	if (!e) return box.append('Select a shape to edit its numbers.');
	const tag = e.localName;
	for (const name of FIELDS[tag] || []) attrField(box, e, name);
	if (e.dataset.sides) {
		const redo = () => e.setAttribute('points', polygonPoints(+e.dataset.cx, +e.dataset.cy, +e.dataset.r, +e.dataset.sides, e.dataset.star === '1', +(e.dataset.inner ?? 0.45)));
		for (const [label, k] of [['center x', 'cx'], ['center y', 'cy'], ['radius', 'r'], ...(e.dataset.star === '1' ? [['inner ratio', 'inner']] : [])])
			field(box, label, () => e.dataset[k] ?? 0.45, v => { if (v !== '' && Number.isFinite(+v)) { e.dataset[k] = v; redo(); } });
	}
	if (tag === 'polygon' || tag === 'polyline') {
		const points = document.createElement('textarea'); points.rows = 4; points.value = e.getAttribute('points'); points.setAttribute('aria-label', 'Points');
		points.addEventListener('change', () => { e.setAttribute('points', points.value); for (const k of ['sides', 'star', 'cx', 'cy', 'r', 'inner']) delete e.dataset[k]; geoKey = null; draw(); commit(); });
		refreshers.push(() => { if (points !== document.activeElement) points.value = e.getAttribute('points'); });
		box.append(points);
	}
	if (tag === 'path') pathEditor(box, e);
	for (const name of COMMON) attrField(box, e, name);
	for (const name in CHOICES) attrField(box, e, name, ['', ...CHOICES[name]]);
	if (shapeToPath(tag, Object.fromEntries([...e.attributes].map(a => [a.name, a.value])))) button(box, 'Convert to path', () => {
		const p = el('path', { d: shapeToPath(tag, Object.fromEntries([...e.attributes].map(a => [a.name, a.value]))) });
		const skip = new Set([...(FIELDS[tag] || []), 'points', 'data-sides', 'data-star', 'data-cx', 'data-cy', 'data-r', 'data-inner']);
		for (const a of e.attributes) if (!skip.has(a.name)) p.setAttribute(a.name, a.value);
		e.replaceWith(p); sel = p;
	});
}

// ── Style ──
const defs = () => svg.querySelector(':scope > defs') || svg.insertBefore(el('defs'), svg.firstChild);
function gradientOf(e) { const m = /url\(["']?#([^)"']+)/.exec(e?.getAttribute('fill') || ''); return m && svg.querySelector(`linearGradient[id="${CSS.escape(m[1])}"]`); }
// Each change writes a new gradient, so duplicated shapes never share one by accident
function setFill(e) {
	const type = $('fillType').value, old = gradientOf(e);
	if (e.localName === 'line') return e.setAttribute('fill', 'none');
	if (type !== 'gradient') e.setAttribute('fill', type === 'none' ? 'none' : $('fill').value);
	else {
		const a = $('angle').value * Math.PI / 180, id = 'grad-' + Math.random().toString(36).slice(2, 8), f = v => +v.toFixed(3);
		const g = el('linearGradient', { id, x1: f(0.5 - Math.cos(a) / 2), y1: f(0.5 - Math.sin(a) / 2), x2: f(0.5 + Math.cos(a) / 2), y2: f(0.5 + Math.sin(a) / 2) }, defs());
		el('stop', { offset: 0, 'stop-color': $('fill').value }, g); el('stop', { offset: 1, 'stop-color': $('fill2').value }, g);
		e.setAttribute('fill', `url(#${id})`);
	}
	if (old && !svg.querySelector(`[fill*="#${old.id}"]`)) old.remove();
}
function style(e, id) {
	const v = $(id).value;
	if (['fillType', 'fill', 'fill2', 'angle'].includes(id)) setFill(e);
	else if (id === 'stroke' || id === 'strokeWidth') {
		if (id === 'stroke' && !+$('strokeWidth').value) $('strokeWidth').value = 4;
		const w = +$('strokeWidth').value;
		if (w > 0) { e.setAttribute('stroke', $('stroke').value); e.setAttribute('stroke-width', w); e.setAttribute('stroke-linejoin', 'round'); e.setAttribute('stroke-linecap', 'round'); }
		else { e.removeAttribute('stroke'); e.removeAttribute('stroke-width'); }
	} else if (id === 'opacity') e.setAttribute('opacity', v);
	else if (id === 'radius' && e.localName === 'rect') e.setAttribute('rx', v);
	else if (id === 'sides' && e.dataset.sides) { e.dataset.sides = Math.min(40, Math.max(3, +v || 6)); e.setAttribute('points', polygonPoints(+e.dataset.cx, +e.dataset.cy, +e.dataset.r, +e.dataset.sides, e.dataset.star === '1', +(e.dataset.inner ?? 0.45))); }
	else if (id === 'text' && e.localName === 'text') e.textContent = v;
	else if (id === 'font' && e.localName === 'text') e.setAttribute('font-family', v);
	else if (id === 'rotate') {
		const b = bounds(e), cx = b.x + b.width / 2, cy = b.y + b.height / 2, turn = +v - (+e.dataset.rotate || 0);
		setMatrix(e, svg.createSVGMatrix().translate(cx, cy).rotate(turn).translate(-cx, -cy).multiply(matrix(e))); e.dataset.rotate = v;
	}
}
function show(e) {
	if (!e) return;
	const g = gradientOf(e), fill = e.getAttribute('fill'), hex = v => /^#[0-9a-f]{6}$/i.test(v || '');
	$('fillType').value = g ? 'gradient' : fill === 'none' ? 'none' : 'solid';
	if (g) { const s = g.querySelectorAll('stop'); if (hex(s[0]?.getAttribute('stop-color'))) $('fill').value = s[0].getAttribute('stop-color'); if (hex(s[1]?.getAttribute('stop-color'))) $('fill2').value = s[1].getAttribute('stop-color'); }
	else if (hex(fill)) $('fill').value = fill;
	if (hex(e.getAttribute('stroke'))) $('stroke').value = e.getAttribute('stroke');
	$('strokeWidth').value = e.getAttribute('stroke-width') || 0; $('opacity').value = e.getAttribute('opacity') || 1; $('rotate').value = e.dataset.rotate || 0;
	if (e.localName === 'rect') $('radius').value = e.getAttribute('rx') || 0;
	if (e.dataset.sides) $('sides').value = e.dataset.sides;
	if (e.localName === 'text') { $('text').value = e.textContent; $('font').value = e.getAttribute('font-family') || 'sans-serif'; }
	rows();
}
function rows() { $('fill2Row').hidden = $('angleRow').hidden = $('fillType').value !== 'gradient'; }
function add(tag, attrs) { const e = el(tag, attrs, svg); setFill(e); for (const id of ['strokeWidth', 'opacity']) style(e, id); return e; }

// ── Pointer ──
const HINTS = { select: 'Drag to move, corners to resize (Shift keeps proportions). Ctrl+wheel zooms, wheel pans.', node: 'Drag squares to move points and circles to bend curves. Works on any path; convert other shapes first.', pen: 'Click for corners, drag for curves. Click the first point to close, Enter to finish.', text: 'Click where the text should start.' };
function setTool(t) { finishPen(false); tool = t; if (t !== 'select' && t !== 'node') sel = null; /* style changes now belong to the next shape */ $('hint').textContent = HINTS[t] || 'Drag on the canvas to draw. Shift keeps proportions.'; draw(); }
function finishPen(closed) {
	if (!draft) return;
	const d = draft; draft = null;
	if (d.pts.length < 2) d.e.remove(); else { d.e.setAttribute('d', pathData(d.pts, closed)); sel = d.e; commit(); }
	draw();
}

stage.addEventListener('pointerdown', ev => {
	if (drag) return;
	stage.setPointerCapture(ev.pointerId);
	const p = point(ev), h = ev.target.dataset?.h;
	if (ev.button === 1) drag = { kind: 'pan', x: ev.clientX - pan.x, y: ev.clientY - pan.y };
	else if (h) {
		const [kind, a, b] = h.split(':');
		if (kind === 's') { const box = bounds(sel); drag = { kind: 'scale', m: matrix(sel), ox: box.x + (1 - a) * box.width, oy: box.y + (1 - b) * box.height, hx: box.x + +a * box.width, hy: box.y + +b * box.height }; }
		else drag = { kind: 'anchor', part: kind, i: +a, k: +b, inv: matrix(sel).inverse() };
	} else if (tool === 'select' || tool === 'node') {
		let t = ev.target; while (t && t.parentNode !== svg) t = t.parentNode;
		sel = t?.matches?.(SHAPES) ? t : null; show(sel);
		if (sel && tool === 'select') drag = { kind: 'move', p: point(ev, false), m: matrix(sel), box: bounds(sel) };
		else if (!sel) drag = { kind: 'pan', x: ev.clientX - pan.x, y: ev.clientY - pan.y };
		draw();
	} else if (tool === 'pen') {
		if (!draft) { draft = { pts: [], e: add('path', {}) }; }
		const first = draft.pts[0];
		if (first && draft.pts.length > 1 && Math.hypot(first.x - p.x, first.y - p.y) * zoom < 10) return finishPen(true);
		draft.pts.push(anchor(p.x, p.y)); drag = { kind: 'pen' };
	} else if (tool === 'text') {
		sel = add('text', { x: p.x, y: p.y, 'font-size': 64, 'font-weight': 700, 'font-family': $('font').value }); sel.textContent = $('text').value || 'Text'; setTool('select'); commit();
	} else {
		const tag = { rect: 'rect', circle: 'circle', ellipse: 'ellipse', line: 'line', arc: 'path', polygon: 'polygon', star: 'polygon' }[tool];
		sel = add(tag, {}); if ((tool === 'line' || tool === 'arc') && !+$('strokeWidth').value) { $('strokeWidth').value = 4; style(sel, 'strokeWidth'); }
		if (tool === 'arc') sel.setAttribute('fill', 'none');
		if (tool === 'rect') sel.setAttribute('rx', $('radius').value);
		drag = { kind: 'draw', p, tool };
	}
});

stage.addEventListener('pointermove', ev => {
	if (!drag && !draft) return;
	const p = point(ev);
	if (!drag) return draft.e.setAttribute('d', pathData([...draft.pts, anchor(p.x, p.y)], false));
	if (drag.kind === 'pan') { pan = { x: ev.clientX - drag.x, y: ev.clientY - drag.y }; return view(); }
	if (drag.kind === 'move') {
		// the shape's top left corner lands on the grid
		const raw = point(ev, false), to = v => (ev.altKey ? v : snapped(v)), { x, y } = drag.box;
		setMatrix(sel, svg.createSVGMatrix().translate(to(x + raw.x - drag.p.x) - x, to(y + raw.y - drag.p.y) - y).multiply(drag.m));
	}
	else if (drag.kind === 'scale') {
		let sx = (p.x - drag.ox) / ((drag.hx - drag.ox) || 1), sy = (p.y - drag.oy) / ((drag.hy - drag.oy) || 1);
		if (ev.shiftKey) sx = sy = Math.max(Math.abs(sx), Math.abs(sy));
		sx = Math.abs(sx) < 0.01 ? 0.01 : sx; sy = Math.abs(sy) < 0.01 ? 0.01 : sy;
		setMatrix(sel, svg.createSVGMatrix().translate(drag.ox, drag.oy).scaleNonUniform(sx, sy).translate(-drag.ox, -drag.oy).multiply(drag.m));
	} else if (drag.kind === 'anchor') {
		const q = apply(drag.inv, p.x, p.y), cmds = parsePath(sel.getAttribute('d'));
		if (drag.part === 'p') movePoint(cmds, drag.i, q.x, q.y);
		else if (drag.part === 'm') {
			const ends = endpoints(cmds), arc = arcThrough(ends[drag.i - 1], q, ends[drag.i]);
			if (arc) cmds[drag.i].v.splice(0, 5, arc.r, arc.r, 0, arc.large, arc.sweep);
		} else { cmds[drag.i].v[drag.k] = q.x; cmds[drag.i].v[drag.k + 1] = q.y; }
		sel.setAttribute('d', formatPath(cmds));
	} else if (drag.kind === 'pen') {
		const a = draft.pts.at(-1); a.ox = p.x; a.oy = p.y; a.ix = 2 * a.x - p.x; a.iy = 2 * a.y - p.y;
		draft.e.setAttribute('d', pathData(draft.pts, false));
	} else {
		const o = drag.p; let w = p.x - o.x, h = p.y - o.y;
		if (ev.shiftKey) { const s = Math.max(Math.abs(w), Math.abs(h)); w = Math.sign(w || 1) * s; h = Math.sign(h || 1) * s; }
		const set = a => { for (const k in a) sel.setAttribute(k, a[k]); };
		if (drag.tool === 'rect') set({ x: Math.min(o.x, o.x + w), y: Math.min(o.y, o.y + h), width: Math.abs(w), height: Math.abs(h) });
		else if (drag.tool === 'circle') set({ cx: o.x, cy: o.y, r: Math.hypot(w, h) });
		else if (drag.tool === 'ellipse') set({ cx: o.x + w / 2, cy: o.y + h / 2, rx: Math.abs(w) / 2, ry: Math.abs(h) / 2 });
		else if (drag.tool === 'line') set({ x1: o.x, y1: o.y, x2: o.x + w, y2: o.y + h });
		else if (drag.tool === 'arc') { const r = Math.hypot(w, h) / 2; set({ d: formatPath([{ c: 'M', v: [o.x, o.y] }, { c: 'A', v: [r, r, 0, 0, 1, o.x + w, o.y + h] }]) }); }
		else { // polygon and star grow from the centre
			const r = Math.hypot(w, h), star = drag.tool === 'star', sides = Math.min(40, Math.max(3, +$('sides').value || 6));
			Object.assign(sel.dataset, { cx: o.x, cy: o.y, r, sides, star: star ? '1' : '0' }); set({ points: polygonPoints(o.x, o.y, r, sides, star) });
		}
	}
	draw();
});

function release() {
	if (!drag) return;
	const d = drag; drag = null;
	if (d.kind === 'pan' || d.kind === 'pen') return;
	if (d.kind === 'draw') {
		const b = sel.getBBox();
		if (b.width < 1 && b.height < 1) { gradientOf(sel)?.remove(); sel.remove(); sel = null; return draw(); }
		setTool(d.tool === 'arc' ? 'node' : 'select');   // an arc is shaped by its points
	}
	commit();
}
stage.addEventListener('pointerup', release);
stage.addEventListener('pointercancel', release);

stage.addEventListener('wheel', ev => {
	ev.preventDefault();
	if (ev.ctrlKey || ev.metaKey) {
		const r = stage.getBoundingClientRect(), x = ev.clientX - r.left, y = ev.clientY - r.top, next = Math.min(32, Math.max(0.05, zoom * Math.exp(-ev.deltaY / 300)));
		pan = { x: x - (x - pan.x) * next / zoom, y: y - (y - pan.y) * next / zoom }; zoom = next;
	} else pan = { x: pan.x - ev.deltaX, y: pan.y - ev.deltaY };
	view();
}, { passive: false });

// ── Actions ──
function download(blob, name) { const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1000); }
const ACTIONS = {
	new() { if (!confirm('Start a new drawing? You can still undo this.')) return; load(blank()); commit(); fit(); },
	open() { $('file').click(); },
	save() { download(new Blob([source()], { type: 'image/svg+xml' }), 'logo.svg'); },
	png() {
		const k = +$('scale').value, vb = svg.viewBox.baseVal, img = new Image(), url = URL.createObjectURL(new Blob([source()], { type: 'image/svg+xml' }));
		img.onload = () => { const c = document.createElement('canvas'); c.width = vb.width * k; c.height = vb.height * k; c.getContext('2d').drawImage(img, 0, 0, c.width, c.height); URL.revokeObjectURL(url); c.toBlob(b => b ? download(b, 'logo.png') : alert('That size is too large to export.')); };
		img.onerror = () => { URL.revokeObjectURL(url); alert('The PNG could not be made.'); };
		img.src = url;
	},
	undo() { finishPen(false); travel(-1); },
	redo() { finishPen(false); travel(1); },
	duplicate() { if (!sel) return; const c = sel.cloneNode(true); c.removeAttribute('id'); sel.after(c); setMatrix(c, svg.createSVGMatrix().translate(16, 16).multiply(matrix(c))); sel = c; commit(); },
	delete() { if (!sel) return; const g = gradientOf(sel); sel.remove(); sel = null; if (g && !svg.querySelector(`[fill*="#${g.id}"]`)) g.remove(); commit(); draw(); },
	up() { const n = sel?.nextElementSibling; if (n) { n.after(sel); commit(); } },
	down() { const p = sel?.previousElementSibling; if (p && p.localName !== 'defs') { p.before(sel); commit(); } },
	center() { if (!sel) return; const b = bounds(sel), vb = svg.viewBox.baseVal; setMatrix(sel, svg.createSVGMatrix().translate(vb.x + (vb.width - b.width) / 2 - b.x, vb.y + (vb.height - b.height) / 2 - b.y).multiply(matrix(sel))); commit(); },
	source() { finishPen(false); $('src').querySelector('textarea').value = source(); $('src').showModal(); },
	apply() { try { load($('src').querySelector('textarea').value); } catch (e) { return alert(e.message); } $('src').close(); commit(); view(); },
	close() { $('src').close(); },
	fit
};
document.addEventListener('click', ev => {
	const b = ev.target.closest('button'); if (!b) return;
	if (b.dataset.tool) setTool(b.dataset.tool); else ACTIONS[b.dataset.act]?.();
});
$('file').addEventListener('change', async ev => {
	const f = ev.target.files[0]; ev.target.value = ''; if (!f) return;
	if (f.size > 4e6) return alert('That file is too large (4 MB at most).');
	try { load(await f.text()); commit(); fit(); } catch (e) { alert(e.message); }
});
for (const id of ['fillType', 'fill', 'fill2', 'angle', 'stroke', 'strokeWidth', 'opacity', 'radius', 'sides', 'rotate', 'text', 'font']) {
	$(id).addEventListener('input', () => { rows(); if (sel) { style(sel, id); draw(); } });
	$(id).addEventListener('change', () => { if (sel) commit(); });
}
for (const id of ['width', 'height']) $(id).addEventListener('change', () => {
	const w = Math.min(4096, Math.max(1, +$('width').value || 512)), h = Math.min(4096, Math.max(1, +$('height').value || 512)), vb = svg.viewBox.baseVal;
	$('width').value = w; $('height').value = h; svg.setAttribute('viewBox', `${vb.x} ${vb.y} ${w} ${h}`); svg.setAttribute('width', w); svg.setAttribute('height', h); commit(); fit();
});
addEventListener('keydown', ev => {
	if ($('src').open || ev.target.matches('input, select, textarea')) return;
	const k = ev.key.toLowerCase(), mod = ev.ctrlKey || ev.metaKey;
	const act = mod ? { z: ev.shiftKey ? 'redo' : 'undo', y: 'redo', d: 'duplicate', s: 'save' }[k] : { delete: 'delete', backspace: 'delete', ']': 'up', '[': 'down', '0': 'fit' }[k];
	if (act) { ev.preventDefault(); ACTIONS[act](); }
	else if (!mod && draft && (k === 'enter' || k === 'escape')) finishPen(false);
	else if (!mod) { const t = { v: 'select', n: 'node', r: 'rect', c: 'circle', e: 'ellipse', l: 'line', a: 'arc', g: 'polygon', s: 'star', p: 'pen', t: 'text' }[k]; if (t) setTool(t); }
});

let saved; try { saved = localStorage.getItem(KEY); } catch {}
try { load(saved || blank()); } catch { load(blank()); }
for (const id of ['grid', 'snap', 'showGrid']) $(id).addEventListener('input', draw);
commit(); setTool('select'); fit();
new ResizeObserver(fit).observe(stage);

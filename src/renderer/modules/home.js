// LimpiaPc-MX — Panel de salud  ·  SPDX-License-Identifier: GPL-3.0-or-later
'use strict';
window.Views = window.Views || {};
(function () {
  const { ICONS, $, esc, fmtBytes, fmtDur, fmtAgo } = UI;
  const hist = { cpu: [], ram: [], rx: [], tx: [], temp: [] };
  let el;

  function spark(arr, max) {
    const n = 40, a = arr.slice(-n); const m = max || Math.max(1, ...a);
    return `<div class="chart-bars">${Array.from({ length: n }, (_, i) => { const v = a[i - (n - a.length)]; return `<i style="height:${v === undefined ? 0 : Math.max(3, v / m * 100)}%;${v === undefined ? 'opacity:.1' : ''}"></i>`; }).join('')}</div>`;
  }

  // Esfera tipo termostato (como en el video): arco de 270° con perilla luminosa.
  // o: { f: 0..1, big, unit, sub, sub2, level: ''|'warm'|'hot', size, id }
  let dialN = 0;
  function knobDial(o) {
    const size = o.size || 200, st = Math.round(size * 0.07), r = (size - st) / 2 - size * 0.03, cx = size / 2, cy = size / 2;
    const f = o.f == null ? 0 : Math.max(0, Math.min(1, o.f));
    const a0 = 135, sweep = 270, a = a0 + sweep * f;
    const pt = deg => [cx + r * Math.cos(deg * Math.PI / 180), cy + r * Math.sin(deg * Math.PI / 180)];
    const arc = (from, to) => { const [x1, y1] = pt(from), [x2, y2] = pt(to); return `M${x1.toFixed(1)} ${y1.toFixed(1)} A${r} ${r} 0 ${to - from > 180 ? 1 : 0} 1 ${x2.toFixed(1)} ${y2.toFixed(1)}`; };
    const [kx, ky] = pt(a);
    const n = 28, ticks = Array.from({ length: n }, (_, i) => { const d = a0 + sweep * i / (n - 1), r1 = r - size * 0.1, r2 = r - size * (i % 3 ? 0.125 : 0.145); const c = Math.cos(d * Math.PI / 180), s2 = Math.sin(d * Math.PI / 180); return `<line x1="${(cx + r1 * c).toFixed(1)}" y1="${(cy + r1 * s2).toFixed(1)}" x2="${(cx + r2 * c).toFixed(1)}" y2="${(cy + r2 * s2).toFixed(1)}"/>`; }).join('');
    const id = `dg${++dialN % 1000}`;
    const end = o.level === 'hot' ? '#fb7185' : o.level === 'warm' ? '#fbbf24' : (o.color || '#c4b0ff');
    return `<div class="dial ${o.level || ''} ${o.cls || ''}" style="width:${size}px;height:${size}px"><svg viewBox="0 0 ${size} ${size}">
      <defs><linearGradient id="${id}" x1="0" y1="1" x2="1" y2="0"><stop offset="0" stop-color="#6d42f0"/><stop offset=".7" stop-color="#9d7bff"/><stop offset="1" stop-color="${end}"/></linearGradient></defs>
      <circle class="dial-face" cx="${cx}" cy="${cy}" r="${r - size * 0.17}"/>
      <g class="dial-ticks">${ticks}</g>
      <path class="dial-track" d="${arc(a0, a0 + sweep)}" stroke-width="${st}" fill="none" stroke-linecap="round"/>
      ${f > 0.005 ? `<path d="${arc(a0, a)}" stroke="url(#${id})" stroke-width="${st}" fill="none" stroke-linecap="round" class="dial-arc"/>` : ''}
      ${o.f != null ? `<circle class="dial-knob" cx="${kx.toFixed(1)}" cy="${ky.toFixed(1)}" r="${(size * 0.05).toFixed(1)}" stroke-width="${(size * 0.025).toFixed(1)}"/>` : ''}
    </svg><div class="dial-val"><div class="t">${o.big}${o.unit ? `<sup>${o.unit}</sup>` : ''}</div>${o.sub ? `<small>${o.sub}</small>` : ''}${o.sub2 ? `<small class="dim">${o.sub2}</small>` : ''}</div></div>`;
  }
  function dial(temp, max) {
    const lvl = temp != null && temp >= 85 ? 'hot' : temp != null && temp >= 70 ? 'warm' : '';
    return knobDial({ f: temp == null ? null : (temp - 20) / 80, big: temp == null ? '—' : Math.round(temp), unit: '°C', sub: temp == null ? 'Sin sensor' : 'Procesador', sub2: max != null && temp != null && max > temp + 0.5 ? `Máx. ${Math.round(max)} °C` : '', level: lvl });
  }
  const splitBytes = b => { const t = fmtBytes(b); const m = t.match(/^([\d.,]+)\s*(.*)$/); return m ? [m[1], m[2]] : [t, '']; };

  function fanRow(f) {
    const dur = f.rpm > 0 ? Math.max(0.12, Math.min(3, 1500 / f.rpm)) : 0;
    const pct = f.pct != null ? f.pct : f.max ? Math.round(f.rpm / f.max * 100) : null;
    return `<div class="fan-row ${f.rpm === 0 ? 'stopped' : ''}">
      <div class="fan-ico" style="${dur ? `--spin:${dur.toFixed(2)}s` : ''}">${ICONS.fan}</div>
      <div class="fan-t"><b>${esc(f.label)}</b><span>${f.rpm === 0 ? 'Detenido' : pct != null ? `${pct}% de potencia` : esc(f.chip || '')}</span>
        ${pct != null ? `<div class="slider"><i style="width:${Math.max(2, Math.min(100, pct))}%"></i></div>` : ''}</div>
      <div class="fan-v"><b>${f.rpm.toLocaleString('es-MX')}</b><small>RPM</small></div></div>`;
  }

  function thermalCard(s) {
    const th = s.thermal || { fans: [], temps: [] };
    const lvl = th.thermal ? `<div class="pill ${th.thermal.level === 'normal' ? 'ok' : th.thermal.level === 'limitado' ? 'bad' : 'warn'}">Estado térmico: ${esc(th.thermal.level)}</div>` : '';
    const sensors = (th.temps || []).slice().sort((a, b) => b.c - a.c).slice(0, 6);
    return `<div class="thermal">
      <div class="th-dial">${dial(s.temp, th.max)}${lvl}</div>
      <div class="th-fans"><div class="muted small th-h">Ventiladores</div>
        ${th.fans && th.fans.length ? th.fans.map(fanRow).join('') : `<div class="fan-row empty-fan"><div class="fan-ico">${ICONS.fan}</div><div class="fan-t"><b>Sin lectura del ventilador</b><span>${esc(th.hint || 'Este equipo no publica la velocidad del ventilador.')}</span></div></div>`}
      </div>
      <div class="th-side"><div class="muted small th-h">Temperatura · últimos 3 min</div>${spark(hist.temp, 100)}
        <div class="th-sensors">${sensors.map(t => `<div class="row small"><span class="ellip">${esc(t.label)}</span><span class="spacer"></span><b class="${t.c >= 85 ? 'bad' : t.c >= 70 ? 'warn' : ''}">${Math.round(t.c)} °C</b></div>`).join('') || '<div class="muted small">No hay sensores de temperatura disponibles.</div>'}</div>
      </div></div>`;
  }

  Views.home = {
    async render(view) {
      el = view;
      const [info, s, hstr] = await Promise.all([lpc.call('health.info'), App.lastHealth || lpc.call('health.snapshot'), lpc.call('history.list')]);
      el.innerHTML = `
        <h1>Panel de salud</h1><p class="lead">Un vistazo en tiempo real al estado de tu ${esc(info.model || 'computadora')}.</p>
        <div class="card health-hero" id="hh"></div>
        <div class="grid g4" style="margin-top:16px" id="tiles"></div>
        <div class="card" style="margin-top:16px"><div class="row"><h2 style="margin:0">Ventilador y temperatura</h2><span class="spacer"></span><span class="muted small" id="th-src"></span></div><div id="thermal"></div></div>
        <div class="grid g2" style="margin-top:16px">
          <div class="card"><h2>Tu equipo</h2><div class="kv sel-text">
            <span>Sistema</span><span>${esc(info.os)} (${esc(info.arch)})</span>
            <span>Equipo</span><span>${esc(info.model || info.hostname)}</span>
            <span>Procesador</span><span>${esc(info.cpu)} · ${info.physicalCores} núcleos / ${info.cores} hilos</span>
            <span>Gráficos</span><span>${esc(info.gpu || '—')}</span>
            <span>Núcleo</span><span>${esc(info.kernel)}</span>
          </div><div id="disks" style="margin-top:14px"></div></div>
          <div class="card"><h2>Actividad reciente</h2>
            <div class="row" style="margin-bottom:10px"><div><div class="stat-big">${fmtBytes(hstr.totalFreed)}</div><div class="muted small">liberados en total con LimpiaPc-MX</div></div></div>
            <div class="list">${(hstr.history || []).slice(0, 6).map(x => `<div class="item"><div class="thumb">${ICONS.history}</div><div class="t"><b>${esc(x.type[0].toUpperCase() + x.type.slice(1))}</b><span>${esc(x.detail || '')}</span></div><div class="v small">${fmtAgo(x.at)}</div></div>`).join('') || '<div class="muted small">Aún no hay actividad. ¡Comienza con un Cuidado inteligente!</div>'}</div>
          </div>
        </div>`;
      this.tick(s);
    },
    tick(s) {
      if (!el || App.current !== 'home' || !$('#hh', el)) return;
      hist.cpu.push(s.cpu.load); hist.ram.push(s.mem.pct); hist.rx.push(s.net.rx); hist.tx.push(s.net.tx); hist.temp.push(s.temp || 0);
      for (const k in hist) if (hist[k].length > 60) hist[k].shift();
      const sc = s.score;
      const col = sc.value >= 85 ? '#34d399' : sc.value >= 70 ? '#22d3ee' : sc.value >= 50 ? '#fbbf24' : '#fb7185';
      $('#hh', el).innerHTML = `${knobDial({ size: 156, f: sc.value / 100, big: sc.value, sub: 'de 100', color: col, cls: 'score' })}
        <div><div class="muted small">Estado general</div><h1 style="color:${col}">${esc(sc.label)}</h1>
        <div class="muted">${sc.reasons.length ? sc.reasons.map(esc).join(' · ') : 'Todo marcha bien. Tu equipo está en excelente forma.'}</div></div>
        <button class="btn primary big" data-go="smartcare">${ICONS.smartcare} Cuidado inteligente</button>`;
      const b = s.battery;
      const lv = p => p >= 90 ? 'hot' : p >= 80 ? 'warm' : '';
      const [mv, mu] = splitBytes(s.mem.used), [dv, du] = splitBytes(s.disk.free);
      const tile = (c, title, icon, d, foot) => `<div class="card dial-tile" style="--c:${c}"><div class="dt-head"><div class="ico">${ICONS[icon]}</div><span>${title}</span></div>${d}<div class="dt-foot">${foot}</div></div>`;
      $('#tiles', el).innerHTML =
        tile('#a78bfa', 'Procesador', 'cpu', knobDial({ size: 168, f: s.cpu.load / 100, big: Math.round(s.cpu.load), unit: '%', sub: 'en uso', level: lv(s.cpu.load) }), `<div style="width:100%">${spark(hist.cpu, 100)}</div>`) +
        tile('#22d3ee', 'Memoria', 'ram', knobDial({ size: 168, f: s.mem.pct / 100, big: mv, unit: mu, sub: `de ${fmtBytes(s.mem.total)}`, sub2: `${Math.round(s.mem.pct)}%`, level: lv(s.mem.pct) }), `<button class="btn sm ghost" id="free-ram">Liberar RAM</button>`) +
        tile('#34d399', `Disco ${esc(s.disk.mount)}`, 'disk', knobDial({ size: 168, f: s.disk.pct / 100, big: dv, unit: du, sub: 'libres', sub2: `${Math.round(s.disk.pct)}% usado`, level: lv(s.disk.pct) }), `<button class="btn sm ghost" data-go="spacelens">Ver espacio</button>`) +
        (b ? tile('#fbbf24', `Batería${b.charging ? ' · cargando' : ''}`, 'battery', knobDial({ size: 168, f: b.percent / 100, big: Math.round(b.percent), unit: '%', sub: b.health ? `Salud ${b.health}%` : 'carga', sub2: b.cycles ? `${b.cycles} ciclos` : '', level: b.percent < 15 ? 'hot' : b.percent < 30 ? 'warm' : '' }), `<span class="muted small">Encendido: ${fmtDur(s.uptime)}</span>`)
           : tile('#7dd3fc', 'Red', 'net', knobDial({ size: 168, f: Math.min(1, Math.log10(s.net.rx + 1) / 7.5), big: fmtBytes(s.net.rx).replace(/\s.*/, ''), unit: fmtBytes(s.net.rx).replace(/^\S+\s*/, '') + '/s', sub: '↓ descarga', sub2: `↑ ${fmtBytes(s.net.tx)}/s` }), `<span class="muted small">Encendido: ${fmtDur(s.uptime)}</span>`));
      $('#free-ram', el).onclick = async e => { e.target.disabled = true; e.target.textContent = 'Liberando…'; const r = await lpc.call('quick.run', 'free-ram'); UI.toast('Memoria', r && r.ok ? 'Memoria liberada correctamente.' : 'No se pudo liberar la memoria.', r && r.ok ? 'success' : 'warning'); };
      $('#thermal', el).innerHTML = thermalCard(s);
      $('#th-src', el).textContent = s.thermal && s.thermal.source ? `Sensores: ${s.thermal.source}` : '';
      $('#disks', el).innerHTML = s.disks.map(d => `<div style="margin-top:8px"><div class="row small"><span>${esc(d.mount)}</span><span class="spacer"></span><span class="muted">${fmtBytes(d.used)} de ${fmtBytes(d.total)}</span></div><div class="progress" style="margin-top:4px"><i style="width:${d.pct}%"></i></div></div>`).join('');
    },
  };
})();

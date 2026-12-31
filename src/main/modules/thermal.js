// LimpiaPc-MX — Ventiladores y temperaturas (monitor térmico del Panel de salud)
// SPDX-License-Identifier: GPL-3.0-or-later
//
// Cada sistema expone los sensores de forma distinta y sin permisos especiales:
//  · Linux:   /sys/class/hwmon (ventiladores en RPM, PWM y temperaturas con etiqueta).
//  · Windows: LibreHardwareMonitor / OpenHardwareMonitor por WMI si están abiertos;
//             si no, Win32_Fan y la zona térmica ACPI (algunas requieren administrador).
//  · macOS:   temperatura con systeminformation (si el sensor está disponible) y el
//             estado térmico de `pmset -g therm` / `sysctl machdep.xcpm.cpu_thermal_level`.
//             macOS no permite leer la velocidad del ventilador sin un ayudante con permisos.
'use strict';

const fs = require('fs');
const path = require('path');
const { execFile } = require('child_process');
const si = require('systeminformation');

const run = (cmd, args, timeout = 6000) => new Promise(res => {
  execFile(cmd, args, { timeout, windowsHide: true, maxBuffer: 4 << 20 }, (err, out) => res(err ? '' : String(out)));
});
const readTxt = p => { try { return fs.readFileSync(p, 'utf8').trim(); } catch { return null; } };
const num = v => { if (v == null || v === '') return null; const n = Number(v); return Number.isFinite(n) ? n : null; };

// ---------------------------------------------------------------- Linux
/** Lee ventiladores y temperaturas de /sys/class/hwmon. root permite probar con un árbol falso. */
function readLinuxHwmon(root = process.env.LPC_HWMON_ROOT || '/sys/class/hwmon') {
  const fans = []; const temps = [];
  let dirs = [];
  try { dirs = fs.readdirSync(root).filter(d => /^hwmon\d+$/.test(d)).sort((a, b) => a.localeCompare(b, 'en', { numeric: true })); } catch { return { fans, temps }; }
  for (const d of dirs) {
    const base = path.join(root, d);
    const chip = readTxt(path.join(base, 'name')) || d;
    let files = [];
    try { files = fs.readdirSync(base); } catch { continue; }
    for (const f of files) {
      let m = f.match(/^fan(\d+)_input$/);
      if (m) {
        const rpm = num(readTxt(path.join(base, f)));
        if (rpm == null) continue;
        const i = m[1];
        const label = readTxt(path.join(base, `fan${i}_label`)) || `Ventilador ${fans.length + 1}`;
        const max = num(readTxt(path.join(base, `fan${i}_max`)));
        const pwm = num(readTxt(path.join(base, `pwm${i}`)));
        const pct = pwm != null ? Math.round(pwm / 255 * 100) : max ? Math.round(rpm / max * 100) : null;
        fans.push({ label, rpm: Math.round(rpm), max: max || null, pct, chip });
        continue;
      }
      m = f.match(/^temp(\d+)_input$/);
      if (m) {
        const v = num(readTxt(path.join(base, f)));
        if (v == null) continue;
        const c = v / 1000;
        if (c <= -40 || c >= 150) continue; // sensores desconectados
        const i = m[1];
        const label = readTxt(path.join(base, `temp${i}_label`)) || `${chip} ${i}`;
        const crit = num(readTxt(path.join(base, `temp${i}_crit`)));
        temps.push({ label, c: Math.round(c * 10) / 10, crit: crit ? crit / 1000 : null, chip });
      }
    }
  }
  return { fans, temps };
}

/** Respaldo: zonas térmicas del núcleo cuando no hay hwmon. */
function readLinuxThermalZones(root = '/sys/class/thermal') {
  const temps = [];
  let dirs = [];
  try { dirs = fs.readdirSync(root).filter(d => d.startsWith('thermal_zone')); } catch { return temps; }
  for (const d of dirs) {
    const v = num(readTxt(path.join(root, d, 'temp')));
    if (v == null) continue;
    const c = v / 1000;
    if (c <= -40 || c >= 150) continue;
    temps.push({ label: readTxt(path.join(root, d, 'type')) || d, c: Math.round(c * 10) / 10, chip: 'thermal' });
  }
  return temps;
}

// ---------------------------------------------------------------- Windows
async function readWindows() {
  const fans = []; const temps = [];
  let source = null;
  for (const ns of ['root/LibreHardwareMonitor', 'root/OpenHardwareMonitor']) {
    const ps = `Get-CimInstance -Namespace ${ns} -ClassName Sensor -ErrorAction Stop | Where-Object { $_.SensorType -eq 'Fan' -or $_.SensorType -eq 'Temperature' -or $_.SensorType -eq 'Control' } | Select-Object Name,SensorType,Value,Parent | ConvertTo-Json -Compress`;
    const out = await run('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', ps]);
    if (!out.trim()) continue;
    let arr; try { arr = JSON.parse(out); } catch { continue; }
    if (!Array.isArray(arr)) arr = [arr];
    const controls = arr.filter(s => s.SensorType === 'Control');
    for (const s of arr) {
      if (s.SensorType === 'Fan') {
        const ctl = controls.find(c => c.Parent === s.Parent && c.Name.replace(/\D/g, '') === s.Name.replace(/\D/g, ''));
        fans.push({ label: s.Name, rpm: Math.round(s.Value || 0), max: null, pct: ctl ? Math.round(ctl.Value) : null, chip: s.Parent });
      } else if (s.SensorType === 'Temperature' && s.Value > -40 && s.Value < 150) {
        temps.push({ label: s.Name, c: Math.round(s.Value * 10) / 10, chip: s.Parent });
      }
    }
    source = ns.split('/')[1];
    break;
  }
  if (!fans.length) {
    const out = await run('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', 'Get-CimInstance Win32_Fan -ErrorAction SilentlyContinue | Select-Object Name,DesiredSpeed,ActiveCooling,Status | ConvertTo-Json -Compress']);
    try {
      let arr = JSON.parse(out); if (!Array.isArray(arr)) arr = [arr];
      for (const f of arr) if (f && f.DesiredSpeed) fans.push({ label: f.Name || 'Ventilador', rpm: Math.round(f.DesiredSpeed), max: null, pct: null, chip: 'WMI' });
    } catch { /* sin datos */ }
  }
  return { fans, temps, source };
}

// ---------------------------------------------------------------- macOS
async function readMacThermalState() {
  const out = await run('pmset', ['-g', 'therm']);
  const speed = num((out.match(/CPU_Speed_Limit\s*=\s*(\d+)/) || [])[1]);
  const warn = /thermal warning level set to (\d+)/i.exec(out);
  let level = null;
  const x = await run('sysctl', ['-n', 'machdep.xcpm.cpu_thermal_level']);
  if (x.trim() !== '') level = num(x.trim());
  if (speed != null && speed < 100) return { level: 'limitado', note: `El sistema limita el procesador al ${speed}% por temperatura.` };
  if (warn && warn[1] !== '0') return { level: 'alto', note: 'macOS reporta un aviso térmico.' };
  if (level != null && level > 0) return { level: 'elevado', note: `Nivel térmico ${level}.` };
  return { level: 'normal', note: 'Sin limitación térmica.' };
}

// ---------------------------------------------------------------- lectura combinada
function summarize(r) {
  const cpuTemps = r.temps.filter(t => /cpu|core|package|tdie|tctl|k10temp|coretemp|soc|die/i.test(`${t.label} ${t.chip}`));
  const pool = cpuTemps.length ? cpuTemps : r.temps;
  const pkg = r.temps.find(t => /package|tctl|tdie|cpu die/i.test(t.label));
  const cpu = r.cpu != null ? r.cpu : pkg ? pkg.c : pool.length ? Math.max(...pool.map(t => t.c)) : null;
  const max = r.temps.length ? Math.max(...r.temps.map(t => t.c), cpu ?? -99) : cpu;
  return { ...r, cpu, max: max === -99 ? null : max };
}

let cache = null; let cacheAt = 0; let inflight = null;

async function readNow() {
  const plat = process.platform;
  const t = await si.cpuTemperature().catch(() => ({}));
  const base = { platform: plat, fans: [], temps: [], cpu: t && t.main ? Math.round(t.main * 10) / 10 : null, thermal: null, source: null, hint: null };
  if (t && t.cores && t.cores.length) t.cores.forEach((c, i) => c && base.temps.push({ label: `Núcleo ${i + 1}`, c: Math.round(c * 10) / 10, chip: 'cpu' }));
  if (t && t.chipset) base.temps.push({ label: 'Chipset', c: Math.round(t.chipset * 10) / 10, chip: 'chipset' });

  if (plat === 'linux') {
    const h = readLinuxHwmon();
    base.fans = h.fans;
    if (h.temps.length) base.temps = h.temps;
    else if (!base.temps.length) base.temps = readLinuxThermalZones();
    base.source = 'hwmon';
    if (!base.fans.length) base.hint = 'Este equipo no publica la velocidad del ventilador (es común en máquinas virtuales y algunas laptops). Instala lm-sensors y ejecuta «sudo sensors-detect» para habilitar más sensores.';
  } else if (plat === 'win32') {
    const w = await readWindows();
    base.fans = w.fans;
    if (w.temps.length) base.temps = w.temps;
    base.source = w.source || 'WMI';
    if (!w.source) base.hint = 'Windows no ofrece la velocidad del ventilador por sí solo. Abre LibreHardwareMonitor (gratuito) y LimpiaPc-MX leerá sus ventiladores y temperaturas automáticamente.';
  } else if (plat === 'darwin') {
    base.thermal = await readMacThermalState();
    base.source = 'macOS';
    base.hint = 'macOS no permite leer la velocidad del ventilador sin un ayudante con permisos. Se muestra el estado térmico del sistema.';
  }
  return summarize(base);
}

/** Devuelve la última lectura y la renueva en segundo plano cada ~5 s (PowerShell es lento). */
async function read({ maxAgeMs = 5000 } = {}) {
  if (cache && Date.now() - cacheAt < maxAgeMs) return cache;
  if (!inflight) inflight = readNow().then(r => { cache = r; cacheAt = Date.now(); return r; }).catch(() => cache).finally(() => { inflight = null; });
  if (cache) return cache; // no se bloquea el tick: se usa la anterior mientras llega la nueva
  return inflight;
}

module.exports = { read, readNow, readLinuxHwmon, readLinuxThermalZones, summarize };

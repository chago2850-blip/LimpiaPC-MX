// LimpiaPc-MX — pruebas del monitor de ventilador y temperatura  ·  SPDX-License-Identifier: GPL-3.0-or-later
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs'); const os = require('os'); const path = require('path');
const { readLinuxHwmon, readLinuxThermalZones, summarize } = require('../src/main/modules/thermal');

function tree(files) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'lpc-hw-'));
  for (const [rel, val] of Object.entries(files)) { const p = path.join(root, rel); fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, String(val)); }
  return root;
}

test('lee ventiladores con RPM, PWM y máximo', () => {
  const root = tree({ 'hwmon1/name': 'nct6775', 'hwmon1/fan1_input': 1240, 'hwmon1/fan1_label': 'CPU', 'hwmon1/pwm1': 128, 'hwmon1/fan2_input': 880, 'hwmon1/fan2_max': 2200, 'hwmon1/fan3_input': 0 });
  const { fans } = readLinuxHwmon(root);
  assert.strictEqual(fans.length, 3);
  const cpu = fans.find(f => f.label === 'CPU');
  assert.deepStrictEqual([cpu.rpm, cpu.pct], [1240, 50]);
  assert.strictEqual(fans.find(f => f.rpm === 880).pct, 40);
  assert.strictEqual(fans.find(f => f.rpm === 0).pct, null, 'sin PWM ni máximo no inventa porcentaje');
});

test('lee temperaturas, descarta sensores desconectados y elige el paquete de la CPU', () => {
  const root = tree({ 'hwmon0/name': 'coretemp', 'hwmon0/temp1_input': 58000, 'hwmon0/temp1_label': 'Package id 0', 'hwmon0/temp2_input': 63000, 'hwmon0/temp2_label': 'Core 1',
    'hwmon2/name': 'acpitz', 'hwmon2/temp1_input': -273000, 'hwmon3/name': 'nvme', 'hwmon3/temp1_input': 40000 });
  const r = readLinuxHwmon(root);
  assert.strictEqual(r.temps.length, 3);
  const s = summarize({ fans: [], temps: r.temps, cpu: null });
  assert.strictEqual(s.cpu, 58);
  assert.strictEqual(s.max, 63);
});

test('sin hwmon usa las zonas térmicas y no falla si no hay nada', () => {
  assert.deepStrictEqual(readLinuxHwmon('/no/existe'), { fans: [], temps: [] });
  const root = tree({ 'thermal_zone0/temp': 47000, 'thermal_zone0/type': 'x86_pkg_temp' });
  assert.deepStrictEqual(readLinuxThermalZones(root).map(t => [t.label, t.c]), [['x86_pkg_temp', 47]]);
});

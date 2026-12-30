import { describe, expect, it } from 'vitest';
import { calcularIndice, type EntradaIndice } from '../src/nucleo/indice';
import referencia from './datos/tropopausa-gfs.json';
import { baseEstimada, isotermaCero, ordenarPerfil, topeNube, tropopausa } from '../src/nucleo/perfil';
import { medirTrueno, relojito, restanteEspera, velocidadSonido } from '../src/nucleo/trueno';
import { alturaSol, luna } from '../src/nucleo/astro';
import { traducirFenomeno, traducirMetar } from '../src/nucleo/metar';
import { BELL_VILLE } from '../src/nucleo/geo';
import gfs from './datos/gfs_tormenta.json';

const HORA = 3_600_000;

describe('índice de tormenta', () => {
  const max: EntradaIndice = { cape: 4000, indiceLevantamiento: -10, inhibicion: 0, rafaga: 120, probLluvia: 100, rayoKm: 2 };
  const calma: EntradaIndice = { cape: 0, indiceLevantamiento: 5, inhibicion: 0, rafaga: 20, probLluvia: 0, rayoKm: Infinity };
  it('va de 0 a 100 y los máximos suman 100', () => {
    expect(calcularIndice(max).total).toBe(100);
    expect(calcularIndice(max).factores.reduce((s, f) => s + f.maximo, 0)).toBe(100);
    expect(calcularIndice(calma).total).toBe(0);
  });
  it('un día estable no suma puntos por no tener tapa', () => {
    expect(calcularIndice(calma).factores.find((f) => f.id === 'inhibicion')!.aporte).toBe(0);
  });
  it('si falta el dato de rayos lo dice: no lo cuenta como cero', () => {
    const r = calcularIndice({ ...max, rayoKm: null });
    expect(r.completo).toBe(false);
    expect(r.sobre).toBe(75);
    expect(r.total).toBe(75);
    expect(r.factores.find((f) => f.id === 'rayoKm')!.aporte).toBeNull();
  });
  it('sin ningún dato no hay índice', () => {
    const r = calcularIndice({ cape: null, indiceLevantamiento: null, inhibicion: null, rafaga: null, probLluvia: null, rayoKm: null });
    expect(r.total).toBeNull();
    expect(r.nivel).toBeNull();
  });
  it('más CAPE nunca baja el índice', () => {
    let a = -1;
    for (let c = 0; c <= 3000; c += 100) {
      const v = calcularIndice({ ...calma, cape: c, inhibicion: 80 }).factores.slice(0, 3).reduce((s, f) => s + f.aporte!, 0);
      expect(v).toBeGreaterThanOrEqual(a);
      a = v;
    }
  });
});

describe('perfil vertical con el GFS real de la tormenta (30/12/2026 05 UTC)', () => {
  const p = ordenarPerfil(gfs['5'].niveles, 130);
  it('0 °C cerca del valor que da el propio GFS (4085 m)', () => {
    expect(Math.abs(isotermaCero(p)! - gfs['5'].sup['HGT 0C isotherm'])).toBeLessThan(150);
  });
  it('tropopausa a menos de 1,2 km de la del GFS (13210 m)', () => {
    expect(Math.abs(tropopausa(p)!.z - gfs['5'].sup['HGT tropopause'])).toBeLessThan(1200);
  });
  it('un tope a −35 °C queda en 9,5 km', () => {
    const r = topeNube(p, -34.8, 25);
    expect(r.tipo).toBe('nube');
    if (r.tipo === 'nube') {
      expect(r.z).toBeCloseTo(9521, -2);
      expect(r.zMin).toBeLessThan(r.z);
      expect(r.zMax).toBeGreaterThan(r.z);
      expect(r.perfora).toBe(false);
    }
  });
  it('un tope muy frío no se va a la estratósfera', () => {
    // La tropopausa del GFS está a −63,7 °C y 13,2 km
    const r = topeNube(p, -64, 25);
    if (r.tipo !== 'nube') throw new Error('tenía que haber nube');
    expect(Math.abs(r.z - gfs['5'].sup['HGT tropopause'])).toBeLessThan(1200);
    expect(r.zMin).toBeLessThan(gfs['5'].sup['HGT tropopause']);
    expect(r.zMax).toBeGreaterThan(gfs['5'].sup['HGT tropopause']);
  });
  it('si el satélite ve el suelo, no inventa una nube', () => {
    expect(topeNube(p, 21, 25).tipo).toBe('sin-nube');
  });
  it('base por la regla de Espy', () => {
    expect(baseEstimada(25, 20, 130)).toBe(755);
    expect(baseEstimada(20, 21, 130)).toBe(130);
  });
});

describe('tope y tropopausa contra 88 perfiles del GFS con su propia tropopausa', () => {
  // GFS 1° sobre Bell Ville, cada 17 días durante dos años, 06 y 18 UTC
  type Fila = { fecha: string; niveles: { p: number; z: number; t: number }[]; tropo: { z: number; t: number } };
  const filas = referencia as Fila[];

  it('ubica la tropopausa o da un rango que la contiene', () => {
    let claras = 0, bien = 0, enRango = 0, altas = 0;
    for (const f of filas) {
      const r = tropopausa(f.niveles);
      // Sin quiebre hasta 100 hPa: solo está bien si la tropopausa es la alta, tropical
      if (!r) { altas += +(f.tropo.z > 15000); continue; }
      if (r.hasta === null) { claras++; bien += +(Math.abs(r.z - f.tropo.z) <= 1000); } else enRango += +(f.tropo.z >= r.z - 1000 && f.tropo.z <= r.hasta + 1000);
    }
    expect(bien / claras).toBeGreaterThan(0.9);
    expect((bien + enRango + altas) / filas.length).toBeGreaterThan(0.85);
  });

  it('el tope no queda sistemáticamente alto ni bajo, ni siquiera con nubes muy frías', () => {
    for (const T of [-45, -55, -60, -65, -70]) {
      const e: number[] = [];
      for (const f of filas.filter((q) => [10, 11, 12, 1, 2, 3].includes(+q.fecha.slice(4, 6)))) {
        // Verdad: el perfil con el punto de la tropopausa agregado, y por encima el enfriamiento de un tope que perfora
        const k = [...f.niveles.filter((n) => n.z < f.tropo.z - 100), f.tropo];
        let v: number | null = null;
        for (let i = 0; i + 1 < k.length && v === null; i++) if (k[i]!.t >= T && T >= k[i + 1]!.t) v = k[i]!.z + ((k[i]!.t - T) / (k[i]!.t - k[i + 1]!.t || 1)) * (k[i + 1]!.z - k[i]!.z);
        if (v === null && T < f.tropo.t) v = f.tropo.z + ((f.tropo.t - T) / 7.34) * 1000;
        const r = topeNube(f.niveles, T, 25);
        if (v !== null && r.tipo === 'nube') e.push(r.z - v);
      }
      e.sort((a, b) => a - b);
      expect(e.length).toBeGreaterThan(40);
      expect(Math.abs(e.reduce((a, b) => a + b, 0) / e.length)).toBeLessThan(250);
      expect(e.map(Math.abs).sort((a, b) => a - b)[Math.floor(e.length * 0.8)]!).toBeLessThan(1500);
    }
  });
});

describe('trueno', () => {
  it('3 segundos es cerca de 1 km', () => {
    expect(velocidadSonido(20)).toBeCloseTo(343.2, 1);
    const m = medirTrueno(0, 3000)!;
    expect(m.km).toBeCloseTo(1.03, 2);
    expect(m.peligro).toBe('inmediato');
  });
  it('rechaza el trueno antes del relámpago y duda de los muy largos', () => {
    expect(medirTrueno(1000, 0)).toBeNull();
    expect(medirTrueno(0, 90_000)!.creible).toBe(false);
  });
  it('cuenta regresiva', () => {
    expect(restanteEspera(0, 0)).toBe(1_800_000);
    expect(restanteEspera(0, 1_800_001)).toBe(0);
    // Reloj corrido hacia atrás: nunca más de 30 min
    expect(restanteEspera(10_000, 0)).toBe(1_800_000);
    expect(relojito(1_800_000)).toBe('30:00');
    expect(relojito(61_000)).toBe('1:01');
  });
});

describe('sol y luna', () => {
  it('mediodía solar de verano alto, medianoche negativa', () => {
    expect(alturaSol(Date.UTC(2026, 11, 30, 16, 13), BELL_VILLE)).toBeCloseTo(80.5, 0);
    expect(alturaSol(Date.UTC(2026, 11, 30, 4, 13), BELL_VILLE)).toBeLessThan(-30);
  });
  it('fases conocidas: nueva 6/1/2000 18:14 UTC, llena 21/1/2000 04:41 UTC', () => {
    expect(luna(Date.UTC(2000, 0, 6, 18, 14)).nombre).toBe('Luna nueva');
    expect(luna(Date.UTC(2000, 0, 21, 4, 41)).iluminada).toBeGreaterThan(0.995);
    expect(Math.abs(luna(Date.UTC(2000, 0, 7)).proximaLlena - Date.UTC(2000, 0, 21, 4, 41))).toBeLessThan(3 * HORA);
  });
});

describe('METAR', () => {
  const ref = Date.UTC(2026, 11, 30, 5, 20);
  it('traduce una tormenta', () => {
    const m = traducirMetar('METAR SACO 300500Z 17015G28KT 130V200 3000 1500SW TSRA BKN020 FEW040CB OVC080 19/17 Q1012 RESHRA NOSIG=', ref)!;
    expect(m.hora).toBe(Date.UTC(2026, 11, 30, 5));
    expect(m.viento).toBe('del sur a 28 km/h, con ráfagas de 52 km/h, con dirección cambiante');
    expect(m.visibilidad).toBe('3 km (1,5 km en un sector)');
    expect(m.fenomenos).toEqual(['tormenta con lluvia', 'hubo chaparrones de lluvia hace menos de una hora']);
    expect(m.nubes[1]).toBe('pocas nubes de tormenta (cumulonimbus) a 1.220 m');
    expect([m.temperatura, m.rocio, m.presion]).toEqual([19, 17, 1012]);
    expect(m.tormenta).toBe(true);
    expect(m.sinTraducir).toEqual([]);
  });
  it('CAVOK, calma y bajo cero', () => {
    const m = traducirMetar('SAOC 010300Z 00000KT CAVOK M02/M05 Q1023', Date.UTC(2027, 0, 1, 3, 10))!;
    expect(m.viento).toBe('calma');
    expect(m.temperatura).toBe(-2);
    expect(m.tormenta).toBe(false);
    expect(m.hora).toBe(Date.UTC(2027, 0, 1, 3));
  });
  it('el día 31 leído el 1 es del mes anterior', () => {
    expect(traducirMetar('SAAR 312300Z 36005KT 9999 NSC 25/18 Q1010', Date.UTC(2027, 0, 1, 0, 30))!.hora).toBe(Date.UTC(2026, 11, 31, 23));
  });
  it('fenómenos', () => {
    expect(traducirFenomeno('+TSRAGR')).toBe('tormenta con lluvia fuerte y granizo');
    expect(traducirFenomeno('VCTS')).toBe('tormenta en los alrededores');
    expect(traducirFenomeno('-DZ')).toBe('llovizna débil');
    expect(traducirFenomeno('BCFG')).toBe('niebla en bancos');
    expect(traducirFenomeno('HOLA')).toBeNull();
  });
  it('no toma la tendencia como observación, y muestra lo que no entiende', () => {
    const m = traducirMetar('SAAR 300500Z 36005KT 9999 NSC 25/18 Q1010 XYZ TEMPO TSRA', ref)!;
    expect(m.tormenta).toBe(false);
    expect(m.sinTraducir).toEqual(['XYZ']);
  });
  it('informes reales mal escritos no pierden la nube de tormenta', () => {
    for (const nube of ['FE050CB', 'FEW45CB', '//////CB']) expect(traducirMetar(`SANT 300500Z 18010KT 9999 ${nube} 25/18 Q1010`, ref)!.tormenta).toBe(true);
    expect(traducirMetar('SAOU 300500Z 18010KT 9999 FEW45CB 25/18 Q1010', ref)!.nubes[0]).toMatch(/1\.370 m/);
  });
  it('tormenta reciente, género, nubes en torre, cielo tapado y rocío de un dígito', () => {
    expect(traducirFenomeno('RETS')).toBe('hubo tormenta hace menos de una hora');
    expect(traducirFenomeno('BLDU')).toBe('polvo levantado por el viento');
    const m = traducirMetar('SAWG 300500Z 18010KT 0300 FG VV/// BKN054TCU 24/1 Q1010', ref)!;
    expect(m.nubes[0]).toBe('cielo tapado, no se ven las nubes');
    expect(m.nubes[1]).toMatch(/^cielo casi cubierto por nubes en forma de torre/);
    expect([m.temperatura, m.rocio]).toEqual([24, 1]);
  });
  it('basura devuelve null', () => expect(traducirMetar('nada', ref)).toBeNull());
});

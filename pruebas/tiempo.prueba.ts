import { describe, expect, it } from 'vitest';
import * as t from '../src/nucleo/tiempo';

describe('sellos de NOAA', () => {
  const T = Date.UTC(2026, 11, 30, 5, 16);
  it('30/12/2026 05:16 UTC es 20263640516 y son las 02:16 en Córdoba', () => {
    expect(t.aSello(T)).toBe('20263640516');
    expect(t.deSello('20263640516')).toBe(T);
    expect(t.horaLocal(T)).toBe('02:16');
  });
  it('cambio de año y año bisiesto', () => {
    expect(t.aSello(Date.UTC(2027, 0, 1, 0, 1))).toBe('20270010001');
    expect(t.aSello(Date.UTC(2028, 11, 31, 23, 56))).toBe('20283662356');
    expect(t.deSello('20283662356')).toBe(Date.UTC(2028, 11, 31, 23, 56));
  });
  it('los sellos de rayos terminan en 1 o 6 y los infrarrojos en 0', () => {
    expect(t.sellosHaciaAtras(T + 3 * t.MIN, 5, 1, 3)).toEqual(['20263640516', '20263640511', '20263640506']);
    expect(t.sellosHaciaAtras(T, 10, 0, 2)).toEqual(['20263640510', '20263640500']);
    for (const s of t.sellosHaciaAtras(Date.UTC(2027, 0, 1, 0, 2), 5, 1, 30)) expect(s).toMatch(/[16]$/);
  });
  it('rechaza sellos rotos', () => expect(() => t.deSello('2026364051')).toThrow());
});

describe('textos de hora', () => {
  const ahora = Date.UTC(2026, 11, 30, 5, 30);
  it('aclara el día cuando no es hoy', () => {
    expect(t.horaConDia(ahora - 14 * t.MIN, ahora)).toBe('02:16');
    expect(t.horaConDia(ahora - 3 * t.HORA, ahora)).toBe('ayer 23:30');
    expect(t.horaConDia(ahora + t.DIA, ahora)).toBe('mañana 02:30');
  });
  it('edad', () => {
    expect(t.edadTexto(ahora - 20_000, ahora)).toBe('recién');
    expect(t.edadTexto(ahora - 14 * t.MIN, ahora)).toBe('hace 14 min');
    expect(t.edadTexto(ahora - 125 * t.MIN, ahora)).toBe('hace 2 h 5 min');
    expect(t.edadTexto(ahora - 26 * t.HORA, ahora)).toBe('hace 1 día');
  });
  it('30 minutos justos no es viejo; 31 sí', () => {
    expect(t.esViejo(ahora - 30 * t.MIN, ahora)).toBe(false);
    expect(t.esViejo(ahora - 31 * t.MIN, ahora)).toBe(true);
  });
});

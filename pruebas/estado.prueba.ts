import { describe, expect, it } from 'vitest';
import { distanciaTexto, evaluar } from '../src/nucleo/estado';
import { aCeldas, selloEnJPG, type DatosRayos, type Ventana } from '../src/fuentes/rayos';
import { BELL_VILLE, destino } from '../src/nucleo/geo';

const MIN = 60_000;
const AHORA = Date.UTC(2026, 11, 30, 5, 22);
const FIN = AHORA - MIN;
/** kms: de la ventana más nueva a la más vieja; null = sin rayos; undefined = falta el dato */
const datos = (kms: (number | null | undefined)[], rumbo = 180, fin = FIN): DatosRayos => ({
  origen: 'crudo', fin, radioKm: 300,
  ventanas: kms.map((km, i): Ventana => ({
    inicio: fin - (i + 1) * 5 * MIN, fin: fin - i * 5 * MIN, celdas: [],
    cercano: km == null ? null : { km, rumbo, punto: destino(BELL_VILLE, rumbo, km) },
    cobertura: km === undefined ? 0 : 1,
  })),
});

describe('frase de estado', () => {
  it('el ejemplo del pedido', () => {
    const e = evaluar(datos([34, 31, 26, 21, 17, 15]), AHORA);
    expect(e.titulo).toBe('Rayos a unos 30 km al sur, alejándose');
    expect(e.hora).toBe(FIN);
    // Hubo rayos a 15 km hace menos de 30 min: el riesgo no puede bajar
    expect(e.nivel).toBe('alto');
    expect(e.detalle.join(' ')).toMatch(/no quiere decir que ya puedas salir/);
  });
  it('se acerca', () => {
    expect(evaluar(datos([42, 50, 57, 66, 74, 80]), AHORA).titulo).toBe('Rayos a unos 40 km al sur, acercándose');
  });
  it('encima', () => {
    const e = evaluar(datos([3, 8, 20]), AHORA);
    expect(e.titulo).toBe('Rayos sobre Bell Ville');
    expect(e.nivel).toBe('peligro');
  });
  it('sin rayos con dato completo: lo dice y aclara que no es garantía', () => {
    const e = evaluar(datos([null, null, null, null, null, null]), AHORA);
    expect(e.titulo).toMatch(/Sin rayos detectados a menos de 300 km/);
    expect(e.consejo).toMatch(/no significa que sea seguro/);
    expect(e.km).toBe(Infinity);
  });
  it('sin rayos ahora pero con rayos cerca hace 15 min: riesgo alto', () => {
    const e = evaluar(datos([null, null, null, 12, 9, 14]), AHORA);
    expect(e.nivel).toBe('alto');
    expect(e.titulo).not.toMatch(/300 km/);
  });
});

describe('el título mira 10 minutos y no esconde lo reciente', () => {
  it('un rayo de hace 7 min bastante más cerca manda sobre el último', () => {
    const e = evaluar(datos([120, 70, 75, 72, 78, 80], 90), AHORA);
    expect(e.titulo).toMatch(/^Rayos a unos 70 km al este/);
    expect(e.km).toBe(70);
    expect(e.desde).toBe(FIN - 10 * MIN);
  });
  it('no dice "alejándose" si acaba de aparecer uno mucho más cerca', () => {
    for (const d of [[32, 100, 85, 70, 55, 40], [100, 32, 85, 70, 55, 40]]) expect(evaluar(datos(d), AHORA).titulo).toBe('Rayos a unos 30 km al sur');
  });
  it('si el riesgo sale de un rayo anterior, lo explica en vez de hablar de "esta distancia"', () => {
    const e = evaluar(datos([55, 52, 15, 14, 20, 30]), AHORA);
    expect(e.nivel).toBe('alto');
    expect(e.consejo).toMatch(/^Hubo rayos a unos 15 km cerca de las 02:06/);
    expect(e.consejo).not.toMatch(/esta distancia/);
  });
  it('una ventana incompleta no tapa el rayo de hace un rato', () => {
    const d = datos([null, null, 6, 12, 20, 30]);
    d.ventanas[0]!.cobertura = 11 / 15;
    const e = evaluar(d, AHORA);
    expect(e.nivel).toBe('alto');
    expect(e.titulo).toBe('Hubo rayos a menos de 10 km');
    expect(e.detalle.join(' ')).toMatch(/solo una parte/);
  });
  it('si falta aunque sea una parte chica, lo aclara', () => {
    const d = datos([null, null, null, null, null, null]);
    d.ventanas[0]!.cobertura = 12 / 15;
    expect(evaluar(d, AHORA).detalle.join(' ')).toMatch(/Falta leer una parte chica/);
  });
  it('rayos a 80 km hace 15 min no es "sin rayos a menos de 300 km"', () => {
    const e = evaluar(datos([null, null, 80, 82, 90, null]), AHORA);
    expect(e.titulo).toBe('Sin rayos en los últimos 10 minutos');
    expect(e.nivel).toBe('vigilancia');
    expect(e.km).toBe(80);
  });
});

describe('un dato atrasado no se presenta como de ahora', () => {
  it('de hace 14 min: con sus horas y sin "riesgo bajo"', () => {
    const e = evaluar(datos([null, null, null, null, null, null], 180, AHORA - 14 * MIN), AHORA);
    expect(e.titulo).toBe('Sin rayos detectados entre la 01:38 y las 02:08');
    expect(e.nombreNivel).toBe('Falta confirmar');
    expect(e.detalle.join(' ')).toMatch(/a las 02:08, hace 14 min/);
  });
  it('de ayer', () => {
    expect(evaluar(datos([12, 12], 180, AHORA - 24 * 60 * MIN), AHORA).titulo).toBe('El dato de rayos es viejo, de las 02:22 de ayer');
  });
  it('del futuro: el reloj del teléfono está mal y no se sabe la edad', () => {
    const e = evaluar(datos([55, 60], 180, AHORA + 60 * MIN), AHORA);
    expect(e.nivel).toBe('sin-dato');
    expect(e.detalle.join(' ')).toMatch(/fecha y la hora/);
  });
});

describe('con el historial de 30 minutos a medias, el nivel es provisorio', () => {
  it('rayos lejos y solo 5 minutos vistos', () => {
    const e = evaluar(datos([62]), AHORA);
    expect(e.nombreNivel).toMatch(/por ahora/);
    expect(e.detalle.join(' ')).toMatch(/Falta ver 25 de los últimos 30 minutos/);
  });
  it('una ventana vieja sin dato también cuenta como falta', () => {
    expect(evaluar(datos([62, 60, undefined, 61, 63, 64]), AHORA).detalle.join(' ')).toMatch(/Falta ver 5 de/);
    expect(evaluar(datos([62, 60, 61, 61, 63, 64]), AHORA).detalle.join(' ')).not.toMatch(/Falta ver/);
  });
  it('sin rayos en 5 minutos no alcanza para decir riesgo bajo', () => {
    const e = evaluar(datos([null]), AHORA);
    expect(e.nivel).not.toBe('bajo');
    expect(e.titulo).toMatch(/últimos 5 minutos/);
  });
});

describe('cuando falta el dato nunca dice "sin rayos"', () => {
  const nunca = (t: string) => expect(t.toLowerCase()).not.toContain('sin rayos');
  it('sin datos', () => {
    const e = evaluar(null, AHORA, 'No se pudo llegar a la fuente.');
    nunca(e.titulo);
    expect(e.nivel).toBe('sin-dato');
    expect(e.km).toBeNull();
    expect(e.detalle).toContain('No se pudo llegar a la fuente.');
  });
  it('dato viejo, haya habido rayos o no', () => {
    for (const k of [null, 12]) {
      const e = evaluar(datos([k, k], 180, AHORA - 45 * MIN), AHORA);
      nunca(e.titulo);
      expect(e.titulo).toMatch(/viejo, de la 01:37/);
      expect(e.nivel).toBe('sin-dato');
      expect(e.km).toBeNull();
    }
  });
  it('dato incompleto sin detecciones', () => {
    const d = datos([null]);
    d.ventanas[0]!.cobertura = 0.5;
    const e = evaluar(d, AHORA);
    nunca(e.titulo);
    expect(e.nivel).toBe('sin-dato');
  });
  it('dato incompleto con detecciones: avisa el rayo y aclara', () => {
    const d = datos([20]);
    d.ventanas[0]!.cobertura = 0.4;
    const e = evaluar(d, AHORA);
    expect(e.titulo).toMatch(/20 km/);
    expect(e.detalle.join(' ')).toMatch(/solo una parte/);
  });
});

describe('detalles', () => {
  it('redondea según el error de la medición', () => {
    expect(distanciaTexto(7)).toBe('a menos de 10 km');
    expect(distanciaTexto(13)).toBe('a unos 15 km');
    expect(distanciaTexto(87)).toBe('a unos 90 km');
  });
  it('lee la hora real dentro del JPG', () => {
    expect(selloEnJPG(new TextEncoder().encode('\xff\xd8....GLM:20263640551....'))).toBe('20263640551');
    expect(selloEnJPG(new Uint8Array(50))).toBeNull();
  });
  it('junta eventos en celdas sin correrlas más de una celda', () => {
    const p = destino(BELL_VILLE, 90, 40);
    const [c, ...resto] = aCeldas([p, p, p]);
    expect(resto).toEqual([]);
    expect(Math.hypot(c!.e - 40, c!.n)).toBeLessThan(8);
  });
});

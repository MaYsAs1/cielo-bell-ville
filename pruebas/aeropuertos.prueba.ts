import { describe, expect, it } from 'vitest';
import { traducirMetar } from '../src/nucleo/metar';
import { enPalabras, tormenta } from '../src/ui/aeropuertos';

const REF = Date.UTC(2026, 11, 30, 6, 45);
const leer = (s: string) => traducirMetar(s, REF)!;

// Informes reales del 29 y 30 de diciembre de 2026
describe('aeropuertos en palabras', () => {
  it('distingue tormenta encima, cerca, nube a la vista y nada', () => {
    expect(tormenta(leer('SPECI SACO 300640Z VRB04KT 9999 -TSRA FEW050CB 20/17 Q1006 NOSIG'))?.texto).toBe('Tormenta en el aeropuerto');
    expect(tormenta(leer('SPECI SAAR 300630Z 25003KT 9999 TS FEW040 SCT045CB 25/24 Q1002'))?.texto).toBe('Tormenta en el aeropuerto');
    expect(tormenta(leer('METAR SAAR 300600Z VRB02KT 9999 VCTS SCT045CB 25/24 Q1002'))?.texto).toBe('Tormenta cerca del aeropuerto');
    expect(tormenta(leer('METAR SACO 300600Z COR 24009KT 200V260 9999 FEW050CB 19/17 Q1005 NOSIG'))?.texto).toBe('Nubes de tormenta a la vista');
    expect(tormenta(leer('METAR SAOC 291200Z 32004KT CAVOK 24/18 Q1007'))).toBeNull();
    // Ya pasó: no se destaca como si siguiera
    expect(tormenta(leer('METAR SARC 300200Z 09005KT 9999 SCT030 BKN100 25/24 Q1006 RETS'))).toBeNull();
  });
  it('arma oraciones y saltea lo que falta', () => {
    expect(enPalabras(leer('METAR SAEZ 300400Z 00000KT CAVOK 21/17 Q1003 NOSIG'))).toBe('Viento en calma. Visibilidad de 10 km o más. Sin nubes importantes. Presión de 1003 hPa.');
    expect(enPalabras(leer('METAR SACO 300600Z /////KT 20/17'))).toBe('');
  });
});

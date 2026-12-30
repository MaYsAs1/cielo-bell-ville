/** Colores de la página, calculados a partir de la altura del sol y de cuánta nube hay. En OKLCH. */
export type OKLCH = readonly [number, number, number];

const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
export const lim = (x: number, a = 0, b = 1) => Math.min(b, Math.max(a, x));
export const suave = (a: number, b: number, x: number) => {
  const t = lim((x - a) / (b - a));
  return t * t * (3 - 2 * t);
};

export function rgb([L, C, H]: OKLCH): [number, number, number] {
  const a = C * Math.cos((H * Math.PI) / 180), b = C * Math.sin((H * Math.PI) / 180);
  const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const s = (L - 0.0894841775 * a - 1.291485548 * b) ** 3;
  return [
    4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
    -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
    -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s,
  ].map((v) => {
    const c = lim(v);
    return Math.round(255 * (c <= 0.0031308 ? 12.92 * c : 1.055 * c ** (1 / 2.4) - 0.055));
  }) as [number, number, number];
}
export const css = (c: OKLCH) => '#' + rgb(c).map((v) => v.toString(16).padStart(2, '0')).join('');

export function mix(a: OKLCH, b: OKLCH, t: number): OKLCH {
  const r = Math.PI / 180;
  const x = lerp(a[1] * Math.cos(a[2] * r), b[1] * Math.cos(b[2] * r), t);
  const y = lerp(a[1] * Math.sin(a[2] * r), b[1] * Math.sin(b[2] * r), t);
  return [lerp(a[0], b[0], t), Math.hypot(x, y), (Math.atan2(y, x) / r + 360) % 360];
}

/** Alturas (km) a las que se define el color del cielo */
const Z = [0, 4.5, 13, 19.1];
const NOCHE: OKLCH[] = [[0.3, 0.034, 238], [0.255, 0.036, 246], [0.2, 0.038, 254], [0.158, 0.034, 260]];
const CLARO: OKLCH[] = [[0.97, 0.02, 205], [0.915, 0.048, 223], [0.83, 0.082, 236], [0.755, 0.108, 243]];
const CUBIERTO: OKLCH[] = [[0.9, 0.012, 235], [0.85, 0.016, 240], [0.79, 0.022, 245], [0.74, 0.034, 248]];

const TINTAS_NOCHE = {
  'c-tinta': [0.96, 0.01, 220], 'c-tinta2': [0.83, 0.022, 232], suelo: [0.215, 0.022, 128], 'suelo-b': [0.19, 0.018, 132], hondo: [0.165, 0.013, 140],
  tinta: [0.95, 0.012, 115], tinta2: [0.8, 0.02, 120], linea: [0.34, 0.02, 130], noche: [0.125, 0.018, 250],
  rayo: [0.885, 0.155, 92], rayo2: [0.72, 0.15, 64], rayo3: [0.56, 0.115, 48], riesgo: [0.735, 0.175, 38], 'riesgo-t': [0.16, 0.03, 40],
  lluvia: [0.78, 0.085, 232], boton: [0.225, 0.018, 132], 'boton-on': [0.93, 0.02, 115], 'boton-on-t': [0.18, 0.02, 140],
  'barra-f': [0.95, 0.012, 115], 'barra-t': [0.18, 0.02, 140], 'barra-l': [0.75, 0.02, 120],
} satisfies Record<string, OKLCH>;
export type Tinta = keyof typeof TINTAS_NOCHE;
const TINTAS_DIA: Record<Tinta, OKLCH> = {
  'c-tinta': [0.22, 0.05, 255], 'c-tinta2': [0.33, 0.055, 250], suelo: [0.84, 0.085, 112], 'suelo-b': [0.935, 0.05, 111], hondo: [0.962, 0.03, 112],
  tinta: [0.235, 0.035, 140], tinta2: [0.41, 0.035, 135], linea: [0.82, 0.035, 112], noche: [0.905, 0.03, 235],
  rayo: [0.42, 0.115, 52], rayo2: [0.5, 0.125, 55], rayo3: [0.58, 0.12, 58], riesgo: [0.52, 0.18, 32], 'riesgo-t': [0.98, 0.01, 40],
  lluvia: [0.5, 0.105, 240], boton: [0.915, 0.04, 108], 'boton-on': [0.27, 0.045, 140], 'boton-on-t': [0.97, 0.02, 106],
  'barra-f': [0.235, 0.035, 140], 'barra-t': [0.97, 0.018, 106], 'barra-l': [0.45, 0.03, 135],
};

export interface Colores {
  oscuro: boolean;
  tinta: Record<Tinta, OKLCH>;
  /** Color del cielo a `z` km */
  cielo: (z: number) => OKLCH;
  css: Record<Tinta, string>;
}

/** @param sol altura del sol en grados; @param nube 0 a 1 */
export function colores(sol: number, nube: number): Colores {
  const dia = suave(-9, 7, sol);
  const pasos = Z.map((_, i): OKLCH => {
    const deDia = mix(CLARO[i]!, CUBIERTO[i]!, lim(nube));
    const [, c, h] = mix(NOCHE[i]!, deDia, dia);
    // En el crepúsculo se saltea el gris medio, donde ninguna tinta se lee
    const l = dia < 0.5 ? lerp(NOCHE[i]![0], 0.34, dia * 2) : lerp(0.76, deDia[0], dia * 2 - 1);
    return [l, c, h];
  });
  const oscuro = dia < 0.5;
  const tinta: Record<Tinta, OKLCH> = oscuro ? { ...TINTAS_NOCHE } : TINTAS_DIA;
  return {
    oscuro, tinta,
    css: Object.fromEntries(Object.entries(tinta).map(([k, v]) => [k, css(v)])) as Record<Tinta, string>,
    cielo(z) {
      for (let i = 1; i < Z.length; i++) if (z <= Z[i]!) return mix(pasos[i - 1]!, pasos[i]!, lim((z - Z[i - 1]!) / (Z[i]! - Z[i - 1]!)));
      return pasos[3]!;
    },
  };
}

export function aplicar(c: Colores): void {
  const s = document.documentElement.style;
  for (const [k, v] of Object.entries(c.css)) s.setProperty(`--${k}`, v);
  s.setProperty('--foco', c.css.riesgo);
  s.setProperty('--cielo', `linear-gradient(to top,${Z.map((z) => `${css(c.cielo(z))} calc(var(--km)*${z})`).join()})`);
  s.colorScheme = c.oscuro ? 'dark' : 'light';
  document.querySelector('meta[name=theme-color]')?.setAttribute('content', css(c.cielo(19)));
}

export function contraste(a: OKLCH, b: OKLCH): number {
  const lum = (c: OKLCH) => {
    const [r, g, z] = rgb(c).map((v) => (v / 255 <= 0.04045 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4)) as [number, number, number];
    return 0.2126 * r + 0.7152 * g + 0.0722 * z;
  };
  const x = lum(a), y = lum(b);
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
}

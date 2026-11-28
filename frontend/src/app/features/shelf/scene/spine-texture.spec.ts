import { leatherColor, romanNumeral } from './spine-texture';

const luminance = ([r, g, b]: [number, number, number]) => (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;

describe('lomos', () => {
  it('numera las sagas en romano', () => {
    expect([1, 4, 9, 14].map(romanNumeral)).toEqual(['I', 'IV', 'IX', 'XIV']);
  });

  it('oscurece los colores claros para que se lea el dorado', () => {
    expect(luminance(leatherColor('#fefce8', 'Historia', 1))).toBeLessThan(0.3);
  });

  it('da el mismo color a un libro en cada visita y distinto tono entre vecinos', () => {
    expect(leatherColor('#2563eb', 'Novela', 3)).toEqual(leatherColor('#2563eb', 'Novela', 3));
    expect(leatherColor('#2563eb', 'Novela', 3)).not.toEqual(leatherColor('#2563eb', 'Novela', 4));
  });

  it('elige un cuero cuando la categoría no tiene un color válido', () => {
    expect(leatherColor(null, 'Terror', 1)).toEqual(leatherColor('rojo', 'Terror', 1));
  });
});

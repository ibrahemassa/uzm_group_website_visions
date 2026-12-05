/* Anahtar · the stops. Each sits on a real place in the architect's model, found from the buildings' ids and the
 * roads beside them (see _lab/ground.html): the entrance on the main road, the apartment blocks from the east road,
 * the detached villas from the north road, the semi-detached villas, the manors, the sports strip and the golf course
 * along the south lane, and the green by the stream. `at` is where the cart parks; `look` is what the camera frames. */
export const STOPS = [
  { id: "giris", n: "01", name: "Giriş", sub: "Kontak · hoş geldiniz", at: [95, 27.8], look: [96, 70], kind: null },
  { id: "daire", n: "02", name: "Daire blokları", sub: "A · B · C · 2+1, 3+1, 4+1", at: [147.7, 120.1], look: [112, 120], kind: "daire" },
  { id: "villa", n: "03", name: "Müstakil villalar", sub: "5+1 müstakil villa", at: [229.9, 259.4], look: [228, 280], kind: "villa" },
  { id: "ikiz", n: "04", name: "İkiz villalar", sub: "4+1 ikiz villa", at: [330.1, 331.1], look: [326, 318], kind: "ikiz" },
  { id: "malikane", n: "05", name: "Malikaneler", sub: "6+1 malikane", at: [258, 337.2], look: [258, 348], kind: "malikane" },
  { id: "spor", n: "06", name: "Havuz, spor ve oyun", sub: "Tenis · futbol · oyun alanı", at: [190.3, 316.6], look: [186, 332], kind: null },
  { id: "golf", n: "07", name: "Golf sahası", sub: "Yaklaşık 1 dönüm", at: [146.4, 297.7], look: [143, 312], kind: null },
  { id: "park", n: "08", name: "Dere kenarı", sub: "Yeşil kuşak · bir gün Levan'da", at: [115.2, 335], look: [150, 350], kind: null },
];

/* Where the keys are handed over: on the main road, west of the gate, facing east. */
export const START = { x: 45, z: 6, heading: Math.PI / 2 };

/* Gatehouses roof the drive: lanes open under them (see ground.mjs). */
export const PASSAGES = [{ a: [117, 21], b: [119, 41], w: 4.6 }, { a: [60, 15], b: [60, 27], w: 4.2 }];

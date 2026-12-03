import {
  imageSlot as s,
  staticContent,
  type StaticImageDesign,
} from "../static-design";

/** Quiet botanical card: names, date and venue only; 1500 × 2100. */
export const mayinNovda: StaticImageDesign = {
  folder: "mayin-novda",
  background: "background.png",
  ink: "#637c78",
  qrInk: "#526b67",
  qrPaper: "#faf9f4",
  qr: { x: 1000, y: 1780, size: 180 },
  calligraphy: true,
  composition: `<svg class="composition" width="1500" height="2100" viewBox="0 0 1500 2100" fill="none" stroke="#8b9b96" stroke-width="1.8"><path d="M550 1465v145m400-145v145" opacity=".65"/></svg>`,
  slots(invitation, locale) {
    const { c, upper, month, year, day, weekday, time, address, and } =
      staticContent(invitation, locale);
    return [
      s("people.0", c.people[0] ?? "", 245, 795, 1010, 200, 174, 65, {
        font: "calligraphy",
      }),
      s("and", and, 665, 1020, 170, 65, 58, 42, { italic: true }),
      s("people.1", c.people[1] ?? "", 245, 1110, 1010, 200, 174, 65, {
        font: "calligraphy",
      }),
      s("date.weekday", upper(weekday), 245, 1510, 265, 55, 30, 22, {
        tracking: 2,
      }),
      s("time", time, 990, 1510, 265, 55, 35, 28),
      s("date.month", month, 575, 1400, 350, 45, 32, 25, { tracking: 4 }),
      s("date.day", day, 575, 1455, 350, 140, 140, 108),
      s("date.year", year, 575, 1610, 350, 45, 32, 27, { tracking: 5 }),
      s("venueName", c.venueName, 260, 1770, 980, 80, 48, 32),
      s("address", address, 260, 1870, 980, 100, 35, 27, { lineHeight: 1.3 }),
    ];
  },
};

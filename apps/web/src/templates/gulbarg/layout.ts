import {
  imageSlot as s,
  staticContent,
  type StaticImageDesign,
} from "../static-design";

/** Rose crown, sculpted side folds and a quiet central blush panel. */
export const gulbarg: StaticImageDesign = {
  folder: "gulbarg",
  background: "background.png",
  ink: "#965e60",
  qrInk: "#87585a",
  qrPaper: "#f4e3de",
  qr: { x: 365, y: 1705, size: 170 },
  calligraphy: true,
  composition: `<svg class="composition" width="1500" height="2100" viewBox="0 0 1500 2100" fill="none" stroke="#b48280" stroke-width="1.8"><path d="M600 1275v110m300-110v110" opacity=".65"/></svg>`,
  slots(invitation, locale) {
    const { c, month, year, day, time, address, and } = staticContent(
      invitation,
      locale,
    );
    return [
      s("message", c.message, 345, 590, 810, 145, 38, 29, { lineHeight: 1.35 }),
      s("people.0", c.people[0] ?? "", 300, 805, 900, 170, 159, 62, {
        font: "calligraphy",
      }),
      s("and", and, 665, 980, 170, 58, 51, 40, { italic: true }),
      s("people.1", c.people[1] ?? "", 300, 1055, 900, 170, 159, 62, {
        font: "calligraphy",
      }),
      s("date.month", month, 300, 1300, 270, 60, 34, 24, { tracking: 2 }),
      s("date.day", day, 625, 1250, 250, 155, 140, 105),
      s("date.year", year, 930, 1300, 270, 60, 39, 30, { tracking: 4 }),
      s("time", time, 340, 1450, 820, 55, 38, 30, { tracking: 3 }),
      s("venueName", c.venueName, 330, 1550, 840, 75, 44, 31),
      s("address", address, 330, 1635, 840, 90, 33, 25, { lineHeight: 1.28 }),
      s("hosts", c.hosts, 350, 1800, 800, 75, 33, 25),
    ];
  },
};

import {
  imageSlot as s,
  staticContent,
  type StaticImageDesign,
} from "../static-design";

/** An uninterrupted engraved canopy; final coordinates are 1500 × 2100. */
export const mayinNovda: StaticImageDesign = {
  folder: "mayin-novda",
  background: "background.png",
  ink: "#637c78",
  qrInk: "#526b67",
  qrPaper: "#faf9f4",
  qr: { x: 1000, y: 1780, size: 180 },
  calligraphy: true,
  composition: `<svg class="composition" width="1500" height="2100" viewBox="0 0 1500 2100" fill="none" stroke="#8b9b96" stroke-width="1.5"><path d="M520 1375v140m460-140v140 M320 1738h860" opacity=".6"/></svg>`,
  slots(invitation, locale) {
    const { c, upper, month, year, day, weekday, time, address, and, labels } =
      staticContent(invitation, locale);
    return [
      s("eventLabel", upper(c.eventLabel), 300, 655, 900, 45, 28, 23, {
        tracking: 5,
      }),
      s("people.0", c.people[0] ?? "", 245, 725, 1010, 165, 152, 63, {
        font: "calligraphy",
      }),
      s("and", and, 665, 898, 170, 58, 52, 40, { italic: true }),
      s("people.1", c.people[1] ?? "", 245, 980, 1010, 165, 152, 63, {
        font: "calligraphy",
      }),
      s("greeting", c.greeting, 275, 1180, 950, 50, 33, 26, { italic: true }),
      s(
        "message",
        c.message,
        275,
        c.greeting.trim() ? 1240 : 1180,
        950,
        c.greeting.trim() ? 105 : 165,
        34,
        27,
        { lineHeight: 1.28 },
      ),
      s("date.weekday", upper(weekday), 275, 1400, 215, 50, 28, 21, {
        tracking: 2,
      }),
      s("time", time, 275, 1460, 215, 45, 32, 26),
      s("date.month", month, 555, 1350, 390, 40, 29, 23, { tracking: 4 }),
      s("date.day", day, 555, 1390, 390, 135, 128, 100),
      s("date.year", year, 1010, 1410, 215, 65, 39, 30, { tracking: 5 }),
      s("venueName", c.venueName, 300, 1570, 900, 65, 44, 30),
      s("address", address, 300, 1640, 900, 75, 31, 24, { lineHeight: 1.22 }),
      s("hosts", c.hosts, 320, 1780, 605, 70, 33, 25, {
        align: "left",
        italic: true,
      }),
      s("qrLabel", labels.qr, 320, 1860, 605, 50, 31, 25, {
        align: "left",
        italic: true,
      }),
      s("qrHint", labels.scan, 320, 1920, 605, 45, 25, 21, { align: "left" }),
    ];
  },
};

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
  composition: `<svg class="composition" width="1500" height="2100" viewBox="0 0 1500 2100" fill="none" stroke="#b48280" stroke-width="1.6"><path d="M600 1240v90m300-90v90 M400 1675h700" opacity=".6"/></svg>`,
  slots(invitation, locale) {
    const { c, upper, month, year, day, weekday, time, address, and, labels } =
      staticContent(invitation, locale);
    return [
      s("eventLabel", upper(c.eventLabel), 340, 560, 820, 45, 27, 22, {
        tracking: 4,
      }),
      s("greeting", c.greeting, 330, 625, 840, 48, 31, 25, { italic: true }),
      s(
        "message",
        c.message,
        330,
        c.greeting.trim() ? 685 : 625,
        840,
        c.greeting.trim() ? 115 : 175,
        34,
        27,
        { lineHeight: 1.25 },
      ),
      s("people.0", c.people[0] ?? "", 300, 825, 900, 150, 143, 60, {
        font: "calligraphy",
      }),
      s("and", and, 665, 975, 170, 52, 46, 38, { italic: true }),
      s("people.1", c.people[1] ?? "", 300, 1040, 900, 150, 143, 60, {
        font: "calligraphy",
      }),
      s("date.month", month, 300, 1250, 270, 60, 31, 23, { tracking: 2 }),
      s("date.day", day, 625, 1215, 250, 140, 124, 98),
      s("date.year", year, 930, 1250, 270, 60, 36, 29, { tracking: 4 }),
      s("time", `${weekday} · ${time}`, 340, 1380, 820, 50, 33, 26, {
        italic: true,
      }),
      s("venueName", c.venueName, 330, 1470, 840, 70, 42, 29),
      s("address", address, 330, 1550, 840, 85, 30, 24, { lineHeight: 1.24 }),
      s("hosts", c.hosts, 575, 1705, 560, 65, 31, 24, {
        align: "left",
        italic: true,
      }),
      s("qrLabel", labels.qr, 575, 1780, 560, 40, 29, 24, {
        align: "left",
        italic: true,
      }),
      s("qrHint", labels.scan, 575, 1830, 560, 55, 24, 21, { align: "left" }),
    ];
  },
};

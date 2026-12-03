import { imageSlots, IMAGE_LOCATION_QR } from "./oq-atirgul/layout";
import { ivoryRoseComposition } from "./oq-atirgul/composition";
import { zumradNaqshSlots, ZUMRAD_NAQSH_QR } from "./zumrad-naqsh/layout";
import { zarhalOqshom } from "./zarhal-oqshom-card/layout";
import { saharIfori } from "./sahar-ifori/layout";
import { mayinNovda } from "./mayin-novda/layout";
import { gulbarg } from "./gulbarg/layout";
import type { StaticImageDesign } from "./static-design";

/** Server-side, explicit allowlist; private asset paths never come from requests. */
export const STATIC_IMAGE_DESIGNS: Readonly<Record<string, StaticImageDesign>> =
  {
    "oq-atirgul": {
      folder: "oq-atirgul",
      background: "background.png",
      ink: "#55513d",
      qrInk: "#454337",
      qrPaper: "#fffdf7",
      qr: IMAGE_LOCATION_QR,
      calligraphy: true,
      composition: ivoryRoseComposition,
      slots: imageSlots,
    },
    "zumrad-naqsh": {
      folder: "zumrad-naqsh",
      background: "background.svg",
      ink: "#f1e6c7",
      qrInk: "#12392f",
      qrPaper: "#fffdf7",
      qr: ZUMRAD_NAQSH_QR,
      composition: `<svg class="composition" width="1500" height="2100" viewBox="0 0 1500 2100" aria-hidden="true"><rect data-location-qr x="625" y="1713" width="250" height="250" rx="5" fill="#f8f0dc" stroke="#d6bf83" stroke-width="2"/></svg>`,
      slots: zumradNaqshSlots,
    },
    "zarhal-oqshom-card": zarhalOqshom,
    "sahar-ifori": saharIfori,
    "mayin-novda": mayinNovda,
    "gulbarg": gulbarg,
  };

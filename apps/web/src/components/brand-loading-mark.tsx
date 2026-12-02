import { useId, type CSSProperties } from "react";
import { publicAsset } from "@/lib/public-asset";
import { display, sans } from "@/app/platform-fonts";
import styles from "./brand-loading-mark.module.css";

export const HEART_ASSET = publicAsset("/images/brand/fotiha-mark.png");
export const BRAND_LOADING_CYCLE_MS = 3200;

export function BrandLoadingMark() {
  const duration = BRAND_LOADING_CYCLE_MS;
  return (
    <div
      className={`${display.variable} ${sans.variable} ${styles.brandedMark}`}
      style={{ "--cycle-duration": `${duration}ms` } as CSSProperties}
    >
      <HeartMark duration={duration * 0.7} />
      <div className={styles.brandSignature} data-brand-signature>
        <p className={styles.signatureName}>
          Fotiha<span>.uz</span>
        </p>
        <p className={styles.signatureSlogan} lang="uz-Latn">
          Yaxshi kunlarda birga
        </p>
      </div>
    </div>
  );
}

// These paths are reveal guides over the original raster, not a replacement
// logo. Their wide brush follows the overlapping scribbles; the PNG supplies
// every visible edge and all of the original ink texture.
const revealStrokes = [
  "M 420 623 C 326 594 266 535 294 435 C 312 352 379 297 463 282 C 552 266 588 338 600 426 C 696 325 816 229 901 232 C 975 233 971 294 945 351 C 888 482 720 644 640 800 L 636 887",
  "M 634 873 C 570 785 459 729 404 650 C 345 565 352 484 390 406 C 432 320 477 272 514 284 C 563 302 589 367 584 434",
  "M 365 579 C 299 537 308 459 379 391 C 434 338 509 315 550 353 C 605 404 428 504 376 569 C 342 608 342 642 400 633",
  "M 391 618 C 459 521 548 449 666 379 C 760 324 876 280 960 280 C 1020 286 1007 349 960 412 C 884 515 707 644 627 787 C 605 829 612 866 642 887",
  "M 406 638 C 477 545 592 443 706 407 C 792 379 908 360 938 386 C 974 417 861 495 773 551 C 695 600 647 678 585 768",
  "M 442 584 C 525 512 675 425 824 392 C 887 378 923 381 910 407 C 880 460 741 504 673 547 C 603 590 548 667 524 708",
  "M 486 686 C 560 601 715 499 849 474 C 944 455 998 476 966 522 C 919 583 801 634 739 701 C 681 762 648 818 632 880",
  "M 572 803 C 619 703 732 621 834 574 C 891 547 914 538 891 564 C 818 648 704 728 652 840 L 634 896",
  "M 405 633 C 487 602 576 565 655 552 C 742 536 809 529 834 541 C 854 556 771 587 709 609 C 620 644 561 691 562 754",
] as const;

function HeartMark({ duration }: { duration: number }) {
  const maskId = `heart-${useId().replaceAll(":", "")}`;
  return (
    <svg
      className={styles.heart}
      viewBox="250 200 790 740"
      fill="none"
      aria-hidden="true"
      data-heart="drawn"
      style={{ "--ink-duration": `${duration}ms` } as CSSProperties}
    >
      <defs>
        <mask
          id={maskId}
          maskUnits="userSpaceOnUse"
          x="250"
          y="200"
          width="790"
          height="740"
          style={{ maskType: "luminance" }}
        >
          <g
            fill="none"
            stroke="white"
            strokeWidth="64"
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            {revealStrokes.map((stroke, index) => (
              <path
                key={stroke}
                className={styles.inkStroke}
                d={stroke}
                pathLength="1"
                style={
                  {
                    animationDelay: `${duration * (0.025 + index * 0.071)}ms`,
                    animationDuration: `${duration * (index === 0 ? 0.22 : 0.14)}ms`,
                  } as CSSProperties
                }
              />
            ))}
            {/* Finish with exactly the original mark, including fine ink flecks. */}
            <rect
              className={styles.inkFinish}
              x="250"
              y="200"
              width="790"
              height="740"
            />
          </g>
        </mask>
      </defs>
      <image
        href={HEART_ASSET}
        width="1280"
        height="1169"
        mask={`url(#${maskId})`}
      />
    </svg>
  );
}

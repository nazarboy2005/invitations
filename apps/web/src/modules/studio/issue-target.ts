import type { Invitation } from "@taklifnoma/contracts";
import type { PublicationIssue } from "@taklifnoma/contracts/publication";

/** Match validation paths to stable editor fields, including repeatable rows. */
export function issueTargetPath(
  issue: PublicationIssue,
  invitation: Invitation,
): string {
  const path = issue.path.replace(/^content\.[^.]+\./, "");
  if (path === "people") {
    const people =
      invitation.content[issue.locale ?? invitation.defaultLocale].people;
    const minimum = ["wedding", "fotiha"].includes(invitation.eventType)
      ? 2
      : 1;
    const index =
      Array.from({ length: minimum }, (_, i) => i).find(
        (i) => !people[i]?.trim(),
      ) ?? 0;
    return `people.${index}`;
  }
  if (path.startsWith("programTitles."))
    return `program.${path.slice("programTitles.".length)}.title`;
  const program = /^program\.(\d+)\.time$/.exec(path);
  if (program)
    return `program.${invitation.program[Number(program[1])]?.id}.time`;
  if (path === "gift")
    return !invitation.gift.cardNumber.trim()
      ? "gift.cardNumber"
      : "gift.cardHolder";
  if (path === "venue") return "venue.mapUrl";
  if (path.endsWith(".secondaryEvent.date")) return "secondaryEvent.date";
  return path;
}

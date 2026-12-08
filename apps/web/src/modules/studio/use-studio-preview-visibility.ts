import { useEffect, useState } from "react";

/** Start a template in a real viewport, then retain its document across tabs. */
export function useStudioPreviewVisibility(
  templateId: string | undefined,
  mobilePreview: boolean,
  studioReady: boolean,
) {
  const [desktop, setDesktop] = useState(false);
  const [startedTemplate, setStartedTemplate] = useState<string>();
  useEffect(() => {
    const query = window.matchMedia("(min-width: 741px)");
    const update = () => setDesktop(query.matches);
    update();
    query.addEventListener("change", update);
    return () => query.removeEventListener("change", update);
  }, []);
  const visible = studioReady && (desktop || mobilePreview);
  useEffect(() => {
    if (visible) setStartedTemplate(templateId);
  }, [templateId, visible]);
  return {
    visible,
    mounted: visible || (!!templateId && startedTemplate === templateId),
  };
}

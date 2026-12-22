import { useI18n } from "../i18n/index.ts";

/** Marks first-run copy as provisional until the owner approves it. */
export function ProvisionalNotice() {
  const { t } = useI18n();
  return (
    <p data-slot="provisional-copy" className="text-center text-xs text-muted-foreground">
      {t("Provisional copy, pending approval")}
    </p>
  );
}

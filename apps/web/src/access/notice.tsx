/** Marks first-run copy as provisional until the owner approves it. */
export function ProvisionalNotice() {
  return (
    <p data-slot="provisional-copy" className="text-center text-xs text-muted-foreground">
      Provisional copy, pending approval
    </p>
  );
}

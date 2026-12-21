import type { ReactNode } from "react";
import { cn } from "./cn.ts";

type FirstRunFrameProps = {
  /** Page heading shown above the content column. */
  title: ReactNode;
  /** Supporting copy shown under the heading. */
  description?: ReactNode;
  /** Approved brand mark. Falls back to the SmartEx wordmark. */
  brand?: ReactNode;
  /** Setup, sign-in or outage content for the form column. */
  children: ReactNode;
  className?: string;
};

/**
 * The shared frame for setup, sign-in and outage screens.
 *
 * At the `lg` breakpoint the dark brand panel takes one third and the content
 * column is capped at 28rem. Below it the panel disappears and the content
 * keeps 2rem horizontal padding. The frame grows with its content so actions
 * stay reachable when zoomed.
 */
function FirstRunFrame({ title, description, brand, children, className }: FirstRunFrameProps) {
  return (
    <div
      data-slot="first-run-frame"
      className={cn("flex min-h-dvh bg-background text-foreground", className)}
    >
      <aside className="hidden bg-primary p-12 text-primary-foreground lg:flex lg:w-1/3 lg:flex-col lg:items-center lg:justify-center">
        <div className="relative flex items-center justify-center">
          <div
            aria-hidden
            className="absolute size-80 rounded-full border border-primary-foreground/10"
          />
          <div
            aria-hidden
            className="absolute size-60 rounded-full border border-primary-foreground/15"
          />
          <div
            aria-hidden
            className="absolute size-40 rounded-full border border-primary-foreground/20"
          />
          <div className="relative flex size-40 items-center justify-center text-center">
            {brand ?? <span className="text-2xl font-semibold tracking-tight">SmartEx</span>}
          </div>
        </div>
      </aside>
      <main className="flex w-full items-center justify-center px-8 py-16 lg:w-2/3 lg:py-24">
        <div className="w-full max-w-md space-y-10">
          <header className="space-y-4 text-center">
            <h1 className="text-2xl font-medium tracking-tight">{title}</h1>
            {description && <p className="mx-auto max-w-xl text-muted-foreground">{description}</p>}
          </header>
          {children}
        </div>
      </main>
    </div>
  );
}

export { FirstRunFrame, type FirstRunFrameProps };

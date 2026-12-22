import { type ComponentRef, type ReactNode, useId, useRef } from "react";
import { changeLocale, LOCALES, type Locale, useI18n } from "../i18n/index.ts";
import { Button } from "../ui/button.tsx";
import { Label } from "../ui/label.tsx";
import { Popover, PopoverAnchor, PopoverContent } from "../ui/popover.tsx";
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "../ui/select.tsx";
import { ToggleGroup, ToggleGroupItem } from "../ui/toggle-group.tsx";
import { type Appearance, FONT_OPTIONS, THEME_PRESETS } from "./appearance.ts";
import { useAppearance } from "./state.ts";

function Segmented<T extends string>({
  id,
  label,
  value,
  options,
  onChange,
}: {
  readonly id: string;
  readonly label: string;
  readonly value: T;
  readonly options: ReadonlyArray<{ readonly value: T; readonly label: string }>;
  readonly onChange: (value: T) => void;
}) {
  return (
    <div className="space-y-1">
      <span id={id} className="block text-xs leading-none font-medium select-none">
        {label}
      </span>
      <ToggleGroup
        type="single"
        size="sm"
        variant="outline"
        value={value}
        aria-labelledby={id}
        className="w-full gap-0"
        onValueChange={(next) => {
          if (next) onChange(next as T);
        }}
      >
        {options.map((option) => (
          <ToggleGroupItem
            key={option.value}
            value={option.value}
            aria-label={option.label}
            className="flex-1 rounded-none border-x-0 text-xs first:rounded-l-lg first:border-l last:rounded-r-lg last:border-r"
          >
            {option.label}
          </ToggleGroupItem>
        ))}
      </ToggleGroup>
    </div>
  );
}

export interface PreferenceFieldsProps {
  /** Id for the panel heading, so a host popover can label itself with it. */
  readonly titleId?: string;
}

/**
 * The appearance and language fields.
 *
 * The shell already owns the profile popover, so these fields render without a
 * popover of their own; `PreferenceControls` wraps them for the isolated
 * preview.
 */
export function PreferenceFields({ titleId }: PreferenceFieldsProps) {
  const generated = useId();
  const id = titleId ?? generated;
  const { locale, t } = useI18n();
  const { appearance, resolvedMode, update, reset } = useAppearance();

  const themeModeOptions = [
    { value: "light", label: t("Light") },
    { value: "dark", label: t("Dark") },
    { value: "system", label: t("System") },
  ] as const;
  const contentLayoutOptions = [
    { value: "centered", label: t("Centered") },
    { value: "full-width", label: t("Full Width") },
  ] as const;
  const navbarOptions = [
    { value: "sticky", label: t("Sticky") },
    { value: "scroll", label: t("Scroll") },
  ] as const;
  const sidebarOptions = [
    { value: "inset", label: t("Inset") },
    { value: "sidebar", label: t("Sidebar") },
    { value: "floating", label: t("Floating") },
  ] as const;
  const collapseOptions = [
    { value: "icon", label: t("Icon") },
    { value: "offcanvas", label: t("OffCanvas") },
  ] as const;

  return (
    <div className="flex flex-col gap-5 p-2.5">
      <div className="space-y-1.5">
        <h2 id={`${id}-title`} className="text-sm leading-none font-medium">
          {t("Preferences")}
        </h2>
        <p id={`${id}-description`} className="text-xs text-muted-foreground">
          {t("Customize your dashboard layout preferences.")}
        </p>
      </div>
      <div className="space-y-3">
        <div className="space-y-1">
          <Label htmlFor={`${id}-language`} className="text-xs font-medium">
            {t("Language")}
          </Label>
          <Select
            value={locale}
            onValueChange={(value) => {
              if (value) changeLocale(value as Locale);
            }}
          >
            <SelectTrigger
              id={`${id}-language`}
              className="h-7 w-full rounded-md text-xs md:focus:border-ring md:focus:ring-3 md:focus:ring-ring/50"
            >
              <SelectValue placeholder={t("Language")} />
            </SelectTrigger>
            <SelectContent>
              <SelectGroup>
                {LOCALES.map((option) => (
                  <SelectItem key={option.code} value={option.code} className="text-xs">
                    {option.label}
                  </SelectItem>
                ))}
              </SelectGroup>
            </SelectContent>
          </Select>
        </div>

        <div className="space-y-1">
          <Label htmlFor={`${id}-preset`} className="text-xs font-medium">
            {t("Theme Preset")}
          </Label>
          <Select
            value={appearance.preset}
            onValueChange={(value) => {
              if (value) update({ preset: value as Appearance["preset"] });
            }}
          >
            <SelectTrigger id={`${id}-preset`} className="h-7 w-full rounded-md text-xs">
              <SelectValue placeholder={t("Preset")} />
            </SelectTrigger>
            <SelectContent>
              <SelectGroup>
                {THEME_PRESETS.map((preset) => (
                  <SelectItem key={preset.value} value={preset.value} className="text-xs">
                    <span
                      aria-hidden
                      className="mr-1.5 inline-block size-2.5 rounded-full"
                      style={{
                        backgroundColor:
                          resolvedMode === "dark" ? preset.primary.dark : preset.primary.light,
                      }}
                    />
                    {t(preset.label)}
                  </SelectItem>
                ))}
              </SelectGroup>
            </SelectContent>
          </Select>
        </div>

        <div className="space-y-1">
          <Label htmlFor={`${id}-font`} className="text-xs font-medium">
            {t("Fonts")}
          </Label>
          <Select
            value={appearance.font}
            onValueChange={(value) => {
              if (value) update({ font: value as Appearance["font"] });
            }}
          >
            <SelectTrigger id={`${id}-font`} className="h-7 w-full rounded-md text-xs">
              <SelectValue placeholder={t("Select font")} />
            </SelectTrigger>
            <SelectContent>
              <SelectGroup>
                {FONT_OPTIONS.map((font) => (
                  <SelectItem key={font.value} value={font.value} className="text-xs">
                    {t(font.label)}
                  </SelectItem>
                ))}
              </SelectGroup>
            </SelectContent>
          </Select>
        </div>

        <Segmented
          id={`${id}-mode`}
          label={t("Theme Mode")}
          value={appearance.mode}
          options={themeModeOptions}
          onChange={(mode) => update({ mode })}
        />
        <Segmented
          id={`${id}-layout`}
          label={t("Page Layout")}
          value={appearance.contentLayout}
          options={contentLayoutOptions}
          onChange={(contentLayout) => update({ contentLayout })}
        />
        <Segmented
          id={`${id}-navbar`}
          label={t("Navbar Behavior")}
          value={appearance.navbarStyle}
          options={navbarOptions}
          onChange={(navbarStyle) => update({ navbarStyle })}
        />
        <Segmented
          id={`${id}-sidebar`}
          label={t("Sidebar Style")}
          value={appearance.sidebarVariant}
          options={sidebarOptions}
          onChange={(sidebarVariant) => update({ sidebarVariant })}
        />
        <Segmented
          id={`${id}-collapse`}
          label={t("Sidebar Collapse Mode")}
          value={appearance.sidebarCollapsible}
          options={collapseOptions}
          onChange={(sidebarCollapsible) => update({ sidebarCollapsible })}
        />

        <Button
          type="button"
          size="sm"
          variant="outline"
          className="w-full text-xs"
          onClick={reset}
        >
          {t("Restore Defaults")}
        </Button>
      </div>
    </div>
  );
}

export interface PreferenceControlsProps {
  readonly open: boolean;
  readonly onOpenChange: (open: boolean) => void;
  /** Use `top` for the phone drawer, as the reference does. */
  readonly side?: "top" | "right" | "bottom" | "left";
  readonly align?: "start" | "center" | "end";
  /** The profile slot trigger. One element, because it becomes the popover anchor. */
  readonly children: ReactNode;
}

/**
 * The preferences popover for the isolated preview. The application shell hosts
 * `PreferenceFields` in its own profile popover instead, so the two never nest.
 */
export function PreferenceControls({
  open,
  onOpenChange,
  side = "right",
  align = "end",
  children,
}: PreferenceControlsProps) {
  const id = useId();
  const anchor = useRef<ComponentRef<typeof PopoverAnchor>>(null);
  const restoreFocus = useRef(false);

  return (
    <Popover open={open} onOpenChange={onOpenChange}>
      <PopoverAnchor asChild ref={anchor}>
        {children}
      </PopoverAnchor>
      <PopoverContent
        side={side}
        align={align}
        sideOffset={16}
        collisionPadding={4}
        aria-labelledby={`${id}-title`}
        aria-describedby={`${id}-description`}
        className="max-h-[calc(100svh-1rem)] overflow-y-auto p-0"
        onEscapeKeyDown={() => {
          restoreFocus.current = true;
        }}
        onCloseAutoFocus={(event) => {
          if (!restoreFocus.current) return;
          restoreFocus.current = false;
          event.preventDefault();
          anchor.current?.focus();
        }}
      >
        <PreferenceFields titleId={id} />
      </PopoverContent>
    </Popover>
  );
}

import { definePreset, presetWind4 } from "unocss";

import { KitShortcuts } from "#/internal/KitShortcuts.ts";

export const Style = definePreset<undefined, object>(() => ({
  name: "@trajs/design-system",
  presets: [presetWind4()],
  // Semantic colors follow shadcn's default light theme and remain overridable
  // by an application through the matching CSS custom properties.
  theme: {
    colors: {
      background: "var(--background, oklch(1 0 0))",
      foreground: "var(--foreground, oklch(0% 0 0))",
      card: "var(--card, oklch(1 0 0))",
      "card-foreground": "var(--card-foreground, oklch(0% 0 0))",
      popover: "var(--popover, oklch(1 0 0))",
      "popover-foreground": "var(--popover-foreground, oklch(0% 0 0))",
      primary: "var(--primary, oklch(0% 0 0))",
      "primary-foreground": "var(--primary-foreground, oklch(0.985 0 0))",
      secondary: "var(--secondary, oklch(0.97 0 0))",
      "secondary-foreground": "var(--secondary-foreground, oklch(0.205 0 0))",
      muted: "var(--muted, oklch(0.97 0 0))",
      "muted-foreground": "var(--muted-foreground, oklch(0.556 0 0))",
      accent: "var(--accent, oklch(0.97 0 0))",
      "accent-foreground": "var(--accent-foreground, oklch(0.205 0 0))",
      destructive: "var(--destructive, oklch(0.577 0.245 27.325))",
      "destructive-foreground": "var(--destructive-foreground, oklch(0.97 0.01 17))",
      border: "var(--border, oklch(0.922 0 0))",
      input: "var(--input, oklch(0.922 0 0))",
      ring: "var(--ring, oklch(0.708 0 0))",
    },
  },
  // One semantic class per component part, such as `kit-bubble`, mapped to the
  // utility list that styles it.
  shortcuts: {
    ...KitShortcuts,
    "kit-button":
      "inline-flex h-9 shrink-0 select-none items-center justify-center gap-1.5 rounded-md border border-transparent bg-primary bg-clip-padding px-2.5 text-sm font-medium whitespace-nowrap text-primary-foreground transition-all outline-none hover:bg-primary/80 focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50 active:not-aria-[haspopup]:translate-y-px disabled:pointer-events-none disabled:opacity-50 aria-disabled:pointer-events-none aria-disabled:opacity-50 [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4",
    "kit-attachment":
      "relative flex w-fit max-w-full min-w-0 shrink-0 flex-wrap border bg-card text-card-foreground transition-colors focus-within:ring-1 focus-within:ring-ring/50 has-[>a,>button]:hover:bg-muted/50 data-[state=error]:border-destructive/30 data-[state=idle]:border-dashed data-[state=processing]:animate-pulse data-[state=uploading]:animate-pulse",
    "kit-attachment-size-default":
      "gap-2 text-sm [&:has(>.kit-attachment-content)]:px-2.5 [&:has(>.kit-attachment-content)]:py-2 [&:has(>.kit-attachment-media)]:p-2",
    "kit-attachment-size-sm":
      "gap-2.5 text-xs [&:has(>.kit-attachment-content)]:px-2 [&:has(>.kit-attachment-content)]:py-1.5 [&:has(>.kit-attachment-media)]:p-1.5 [&>.kit-attachment-media]:w-8",
    "kit-attachment-size-xs":
      "gap-1.5 rounded-lg text-xs [&:has(>.kit-attachment-content)]:px-1.5 [&:has(>.kit-attachment-content)]:py-1 [&:has(>.kit-attachment-media)]:p-1 [&>.kit-attachment-media]:w-7 [&>.kit-attachment-media]:rounded-md",
    "kit-attachment-orientation-horizontal": "min-w-40 items-center",
    "kit-attachment-orientation-vertical":
      "w-24 flex-col [&>.kit-attachment-content]:px-1 [&>.kit-attachment-media]:w-full",
    "kit-attachment-media":
      "relative flex aspect-square w-10 shrink-0 items-center justify-center overflow-hidden rounded-lg bg-muted text-foreground [&_svg]:pointer-events-none [&_svg:not([class*='size-'])]:size-4",
    "kit-attachment-content": "max-w-full min-w-0 flex-1 leading-tight",
    "kit-attachment-title": "block max-w-full min-w-0 truncate font-medium",
    "kit-attachment-description":
      "mt-0.5 block max-w-full min-w-0 truncate text-xs text-muted-foreground",
    "kit-bubble":
      "w-fit max-w-[min(42rem,85%)] rounded-2xl bg-primary px-4 py-3 text-sm leading-relaxed text-primary-foreground data-[align=end]:ml-auto data-[variant=secondary]:bg-secondary data-[variant=secondary]:text-secondary-foreground data-[variant=muted]:bg-muted data-[variant=muted]:text-muted-foreground data-[variant=tinted]:bg-accent data-[variant=tinted]:text-accent-foreground data-[variant=outline]:border data-[variant=outline]:border-border data-[variant=outline]:bg-background data-[variant=outline]:text-foreground data-[variant=ghost]:bg-transparent data-[variant=ghost]:text-foreground data-[variant=destructive]:bg-destructive data-[variant=destructive]:text-white",
    "kit-code-block":
      "relative flex w-full min-w-0 flex-col overflow-hidden rounded-lg border border-input text-sm text-foreground has-[>.kit-code-block-content:focus-visible]:border-ring has-[>.kit-code-block-content:focus-visible]:ring-[3px] has-[>.kit-code-block-content:focus-visible]:ring-ring/50",
    "kit-code-block-destructive": "border-destructive/30 text-destructive",
    "kit-code-block-sm":
      "rounded-lg text-xs [&_.kit-code-block-content]:px-3 [&_.kit-code-block-content]:py-3",
    "kit-code-block-content":
      "min-h-0 min-w-0 overflow-auto px-4 py-4 text-start font-mono leading-relaxed outline-none",
    "kit-code-block-line": "relative block min-h-lh",
    "kit-code-block-line-highlighted": "bg-muted",
    "kit-code-block-line-added": "bg-muted",
    "kit-code-block-line-removed": "bg-destructive/10 text-destructive",
    "kit-marker":
      "relative flex min-h-4 w-full items-center gap-2 text-left text-sm text-muted-foreground [&_a]:underline [&_a]:underline-offset-3 [&_a]:hover:text-foreground [&_svg:not([class*='size-'])]:size-4",
    "kit-marker-separator":
      "before:mr-1 before:h-px before:min-w-0 before:flex-1 before:bg-border after:ml-1 after:h-px after:min-w-0 after:flex-1 after:bg-border",
    "kit-marker-border": "border-b border-border pb-2",
    "kit-marker-content": "min-w-0 wrap-break-word",
    "kit-message": "flex w-full data-[align=end]:justify-end data-[align=start]:justify-start",
    "kit-message-body":
      "max-w-[min(42rem,85%)] rounded-2xl bg-muted px-4 py-3 text-sm leading-relaxed text-foreground data-[align=end]:bg-primary data-[align=end]:text-primary-foreground",
    "kit-message-scroller":
      "flex max-h-80 min-h-36 flex-col gap-3 overflow-y-auto rounded-lg border border-border bg-background p-4 text-sm text-foreground",
    "kit-questionnaire":
      "grid w-full max-w-lg gap-4 rounded-xl border border-border bg-card p-6 text-sm text-card-foreground shadow-sm",
    "kit-questionnaire-title": "text-base font-semibold leading-none",
    "kit-questionnaire-choice":
      "flex items-center gap-2 rounded-md border border-border bg-background px-3 py-2 text-sm transition-colors hover:bg-accent hover:text-accent-foreground",
    "kit-trace":
      "grid gap-2 rounded-lg border border-border bg-muted/50 p-4 font-mono text-xs text-muted-foreground",
    "kit-trace-line":
      "block border-l-2 border-border py-1 pl-3 data-[status=running]:border-primary data-[status=running]:text-foreground data-[status=pending]:text-muted-foreground data-[status=error]:border-destructive data-[status=error]:text-destructive",
  },
}));

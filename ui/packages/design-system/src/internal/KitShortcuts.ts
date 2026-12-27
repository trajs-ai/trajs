export const KitShortcuts = {
  "kit-gallery": "min-h-screen bg-background p-8 text-foreground",
  "kit-gallery-grid": "grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3",
  "kit-gallery-card":
    "grid content-start gap-3 rounded-lg border border-border bg-card p-4 text-card-foreground shadow-sm",
  "kit-gallery-title": "text-2xl font-semibold tracking-tight",
  "kit-gallery-description": "mb-6 text-sm text-muted-foreground",
  "kit-gallery-label": "text-sm font-semibold",
  "kit-gallery-actions": "flex justify-end gap-2",
  "kit-gallery-choice": "flex items-center gap-2 text-sm",
  "kit-button-outline":
    "inline-flex h-9 items-center justify-center rounded-md border border-input bg-background px-4 text-sm font-medium hover:bg-accent hover:text-accent-foreground focus-visible:ring-2 focus-visible:ring-ring",
  "kit-button-destructive":
    "inline-flex h-9 items-center justify-center rounded-md bg-destructive px-4 text-sm font-medium text-white hover:bg-destructive/90 focus-visible:ring-2 focus-visible:ring-destructive/30",
  "kit-accordion": "grid gap-2",
  "kit-accordion-item": "border-b border-border",
  "kit-accordion-header": "flex",
  "kit-accordion-trigger":
    "flex flex-1 items-center justify-between py-4 text-sm font-medium transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:pointer-events-none disabled:opacity-50",
  "kit-accordion-panel": "overflow-hidden pb-4 text-sm text-muted-foreground",
  "kit-alert-dialog": "fixed inset-0 z-50 grid place-items-center p-4",
  "kit-alert-dialog-trigger":
    "inline-flex h-9 items-center justify-center rounded-md border border-input bg-background px-4 text-sm font-medium hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring",
  "kit-alert-dialog-backdrop": "fixed inset-0 bg-black/50",
  "kit-alert-dialog-popup":
    "relative z-50 grid w-full max-w-lg gap-4 rounded-lg border border-border bg-background p-6 text-foreground shadow-lg",
  "kit-autocomplete": "relative grid gap-2",
  "kit-autocomplete-input":
    "h-9 w-full rounded-md border border-input bg-background px-3 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring",
  "kit-autocomplete-list":
    "absolute top-full z-50 mt-1 max-h-60 w-full overflow-auto rounded-md border border-border bg-popover p-1 text-popover-foreground shadow-md",
  "kit-autocomplete-item":
    "flex cursor-default items-center rounded-sm px-2 py-1.5 text-sm outline-none data-[highlighted]:bg-accent data-[highlighted]:text-accent-foreground data-[disabled]:opacity-50",
  "kit-avatar": "relative flex size-10 shrink-0 overflow-hidden rounded-full bg-muted",
  "kit-avatar-image": "aspect-square size-full object-cover",
  "kit-avatar-fallback":
    "flex size-full items-center justify-center rounded-full bg-muted text-sm font-medium text-muted-foreground",
  "kit-button":
    "inline-flex h-9 shrink-0 items-center justify-center gap-2 rounded-md bg-primary px-4 text-sm font-medium whitespace-nowrap text-primary-foreground transition-colors outline-none hover:bg-primary/90 focus-visible:ring-2 focus-visible:ring-ring disabled:pointer-events-none disabled:opacity-50 aria-disabled:pointer-events-none aria-disabled:opacity-50",
  "kit-calendar": "grid gap-4 rounded-lg border border-border bg-card p-3 text-card-foreground",
  "kit-calendar-heading": "flex items-center justify-between px-1 text-sm font-medium",
  "kit-calendar-grid": "w-full border-collapse",
  "kit-calendar-weekday": "h-8 w-8 text-center text-xs font-normal text-muted-foreground",
  "kit-calendar-day":
    "inline-flex size-8 items-center justify-center rounded-md text-sm transition-colors hover:bg-accent hover:text-accent-foreground data-[selected]:bg-primary data-[selected]:text-primary-foreground data-[today]:border data-[today]:border-border data-[disabled]:opacity-40",
  "kit-checkbox":
    "inline-flex size-4 shrink-0 items-center justify-center rounded-[4px] border border-primary outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:pointer-events-none disabled:opacity-50 data-[checked]:bg-primary data-[checked]:text-primary-foreground data-[indeterminate]:bg-primary data-[indeterminate]:text-primary-foreground",
  "kit-checkbox-indicator": "text-current",
  "kit-checkbox-group": "grid gap-3",
  "kit-collapsible": "w-full",
  "kit-collapsible-trigger": "inline-flex items-center gap-2 text-sm font-medium hover:underline",
  "kit-collapsible-panel": "overflow-hidden text-sm text-muted-foreground",
  "kit-combobox": "relative grid gap-2",
  "kit-combobox-input":
    "h-9 w-full rounded-md border border-input bg-background px-3 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring",
  "kit-combobox-list":
    "absolute top-full z-50 mt-1 max-h-60 w-full overflow-auto rounded-md border border-border bg-popover p-1 text-popover-foreground shadow-md",
  "kit-combobox-item":
    "flex cursor-default items-center rounded-sm px-2 py-1.5 text-sm data-[highlighted]:bg-accent data-[highlighted]:text-accent-foreground data-[disabled]:opacity-50",
  "kit-context-menu": "relative",
  "kit-context-menu-popup":
    "z-50 min-w-32 rounded-md border border-border bg-popover p-1 text-popover-foreground shadow-md",
  "kit-context-menu-item":
    "relative flex cursor-default select-none items-center rounded-sm px-2 py-1.5 text-sm outline-none data-[highlighted]:bg-accent data-[highlighted]:text-accent-foreground data-[disabled]:pointer-events-none data-[disabled]:opacity-50",
  "kit-date-field":
    "inline-flex min-w-0 items-center gap-1 rounded-md border border-input bg-background px-3 py-2 text-sm outline-none focus-within:ring-2 focus-within:ring-ring",
  "kit-date-field-segment":
    "rounded-sm px-0.5 outline-none focus:bg-accent focus:text-accent-foreground",
  "kit-date-picker": "relative inline-grid gap-2",
  "kit-date-picker-trigger":
    "inline-flex h-9 items-center justify-between gap-2 rounded-md border border-input bg-background px-3 text-sm outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring",
  "kit-date-picker-popup":
    "z-50 rounded-lg border border-border bg-popover p-3 text-popover-foreground shadow-md",
  "kit-dialog-trigger":
    "inline-flex h-9 items-center justify-center rounded-md border border-input bg-background px-4 text-sm font-medium hover:bg-accent hover:text-accent-foreground focus-visible:ring-2 focus-visible:ring-ring",
  "kit-dialog": "contents",
  "kit-dialog-backdrop": "fixed inset-0 z-50 bg-black/50 data-[starting-style]:opacity-0",
  "kit-dialog-viewport": "fixed inset-0 z-50 grid place-items-center overflow-y-auto p-4",
  "kit-dialog-popup":
    "relative grid w-full max-w-lg gap-4 rounded-lg border border-border bg-background p-6 text-foreground shadow-lg outline-none data-[starting-style]:scale-95 data-[starting-style]:opacity-0",
  "kit-dialog-title": "text-lg font-semibold leading-none tracking-tight",
  "kit-dialog-description": "text-sm text-muted-foreground",
  "kit-dialog-close":
    "absolute right-4 top-4 rounded-sm opacity-70 hover:opacity-100 focus-visible:ring-2 focus-visible:ring-ring",
  "kit-direction-provider": "font-sans text-foreground",
  "kit-drawer": "contents",
  "kit-drawer-popup":
    "fixed z-50 flex flex-col gap-4 border border-border bg-background p-6 text-foreground shadow-lg data-[side=bottom]:inset-x-0 data-[side=bottom]:bottom-0 data-[side=bottom]:rounded-t-xl data-[side=top]:inset-x-0 data-[side=top]:top-0 data-[side=top]:rounded-b-xl data-[side=left]:inset-y-0 data-[side=left]:left-0 data-[side=left]:w-3/4 data-[side=left]:rounded-r-xl data-[side=right]:inset-y-0 data-[side=right]:right-0 data-[side=right]:w-3/4 data-[side=right]:rounded-l-xl",
  "kit-field": "grid gap-2",
  "kit-field-label": "text-sm font-medium leading-none",
  "kit-field-control":
    "outline-none focus-visible:ring-2 focus-visible:ring-ring aria-[invalid=true]:border-destructive",
  "kit-field-description": "text-sm text-muted-foreground",
  "kit-field-error": "text-sm font-medium text-destructive",
  "kit-fieldset": "grid gap-4 rounded-lg border border-border p-4",
  "kit-fieldset-legend": "px-1 text-sm font-medium",
  "kit-file-drop":
    "grid min-h-32 place-items-center rounded-lg border border-dashed border-input bg-muted/30 p-6 text-center text-sm text-muted-foreground transition-colors data-[dragging]:border-primary data-[dragging]:bg-accent",
  "kit-file-drop-trigger":
    "inline-flex h-9 items-center rounded-md bg-primary px-4 text-sm font-medium text-primary-foreground hover:bg-primary/90",
  "kit-form": "grid gap-5",
  "kit-input":
    "h-9 w-full min-w-0 rounded-md border border-input bg-transparent px-3 py-1 text-sm shadow-xs outline-none transition-[color,box-shadow] placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/50 disabled:pointer-events-none disabled:opacity-50 aria-[invalid=true]:border-destructive aria-[invalid=true]:ring-2 aria-[invalid=true]:ring-destructive/20",
  "kit-menu": "relative",
  "kit-menu-popup":
    "z-50 min-w-32 rounded-md border border-border bg-popover p-1 text-popover-foreground shadow-md",
  "kit-menu-item":
    "relative flex cursor-default select-none items-center rounded-sm px-2 py-1.5 text-sm outline-none data-[highlighted]:bg-accent data-[highlighted]:text-accent-foreground data-[disabled]:pointer-events-none data-[disabled]:opacity-50",
  "kit-menubar": "flex h-9 items-center gap-1 rounded-md border border-border bg-background p-1",
  "kit-menubar-item":
    "inline-flex items-center rounded-sm px-3 py-1 text-sm font-medium outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring data-[open]:bg-accent",
  "kit-meter": "grid gap-2",
  "kit-meter-track": "relative h-2 w-full overflow-hidden rounded-full bg-secondary",
  "kit-meter-indicator": "h-full rounded-full bg-primary transition-[width]",
  "kit-navigation-links": "flex items-center gap-4",
  "kit-navigation-link":
    "text-sm font-medium text-muted-foreground transition-colors hover:text-foreground data-[active]:text-foreground",
  "kit-navigation-menu": "relative flex items-center gap-1",
  "kit-navigation-menu-trigger":
    "inline-flex h-9 items-center rounded-md px-3 text-sm font-medium hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring",
  "kit-navigation-menu-popup":
    "z-50 min-w-48 rounded-md border border-border bg-popover p-2 text-popover-foreground shadow-md",
  "kit-number-field": "inline-flex h-9 items-center rounded-md border border-input bg-background",
  "kit-number-field-input": "h-full w-20 bg-transparent px-3 text-sm outline-none",
  "kit-number-field-stepper":
    "inline-flex size-8 items-center justify-center text-muted-foreground hover:bg-accent hover:text-foreground",
  "kit-otp-field": "flex items-center gap-2",
  "kit-otp-field-root": "flex items-center gap-2",
  "kit-otp-field-slot":
    "size-10 rounded-md border border-input bg-background text-center text-lg font-medium outline-none focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring",
  "kit-popover-popup":
    "z-50 w-72 rounded-md border border-border bg-popover p-4 text-popover-foreground shadow-md outline-none",
  "kit-popover": "contents",
  "kit-preview-card-popup":
    "z-50 w-64 rounded-md border border-border bg-popover p-4 text-popover-foreground shadow-md",
  "kit-preview-card": "contents",
  "kit-progress": "grid gap-2",
  "kit-progress-track": "relative h-2 w-full overflow-hidden rounded-full bg-secondary",
  "kit-progress-indicator": "h-full rounded-full bg-primary transition-[width]",
  "kit-radio-group": "grid gap-3",
  "kit-radio":
    "inline-flex size-4 items-center justify-center rounded-full border border-primary text-primary outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50 data-[checked]:bg-primary data-[checked]:text-primary-foreground",
  "kit-radio-indicator": "size-2 rounded-full bg-current",
  "kit-range-calendar":
    "grid gap-4 rounded-lg border border-border bg-card p-3 text-card-foreground",
  "kit-scroll-area": "relative overflow-hidden",
  "kit-scroll-area-viewport":
    "size-full overflow-auto rounded-[inherit] outline-none focus-visible:ring-2 focus-visible:ring-ring",
  "kit-scroll-area-scrollbar":
    "flex touch-none select-none p-0.5 data-[orientation=vertical]:w-2.5 data-[orientation=horizontal]:h-2.5",
  "kit-scroll-area-thumb": "relative flex-1 rounded-full bg-border",
  "kit-select": "relative inline-grid min-w-40",
  "kit-select-trigger":
    "inline-flex h-9 items-center justify-between gap-2 rounded-md border border-input bg-background px-3 text-sm outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring",
  "kit-select-popup":
    "z-50 max-h-72 min-w-32 overflow-auto rounded-md border border-border bg-popover p-1 text-popover-foreground shadow-md",
  "kit-select-item":
    "relative flex cursor-default select-none items-center rounded-sm py-1.5 pl-2 pr-8 text-sm outline-none data-[highlighted]:bg-accent data-[highlighted]:text-accent-foreground data-[disabled]:pointer-events-none data-[disabled]:opacity-50",
  "kit-separator":
    "shrink-0 bg-border data-[orientation=horizontal]:h-px data-[orientation=horizontal]:w-full data-[orientation=vertical]:h-full data-[orientation=vertical]:w-px",
  "kit-slider": "relative flex w-full touch-none select-none items-center",
  "kit-slider-track": "relative h-2 w-full grow overflow-hidden rounded-full bg-secondary",
  "kit-slider-indicator": "absolute h-full bg-primary",
  "kit-slider-thumb":
    "block size-4 rounded-full border border-primary bg-background shadow ring-offset-background focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:pointer-events-none disabled:opacity-50",
  "kit-sortable-group": "flex gap-3",
  "kit-sortable-list": "grid gap-2",
  "kit-sortable-item":
    "rounded-md border border-border bg-card p-3 text-sm shadow-xs data-[dragging]:opacity-50",
  "kit-switch":
    "inline-flex h-5 w-9 shrink-0 cursor-pointer items-center rounded-full border-2 border-transparent bg-input transition-colors outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-50 data-[checked]:bg-primary",
  "kit-switch-thumb":
    "pointer-events-none block size-4 rounded-full bg-background shadow transition-transform data-[checked]:translate-x-4",
  "kit-tabs": "grid gap-3",
  "kit-tabs-list":
    "inline-flex h-9 w-fit items-center justify-center rounded-md bg-muted p-1 text-muted-foreground",
  "kit-tabs-tab":
    "inline-flex items-center justify-center rounded-sm px-3 py-1 text-sm font-medium transition-all outline-none focus-visible:ring-2 focus-visible:ring-ring data-[selected]:bg-background data-[selected]:text-foreground data-[selected]:shadow-sm",
  "kit-tabs-panel":
    "mt-2 text-sm text-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring",
  "kit-time-field":
    "inline-flex min-w-0 items-center gap-1 rounded-md border border-input bg-background px-3 py-2 text-sm outline-none focus-within:ring-2 focus-within:ring-ring",
  "kit-toast-viewport":
    "fixed right-4 top-4 z-[100] flex w-full max-w-sm flex-col gap-2 outline-none",
  "kit-toaster": "fixed right-4 top-4 z-[100] flex w-full max-w-sm flex-col gap-2 outline-none",
  "kit-toast":
    "relative grid gap-1 rounded-lg border border-border bg-background p-4 text-foreground shadow-lg data-[state=closed]:animate-out data-[state=open]:animate-in",
  "kit-toast-title": "text-sm font-semibold",
  "kit-toast-description": "text-sm text-muted-foreground",
  "kit-toast-action":
    "inline-flex h-8 items-center rounded-md border border-input px-3 text-xs font-medium hover:bg-accent",
  "kit-toast-close":
    "absolute right-2 top-2 rounded-sm p-1 text-muted-foreground hover:text-foreground",
  "kit-toggle":
    "inline-flex h-9 items-center justify-center rounded-md px-3 text-sm font-medium transition-colors hover:bg-muted hover:text-muted-foreground focus-visible:ring-2 focus-visible:ring-ring data-[pressed]:bg-accent data-[pressed]:text-accent-foreground disabled:pointer-events-none disabled:opacity-50",
  "kit-toggle-group": "inline-flex items-center gap-1",
  "kit-toolbar": "flex h-10 items-center gap-1 rounded-md border border-border bg-background p-1",
  "kit-toolbar-item":
    "inline-flex items-center justify-center rounded-sm px-2 py-1 text-sm hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring",
  "kit-tooltip-popup":
    "z-50 rounded-md bg-primary px-3 py-1.5 text-xs text-primary-foreground shadow-md",
  "kit-tooltip": "contents",
  "kit-virtual-grid": "relative overflow-auto",
  "kit-virtual-list": "relative overflow-auto",
} as const;

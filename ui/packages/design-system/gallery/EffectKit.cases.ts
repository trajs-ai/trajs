import { Button, Input, Separator } from "@trajs/design-system";
import { Schema } from "effect";
import { Html } from "effect/ui/html";
import { Case } from "effect/ui/testing";

const EffectKitGallery = Html.component({
  name: "EffectKit",
  props: Schema.Struct({}),
  model: Schema.Struct({}),
  message: Schema.Never,
}).make({
  init: () => ({}),
  update: ($) => $.model,
  view: (h) =>
    h.main.class("kit-gallery").children(
      h.header.children(
        h.h1.class("kit-gallery-title").children("Effect UI kit"),
        h.p.class("kit-gallery-description").children("Base component styles"),
      ),
      h.div
        .class(
          "hidden kit-accordion kit-alert-dialog kit-autocomplete kit-avatar kit-button kit-calendar kit-checkbox kit-checkbox-group kit-collapsible kit-combobox kit-context-menu kit-date-field kit-date-picker kit-dialog kit-direction-provider kit-drawer kit-field kit-fieldset kit-file-drop kit-form kit-input kit-menu kit-menubar kit-meter kit-navigation-links kit-navigation-menu kit-number-field kit-otp-field kit-popover kit-preview-card kit-progress kit-radio-group kit-range-calendar kit-scroll-area kit-select kit-separator kit-slider kit-sortable-group kit-sortable-list kit-switch kit-tabs kit-time-field kit-toaster kit-toggle kit-toggle-group kit-toolbar kit-tooltip kit-virtual-grid kit-virtual-list",
        )
        .attr("aria-hidden", "true"),
      h.section.class("kit-gallery-grid").children(
        h.article
          .class("kit-gallery-card")
          .children(
            h.h2.class("kit-gallery-label").children("Accordion"),
            h.div
              .class("kit-accordion")
              .children(
                h.div
                  .class("kit-accordion-item")
                  .children(
                    h.h3
                      .class("kit-accordion-header")
                      .children(
                        h.button.class("kit-accordion-trigger").children("Account details"),
                      ),
                    h.div
                      .class("kit-accordion-panel")
                      .children("Manage your profile and preferences."),
                  ),
              ),
          ),
        h.article
          .class("kit-gallery-card")
          .children(
            h.h2.class("kit-gallery-label").children("AlertDialog"),
            h.div
              .class("kit-dialog-popup")
              .children(
                h.h3.class("kit-dialog-title").children("Delete project?"),
                h.p.class("kit-dialog-description").children("This action cannot be undone."),
                h.div
                  .class("kit-gallery-actions")
                  .children(
                    h.button.class("kit-button-outline").children("Cancel"),
                    h.button.class("kit-button-destructive").children("Delete"),
                  ),
              ),
          ),
        h.article
          .class("kit-gallery-card")
          .children(
            h.h2.class("kit-gallery-label").children("Autocomplete / Combobox"),
            h.div
              .class("kit-gallery-control")
              .children(
                h.input.class("kit-autocomplete-input").attr("placeholder", "Search frameworks"),
                h.div
                  .class("kit-autocomplete-list")
                  .children(
                    h.div
                      .class("kit-autocomplete-item")
                      .attr("data-highlighted", "")
                      .children("Effect"),
                    h.div.class("kit-combobox-item").children("React"),
                  ),
              ),
          ),
        h.article
          .class("kit-gallery-card")
          .children(
            h.h2.class("kit-gallery-label").children("Avatar"),
            h.div.class("kit-avatar").children(h.span.class("kit-avatar-fallback").children("EW")),
          ),
        h.article
          .class("kit-gallery-card")
          .children(
            h.h2.class("kit-gallery-label").children("Button"),
            Button(h, { props: {} }).class("kit-button").children("Save changes"),
          ),
        h.article
          .class("kit-gallery-card")
          .children(
            h.h2.class("kit-gallery-label").children("Calendar / RangeCalendar"),
            h.div
              .class("kit-calendar")
              .children(
                h.div.class("kit-calendar-heading").children("December 2026"),
                h.table
                  .class("kit-calendar-grid")
                  .children(
                    h.tbody.children(
                      h.tr.children(
                        h.td.children(h.button.class("kit-calendar-day").children("21")),
                        h.td.children(
                          h.button
                            .class("kit-calendar-day")
                            .attr("data-selected", "")
                            .children("22"),
                        ),
                        h.td.children(
                          h.button
                            .class("kit-calendar-day")
                            .attr("data-selected", "")
                            .children("23"),
                        ),
                      ),
                    ),
                  ),
              ),
          ),
        h.article
          .class("kit-gallery-card")
          .children(
            h.h2.class("kit-gallery-label").children("Checkbox / CheckboxGroup"),
            h.div
              .class("kit-checkbox-group")
              .children(
                h.label
                  .class("kit-gallery-choice")
                  .children(
                    h.button.class("kit-checkbox").attr("data-checked", "").children("✓"),
                    " Email updates",
                  ),
                h.label
                  .class("kit-gallery-choice")
                  .children(h.button.class("kit-checkbox").children(" "), " Product news"),
              ),
          ),
        h.article
          .class("kit-gallery-card")
          .children(
            h.h2.class("kit-gallery-label").children("Collapsible"),
            h.div
              .class("kit-collapsible")
              .children(
                h.button.class("kit-collapsible-trigger").children("View details"),
                h.div.class("kit-collapsible-panel").children("Additional information"),
              ),
          ),
        h.article
          .class("kit-gallery-card")
          .children(
            h.h2.class("kit-gallery-label").children("ContextMenu / Menu"),
            h.div
              .class("kit-menu-popup")
              .children(
                h.div.class("kit-menu-item").children("Open"),
                h.div.class("kit-menu-item").attr("data-highlighted", "").children("Rename"),
                h.div.class("kit-menu-item").attr("data-disabled", "").children("Archive"),
              ),
          ),
        h.article
          .class("kit-gallery-card")
          .children(
            h.h2.class("kit-gallery-label").children("DateField / TimeField"),
            h.div.class("kit-date-field").children("12 / 27 / 2026"),
            h.div.class("kit-time-field").children("09 : 30 AM"),
          ),
        h.article
          .class("kit-gallery-card")
          .children(
            h.h2.class("kit-gallery-label").children("DatePicker"),
            h.button.class("kit-date-picker-trigger").children("Dec 27, 2026"),
          ),
        h.article
          .class("kit-gallery-card")
          .children(
            h.h2.class("kit-gallery-label").children("Dialog / Drawer / Popover"),
            h.div
              .class("kit-dialog-popup")
              .children(
                h.h3.class("kit-dialog-title").children("Profile settings"),
                h.p.class("kit-dialog-description").children("Update your account information."),
              ),
          ),
        h.article
          .class("kit-gallery-card")
          .children(
            h.h2.class("kit-gallery-label").children("DirectionProvider"),
            h.p
              .class("kit-direction-provider")
              .children("Text follows the current reading direction."),
          ),
        h.article.class("kit-gallery-card").children(
          h.h2.class("kit-gallery-label").children("Field / Fieldset / Form"),
          h.fieldset.class("kit-fieldset").children(
            h.legend.class("kit-fieldset-legend").children("Contact"),
            h.label.class("kit-field").children(
              h.span.class("kit-field-label").children("Email"),
              Input(h, { props: { value: "" } })
                .class("kit-input")
                .attr("type", "email")
                .attr("placeholder", "you@example.com"),
              h.span.class("kit-field-description").children("Used for account updates."),
            ),
          ),
        ),
        h.article
          .class("kit-gallery-card")
          .children(
            h.h2.class("kit-gallery-label").children("FileDrop"),
            h.div
              .class("kit-file-drop")
              .children(
                h.p.children("Drop files here or browse"),
                h.button.class("kit-file-drop-trigger").children("Choose files"),
              ),
          ),
        h.article
          .class("kit-gallery-card")
          .children(
            h.h2.class("kit-gallery-label").children("Input / NumberField / OTPField"),
            h.input.class("kit-input").attr("placeholder", "Name"),
            h.div
              .class("kit-number-field")
              .children(
                h.button.class("kit-number-field-stepper").children("−"),
                h.input.class("kit-number-field-input").attr("value", "3"),
                h.button.class("kit-number-field-stepper").children("+"),
              ),
            h.div
              .class("kit-otp-field")
              .children(
                h.input.class("kit-otp-field-slot").attr("value", "4"),
                h.input.class("kit-otp-field-slot").attr("value", "8"),
                h.input.class("kit-otp-field-slot").attr("placeholder", "•"),
              ),
          ),
        h.article
          .class("kit-gallery-card")
          .children(
            h.h2.class("kit-gallery-label").children("Menubar / Toolbar"),
            h.div
              .class("kit-menubar")
              .children(
                h.button.class("kit-menubar-item").children("File"),
                h.button.class("kit-menubar-item").children("Edit"),
              ),
            h.div
              .class("kit-toolbar")
              .children(
                h.button.class("kit-toolbar-item").children("B"),
                h.button.class("kit-toolbar-item").children("I"),
              ),
          ),
        h.article
          .class("kit-gallery-card")
          .children(
            h.h2.class("kit-gallery-label").children("NavigationLinks / NavigationMenu"),
            h.nav
              .class("kit-navigation-links")
              .children(
                h.a.class("kit-navigation-link").attr("data-active", "").children("Overview"),
                h.a.class("kit-navigation-link").children("Settings"),
              ),
            h.div
              .class("kit-navigation-menu")
              .children(
                h.button.class("kit-navigation-menu-trigger").children("Products"),
                h.div.class("kit-navigation-menu-popup").children("Explore the toolkit"),
              ),
          ),
        h.article
          .class("kit-gallery-card")
          .children(
            h.h2.class("kit-gallery-label").children("Meter / Progress"),
            h.div
              .class("kit-meter")
              .children(
                h.div.class("kit-meter-track").children(h.div.class("kit-meter-indicator w-2/3")),
              ),
            h.div
              .class("kit-progress")
              .children(
                h.div
                  .class("kit-progress-track")
                  .children(h.div.class("kit-progress-indicator w-1/2")),
              ),
          ),
        h.article
          .class("kit-gallery-card")
          .children(
            h.h2.class("kit-gallery-label").children("RadioGroup"),
            h.div
              .class("kit-radio-group")
              .children(
                h.label
                  .class("kit-gallery-choice")
                  .children(
                    h.button
                      .class("kit-radio")
                      .attr("data-checked", "")
                      .children(h.span.class("kit-radio-indicator")),
                    " Monthly",
                  ),
                h.label
                  .class("kit-gallery-choice")
                  .children(
                    h.button.class("kit-radio").children(h.span.class("kit-radio-indicator")),
                    " Yearly",
                  ),
              ),
          ),
        h.article
          .class("kit-gallery-card")
          .children(
            h.h2.class("kit-gallery-label").children("ScrollArea"),
            h.div
              .class("kit-scroll-area")
              .children(
                h.div.class("kit-scroll-area-viewport h-20").children("Scrollable content"),
                h.div
                  .class("kit-scroll-area-scrollbar")
                  .attr("data-orientation", "vertical")
                  .children(h.div.class("kit-scroll-area-thumb")),
              ),
          ),
        h.article
          .class("kit-gallery-card")
          .children(
            h.h2.class("kit-gallery-label").children("Select"),
            h.button.class("kit-select-trigger").children("Choose a plan", h.span.children("⌄")),
            h.div
              .class("kit-select-popup mt-2")
              .children(
                h.div.class("kit-select-item").attr("data-highlighted", "").children("Starter"),
                h.div.class("kit-select-item").children("Pro"),
              ),
          ),
        h.article
          .class("kit-gallery-card")
          .children(
            h.h2.class("kit-gallery-label").children("Separator"),
            h.p.children("Before"),
            Separator(h, { props: { orientation: "horizontal" } }).class("kit-separator"),
            h.p.children("After"),
          ),
        h.article
          .class("kit-gallery-card")
          .children(
            h.h2.class("kit-gallery-label").children("Slider"),
            h.div
              .class("kit-slider")
              .children(
                h.div
                  .class("kit-slider-track")
                  .children(
                    h.div.class("kit-slider-indicator w-2/3"),
                    h.div.class("kit-slider-thumb translate-x-20"),
                  ),
              ),
          ),
        h.article
          .class("kit-gallery-card")
          .children(
            h.h2.class("kit-gallery-label").children("SortableGroup / SortableList"),
            h.div
              .class("kit-sortable-group")
              .children(
                h.div
                  .class("kit-sortable-list")
                  .children(
                    h.div.class("kit-sortable-item").children("Design"),
                    h.div.class("kit-sortable-item").children("Build"),
                  ),
              ),
          ),
        h.article
          .class("kit-gallery-card")
          .children(
            h.h2.class("kit-gallery-label").children("Switch / Toggle / ToggleGroup"),
            h.button
              .class("kit-switch")
              .attr("data-checked", "")
              .children(h.span.class("kit-switch-thumb")),
            h.div
              .class("kit-toggle-group")
              .children(
                h.button.class("kit-toggle").attr("data-pressed", "").children("Bold"),
                h.button.class("kit-toggle").children("Italic"),
              ),
          ),
        h.article
          .class("kit-gallery-card")
          .children(
            h.h2.class("kit-gallery-label").children("Tabs"),
            h.div
              .class("kit-tabs")
              .children(
                h.div
                  .class("kit-tabs-list")
                  .children(
                    h.button.class("kit-tabs-tab").attr("data-selected", "").children("Overview"),
                    h.button.class("kit-tabs-tab").children("Activity"),
                  ),
                h.div.class("kit-tabs-panel").children("Project overview"),
              ),
          ),
        h.article
          .class("kit-gallery-card")
          .children(
            h.h2.class("kit-gallery-label").children("Toast / Toaster"),
            h.div
              .class("kit-toast")
              .children(
                h.button.class("kit-toast-close").children("×"),
                h.div.class("kit-toast-title").children("Changes saved"),
                h.div.class("kit-toast-description").children("Your preferences are up to date."),
                h.button.class("kit-toast-action").children("Undo"),
              ),
          ),
        h.article
          .class("kit-gallery-card")
          .children(
            h.h2.class("kit-gallery-label").children("Tooltip / PreviewCard"),
            h.button.class("kit-button-outline").children("Hover for details"),
            h.div.class("kit-tooltip-popup mt-2 w-fit").children("Helpful information"),
            h.div.class("kit-preview-card-popup mt-2").children("A preview of the linked item."),
          ),
        h.article
          .class("kit-gallery-card")
          .children(
            h.h2.class("kit-gallery-label").children("VirtualGrid / VirtualList"),
            h.div
              .class("kit-virtual-grid grid grid-cols-3 gap-2")
              .children(
                h.div.class("kit-sortable-item").children("A1"),
                h.div.class("kit-sortable-item").children("A2"),
                h.div.class("kit-sortable-item").children("A3"),
              ),
            h.div
              .class("kit-virtual-list mt-2 h-16")
              .children(h.div.class("kit-sortable-item").children("List item")),
          ),
      ),
    ),
});

export const EffectKitCases = Case.make(EffectKitGallery, {
  all: { props: {} },
});

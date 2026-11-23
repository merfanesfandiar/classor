# DESIGN.md — Classor design system

Source of truth for everything visual. Tokens are implemented in `packages/ui/src/tokens.css`
(Tailwind v4 `@theme`); this document defines them. **Change this file first, then the tokens.**
Utility names below refer to the Tailwind classes generated from those tokens.

The bar: a polished, warm, intelligent product that feels designed by a real team — the care of
Linear/Notion/Things, with a Persian personality of its own. Not a copy of any of them.

**Forbidden, always:** purple-to-blue gradient heroes; glassmorphism everywhere; identical rounded
cards with heavy shadows; emoji as icons; hero-plus-three-feature-cards layouts; meaningless
stock-style illustrations; walls of decorative text. If a screen looks like "AI-generated SaaS",
it is wrong.

---

## 1. Visual direction

### Direction A — «کاغذ و مرکب» (Paper & Ink) ✅ chosen

Warm ivory paper, warm ink text, one saffron accent used sparingly. Borders before shadows;
whitespace before decoration. The interface behaves like a beautiful notebook that happens to
be software.

- **Mood words:** warm, calm, literate, unhurried, human.
- **Why it fits students who study for hours:** warm low-glare surfaces reduce fatigue over long
  reading sessions; the paper metaphor matches the artifact (notes); saffron is culturally
  resonant without kitsch; a single quiet accent keeps attention on content, not chrome.

### Direction B — «لاجورد» (Lapis)

Cool porcelain whites, deep lapis-lazuli blue, crisp geometry and hairline rules. Nod to Persian
tilework through color alone.

- **Mood words:** precise, intelligent, cool, architectural.
- **Fit:** strong for a focus tool, but cool blue-heavy UIs read "generic SaaS" easily and feel
  colder over multi-hour reading. Lapis survives as our **info/focus color** inside Direction A.

### Direction C — «چراغ مطالعه» (Study Lamp)

Dark-first: warm charcoal everywhere, amber lamplight accents, intimate night-study atmosphere.

- **Mood words:** nocturnal, intimate, focused, cozy.
- **Fit:** lovely at 1 a.m., but dark-first makes daytime reading an afterthought — and light/dark
  must both be first-class. Its warmth is absorbed into A's dark mode instead.

**Decision: A.** It is the only direction where the _default_ experience is optimized for hours of
reading, and its dark mode ("warm ink", never blue-black) keeps the same personality after sunset.

## 2. Color system

Semantic tokens only — components never reference raw hex. Light = warm paper; dark = warm ink.
All ratios below were computed (WCAG relative luminance), not eyeballed. Text tokens meet **AA
(≥4.5:1)** on every surface they may sit on; functional borders meet ≥3:1.

### Surfaces & lines

| Token           | Light     | Dark      | Role                                                                  |
| --------------- | --------- | --------- | --------------------------------------------------------------------- |
| `background`    | `#FAF7F2` | `#171411` | Page background                                                       |
| `surface`       | `#FFFDF9` | `#201C17` | Cards, sheets, inputs                                                 |
| `surface-2`     | `#F1ECE2` | `#2A251E` | Secondary surface (sunken in light, raised in dark); skeletons, chips |
| `border`        | `#E4DED2` | `#3A342B` | Decorative hairlines (not sole indicators)                            |
| `border-strong` | `#978E7D` | `#6E6557` | Functional borders: inputs, controls (3.03:1 / 3.20:1 on background)  |

### Text

| Token               | Light     | Dark      | Contrast on background / surface / surface-2 (light → dark) |
| ------------------- | --------- | --------- | ----------------------------------------------------------- |
| `fg` (text-primary) | `#26221A` | `#EFE9DE` | 14.82 / 15.59 / 13.45 → 15.18 / 14.02 / 12.58               |
| `fg-secondary`      | `#5F584A` | `#B0A795` | 6.59 / 6.93 / 5.98 → 7.69 / 7.10 / 6.37                     |
| `fg-muted`          | `#6E6657` | `#99907F` | 5.31 / 5.58 / 4.82 → 5.81 / 5.36 / 4.81                     |

`fg-muted` is the floor — nothing lighter may carry text. Placeholders use `fg-muted`, never less.

### Accent & status

| Token          | Light     | Dark      | Role & verified contrast                                      |
| -------------- | --------- | --------- | ------------------------------------------------------------- |
| `accent`       | `#8A5800` | `#E9B44C` | Saffron for text/icons/links: 5.65/5.95/5.13 → 9.70/8.95/8.03 |
| `accent-fill`  | `#A16207` | `#E9B44C` | Primary button fill                                           |
| `on-accent`    | `#FFFFFF` | `#241A05` | Text on accent-fill: 4.92 → 9.06                              |
| `accent-soft`  | `#F5E8CC` | `#3A2E14` | Highlight backgrounds; `accent` on it: 4.98 → 7.02            |
| `info`         | `#2F5FA8` | `#93B7E8` | Lapis: links, info, **focus ring** (`focus` token aliases it) |
| `info-soft`    | `#E3EBF7` | `#1E2A3D` | Info on it: 5.26 → 7.00                                       |
| `success`      | `#2E6B34` | `#8CC98C` | Success text/icon; on `success-soft`: 5.44 → 7.24             |
| `success-soft` | `#E2F0E2` | `#1E3020` |                                                               |
| `warning`      | `#7A5A00` | `#E3B341` | Warning text/icon; on `warning-soft`: 5.62 → 7.03             |
| `warning-soft` | `#FBF0D2` | `#382C10` |                                                               |
| `danger`       | `#B3372B` | `#EF8A78` | Error text/icon; on `danger-soft`: 4.92 → 5.99                |
| `danger-fill`  | `#B3372B` | `#EF8A78` | Destructive button fill                                       |
| `on-danger`    | `#FFFFFF` | `#2B100B` | Text on danger-fill: 6.00 → (dark: dark text on light fill)   |
| `danger-soft`  | `#F9E4E0` | `#3D211C` |                                                               |

Rules:

- One accent. Saffron marks _the_ action and active state; it never decorates. No gradients on UI
  surfaces (a subtle paper-grain texture on marketing surfaces is the only allowed exception, later).
- Status colors appear as **text + soft background + icon**, never as color alone.
- Dark mode is not inverted light: fills brighten (saffron glows), surfaces stay warm, shadows
  deepen. Both modes are designed together, always.
- Theme: `class="dark"` on `<html>`; default follows `prefers-color-scheme`, user override
  persisted. No flash of wrong theme (inline script sets class before paint — nonce'd under CSP).

## 3. Typography

All fonts **self-hosted** (woff2, Arabic + Latin subsets), all open-source. No Google Fonts, ever.

| Role                     | Font                            | License | Why                                                                                                        |
| ------------------------ | ------------------------------- | ------- | ---------------------------------------------------------------------------------------------------------- |
| UI (`font-sans`)         | **Inter → Vazirmatn**           | OFL     | Inter renders Latin (English terms) with excellent small-size clarity; Persian falls through to Vazirmatn. |
| Reading (`font-reading`) | **Vazirmatn** (variable)        | OFL     | The workhorse: neutral, open, superb at long length; one consistent texture for mixed fa/en notes.         |
| Display (`font-display`) | **Estedad → Inter → Vazirmatn** | OFL     | Geometric, contemporary Persian display face — headings and brand get personality without noise.           |
| Mono (`font-mono`)       | **JetBrains Mono → Vazirmatn**  | OFL     | Code and formulas; Persian comments fall back to Vazirmatn.                                                |

Vazirmatn and Estedad are the two highest-quality open Persian families (active maintenance,
variable weights, proper Persian shaping). IRANSansX is not open-source — excluded.

### Scale (tokens in `tokens.css`)

| Token       | Size | Line height | Use                           |
| ----------- | ---- | ----------- | ----------------------------- |
| `text-xs`   | 12px | 1.6         | Captions, timestamps, meta    |
| `text-sm`   | 13px | 1.7         | Secondary UI, tables          |
| `text-base` | 16px | 1.8         | Default UI text               |
| `text-md`   | 18px | 1.8         | Emphasized UI, **notes body** |
| `text-lg`   | 20px | 1.7         | Section titles                |
| `text-xl`   | 24px | 1.6         | Page titles                   |
| `text-2xl`  | 30px | 1.5         | Display                       |
| `text-3xl`  | 38px | 1.35        | Brand/hero display            |

Weights: 400 body · 500 UI emphasis · 600 headings · 700 display. Persian script is cursive:
**never apply letter-spacing to Persian text**, never uppercase-transform it, never fake-bold
(variable font provides real weights).

### Notes reading style (top priority)

Dedicated style for the notes view (`font-reading`):

- Body **18px / line-height 2.0** — Persian needs taller leading than Latin defaults.
- Measure **max 680px** (~65–75 Persian characters), centered; paragraph spacing `1em`.
- Headings: Estedad 600, generous space above (2.5× below), numbered optionally.
- Formulas: display blocks, LTR-isolated, `1.15em`, scrollable on overflow — never shrink to fit.
- Whiteboard inserts: full-measure figures with hairline border and Persian caption (`text-sm`).
- AI-added elaborations: visually distinct callout (soft accent background + «توضیح افزوده» label)
  so students always know what the professor said vs. what Classor added.
- No justified text (Persian justification creates ugly gaps); `text-align: start`.

## 4. Layout & spacing

Tokens, not magic numbers. Tailwind's default 4px spacing scale is our scale:
`0, 1(4), 2(8), 3(12), 4(16), 5(20), 6(24), 8(32), 10(40), 12(48), 16(64), 20(80), 24(96)`.

| Scale     | Tokens                                                                                                                                                                                       |
| --------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Radius    | `rounded-sm` 6px (inputs, chips) · `md` 10px (buttons, cards) · `lg` 14px (sheets, dialogs) · `xl` 20px (feature panels) · `full` (avatars, pills)                                           |
| Elevation | `shadow-1` hairline lift (resting cards — prefer border alone) · `shadow-2` menus/popovers · `shadow-3` dialogs/sheets. Warm-tinted in light, deep in dark. **Never heavier than shadow-3.** |
| Grid      | 12 columns, 16px gutters mobile / 24px desktop. Breakpoints: 640 / 768 / 1024 / 1280.                                                                                                        |
| App shell | Navigation on the **start (right)** side; content fills the rest. Reading views center a single measure.                                                                                     |
| Density   | Comfortable by default (students, long sessions); compact variant only for data tables.                                                                                                      |

Cards: `surface` + `border` + `rounded-md`, **no shadow at rest**. Hierarchy comes from spacing and
type, not boxes-in-boxes. One level of nesting maximum.

## 5. RTL & bidi rules

- `<html lang="fa" dir="rtl">`. **CSS logical properties everywhere**: `ms-/me-/ps-/pe-`,
  `start/end`, `text-start`. Physical `left/right` only inside explicitly LTR-isolated embeds.
- Directional icons (chevrons, arrows, back/forward) mirror via `rtl:-scale-x-100`. **Never
  mirror:** clocks, checkmarks, media play/pause, question marks, logos.
- Mixed content: inline English terms, formulas, and code are wrapped in `<bdi>` (or
  `dir="ltr"` + `unicode-bidi: isolate`). Persian sentence punctuation must never jump into an
  LTR run. Numbers with units: isolate the whole quantity.
- Code blocks and KaTeX display blocks: `dir="ltr"`, `text-align: left`, horizontally scrollable.
- **Audio player timeline stays LTR** (time is a universal axis) — isolate the whole player
  transport; surrounding labels remain RTL.
- Arrow-key navigation follows **visual** direction (Radix handles this when `dir` is set).
- **Numerals: Persian digits (۰۱۲۳۴۵۶۷۸۹) in all UI display**, formatted via `Intl.NumberFormat("fa-IR")`
  at the presentation layer only. Data, inputs, code, formulas, URLs, and logs always use Latin
  digits. Never store Persian digits.
- **Dates: Jalali (هجری شمسی)** in the UI via `Intl.DateTimeFormat("fa-IR")` (Persian calendar);
  storage and APIs use ISO 8601 Gregorian.

## 6. Motion

Motion explains state and causality; it never decorates.

| Token             | Value                        | Use                               |
| ----------------- | ---------------------------- | --------------------------------- |
| `--duration-fast` | 120ms                        | Hover, press, toggles             |
| `--duration-base` | 200ms                        | Menus, popovers, tabs             |
| `--duration-slow` | 320ms                        | Dialogs, sheets, page transitions |
| `--ease-standard` | `cubic-bezier(0.2, 0, 0, 1)` | Most movement                     |
| `--ease-entrance` | `cubic-bezier(0, 0, 0.2, 1)` | Elements arriving                 |
| `--ease-exit`     | `cubic-bezier(0.4, 0, 1, 1)` | Elements leaving                  |

- Animate `transform`/`opacity` only. No layout animation, no springs, no bounce, no infinite
  loops except functional progress (processing shimmer, upload progress).
- Long-running jobs get calm, honest progress (stage names in Persian), never fake spinners.
- `prefers-reduced-motion: reduce` → duration tokens collapse to 0 (already in `tokens.css`);
  state changes remain visible via instant style change.

## 7. Components inventory

Every interactive component supports: **default, hover, focus-visible, active, disabled, loading,
error** (where meaningful). Loading keeps the component's width (no layout shift) and its label
(spinner beside text, never replacing it). Built on Radix primitives; visuals are ours.

| Group      | Components                                                                                                                                                                 |
| ---------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Actions    | Button (primary/secondary/ghost/danger; sm/md/lg), IconButton, Link                                                                                                        |
| Forms      | Input, Textarea, Select, Combobox, Checkbox, RadioGroup, Switch, Field (label+hint+error), FileDropzone                                                                    |
| Navigation | Sidebar, Tabs, Breadcrumb, Pagination, CommandMenu                                                                                                                         |
| Feedback   | Toast, Alert (info/success/warning/danger), Progress (determinate/indeterminate), Badge, Tooltip                                                                           |
| Overlay    | Dialog, Sheet (side/bottom), DropdownMenu, Popover                                                                                                                         |
| Data       | Table, List, Card, Avatar, Kbd, Separator                                                                                                                                  |
| Product    | AudioPlayer (LTR transport), UploadCard (per-file progress), JobStatus (stage timeline), NoteRenderer blocks: heading, paragraph, formula, callout, figure, AI-elaboration |

**First-class system states** (every list/view ships all three):

- **EmptyState** — one Lucide icon, short Persian title, one sentence, one action. Never a
  illustration wall. Example: «هنوز کلاسی ضبط نکرده‌ای» + «اولین ضبطت را بارگذاری کن».
- **Skeleton** — `surface-2` shapes matching final layout, gentle shimmer (disabled under
  reduced motion). Shown >200ms loads only; faster loads render directly.
- **ErrorState** — what happened (plain Persian) + what to do (retry/action) + muted request ID
  for support. Never internals.

## 8. Iconography

**Lucide** (ISC license), self-hosted via `lucide-react` (tree-shaken SVG — no CDN, no icon font).
One style: **1.5px stroke**, round caps/joins. Sizes 16 / 20 / 24 on a 24px grid; 20px default in
UI, 16px inline with text. Icons inherit `currentColor`. **No emoji as icons, ever** — including
in empty states, toasts, and marketing.

## 9. Accessibility

Target: **WCAG 2.2 AA**, verified in both themes.

- Keyboard: everything operable; visible `focus-visible` ring (2px `focus` token, 2px offset) —
  never `outline: none` without a replacement. Skip-to-content link first in tab order.
- Focus management: dialogs/sheets trap focus and restore it on close (Radix). Route changes
  move focus to the main heading. Toasts never steal focus.
- Touch targets ≥ **44×44px** (48 preferred on mobile); spacing prevents mis-taps.
- ARIA: landmarks (`banner/nav/main/contentinfo`); job status updates via `aria-live="polite"`;
  errors linked to fields with `aria-describedby`; icons decorative (`aria-hidden`) unless they
  are the only label (then `aria-label` in Persian).
- Screen readers: English fragments carry `lang="en"`; formulas expose readable alt text;
  `dir` changes are announced correctly by isolation, not by reading-order hacks.
- Color is never the only signal (icons/text accompany status colors). Contrast rules in §2 are
  enforced, not aspirational.

## 10. Voice & tone (UI copy)

Natural, friendly, clear Persian — written by a human, **never machine-translated**.

- Address the user as «شما» (warm-respectful); verbs concise and active. Short sentences.
- Calm and honest, especially about waiting and failure. No hype, no exclamation marks in
  product UI, no jargon («ترنسکریپت» → «پیاده‌سازی متن»), no blame.
- Errors: **what happened + what to do next**. «بارگذاری کامل نشد. اینترنتت را بررسی کن و دوباره
  بزن.» — never «خطای ۵۰۰» or «Something went wrong».
- Buttons name the action: «بارگذاری ضبط»، «ساخت جزوه» — not «تأیید» everywhere.
- Examples:

| ❌ Don't                        | ✅ Do                                            |
| ------------------------------- | ------------------------------------------------ |
| «پردازش با موفقیت انجام گردید.» | «جزوه‌ات آماده است.»                             |
| «خطا در احراز هویت»             | «ایمیل یا رمز عبور درست نیست.»                   |
| «لطفاً منتظر بمانید...»         | «داریم متن کلاس را پیاده می‌کنیم؛ حدود ۵ دقیقه.» |

**i18n:** every user-visible string lives in one central catalog (`apps/web/src/i18n/fa.ts`,
typed keys — created in Phase 1). No hardcoded strings in components. Numbers/dates formatted via
`Intl` `fa-IR` (Persian digits, Jalali dates). The catalog structure allows future locales, but
Persian is the only locale we design for now.

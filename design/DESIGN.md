---
version: alpha
name: SiteLM
description: Self-hosted, open-source website support chatbot and hybrid RAG platform.
colors:
  background: "#F8FAFC"
  surface: "#FFFFFF"
  subtle: "#EEF2F6"
  sidebar: "#F1F5F9"
  code: "#0F172A"
  border: "#D8E0EA"
  border-subtle: "#E2E8F0"
  foreground: "#0F172A"
  muted-foreground: "#475569"
  subtle-foreground: "#64748B"
  primary: "#1D4ED8"
  primary-foreground: "#FFFFFF"
  accent-text: "#1D4ED8"
  accent-soft: "#EBF2FF"
  accent-border: "#BFDBFE"
  success: "#0F766E"
  success-bg: "#E6F7F5"
  warning: "#B45309"
  warning-bg: "#FEF3C7"
  destructive: "#B91C1C"
  destructive-bg: "#FEE2E2"
typography:
  display:
    fontFamily: InterDisplay
    fontSize: 22px
    lineHeight: 28px
    fontWeight: 700
    letterSpacing: -0.02em
  heading:
    fontFamily: InterDisplay
    fontSize: 16px
    lineHeight: 22px
    fontWeight: 600
    letterSpacing: -0.01em
  body:
    fontFamily: Inter
    fontSize: 14px
    lineHeight: 21px
    fontWeight: 400
  mono:
    fontFamily: Menlo
    fontSize: 12px
    lineHeight: 19px
    fontWeight: 400
rounded:
  sm: 6px
  md: 8px
  lg: 10px
  xl: 12px
spacing:
  xs: 4px
  sm: 8px
  md: 16px
  lg: 24px
  xl: 32px
---

# SiteLM Design System

## Overview

SiteLM uses a Swiss-minimal architectural slate workspace designed for high-trust website documentation support, hybrid RAG inspection, and real-time human handoff. All product surfaces share semantic Light and Dark tokens synchronized with `design/sitelm.figcraft` and Tailwind CSS v4 CSS-first `@theme` variables.

## Colors

- Use a single authoritative Signal Cobalt primary accent (`#1D4ED8` Light, `#2563EB` Dark buttons, `#60A5FA` Dark text/links) so primary actions, active navigation, and clickable source citations share one unmistakable visual language.
- Reserve semantic status colors (`success`, `warning`, `destructive`) strictly for live runtime states (indexed/live, escalated/re-index warning, auth failure/destructive delete), always paired with text labels and icons rather than color alone.

## Themes

| Semantic Token | Light Mode | Dark Mode | WCAG AA Role |
| :--- | :--- | :--- | :--- |
| `bg/canvas` (`--color-background`) | `#F8FAFC` | `#0F141B` | Primary workspace canvas (no pure `#000000`) |
| `bg/surface` (`--color-surface`) | `#FFFFFF` | `#161D27` | Structured panels, tables, and modal sheets |
| `bg/subtle` (`--color-subtle`) | `#EEF2F6` | `#1E2734` | Table headers, secondary pills, skeleton fills |
| `bg/sidebar` (`--color-sidebar`) | `#F1F5F9` | `#121821` | Fixed 232px navigation rail |
| `border/default` (`--color-border`) | `#D8E0EA` | `#283546` | Primary 1px hairline structure |
| `text/primary` (`--color-foreground`) | `#0F172A` | `#F1F5F9` | High-contrast primary copy (> 13:1) |
| `text/secondary` (`--color-muted-foreground`) | `#475569` | `#B0C0D4` | Supporting descriptions (> 7:1) |
| `text/muted` (`--color-subtle-foreground`) | `#64748B` | `#8CA0B8` | Metadata and timestamps (> 4.7:1) |
| `accent/primary` (`--color-primary`) | `#1D4ED8` | `#2563EB` | Primary solid buttons with `#FFFFFF` text (> 4.6:1) |
| `accent/text` (`--color-accent-text`) | `#1D4ED8` | `#60A5FA` | Links, active nav text, citation pills (> 6.5:1) |
| `accent/soft` (`--color-accent-soft`) | `#EBF2FF` | `#172540` | Active nav tint and citation pill background |
| `status/success` (`--color-success`) | `#0F766E` | `#2DD4BF` | Live, indexed, grounded status |
| `status/warn` (`--color-warning`) | `#B45309` | `#FBBF24` | Escalation, partial crawl, re-index guardrail |
| `status/danger` (`--color-destructive`) | `#B91C1C` | `#F87171` | Auth failure, destructive confirmation, errors |

## Typography

- Apply `tabular-nums` (`font-variant-numeric: tabular-nums`) to all KPI figures, page counts, retrieval scores, and latency metrics so columns align vertically.
- Constrain long-form chat and documentation responses to 65–75 characters per line (`max-w-[760px]` on hosted public chat).
- Use monospace (`Menlo` / `JetBrains Mono`) strictly for code blocks, embed snippets, SHA-256 hashes, and API keys—never for general UI labels.

## Layout

- Use a fixed `232px` left navigation rail with `1px` hairline structural borders and split-pane workspaces for Live Inbox (3-pane), RAG Debugger (2-pane), and Appearance & Embed (2-pane).
- Collapse all multi-column panes to single-column layouts below `768px` and render the embedded widget as a full-height sheet on mobile viewports.

## Shapes

- Maintain a clear radius hierarchy: `12px` for floating widgets and modals, `10px` for workspace panels, `8px` for buttons and form inputs, `6px` for badges and citation pills, and `999px` for status pills and toggle switches.

## Components

- **Iconography:** Use the existing `lucide-react` icon package (`1.75px` stroke, `16px` nav / `14px` button / `22px` empty-state) and avoid custom hand-authored SVG icons unless an icon is unavailable.
- **Inputs & Validation:** Always render visible labels above inputs, `2px` focus rings on keyboard focus, and inline error copy directly below invalid fields (`aria-describedby`).
- **Appearance Sync:** All styling options on `/bots/:id/appearance` bind to the same configuration schema rendered by both the `<25KB` Shadow-DOM floating widget and `/chat/:botSlug`.
- **Touch Targets:** Minimum `40px` height on form inputs and `44px` minimum hit targets on mobile interactive controls.

## Do's and Don'ts

- **Do:** Pair status color dots/badges with plain sentence-case labels and Lucide icons.
- **Do:** Use skeleton shapes matching real component geometry during loading states.
- **Don't:** Use pure black (`#000000`), purple neon glows, drop-shadow SaaS card stacks, emojis as UI icons, ALL-CAPS eyebrow labels, or generic placeholder brands (e.g., "Acme", "John Doe").
- **Don't:** Remove keyboard focus rings or show form errors only in a detached toast without marking the offending field.

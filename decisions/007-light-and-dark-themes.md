# Decision: Light and dark themes, following the device

**Date:** 2026-12-07
**Owner:** Project team
**Surface / route:** Global theme
**Status:** accepted. Supersedes the dark-only part of `002-indigo-dark-only.md`. The indigo family and the no-gradient rules in 002 stay.

### Context

The app forced `data-theme="dark"`. People use it on campus PCs, laptops and phones, in daylight and at night, and the product owner asked for both themes. `brand.css` already defines every light and dark role, so the cost is in the switch and in the few screens that hardcode dark colours.

### Options

| | Option A: Keep dark-only | Option B: Follow the device, with a remembered switch |
| --- | --- | --- |
| Summary | No change | No choice saved = the OS setting. The user can pin Light or Dark from the account menu |
| Pros | No work | Readable in daylight; respects the OS; the user stays in control |
| Cons | Glare-free only at night; ignores the OS setting | Every screen must use role colours, never `slate-*` or `text-white` |
| Reference | — | GitHub and Linear appearance settings (System / Light / Dark) |
| Accessibility impact | None | Both role sets must meet 4.5:1 body contrast; follows `prefers-color-scheme` |
| Implementation cost | None | Low: one hook, one inline script, a sweep of hardcoded colours |

### Decision

Option B. `index.html` no longer forces a theme. A small inline script applies the saved choice (`localStorage.theme` = `light` or `dark`) before the first paint, so there is no flash. Without a saved choice the attribute is absent and the `prefers-color-scheme` block in `brand.css` decides. `src/hooks/useTheme.ts` reads and writes the choice. The switch lives in the account menu of the top bar.

### What we borrowed

From GitHub and Linear: the three-way System / Light / Dark choice in the account menu. We did not copy per-page themes or custom accent pickers.

### Consequences

- Easier: daylight use; one place to change the theme.
- Harder: new UI must use role classes only (`text-on-surface`, `bg-surface-container`, ...). Hardcoded dark colours now show up as bugs in the light theme.
- Not doing: high-contrast or custom themes.
- Revisit if: GUC supplies an official palette.

### Follow-up

- [x] Tokens: none added; both role sets already exist in `brand.css`
- [x] States covered
- [ ] Contrast measured in both themes
- [ ] Screens checked at 360 / 768 / 1200 / 1440 in both themes

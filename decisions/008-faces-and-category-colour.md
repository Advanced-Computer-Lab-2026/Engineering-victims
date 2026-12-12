# Decision: Illustrated faces and category colour

**Date:** 2026-12-07
**Owner:** Project team
**Surface / route:** People (sidebar, top bar, lists, records, feeds), course tiles, request types
**Status:** accepted. A recorded exception to non-negotiables 1 (one brand family) and 10 (no generated art).

### Context

The product owner found the indigo-only interface "empty": dense lists of names and codes with nothing to tell one person or course from another at a glance. The data has no photos (the User model has no photo field), and adding uploads is a feature, not a UI change.

### Options

| | Option A: Initials circles | Option B: Illustrated faces + category colour |
| --- | --- | --- |
| Summary | Two letters on an indigo disc | A flat SVG face drawn from a hash of the name, plus one colour per department and per request type |
| Pros | Inside the rules as written; no art | People and courses become recognisable; the screens feel alive without photos |
| Cons | Every row looks the same | Needs this recorded exception; must not read as real photos |
| Reference | Linear, GitHub default avatars | Dribbble "PlutoEdu" and "Classroom Timeline" shots (see the UI review) |
| Accessibility impact | Fine | Faces are decoration next to a visible name (`aria-hidden`); colour never carries meaning alone |
| Implementation cost | Low | Low: one ~50-line component, colours mapped from existing roles |

### Decision

Option B, chosen by the product owner. The rules that keep it honest:

1. **Faces are illustrations, never presented as photos.** They are flat, simple and clearly drawn. The same name always gives the same face.
2. **No inference.** Nothing about gender, ethnicity or age is guessed from the name. Skin tone, hair style and colours all come from the hash, so every look is equally likely for everyone. The one rule that reads the name: a "Dr." title can add glasses.
3. **Faces sit beside the visible name** and are hidden from screen readers. When a face stands alone (the top-bar account button), the button carries the name as its label.
4. **Category colour reuses existing roles.** Request types and workflow steps take primary, tertiary, info, success, warning or error. No new hues are added for them.
5. **Department colour is the only new hue family.** It covers CSEN, MATH and DMET, and other prefixes stay neutral. Its roles live in `brand.css` (light and dark) when the course tiles land. It is always paired with the course code text and a pattern (dots, stripes or rings), so it never carries meaning alone.
6. **Still flat.** No gradients, glows or shadows on faces or tiles.

The skin and hair tones in `src/components/Avatar.tsx` are illustration colours, kept in one constant. This follows the same precedent as the sign-in illustration in decision 005.

**Amended 2026-12-12 (product owner):** rule 2 is relaxed for hair only. Men in the demo data were getting long hair, which read as wrong in the demo. A short list of women's first names in `Avatar.tsx` now picks from the long or bun styles; every other name picks from the short styles. Skin tone and colours still come only from the hash.

### What we borrowed

From the Dribbble references we took faces in lists and coloured course chips. We deliberately did not copy their gradients, 3D renders or stock photos.

### Consequences

- Easier: telling people, courses and request types apart at a glance.
- Harder: every new colour use must map to a role listed here; reviewers must reject decorative colour outside this list.
- Not doing: photo upload, or guessing anything from names.
- Revisit if: users get a real profile-photo feature (then photos replace faces), or GUC supplies department colours.

### Follow-up

- [x] States covered: a face needs only a name. An empty name gives a neutral face.
- [x] Contrast of department colours measured in both themes (3:1 for shapes, 4.5:1 for text). Text on its container: 13.3:1 light, 7.3:1 dark. Pattern swatch on its container: 4.9 to 5.7:1.
- [x] Screens checked in both themes (timetable, my courses, catalogue, queue, student record)

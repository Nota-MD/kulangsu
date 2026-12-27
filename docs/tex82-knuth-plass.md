# TeX82 Knuth-Plass Source Analysis

This document records how the paragraph line-breaking code in kulangsu was
checked against Donald Knuth's TeX82 source, `tex.web`, and where the editor
core deliberately differs from a batch TeX typesetter.

## Source and license

- Reference: `tex.web`, Version 3.141592653 (2021), distributed with TeX.
- Copyright: (C) 1982 by D. E. Knuth.
- The `tex.web` header permits unlimited copying and redistribution of the
  unmodified file, and permits modified versions provided they are not named
  `tex.web`. TeX is a trademark of the American Mathematical Society.
- No `tex.web` source text or Pascal code is copied into this repository. The
  TypeScript implementation is an independent port of the algorithm and
  constants, with the source used as a specification and checked line by line.
- Line references below are from the 25,010-line `tex.web` checked during
  development. Part numbers (`[38]` through `[43]`) are WEB's own section
  headings, so they remain stable across renderings of the same source.

## TeX82 source map

| WEB part / location | Subject |
| --- | --- |
| `tex.web:2335`, `tex.web:2337` | `inf_bad = 10000` and the `badness(t, s)` function |
| `tex.web:3258-3259` | `inf_penalty = inf_bad`, `eject_penalty = -inf_penalty` |
| `tex.web:4918-4939` | Paragraph parameters: `pretolerance`, `tolerance`, `line_penalty`, hyphen penalties, `adj_demerits`, `double_hyphen_demerits`, `final_hyphen_demerits`, `looseness` |
| `tex.web:16099-16105` | Fitness constants: `very_loose_fit=0`, `loose_fit=1`, `decent_fit=2`, `tight_fit=3` |
| `tex.web:16109-16205` | Active, passive and delta break nodes |
| `tex.web:16325-16345` | Feasibility threshold and the up-to-three passes |
| `tex.web:16355-16435` | `try_break`: active-list scan, feasibility, forced breaks |
| `tex.web:16475-16540` | Line-number equivalence classes and active-node pruning |
| `tex.web:16540-16640` | Break-width computation and delta nodes |
| `tex.web:16754-16915` | Badness, fitness classes, deactivation, final-pass rescue, demerits |
| `tex.web:16956-17030` | Main line-break scan, legal breakpoints, pass transitions |
| `tex.web:17100-17145` | Discretionary breaks and hyphen penalties |
| `tex.web:17197-17240` | Final break, selection of fewest demerits, `looseness` |
| `tex.web:17240-17455` | `post_line_break`: line justification, discarding, vertical penalties |
| `tex.web:17457-18070` | Pre-hyphenation and post-hyphenation (`[40]`, `[41]`) |
| `tex.web:18072-18400` | Liang pattern matching and hyphenation trie (`[42]`, `[43]`) |

## Algorithm summary and mapping

### 1. Horizontal list and breakpoints

TeX turns a paragraph into boxes, glue, penalties and discretionaries. Glue
has natural width, stretch, shrink and stretch order (`normal`, `fil`, `fill`,
`filll`). Only normal shrinkability is allowed; `finite_shrink` resets
infinite shrink orders to normal (`tex.web:16285-16303`). Legal breakpoints
come from glue (when not preceded by a non-breakable node), penalty nodes
below 10000, and discretionary nodes. Penalties of 10000 or more forbid a
break; penalties at or below -10000 become `eject_penalty` and force one.

kulangsu mapping:

- `src/editor/knuth-plass/items.ts` builds boxes, glue, penalty and
  discretionary items from measured DOM units.
- `src/editor/knuth-plass/breakpoints.ts` filters illegal and forbidden
  breaks and normalizes forced penalties.
- `src/editor/knuth-plass/solver.ts` normalizes non-zero shrink orders to
  normal and applies glue stretch orders 0..3.

Browser-specific additions are CJK inter-character glue, kinsoku break
blocking, punctuation shrink and hanging punctuation in `rules.ts` and
`items.ts`. These are extensions, not part of TeX82.

### 2. Badness

`tex.web:2337-2348` computes an integer approximation of
`100 * (t / s)^3` using a fixed-point cube:

- `r = floor(297 * t / s)` (with guarded large-value branches in Pascal).
- `r > 1290` yields `inf_bad = 10000`.
- otherwise `badness = floor((r^3 + 131072) / 262144)`.

This is not `ceil(100 * (t / s)^3)`: for example, `badness(3, 1)` is 2698 in
TeX's approximation rather than 2700. `src/editor/knuth-plass/badness.ts`
implements the same integer rounding.

### 3. Fitness classes and adjacency

`tex.web:16754-16822` classifies each candidate line:

- Stretch with `fil` or higher stretch: badness 0, `decent_fit`.
- Stretch with finite capacity: badness > 99 is `very_loose_fit`, badness >
  12 is `loose_fit`, otherwise `decent_fit`.
- Shrink: more shortage than available shrink gives `inf_bad + 1`; otherwise
  badness > 12 is `tight_fit`, else `decent_fit`.

TeX's numeric order is `very_loose=0`, `loose=1`, `decent=2`, `tight=3`.
Lines whose fitness classes differ by more than one pay `adj_demerits`
(`tex.web:16909`). kulangsu uses the same constants and classification.

### 4. Demerits

`tex.web:16897-16910` computes:

```text
d = line_penalty + badness
if abs(d) >= 10000 then d = 100000000 else d = d * d
if penalty > 0 then d = d + penalty * penalty
else if penalty > eject_penalty then d = d - penalty * penalty
if current break is hyphenated and previous break is hyphenated:
    d = d + double_hyphen_demerits   (non-final break)
    d = d + final_hyphen_demerits    (final break)
if abs(fit_class - previous_fitness) > 1:
    d = d + adj_demerits
```

kulangsu implements this order in `solver.ts`, including the 10000 clause
and the `-penalty^2` bonus for negative penalties below eject. Discretionary
breaks carry `hyphen_penalty` (50 by default) and explicit hyphens carry
`ex_hyphen_penalty` (50 by default); both are configurable through
`buildKpItems` options.

### 5. Active states, delta nodes and dynamic programming

TeX stores active nodes for feasible breakpoints, passive nodes for the
chosen predecessor chain, and delta nodes that hold relative width changes
between adjacent active nodes so it can avoid multiple-precision arithmetic
(`tex.web:16109-16325`). For each line-number class and fitness class it
keeps the minimum total demerits (`minimal_demerits`) and prunes states whose
demerits exceed the current best plus `abs(adj_demerits)`
(`tex.web:16475-16540`).

kulangsu uses an equivalent shortest-path dynamic program over the
acyclic breakpoint graph. Prefix sums provide natural width, stretch by
order, and shrink from each state start to the current breakpoint. State keys
are `(position, fitness)`, extended with the line number for `lineWidths` or
non-zero `looseness`. This avoids delta-node bookkeeping while preserving
TeX's decision rules.

Two browser-safety limits are additions: `maxActive` (default 512) trims
active states by demerits on extreme paragraphs, and `maxCandidates`
(default 160000) / `maxItems` (default 6000) abort layout so the DOM falls
back to browser wrapping. A run that hits a cap returns `null` rather than an
approximate paragraph.

### 6. Passes and thresholds

`tex.web:16325-16345` and `tex.web:16981-17022` describe the passes:

1. If `pretolerance >= 0`, try threshold `pretolerance` with no hyphenation
   and `final_pass = false`.
2. Otherwise, or if pass 1 failed, set threshold `tolerance`, enable
   hyphenation, and set `final_pass = (emergency_stretch <= 0)`.
3. If pass 2 failed and `emergency_stretch > 0`, add `emergency_stretch` to
   normal background stretch and run with `final_pass = true`.

Thresholds are capped at `inf_bad`. A break is feasible when badness does not
exceed the threshold (penalties do not affect feasibility except that
penalties >= 10000 suppress the break). kulangsu implements the same three
passes, plus a `fallbackTolerance` pass as an editor extension.

### 7. Final-pass overfull rescue

`tex.web:16824-16855`: on the final pass TeX will
not lose every active node. When no feasible break has been recorded for the
current class and the active node about to be deactivated is the last active
node, TeX sets `artificial_demerits = true`, uses edge demerits `d = 0`, and
allows an overfull or above-tolerance line as a last resort. This is the
reason TeX typesets a paragraph with a long unbreakable word as an overfull
box instead of returning no layout.

kulangsu's solver enables this rescue by default (`allowOverfull: true`) and
marks the resulting line with `overfull: true` on `KpLine`. The state choice
is a DP approximation: when a breakpoint has no feasible transition in the
final pass and either it is forced/final or every reaching state is
geometrically overfull, one artificial line with zero edge demerits is
emitted from the least-overfull / lowest-demerits state. The editor
controller calls `solveKp` with `allowOverfull: false` so unbreakable content
falls back to CSS wrapping instead of creating horizontal overflow in the
editable DOM.

### 8. Forced breaks, final line and looseness

- Penalty `<= -10000` (eject) closes the line and removes previous active
  states; all surviving paths pass through it.
- The paragraph end uses `try_break(eject_penalty, hyphenated)`. TeX appends
  `\parfillskip` (plain TeX default `0pt plus 1fil`) before that break, so a
  normal final line has zero badness and does not justify to the full
  measure. kulangsu models
  a fitting final line with badness 0, `decent_fit`, no stretch adjustments,
  and the optional `final_hyphen_demerits`.
- `looseness` (`tex.web:17197-17240`) first finds the fewest-demerits final
  state, then chooses the state closest to the requested line-count delta.
  Non-final passes reject a mismatch and continue; the final pass accepts the
  closest result. `chooseFinal` in `solver.ts` follows this selection loop.
- The editor adds `shortFinalLineDemerits` (default 100000) to discourage a
  very short final line; TeX82 itself has no such demerit.

### 9. Line widths, indentation and justification

TeX supports `\parshape` and `\hangindent` per line and sets each final line
with `hpack` at the computed width (`tex.web:16675-16754`,
`tex.web:17420-17436`). kulangsu accepts `lineWidths` for per-line measures,
reads CSS `text-indent` for the first line (clamped to half the measure), and
distributes stretch/shrink as CSS margin adjustments on glue and compressible
CJK boxes (`reconstruct.ts`, `dom.ts`). Inserted breaks are non-source
`.ne-kp-break` spans containing `<br>`; justification adjustments wrap text
runs in `.ne-kp-adjust` spans. No Markdown source offsets or text nodes are
changed, so selection mapping and undo keep working.

TeX's vertical penalties after line breaking (`interline_penalty`,
`club_penalty`, `widow_penalty`, `broken_penalty`, `tex.web:17438-17455`)
affect page breaking, not line breaking; the editor has no page model and
does not apply them.

### 10. Hyphenation

TeX82 pre-hyphenation (`[40]`, `tex.web:17457-17648`) collects letter runs
between glue/boxes, and post-hyphenation (`[41]`, `tex.web:17650-18070`)
replaces words with discretionary nodes containing a pre-break hyphen.
`hyph[j]` odd values mark legal breaks after applying Liang's patterns in a
trie (`[42]`, `[43]`), with `\lefthyphenmin` and `\righthyphenmin` limits
(`tex.web:17666-17673`, `tex.web:18158-18160`) and an exception dictionary.

kulangsu delegates Liang pattern matching to
`@react-pdf/hyphenate/en-us` (`src/editor/knuth-plass/hyphenate.ts`). It
hyphenates ASCII letter runs `[A-Za-z]+` on the second and later passes,
inserts discretionary items with pre-break `-` and `hyphenPenalty`, and splits
explicit `-` / U+2010 hyphens with `explicitHyphenPenalty`. Limits are those
of the package (at least two letters on each side, minimum word length five)
rather than configurable `\lefthyphenmin` / `\righthyphenmin`, and languages
other than US English, TeX pattern files and exception dictionaries are not
loaded. Input text is never rewritten.

## Deliberate differences from a batch TeX82 run

1. **DOM measurement**: widths come from CSS computed styles, canvas
   `measureText` over measured runs, inline atoms, and margins, not TeX TFM
   boxes, ligature/kern programs or math font lists. Math, HTML, emoji and
   images are atomic boxes.
2. **DP instead of delta linked lists**: same feasibility and demerit rules,
   different bookkeeping, plus safety caps and `fallbackTolerance`.
3. **Editor defaults**: `pretolerance = -1` (skip the first pass and go
   directly to tolerance + hyphenation), `tolerance = 10000`,
   `fallbackTolerance = tolerance`, `allowOverfull = true` in the solver
   (false in the editor controller), `shortFinalLineDemerits = 100000`.
   TeX's own engine leaves most paragraph parameters to the format; plain TeX
   uses `pretolerance=100`, `tolerance=200`, `hyphenpenalty=50`,
   `exhyphenpenalty=50`, `linepenalty=10`, `adjdemerits=10000`,
   `doublehyphendemerits=10000`, `finalhyphendemerits=5000`,
   `emergencystretch=0pt`, `looseness=0`.
4. **Ragged alignment**: CSS left-aligned paragraphs use a quadratic
   shortfall heuristic and no margin adjustments. TeX's `\raggedright`
   instead adds finite stretch to `\rightskip` and still runs the same
   badness/demerit optimizer.
5. **CJK typesetting**: kinsoku break bans, zero-width inter-character glue
   with stretch/shrink, punctuation compression and hanging punctuation are
   kulangsu extensions; TeX82 depends on language patterns and macro packages
   for these.
6. **Layout output**: final rendering is a browser DOM decoration, not a
   packed vertical list or DVI/PDF output; page-breaking penalties, insertion
   nodes, marks and display-math interactions are out of scope.
7. **Artificial rescue choice**: TeX rescues the last active node in its
   linked list; the DP solver chooses the least-overfull (then lowest
   demerits) reaching state and marks geometric overflow explicitly.
8. **No `\parshape`/`\hangindent` syntax**: per-line widths are available
   through `KpSolveOptions.lineWidths`; first-line indent comes from CSS.

## Verification

- Unit tests: `tests/knuth-plass.test.ts` covers rules, item construction,
  Liang cuts, penalties, pass behavior, exact badness rounding/fitness values,
  glue orders, forced breaks, line widths, looseness, kinsoku, punctuation
  compression/hanging, justification, final-line behavior, indent, and
  final-pass overfull rescue.
- Browser tests: `e2e/scenarios-knuth-plass.mjs` checks paragraph optimization,
  source preservation, toggling, inline atoms, hard breaks, CJK and undo with
  source offsets.
- Visual check: the green box / yellow glue visualization generated during
  development renders each box and glue item of the solver plan and its
  stretch/shrink adjustments.

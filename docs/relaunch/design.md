# Design direction

The visual idea comes from the name. A loom makes cloth one row at a time, and
the learner's cloth is woven from their own test results. It is a chart first and
a decoration second.

Editable mock-ups: [mockups.html](mockups.html). All data in them is an example.

| Landing | Session |
| --- | --- |
| ![Landing](images/landing.png) | ![Session](images/session.png) |

| Home | Receipt |
| --- | --- |
| ![Home](images/home.png) | ![Receipt](images/receipt.png) |

<img src="images/phone.png" alt="Home on a phone" width="260">

What we built from them: ![The landing page](images/built-landing.png)

## Principles

1. **The learner's words are the largest thing on the session screen.** Ours are
   smaller.
2. **One thing to do at a time.** Home opens with a single question.
3. **Misses stay visible, and so do repairs.** We do not hide failure or
   decorate it.
4. **Nothing decorative that looks like data.** The landing page cloth is the
   only illustrative one.

## Type

Geist for everything, Geist Mono only for dates, sources and confidence.
Self-host both; do not load them from a third party.

- Large headings: weight 400, letter spacing about -0.045em, line height near 1.
- Body: 16 to 21 px, line height about 1.5.
- Emphasis: a grey sentence with the important words in ink at weight 500.
- No uppercase labels above headings.

## Color

Named for the three classic textile dyes. Light theme only for now.

| Token | Value | Meaning |
| --- | --- | --- |
| `ink` | `#1d2460` | Text, primary buttons, unaided success |
| `ink-soft` | `#5a6090` | Secondary text |
| `cloth` | `#eef1f4` | Page |
| `sheet` | `#fbfcfd` | Input and chart surfaces |
| `line` | `#cfd5e1` | Dividers |
| `madder` | `#c8323c` | Where reasoning breaks. Never used for system errors |
| `weld` | `#f2b705` | A repair. Never used as text |

## The cloth

Columns are skills. Rows are test days, oldest at the top.

| Pattern | Meaning |
| --- | --- |
| Dense indigo weave | Solved with no help |
| Loose weave | Solved with a hint |
| Bare threads with red flecks | Missed |
| Indigo with yellow stitching | Missed, then mended |
| Bare threads | Not tested yet |

Patterns differ in shape as well as color, so the cloth can be read without color
vision. Every cloth also has a text or table equivalent for screen readers.

## Words

| Instead of | Use |
| --- | --- |
| Dossier | Reading |
| Stream | Subject |
| Spaced retrieval | Answer from memory |
| Needs work | Missed |
| Digital atelier | Remove |

Navigation: Today, Skills, Reading.

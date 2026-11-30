# Zine Builder

A little local app for making an A5 photo zine and printing it on a regular A4 printer
(no double-sided printing needed). Fold the sheets in half, staple along the fold, done.

## Run it

```bash
npm install
npm run dev
```

Then open http://localhost:5174. Everything stays on your machine — photos and your
zine are saved in the browser (IndexedDB), so you can close the tab and pick up later.

## Using it

- **Photos** — drop them on the left panel (or anywhere). Drag one onto a page, or
  hit *Place unused photos* to put one on each empty page.
- **Arrange** — drag a photo to move it, drag its corners to scale. Move the mouse just
  outside a corner of a selected photo to get the rotate cursor, then drag to rotate
  (hold ⇧ to snap to 15°). The right panel has *Fill page / Fit page / Border*, scale,
  rotation and exact mm values. Photos can hang over the middle of a spread for
  panoramas. Hold ⌥ while dragging to turn off snapping.
- **Text** — *Text* button in the top bar. Pick a font from the list, or add your own
  `.ttf` / `.otf` / `.woff` file.
- **Pages** — the strip at the bottom shows spreads as a reader sees them. Page count
  doesn’t have to be a multiple of 4; blank pages get added before the back cover.
- **Shortcuts** — ⌘Z / ⇧⌘Z undo/redo, ⌘D duplicate, ⌫ delete, arrows nudge (⇧ = 10mm),
  ←/→ with nothing selected flips through spreads.

## Storyboard

Before you build the zine, the **Storyboard** tab (top left) prints all your photos as
cards you cut out and shuffle around on a table to work out the order.

- Drop your photos in. They print in the order shown on the left. Drag to reorder, or
  *Sort by name*.
- **Photos per sheet** − / + steps through 1, 2, 4, 6, 8, 9, 12, 16 and 20. Every
  layout fills the sheet, so a few straight cuts right across the paper separate the
  cards. At 2, 4, 8 and 16 the cards are A5/A6/A7/A8, the same shape as a zine page.
- **Border around each photo** sets the white space between each photo and the edge
  of its card (0 = photos go right up to the cut lines). It shows how big the photos
  will print as you drag it.
- *Auto-rotate* turns photos sideways when that prints them bigger. *Captions* put a
  number and the filename under each photo so you can find it again afterwards.
- **Printer margin** (under *Printing*) is the storyboard's own setting, separate from
  the zine's, so you can use a different printer or paper. It shows as a pink strip on
  the preview, and photos always stay clear of it.
- **Download PDF** and print it single-sided at **100% / Actual size**.
- **Add to zine library** puts the photos into the zine in storyboard order, so
  *Place unused photos* drops them onto pages in that order.

The storyboard has its own undo (⌘Z), and gets saved into the same `.zine` project file
as your zine (see below).

## Saving your project

Your work autosaves in the browser, but to keep it safe (or move it to another computer)
use **File → Save** (⌘S) from either tab. That writes a single `.zine` file holding both
your zine and your storyboard, with every photo and any of your own fonts packed inside,
so it never depends on where the originals live. Photos used in both are only stored once.

- **⌘S** saves, **⇧⌘S** saves as a new file, **⌘O** opens one. You can also drag a
  `.zine` file onto the window to open it. Opening a project replaces both the zine and
  the storyboard (older `.zine` files without a storyboard open with an empty one), and
  *File → New project* clears both.
- In Chrome/Edge, ⌘S writes straight back to the same file. In Safari/Firefox each save
  downloads a fresh copy.
- The orange dot next to the project name means there are changes you haven’t saved to
  a file yet.
- A `.zine` file is just a zip. Rename it to `.zip` and you can pull your photos out with
  any unzip tool, even without this app.

## Printing

Hit **Print / PDF**. The PDF has all the sheet fronts first, then all the backs.

1. First time only: download the **printer test**, print it on scrap paper and follow
   the notes on the back to set *Rotate backs* and *Reverse back order* for your printer.
2. Print the fronts at **100% / Actual size** (not “Fit to page”).
3. Put the stack back in the tray so the blank side gets printed, then print the backs.
4. Stack with sheet 1 at the bottom (cover side down), fold in half, staple.

The red guide on each page is the edge your printer probably can’t reach — set
*Printer margin* to 0 if yours prints borderless.

## Dev

`npm test` runs the imposition tests, `npm run build` makes a static build in `dist/`.

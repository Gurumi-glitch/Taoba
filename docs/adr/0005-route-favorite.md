# A Favorite can be a whole Route, saved from the route view's head

A rider can save a whole **Route** to 最愛 with a star in the route view's
head, with no **Station** and no **Stop** picked. 最愛 lists these **Route
Favorites** in a 路線 section above the **Station Favorites**; a row opens the
route view. The owner decided this on 2026-12-14 (#148), choosing option B
and the board `Proto148-Flow-dark` on the prototype canvas.

## Why

A first-time rider searches a Route and looks for the star on the route
view. Until now the only way to save was 附近, then a Station, then the star
on that Station's row of the Route; the owner could not find it. On an
Android phone, saving 2003 took 9 actions, and only for a rider who already
knew that stars live on Station rows.

## What this reverses

- #11, decision 1, put "saving a whole Route" on the cut list: a Favorite
  existed to show an **ETA**, and an **ETA** needs a **Stop**. A **Route
  Favorite** shows no **ETA**; its row says 點開看全線到站時間 and opens the
  route view, which shows every **Stop**'s **ETA**.
- #91's approved Route boards drew no star on the route view, and `6e7d273`
  removed the stars from its Stop rows. This holds for the rows; only the
  route view's head gets a star.

## Storage

`favorites.json` stays one JSON array. A **Station Favorite** keeps the exact
shape every earlier release wrote, so a rider's file loads unchanged after an
upgrade, and is rewritten only on the rider's own add or remove. A **Route
Favorite** is an entry with `routeGroup`, `routeId`, `routeNo` and
`destinations`, and no `station`. A write puts every **Station Favorite**
first and every **Route Favorite** after them, each kind in the order it was
read or added; it does not keep the two kinds interleaved.

Saving takes the **Route Favorite** from the route view's answer, with no
request of its own. The star shows as soon as the route view opens and
takes taps once that answer has landed, so it never claims a save that did
not happen. The save checks
that the `routeId` belongs to the `routeGroup` and that the number and
destinations are not empty. A release older than this one cannot read
a file that holds a **Route Favorite**: it reports 讀不到最愛的檔案 and does not
overwrite the file.

## Considered options

- A star on the 我這站 card, saving the **Route** at the picked **Stop**.
  Kept the old meaning of Favorite, but the star shows only after a **Stop**
  is picked.
- A star in the head that saves the **Route** at a **Stop** the rider must
  pick first. Needs a "pick a Stop first" state that a first-time rider hits
  on the first tap.
- Both. More stars to explain, same first-tap problem.

## Out of scope

**Route Favorites** on the 最愛 map, and an **ETA** on a **Route Favorite**
row.

# Foliage texture prompts for Nations Reforged

The trees (play-test round 10) are built from leaf cards: flat pictures of leaf clusters with a clear
background, standing in the crown. The game paints these pictures itself when it starts, so it works with
no files. You can replace any of them with a painted PNG. Drop the file in `src/assets/foliage/` with the
exact name below. A missing file keeps the game's own picture.

Code: `src/render/world/foliage.ts` (atlas and loader), `src/render/world/trees.ts` (tree meshes).

## How the game uses the files

- The leaf colour comes from the map (autumn reds and golds, Nile greens). The game takes the
  **brightness** of your picture and only a little of its hue. So paint the leaves in a plain mid green
  with clear light and dark. Do not paint autumn colours: the game adds them.
- The background must be **transparent** (real alpha). Leaves are cut where alpha is under 50%.
- Square pictures are drawn into a square slot. The bark picture is drawn into a tall slot (1 wide, 2 high).
- Brightness is evened out by the game (the average leaf and bark pixel becomes 1), so the overall
  lightness of the file does not matter. Contrast does.
- After you add or change a file, reload the game. Vite picks the files up by name.

## The files

| File | Size | Slot | What it is |
|---|---|---|---|
| `leaves_broadleaf.png` | 1024 x 1024 | broad A | the main oak and beech leaf cluster |
| `leaves_broadleaf2.png` | 1024 x 1024 | broad B | a second cluster for variety (optional: without it the first one is used, mirrored) |
| `needles_pine.png` | 1024 x 1024 | needles | one fir bough: base at the LEFT edge, tip at the RIGHT edge |
| `leaves_birch.png` | 1024 x 1024 | birch | small, light birch leaves |
| `bark.png` | 1024 x 1536 | bark | bark, grain running up and down |

The solid leaf masses inside the crowns are made from `leaves_broadleaf.png` and `needles_pine.png`, so
they follow your files too.

## Prompts (paste into ChatGPT image generation)

Ask for a **transparent background** in the image settings too if your ChatGPT shows that option. If the
result has a white or checkered background baked in, ask again: "make the background transparent (real
alpha), not white and not a checkerboard".

### leaves_broadleaf.png

> A single round cluster of many small oak and beech leaves, seen from the front, for a stylised real-time
> strategy game tree in the painterly style of Age of Empires IV. Hand-painted look with soft brush
> strokes, no outlines. The cluster is a lumpy ball made of six or seven overlapping smaller clumps of
> leaves, filling the square with a small clear margin at every edge. Light comes from the top left: leaves
> on the top left of each clump are light, leaves on the lower right are dark, a few dark gaps between the
> leaves. Plain mid green only, no yellow, red or brown leaves, no flowers, no fruit, no trunk, a few thin
> twigs may show in the gaps. Transparent background (alpha), no shadow, no ground, no text. Square,
> 1024 x 1024 pixels.

### leaves_broadleaf2.png

> Same style as before: a single cluster of medium sized maple and lime leaves for a stylised strategy game
> tree, painterly, soft brush strokes, no outlines. A lumpy ball of five or six overlapping clumps filling
> the square with a small clear margin, ragged leafy edge. Light from the top left, darker lower right,
> small dark gaps. Plain mid green only, no autumn colours, no trunk. Transparent background (alpha), no
> shadow, no text. Square, 1024 x 1024 pixels.

### needles_pine.png

> One fir or spruce bough seen from above, for a stylised strategy game conifer, painterly style like Age
> of Empires IV, soft brush strokes, no outlines. The bough starts at the middle of the LEFT edge and
> reaches to the RIGHT edge, drooping slightly, with side shoots fanning out on both sides so it is widest
> in the middle and narrows to a point at the right. Dense short needles, dark underneath and lighter on
> top, pale fresh growth at the tips. Plain dark-to-mid green only. Leave a clear margin at the top and
> bottom. Transparent background (alpha), no shadow, no text. Square, 1024 x 1024 pixels.

### leaves_birch.png

> A light, airy cluster of small oval birch leaves on thin dangling twigs, for a stylised strategy game
> tree, painterly, soft brush strokes, no outlines. A lumpy ball of five or six small clumps filling the
> square with a clear margin, more gaps than an oak cluster. Light from the top left. Plain light green
> only, no yellow. Transparent background (alpha), no shadow, no text. Square, 1024 x 1024 pixels.

### bark.png

> Tree bark texture for a stylised strategy game, painterly like Age of Empires IV, soft brush strokes.
> Grey-brown bark with long vertical ridges and furrows running from top to bottom, a few short
> horizontal cracks. Even lighting, no strong shadows, no moss, no knots, fills the whole image (no
> background, fully opaque). Plain grey-brown, the game tints it. Portrait, 1024 x 1536 pixels.

## Checks after adding a file

- Trees should keep their map colours (autumn maps stay red and gold). If they look too green, the file
  has too much colour: the game keeps 30% of the file's hue (`FOLIAGE_GAIN.z` in `foliage.ts`).
- Leaves with a white fringe mean the background was not really transparent.
- A needle bough that points the wrong way (tip on the left) makes the fir layers look inside out: flip
  the picture.

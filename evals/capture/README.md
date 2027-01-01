# Capture evaluation set

Pictures with known contents, to measure how well identification does and to notice when a change makes it worse (issue #37).

## What the pictures are, and what that limits

They are **drawn illustrations, not photographs**. `generate.mjs` composes flat SVG shapes with gradients and shadows (`drawings.mjs`), renders them with `sharp` to 1024 x 768 JPEG and adds noise; poor light is the same drawing darkened and blurred. The scenes are in `scenes.mjs`. No belongings, people, brands, addresses or serial numbers are in them; every label and date is invented.

A good score here does not show that identification works on a household's photos. The drawings have clean outlines, one viewpoint, plain backgrounds, little clutter or perspective, large legible print, and a fixed list of object types. They suit catching a regression (a prompt or model change that stops counting, stops asking, or obeys writing on a box). They do not measure real-world accuracy.

## Making them again

```bash
node evals/capture/generate.mjs        # rewrites images/ and cases/
node --test evals/capture/*.test.mjs
```

Edit `scenes.mjs`, never a file in `cases/`. Text uses the DejaVu Sans font, so another machine may render slightly different pixels.

## A case

```json
{
  "id": "077-dated-detergent",
  "image": "images/077-dated-detergent.jpg",
  "tags": ["date-label"],
  "objects": [
    { "names": ["bottle", "soap"], "category": ["supplies", "kitchen", "general"], "count": 1,
      "attributes": {}, "expiresOn": "2027-06-30", "shouldAsk": false }
  ],
  "ignore": ["shelf"]
}
```

| Field | Meaning |
|---|---|
| `names` | Accepted names. A given name matches when it is one of them or ends with one; case, plurals and punctuation do not matter |
| `category` | A category id, or a list of acceptable ones. The attributes belong to the first |
| `count` | A number, a list of acceptable numbers, or `null` when it cannot be counted (a heap): then it is not scored |
| `attributes` | Only what the picture shows, with the category's keys. A list value means any of them |
| `expiresOn` | The date printed in the picture, scored as an attribute |
| `shouldAsk` | `true` the person should be asked, `false` they should not, `null` either is fine |
| `ignore` | Things that may be reported without counting as wrong, such as the shelf |

## Scoring

`score.mjs` is pure. A report holds objects found and missed, wrong extra objects, category, attributes, count exactly and within one, asked when it should and without need, empty pictures left empty, and cost and seconds a photo. Against the newest earlier result of the same model, a measure more than 5 points worse is marked `WORSE`.

Names are matched as text, so a correct answer under a name the case does not list counts as a miss and an extra. Read the misses before trusting a fall in the score.
